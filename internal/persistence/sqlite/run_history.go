package sqlite

import (
	"context"
	"database/sql"
	"encoding/json"
	"slices"
	"strings"

	fingerprintbundle "github.com/894x/llm-test-studio/data/fingerprints"
	"github.com/894x/llm-test-studio/internal/application/quickhistory"
	"github.com/894x/llm-test-studio/internal/application/workspace"
)

// ListRunHistory pages standalone runs. Managed children are fetched only for
// the jobs the user has loaded, through ReadRunSummaries.
func (repository *Repository) ListRunHistory(ctx context.Context, after string) ([]workspace.RunProjection, string, error) {
	return repository.listRunHistory(ctx, after, runHistoryIDsQuery)
}

func (repository *Repository) ListFingerprintRunHistory(ctx context.Context, after string) ([]workspace.RunProjection, string, error) {
	return repository.listRunHistory(
		ctx,
		after,
		fingerprintRunHistoryIDsQuery,
		fingerprintbundle.ArchivedPlanID,
		fingerprintbundle.PlanID,
		fingerprintbundle.V3PlanID,
		fingerprintbundle.V4PlanID,
	)
}

func (repository *Repository) listRunHistory(ctx context.Context, after, query string, filters ...any) ([]workspace.RunProjection, string, error) {
	cursor, err := quickhistory.ParseCursor(after)
	if err != nil || cursor.Kind != "" && cursor.Kind != "run" {
		return nil, "", quickhistory.ErrInvalid
	}
	tx, err := repository.beginHistoryRead(ctx)
	if err != nil {
		return nil, "", err
	}
	defer tx.close()
	if repository.hideRecycled {
		query = strings.Replace(query, " ORDER BY stamp", " AND "+
			repository.historyVisibleSQL("run", "root.id")+"\n ORDER BY stamp", 1)
	}
	args := append([]any{cursor.Time, cursor.ID, workspace.HistoryPageSize + 1}, filters...)
	rows, err := tx.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, "", err
	}
	ids := []string{}
	keys := []string{}
	for rows.Next() {
		var id, stamp string
		if err := rows.Scan(&id, &stamp); err != nil {
			rows.Close()
			return nil, "", err
		}
		ids = append(ids, id)
		keys = append(keys, stamp+"|run|"+id)
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return nil, "", err
	}
	if err := rows.Close(); err != nil {
		return nil, "", err
	}
	next := ""
	if len(ids) > workspace.HistoryPageSize {
		ids = ids[:workspace.HistoryPageSize]
		next = keys[workspace.HistoryPageSize-1]
	}
	projections, err := repository.pageRunSummaries(ctx, tx, ids)
	if err != nil {
		return nil, "", err
	}
	if len(projections) != len(ids) {
		return nil, "", storageCorrupt("run history window")
	}
	return projections, next, tx.Commit()
}

func (repository *Repository) ReadRunSummaries(ctx context.Context, ids []string) ([]workspace.RunProjection, error) {
	if len(ids) > workspace.MaxHistoryRefresh {
		return nil, workspace.ErrInconsistent
	}
	tx, err := repository.beginHistoryRead(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.close()
	projections, err := repository.pageRunSummaries(ctx, tx, ids)
	if err != nil {
		return nil, err
	}
	return projections, tx.Commit()
}

func (repository *Repository) pageRunSummaries(
	ctx context.Context, read *historyRead, ids []string,
) ([]workspace.RunProjection, error) {
	projections, err := projectHistory(ctx, read, ids, repository.runSummaries)
	if err != nil {
		return nil, err
	}
	// Match the original raw text ORDER BY run.created_at,run.id exactly,
	// including timestamps that omit trailing fractional zeroes.
	if len(read.extra) > 0 {
		slices.SortFunc(projections, func(a, b workspace.RunProjection) int {
			if v := strings.Compare(formatTime(a.Meta.CreatedAt), formatTime(b.Meta.CreatedAt)); v != 0 {
				return v
			}
			return strings.Compare(a.Meta.ID, b.Meta.ID)
		})
	}
	return projections, nil
}

func (repository *Repository) runSummaries(
	ctx context.Context,
	tx *sql.Tx,
	ids []string,
) ([]workspace.RunProjection, error) {
	if len(ids) == 0 {
		return []workspace.RunProjection{}, nil
	}
	document, err := json.Marshal(ids)
	if err != nil {
		return nil, err
	}
	query := repository.visibleRunProjectionQuery(quickHistoryRunQuery)
	return readWorkspaceProjections(ctx, tx, query, string(document))
}

var historyIDsWindow = `SELECT root.id, ` + historyTimeKey("root.created_at") + ` AS stamp
 FROM execution_runs root
 WHERE (` + historyTimeKey("root.created_at") + `) <= CASE WHEN ?1='' THEN '9999-12-31T23:59:59.999999999Z' ELSE ?1 END
 AND (?1='' OR (` + historyTimeKey("root.created_at") + `,root.id) < (?1,?2))`

var runHistoryIDsQuery = historyIDsWindow + `
 AND NOT EXISTS (SELECT 1 FROM execution_job_runs WHERE run_id=root.id)
 AND NOT EXISTS (SELECT 1 FROM remote_job_runs WHERE run_id=root.id)
 ORDER BY stamp DESC, root.id DESC LIMIT ?3`

var fingerprintRunHistoryIDsQuery = historyIDsWindow + `
 AND EXISTS (SELECT 1 FROM execution_run_revisions current_run
   WHERE current_run.run_id=root.id AND current_run.revision=root.current_revision
     AND current_run.plan_id IN (?4,?5,?6,?7))
 ORDER BY stamp DESC, root.id DESC LIMIT ?3`

// AvailableReports checks local archive existence without decoding report bodies.
func (repository *Repository) AvailableReports(ctx context.Context, ids []string) ([]string, error) {
	if len(ids) > workspace.MaxHistoryRefresh {
		return nil, workspace.ErrInconsistent
	}
	document, err := json.Marshal(ids)
	if err != nil {
		return nil, err
	}
	query := `SELECT id FROM reports WHERE id IN (SELECT value FROM json_each(?1)) AND ` +
		repository.reportVisibleSQL("reports.id", "reports.run_id") +
		` UNION SELECT id FROM quick_performance_reports WHERE id IN (SELECT value FROM json_each(?1)) AND ` +
		repository.historyVisibleSQL("report", "quick_performance_reports.id")
	rows, err := repository.db.QueryContext(ctx, query, string(document))
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	result := []string{}
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		result = append(result, id)
	}
	return result, rows.Err()
}
