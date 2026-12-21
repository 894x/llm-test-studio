package sqlite

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/894x/llm-test-studio/internal/application/reporting"
	"github.com/894x/llm-test-studio/internal/domain"
)

const (
	MaxReportProjectionDocumentBytes = 32 << 20
	MaxReportProjectionItemBytes     = 8 << 20
)

// ListReportProjections reads only the latest report-list scalars. Full document,
// history and relation validation belongs to GetReport, when the user opens it.
func (repository *Repository) ListReportProjections(ctx context.Context) ([]reporting.ReportProjection, error) {
	return repository.ListRecentReportProjections(ctx, reporting.MaxSnapshotReports)
}

func (repository *Repository) ListRecentReportProjections(ctx context.Context, limit int) ([]reporting.ReportProjection, error) {
	if limit < 1 || limit > reporting.MaxSnapshotReports {
		return nil, reporting.ErrInconsistent
	}
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	if repository.historyReaders == nil {
		return readReportProjections(ctx, repository.db, reportProjectionQuery, limit)
	}
	read, err := repository.beginHistoryRead(ctx)
	if err != nil {
		return nil, err
	}
	defer read.close()
	ids, err := repository.latestReportIDs(ctx, read.Tx, limit)
	if err != nil {
		return nil, err
	}
	items, err := projectHistory(ctx, read, ids, reportProjectionsByID)
	if err != nil {
		return nil, err
	}
	if len(items) != len(ids) {
		return nil, storageCorrupt("report history window")
	}
	slices.SortFunc(items, func(a, b reporting.ReportProjection) int {
		if v := b.GeneratedAt.Compare(a.GeneratedAt); v != 0 {
			return v
		}
		return strings.Compare(b.ID, a.ID)
	})
	return items, read.Commit()
}

func (repository *Repository) latestReportIDs(ctx context.Context, tx *sql.Tx, limit int) ([]string, error) {
	query := "SELECT id FROM reports WHERE " + repository.reportVisibleSQL("reports.id", "reports.run_id") + reportHistoryOrder
	rows, err := tx.QueryContext(ctx, query, limit)
	if err != nil {
		return nil, reportProjectionReadError(ctx, "query latest reports", err)
	}
	defer rows.Close()
	ids := make([]string, 0, limit)
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return nil, reportProjectionCorrupt(ctx, "latest report identity", err)
		}
		ids = append(ids, id)
	}
	return ids, rows.Err()
}

func reportProjectionsByID(ctx context.Context, tx *sql.Tx, ids []string) ([]reporting.ReportProjection, error) {
	if len(ids) == 0 {
		return []reporting.ReportProjection{}, nil
	}
	document, err := json.Marshal(ids)
	if err != nil {
		return nil, err
	}
	return readReportProjections(ctx, tx, reportProjectionByIDQuery, string(document))
}

func readReportProjections(
	ctx context.Context, db relationQueryer, query string, selection any,
) ([]reporting.ReportProjection, error) {
	rows, err := db.QueryContext(ctx, query, selection, domain.CurrentReportSchemaVersion)
	if err != nil {
		return nil, reportProjectionReadError(ctx, "query report summaries", err)
	}
	defer rows.Close()
	projections := make([]reporting.ReportProjection, 0)
	for rows.Next() {
		var item reporting.ReportProjection
		var generatedAt string
		var currentFormat, passed int
		err := rows.Scan(&item.ID, &item.RunID, &generatedAt, &currentFormat,
			&item.RunStatus, &item.PlanName, &item.ModelName, &item.ChannelName,
			&passed, &item.Verdict, &item.IssueCount, &item.CaseCount,
			&item.FailedCaseCount, &item.AttachmentCount, &item.PassedCaseCount,
			&item.ObservedCaseCount, &item.IndeterminateCaseCount)
		if err != nil {
			return nil, reportProjectionCorrupt(ctx, "report summary fields", err)
		}
		if currentFormat != 1 || (passed != 0 && passed != 1) {
			return nil, fmt.Errorf("%w: report summary requires the current report format; open or repair the affected report", ErrCorrupt)
		}
		item.GeneratedAt, err = parseProjectionTimestamp(generatedAt)
		if err != nil {
			return nil, reportProjectionCorrupt(ctx, "report summary timestamp", err)
		}
		item.Passed = passed == 1
		item.VerifiedCaseCount = item.PassedCaseCount + item.FailedCaseCount
		projections = append(projections, item)
	}
	if err := rows.Err(); err != nil {
		return nil, reportProjectionReadError(ctx, "read report summaries", err)
	}
	return projections, nil
}

func reportProjectionCorrupt(ctx context.Context, operation string, err error) error {
	if contextErr := ctx.Err(); contextErr != nil {
		return contextErr
	}
	return fmt.Errorf("%w: %s: %v", ErrCorrupt, operation, err)
}

