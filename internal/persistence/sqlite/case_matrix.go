package sqlite

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"fmt"
	"net/url"
	"strings"
	"sync"
	"time"

	"github.com/894x/llm-test-studio/internal/application/reporting"
	"github.com/894x/llm-test-studio/internal/domain"
	"github.com/google/uuid"
)

// Archiving seals the run and validates the frozen snapshot and case summaries
// against the report. Convert each snapshot once for the JSON lookups below.
const caseMatrixArchiveSource = `
	WITH archives AS MATERIALIZED (
	SELECT report.id, run.id AS run_id, run.created_at, report.schema_version,
		revision.status, jsonb(revision.snapshot_json) AS snapshot
	FROM reports AS report
	JOIN execution_runs AS run ON run.id = report.run_id
	JOIN execution_run_revisions AS revision ON revision.run_id = run.id AND revision.revision = run.current_revision
	WHERE run.sealed = 1
`

const caseMatrixFunctionalArchive = `EXISTS (
	SELECT 1 FROM json_each(archive.snapshot, '$.entries') AS entry
	WHERE json_extract(archive.snapshot, '$.entries[' || entry.key || '].target_kind') IN ('case', 'suite')
)`

// QuickTask's frozen provenance explicitly distinguishes a temporary channel
// from a saved channel, which may share an endpoint with other saved channels.
const caseMatrixTemporaryChannel = `CASE
	WHEN json_type(archive.snapshot, '$.quick_task') = 'object'
		AND json_extract(archive.snapshot, '$.quick_task.saved_channel_id') IS NULL
	THEN json_extract(archive.snapshot, '$.channel.base_url') ELSE '' END
`

const caseMatrixArchiveCacheBytes = 64 << 20
const caseMatrixSubjectCacheLimit = 4096

type caseMatrixStore struct {
	mu    sync.Mutex
	cache caseMatrixCache
}

type caseMatrixCache struct {
	version  [sha256.Size]byte
	subjects []reporting.CaseMatrixSubject
	window   *caseMatrixArchiveWindow
}

type caseMatrixArchiveWindow struct {
	scope    reporting.CaseMatrixScope
	since    time.Time
	archives []reporting.CaseMatrixArchive
}

type caseMatrixReader struct {
	tx         *sql.Tx
	cache      *caseMatrixCache
	visibility string
}

func (repository *Repository) ReadCaseMatrix(ctx context.Context, read func(reporting.CaseMatrixReader) error) error {
	tx, err := repository.db.BeginTx(ctx, &sql.TxOptions{ReadOnly: true})
	if err != nil {
		return reportProjectionReadError(ctx, "open case matrix snapshot", err)
	}
	defer tx.Rollback()

	reader := caseMatrixReader{tx: tx, visibility: repository.caseMatrixVisibility()}
	version, err := reader.archiveVersion(ctx)
	if err != nil {
		return err
	}
	store := &repository.caseMatrix
	store.mu.Lock()
	cache := store.cache
	store.mu.Unlock()
	previousVersion := cache.version
	if cache.version != version {
		cache = caseMatrixCache{version: version}
	}
	reader.cache = &cache
	if err := read(&reader); err != nil {
		return err
	}
	if err := tx.Commit(); err != nil {
		return reportProjectionReadError(ctx, "close case matrix snapshot", err)
	}
	store.mu.Lock()
	if store.cache.version == previousVersion || store.cache.version == version {
		store.cache = cache
	}
	store.mu.Unlock()
	return nil
}

func (reader *caseMatrixReader) archiveVersion(ctx context.Context) ([sha256.Size]byte, error) {
	// A sealed run's snapshot and results are immutable. Reports entering or
	// leaving this visible set invalidate the prepared data, including restores.
	query := `SELECT report.id, report.run_id, report.schema_version, run.current_revision, run.created_at
		FROM reports AS report JOIN execution_runs AS run ON run.id = report.run_id
		WHERE run.sealed = 1` + reader.visibility + ` ORDER BY report.id`
	rows, err := reader.tx.QueryContext(ctx, query)
	if err != nil {
		return [sha256.Size]byte{}, reportProjectionReadError(ctx, "query case matrix archive membership", err)
	}
	defer rows.Close()

	hash := sha256.New()
	for rows.Next() {
		var id, runID, at string
		var schema, revision int
		if err := rows.Scan(&id, &runID, &schema, &revision, &at); err != nil {
			return [sha256.Size]byte{}, reportProjectionCorrupt(ctx, "case matrix archive membership", err)
		}
		fmt.Fprintf(hash, "%s\x00%s\x00%d\x00%d\x00%s\x00", id, runID, schema, revision, at)
	}
	if err := rows.Err(); err != nil {
		return [sha256.Size]byte{}, reportProjectionReadError(ctx, "read case matrix archive membership", err)
	}
	return [sha256.Size]byte(hash.Sum(nil)), nil
}

