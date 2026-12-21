package sqlite

import (
	"database/sql"
	"strings"
	"testing"
)

func TestWorkspaceResultHeadersKeepCheckpointDataOutOfTheWindow(t *testing.T) {
	db, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()

	const query = `WITH current_runs(id) AS (VALUES ('run')),
		case_results(rowid, run_id, entry_id, case_id, request_id, schema_version, document_json) AS (
			VALUES (1, 'run', 'entry', ?1, 'request', 1, ?2)
		), ` + workspaceResultDocuments + `
		SELECT COALESCE(performance_document, 0), performance, fields FROM result_documents`
	padding := strings.Repeat("x", 1<<20)
	for _, tc := range []struct {
		name     string
		caseID   any
		document string
		object   bool
		progress bool
	}{
		{"case", "case", `{"observation":"` + padding + `"}`, false, false},
		{"entry", nil, `{"entry_status":"completed"}`, false, false},
		{"checkpoint", nil, `{"performance":{"progress":{"completed":0},"evidence":"` + padding + `"}}`, true, true},
		{"missing count", nil, `{"performance":{}}`, true, false},
		{"null count", nil, `{"performance":{"progress":{"completed":null}}}`, true, false},
		{"unexpected object", "case", `{"performance":{}}`, true, false},
		{"unexpected count", "case", `{"performance":{"progress":{"completed":3}}}`, true, true},
		{"text", "case", `{"performance":"{}"}`, false, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			var object, progress bool
			var fields string
			err := db.QueryRowContext(t.Context(), query, tc.caseID, tc.document).Scan(&object, &progress, &fields)
			if err != nil {
				t.Fatal(err)
			}
			if object != tc.object || progress != tc.progress || strings.Contains(fields, padding) {
				t.Fatalf("object = %t, progress = %t, header bytes = %d", object, progress, len(fields))
			}
		})
	}
}