func parseProjectionTimestamp(value string) (time.Time, error) {
	parsed, err := time.Parse(time.RFC3339Nano, value)
	if err != nil {
		return time.Time{}, err
	}
	_, offset := parsed.Zone()
	if parsed.IsZero() || offset != 0 || formatTime(parsed) != value {
		return time.Time{}, fmt.Errorf("timestamp is not canonical UTC")
	}
	return parsed, nil
}

func reportProjectionReadError(ctx context.Context, operation string, err error) error {
	if contextErr := ctx.Err(); contextErr != nil {
		return contextErr
	}
	if strings.Contains(strings.ToLower(err.Error()), "malformed json") {
		return fmt.Errorf("%w: %s: %v", ErrCorrupt, operation, err)
	}
	return fmt.Errorf("%s: %w", operation, err)
}

const reportGeneratedAtSortKeySQL = `
	substr(generated_at, 1, 19) ||
	substr(
		CASE WHEN substr(generated_at, 20, 1) = '.'
			THEN substr(generated_at, 21, length(generated_at) - 21)
			ELSE ''
		END || '000000000',
		1, 9
	)
`

// Select the bounded ID window first. Convert each selected document once,
// retaining only scalars and counts from one traversal of its case summaries.
const reportHistoryOrder = ` ORDER BY ` + reportGeneratedAtSortKeySQL + ` DESC, id DESC LIMIT ?`
const reportProjectionQuery = `WITH latest_reports AS MATERIALIZED (
 SELECT id FROM reports` + reportHistoryOrder + reportSummarySQL
const reportProjectionByIDQuery = `WITH latest_reports AS MATERIALIZED (
 SELECT value AS id FROM json_each(?1)` + reportSummarySQL

const reportSummarySQL = `), summaries AS MATERIALIZED (
 SELECT report.id, report.run_id, report.generated_at, (
   WITH document(body) AS MATERIALIZED (
     SELECT CASE WHEN json_valid(report.document_json) THEN jsonb(report.document_json) END
   )
   SELECT jsonb_object(
     'current_format', CASE WHEN body IS NOT NULL THEN
       report.schema_version = ?2 AND
       json_extract(body, '$.schema_version') = ?2 AND
       json_extract(body, '$.id') = report.id AND
       json_extract(body, '$.run_id') = report.run_id AND
       json_extract(body, '$.generated_at') = report.generated_at AND
       json_type(body, '$.entry_reports') = 'array' AND
       json_type(body, '$.case_results') = 'array' AND
       json_type(body, '$.attachments') = 'array' AND
       json_type(body, '$.conclusion.issues') = 'array' AND
       json_type(body, '$.conclusion.passed') IN ('true', 'false') AND
       json_type(body, '$.verification.passed') = 'integer' AND
       json_type(body, '$.verification.failed') = 'integer' AND
       json_type(body, '$.verification.observed') = 'integer' AND
       json_type(body, '$.verification.indeterminate') = 'integer' AND
       json_extract(body, '$.plan_snapshot.schema_version') = 1
     ELSE 0 END,
     'run_status', json_extract(body, '$.run_status'),
     'plan_name', json_extract(body, '$.plan_snapshot.plan_document.name'),
     'model_name', json_extract(body, '$.model.name'),
     'channel_name', json_extract(body, '$.channel.name'),
     'passed', json_extract(body, '$.conclusion.passed'),
     'verdict', json_extract(body, '$.conclusion.verdict'),
     'issues', json_array_length(body, '$.conclusion.issues'),
     'attachments', json_array_length(body, '$.attachments'),
     'cases', (
       WITH statuses AS MATERIALIZED (
         SELECT json_extract(result.value, '$.verification.status') AS status
         FROM json_each(document.body, '$.case_results') AS result
       )
       SELECT jsonb_object(
         'total', count(*),
         'failed', count(*) FILTER (WHERE status = 'failed'),
         'passed', count(*) FILTER (WHERE status = 'passed'),
         'observed', count(*) FILTER (WHERE status = 'not_applicable'),
         'indeterminate', count(*) FILTER (WHERE status = 'indeterminate')
       )
       FROM statuses
     )
   )
   FROM document
 ) AS summary
 FROM latest_reports AS latest JOIN reports AS report ON report.id = latest.id
)
SELECT id, run_id, generated_at, json_extract(summary, '$.current_format'),
 json_extract(summary, '$.run_status'),
 json_extract(summary, '$.plan_name'),
 json_extract(summary, '$.model_name'),
 json_extract(summary, '$.channel_name'),
 json_extract(summary, '$.passed'),
 json_extract(summary, '$.verdict'),
 json_extract(summary, '$.issues'),
 json_extract(summary, '$.cases.total'),
 json_extract(summary, '$.cases.failed'),
 json_extract(summary, '$.attachments'),
 json_extract(summary, '$.cases.passed'),
 json_extract(summary, '$.cases.observed'),
 json_extract(summary, '$.cases.indeterminate')
FROM summaries
`