func caseMatrixChannelID(id, endpoint string) string {
	if endpoint == "" {
		return id
	}
	parsed, err := url.Parse(endpoint)
	if err != nil || parsed.Host == "" {
		return id
	}
	parsed.Scheme = strings.ToLower(parsed.Scheme)
	parsed.Host = strings.ToLower(parsed.Host)
	parsed.Path = strings.TrimRight(parsed.Path, "/")
	parsed.RawPath = strings.TrimRight(parsed.RawPath, "/")
	return uuid.NewSHA1(uuid.NameSpaceURL, []byte("llm-test-studio/case-matrix/channel/"+parsed.String())).String()
}

func (repository *Repository) caseMatrixVisibility() string {
	if repository.hideRecycled {
		return " AND " + repository.reportVisibleSQL("report.id", "report.run_id")
	}
	return ""
}

func (reader *caseMatrixReader) CaseMatrixSubjects(ctx context.Context) ([]reporting.CaseMatrixSubject, error) {
	if reader.cache.subjects != nil {
		return reader.cache.subjects, nil
	}
	query := caseMatrixArchiveSource + reader.visibility + `
	), subjects AS (
		SELECT archive.id, archive.created_at AS stamp,
			json_extract(archive.snapshot, '$.model.id') AS model_id,
			json_extract(archive.snapshot, '$.model.name') AS model_name,
			json_extract(archive.snapshot, '$.model.protocol') AS protocol,
			json_extract(archive.snapshot, '$.channel.id') AS channel_id,
			json_extract(archive.snapshot, '$.channel.name') AS channel_name,
			` + caseMatrixTemporaryChannel + ` AS temporary_endpoint
		FROM archives AS archive
		WHERE ` + caseMatrixFunctionalArchive + `
	), ranked AS (
		SELECT *, row_number() OVER (
			PARTITION BY model_id, protocol, channel_id ORDER BY ` + historyTimeKey("stamp") + ` DESC, id DESC
		) AS subject_rank
		FROM subjects
	)
	SELECT model_id, model_name, protocol, channel_id, channel_name, temporary_endpoint
	FROM ranked WHERE subject_rank = 1
	ORDER BY ` + historyTimeKey("stamp") + ` DESC, id DESC`
	rows, err := reader.tx.QueryContext(ctx, query)
	if err != nil {
		return nil, reportProjectionReadError(ctx, "query case matrix subjects", err)
	}
	defer rows.Close()
	subjects := []reporting.CaseMatrixSubject{}
	for rows.Next() {
		var item reporting.CaseMatrixSubject
		var temporaryEndpoint string
		err := rows.Scan(&item.Scope.Model.ID, &item.Scope.Model.Name, &item.Scope.Protocol,
			&item.Channel.ID, &item.Channel.Name, &temporaryEndpoint)
		if err != nil {
			return nil, reportProjectionCorrupt(ctx, "case matrix subject fields", err)
		}
		validModel := domain.IsUUID(item.Scope.Model.ID) && item.Scope.Model.Name != ""
		validChannel := domain.IsUUID(item.Channel.ID) && item.Channel.Name != ""
		if !validModel || !validChannel || item.Scope.Protocol.Validate() != nil {
			return nil, reporting.ErrInconsistent
		}
		item.Channel.ID = caseMatrixChannelID(item.Channel.ID, temporaryEndpoint)
		subjects = append(subjects, item)
	}
	if err := rows.Err(); err != nil {
		return nil, reportProjectionReadError(ctx, "read case matrix subjects", err)
	}
	if len(subjects) <= caseMatrixSubjectCacheLimit {
		reader.cache.subjects = subjects
	}
	return subjects, nil
}

