package reporting

import (
	"context"
	"encoding/json"
	"testing"
	"time"

	"github.com/894x/llm-test-studio/internal/domain"
	"github.com/894x/llm-test-studio/internal/testspec"
)

func TestCaseMatrixUsesLatestExecutedCaseAcrossSuitesAndChecksHistoricalConditions(t *testing.T) {
	const (
		model      = "60000000-0000-4000-8000-000000000001"
		channelA   = "60000000-0000-4000-8000-000000000002"
		channelB   = "60000000-0000-4000-8000-000000000003"
		testCase   = "60000000-0000-4000-8000-000000000004"
		suiteA     = "60000000-0000-4000-8000-000000000005"
		suiteB     = "60000000-0000-4000-8000-000000000006"
		otherModel = "60000000-0000-4000-8000-000000000007"
	)
	scope := CaseMatrixScope{
		Model: domain.ReportSubject{ID: model, Name: "Matrix model"}, Protocol: domain.ProtocolOpenAIChat,
	}
	left := domain.ReportSubject{ID: channelA, Name: "A"}
	right := domain.ReportSubject{ID: channelB, Name: "B"}
	at := time.Date(2026, 7, 1, 0, 0, 0, 0, time.UTC)
	archive := func(run string, channel domain.ReportSubject, suite string, day int, status testspec.VerdictStatus, revision uint64) CaseMatrixArchive {
		stamp := at.AddDate(0, 0, day)
		results := []CaseMatrixResult{}
		if status != "" {
			results = append(results, CaseMatrixResult{CaseID: testCase, EntryID: suite, At: stamp, Status: status})
		}
		return CaseMatrixArchive{
			ReportID: run, RunID: run, Channel: channel, PlanName: suite, At: stamp, Upstream: "upstream",
			Entries: []CaseMatrixEntry{{
				EntryID: suite, TargetID: suite, TargetKind: domain.PlanTargetSuite, Name: suite,
				Cases: []domain.CaseRevisionRef{{CaseID: testCase, Revision: revision}},
				CaseDefinitions: []matrixCaseDefinition{{
					ID: testCase, Revision: revision, Key: "stream_usage", Name: "SSE usage",
				}},
				CaseInputs: map[string]map[string]json.RawMessage{testCase: {}},
			}},
			Results: results,
		}
	}
	catalog := matrixTestCatalog{
		subjects: []CaseMatrixSubject{
			{Scope: scope, Channel: left},
			{Scope: CaseMatrixScope{Model: domain.ReportSubject{ID: otherModel, Name: scope.Model.Name},
				Protocol: scope.Protocol}, Channel: right},
		},
		archives: []CaseMatrixArchive{
			archive("new-unexecuted", left, suiteB, 4, "", 2),
			archive("new-fail", right, suiteB, 3, testspec.VerdictFailed, 1),
			archive("changed-conditions", left, suiteB, 2, testspec.VerdictFailed, 2),
			archive("old-pass", left, suiteA, 1, testspec.VerdictPassed, 1),
		},
	}
	service := New(catalog)
	across, err := service.CaseMatrix(t.Context(), CaseMatrixRequest{Mode: matrixAcross, ModelID: otherModel})
	if err != nil {
		t.Fatal(err)
	}
	if len(across.Scopes) != 1 || len(across.Rows) != 1 || len(across.Columns) != 2 || across.Columns[0].Tested != 1 {
		t.Fatalf("unexpected across-channel projection: %+v", across)
	}
	if cell := across.Rows[0].Cells[0]; cell.RunID != "changed-conditions" || cell.Status != matrixFailed {
		t.Fatalf("latest actual execution = %+v", cell)
	}
	history, err := service.CaseMatrix(t.Context(), CaseMatrixRequest{Mode: matrixTimeline, ChannelID: channelA})
	if err != nil {
		t.Fatal(err)
	}
	cells := history.Rows[0].Cells
	if len(cells) != 3 || cells[1].Change != "conditions_changed" || cells[2].Status != matrixNotRun {
		t.Fatalf("historical cells: %+v", cells)
	}
	filtered, err := service.CaseMatrix(t.Context(), CaseMatrixRequest{Mode: matrixAcross, SuiteID: suiteA})
	if err != nil {
		t.Fatal(err)
	}
	if filtered.Rows[0].Cells[0].Status != matrixPassed || filtered.Rows[0].Cells[1].Status != matrixMissing {
		t.Fatalf("suite-filtered cells: %+v", filtered.Rows[0].Cells)
	}
}

type matrixTestCatalog struct {
	subjects []CaseMatrixSubject
	archives []CaseMatrixArchive
}

func (catalog matrixTestCatalog) ListReportProjections(context.Context) ([]ReportProjection, error) {
	return []ReportProjection{}, nil
}

func (catalog matrixTestCatalog) ReadCaseMatrix(_ context.Context, read func(CaseMatrixReader) error) error {
	return read(catalog)
}

func (catalog matrixTestCatalog) CaseMatrixSubjects(context.Context) ([]CaseMatrixSubject, error) {
	return catalog.subjects, nil
}

func (catalog matrixTestCatalog) VisitCaseMatrixArchives(
	_ context.Context,
	_ CaseMatrixScope,
	_ time.Time,
	visit func(CaseMatrixArchive) error,
) error {
	for _, archive := range catalog.archives {
		if err := visit(archive); err != nil {
			return err
		}
	}
	return nil
}