func (reader *caseMatrixReader) VisitCaseMatrixArchives(
	ctx context.Context,
	scope reporting.CaseMatrixScope,
	since time.Time,
	visit func(reporting.CaseMatrixArchive) error,
) error {
	window := reader.cache.window
	if window != nil && window.scope == scope && !since.Before(window.since) {
		for _, archive := range window.archives {
			if err := ctx.Err(); err != nil {
				return err
			}
			if archive.At.Before(since) {
				break
			}
			if err := visit(archive); err != nil {
				return err
			}
		}
		return nil
	}

	query := caseMatrixArchiveSource + reader.visibility + `
		AND ` + historyTimeKey("run.created_at") + ` >= ?3
	)
	SELECT archive.id, archive.run_id, archive.created_at, archive.schema_version,
		json_extract(archive.snapshot, '$.schema_version'),
		json_extract(archive.snapshot, '$.channel.id'),
		json_extract(archive.snapshot, '$.channel.name'),
		` + caseMatrixTemporaryChannel + `,
		json_extract(archive.snapshot, '$.plan_document.name'),
		json_extract(archive.snapshot, '$.channel.upstream_model_name'),
		json_extract(archive.snapshot, '$.entries'),
		json_extract(archive.snapshot, '$.plan_document.seed'),
		(SELECT json_group_array(json_object(
			'entry_id', result.entry_id,
			'case_id', result.case_id,
			'at', result.created_at,
			'status', json_extract(result.document_json, '$.verification.status'),
			'execution_count', json_extract(result.document_json, '$.metrics.execution_count')
		))
		FROM case_results AS result WHERE result.run_id = archive.run_id
			AND result.request_id IS NULL AND result.case_id IS NOT NULL AND result.entry_id <> ''),
		CASE WHEN archive.status IN ('failed', 'cancelled') THEN (
			SELECT json_group_array(json_object('entry_id', entry_id, 'case_id', case_id,
				'at', at, 'status', 'indeterminate'))
			FROM (
				SELECT result.entry_id, result.case_id, MAX(` + historyTimeKey("result.created_at") + `) AS at
				FROM case_results AS result WHERE result.run_id = archive.run_id
				  AND result.case_id IS NOT NULL AND result.request_id IS NOT NULL
				  AND COALESCE(json_extract(result.document_json, '$.dimensions.phase'), '') NOT IN ('warmup', 'checkpoint')
				GROUP BY result.entry_id, result.case_id
			)
		) ELSE '[]' END
	FROM archives AS archive
	WHERE json_extract(archive.snapshot, '$.model.name') = ?1
		AND json_extract(archive.snapshot, '$.model.protocol') = ?2
		AND ` + caseMatrixFunctionalArchive + `
	ORDER BY ` + historyTimeKey("archive.created_at") + ` DESC, archive.run_id DESC`
	rows, err := reader.tx.QueryContext(
		ctx,
		query,
		scope.Model.Name,
		scope.Protocol,
		since.Format("2006-01-02T15:04:05.000000000Z"),
	)
	if err != nil {
		return reportProjectionReadError(ctx, "query case matrix archives", err)
	}
	defer rows.Close()
	window = &caseMatrixArchiveWindow{scope: scope, since: since, archives: []reporting.CaseMatrixArchive{}}
	remaining := caseMatrixArchiveCacheBytes
	for rows.Next() {
		archive, size, err := scanCaseMatrixArchive(ctx, rows)
		if err != nil {
			return err
		}
		if err := visit(archive); err != nil {
			return err
		}
		if window != nil {
			remaining -= size
			if remaining < 0 {
				window = nil
			} else {
				window.archives = append(window.archives, archive)
			}
		}
	}
	if err := rows.Err(); err != nil {
		return reportProjectionReadError(ctx, "read case matrix archives", err)
	}
	if window != nil {
		reader.cache.window = window
	}
	return nil
}

func scanCaseMatrixArchive(ctx context.Context, row rowScanner) (reporting.CaseMatrixArchive, int, error) {
	var archive reporting.CaseMatrixArchive
	var at string
	var temporaryEndpoint string
	var schema, snapshotSchema int
	var entries, results, partial []byte
	err := row.Scan(
		&archive.ReportID, &archive.RunID, &at, &schema, &snapshotSchema,
		&archive.Channel.ID, &archive.Channel.Name, &temporaryEndpoint, &archive.PlanName, &archive.Upstream,
		&entries, &archive.Seed, &results, &partial,
	)
	if err != nil {
		return archive, 0, reportProjectionCorrupt(ctx, "case matrix archive fields", err)
	}
	currentFormat := schema == domain.CurrentReportSchemaVersion && snapshotSchema == domain.CurrentRunSnapshotSchemaVersion
	if !currentFormat || !domain.IsUUID(archive.ReportID) || !domain.IsUUID(archive.RunID) {
		return archive, 0, reporting.ErrInconsistent
	}
	if !domain.IsUUID(archive.Channel.ID) {
		return archive, 0, reporting.ErrInconsistent
	}
	archive.Channel.ID = caseMatrixChannelID(archive.Channel.ID, temporaryEndpoint)
	archive.At, err = parseProjectionTimestamp(at)
	if err != nil {
		return archive, 0, reportProjectionCorrupt(ctx, "case matrix run time", err)
	}
	if err := json.Unmarshal(entries, &archive.Entries); err != nil {
		return archive, 0, reportProjectionCorrupt(ctx, "case matrix entries", err)
	}
	if err := json.Unmarshal(results, &archive.Results); err != nil {
		return archive, 0, reportProjectionCorrupt(ctx, "case matrix summaries", err)
	}
	var unfinished []reporting.CaseMatrixResult
	if err := json.Unmarshal(partial, &unfinished); err != nil {
		return archive, 0, reportProjectionCorrupt(ctx, "case matrix unfinished cases", err)
	}
	archive.Results = append(archive.Results, unfinished...)
	// The source bytes include the executable definitions dropped at decode.
	size := len(entries) + len(results) + len(partial) + len(archive.PlanName) + len(archive.Upstream) + 256
	return archive, size, nil
}
