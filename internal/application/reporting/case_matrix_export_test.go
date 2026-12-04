package reporting

import (
	"encoding/json"
	"errors"
	"fmt"
	"testing"
	"time"

	"github.com/894x/llm-test-studio/internal/domain"
	"github.com/894x/llm-test-studio/internal/testspec"
	"github.com/google/uuid"
)

func TestCaseMatrixExportIncludesAllMatchingRowsAndColumns(t *testing.T) {
	const (
		rowCount = caseMatrixPageSize + 2
		runCount = caseMatrixRunPageSize + 2
	)
	at := time.Now().UTC()
	scope := CaseMatrixScope{
		Model:    domain.ReportSubject{ID: uuid.NewString(), Name: "<Matrix> model"},
		Protocol: domain.ProtocolOpenAIChat,
	}
	channelA := domain.ReportSubject{ID: uuid.NewString(), Name: "Channel A"}
	channelB := domain.ReportSubject{ID: uuid.NewString(), Name: "Channel B"}
	suite := domain.ReportSubject{ID: uuid.NewString(), Name: "Selected suite"}
	entry := CaseMatrixEntry{
		EntryID: uuid.NewString(), TargetKind: domain.PlanTargetSuite, TargetID: suite.ID, Suite: &suite,
		Cases:           make([]domain.CaseRevisionRef, 0, rowCount+2),
		CaseDefinitions: make([]matrixCaseDefinition, 0, rowCount+2),
	}
	for index := range rowCount + 2 {
		id := uuid.NewString()
		name := fmt.Sprintf("Matching Case %02d", index)
		if index == rowCount+1 {
			name = "Unrelated Case"
		}
		entry.Cases = append(entry.Cases, domain.CaseRevisionRef{CaseID: id, Revision: 1})
		entry.CaseDefinitions = append(entry.CaseDefinitions, matrixCaseDefinition{
			ID: id, Revision: 1, Key: fmt.Sprintf("case-%02d", index), Name: name,
		})
	}
	runIDs := make([]string, runCount)
	archives := make([]CaseMatrixArchive, 0, runCount+2)
	makeArchive := func(runID string, channel domain.ReportSubject, daysAgo int, failed bool) CaseMatrixArchive {
		stamp := at.AddDate(0, 0, -daysAgo)
		results := make([]CaseMatrixResult, 0, len(entry.Cases))
		for index, ref := range entry.Cases {
			status := testspec.VerdictPassed
			if failed && index != rowCount {
				status = testspec.VerdictFailed
			}
			results = append(results, CaseMatrixResult{
				CaseID: ref.CaseID, EntryID: entry.EntryID, At: stamp, Status: status,
			})
		}
		return CaseMatrixArchive{
			ReportID: uuid.NewString(), RunID: runID, Channel: channel, PlanName: "Test plan",
			At: stamp, Entries: []CaseMatrixEntry{entry}, Results: results,
		}
	}
	for daysAgo := range runCount {
		id := uuid.NewString()
		runIDs[runCount-1-daysAgo] = id
		archives = append(archives, makeArchive(
			id,
			channelA,
			daysAgo,
			daysAgo == 0,
		))
	}
	otherSuite := makeArchive(
		uuid.NewString(),
		channelA,
		runCount,
		false,
	)
	otherSuite.Entries[0].TargetID = uuid.NewString()
	otherSuite.Entries[0].Suite = nil
	archives = append(archives, otherSuite, makeArchive(
		uuid.NewString(),
		channelB,
		runCount+1,
		false,
	))
	service := New(matrixTestCatalog{
		subjects: []CaseMatrixSubject{{Scope: scope, Channel: channelA}, {Scope: scope, Channel: channelB}},
		archives: archives,
	})
	request := CaseMatrixRequest{
		Mode: matrixAcross, ModelID: scope.Model.ID, Protocol: scope.Protocol, SuiteID: suite.ID,
		PeriodDays: 30, Search: "Matching", Differences: true, Page: 1, RunPage: 1,
	}
	page, err := service.CaseMatrix(t.Context(), request)
	if err != nil || len(page.Rows) != 2 {
		t.Fatalf("expected a two-row last page, got %d rows: %v", len(page.Rows), err)
	}
	readExport := func(request CaseMatrixRequest) CaseMatrixExportSnapshot {
		t.Helper()
		exported, err := service.ExportCaseMatrixJSON(t.Context(), request, " Matrix QA ")
		if err != nil {
			t.Fatal(err)
		}
		var report CaseMatrixExportSnapshot
		if err := json.Unmarshal(exported.Data, &report); err != nil {
			t.Fatal(err)
		}
		if report.SchemaVersion != 1 || len(report.Rows) != rowCount {
			t.Fatalf("export schema %d has %d rows, want %d", report.SchemaVersion, len(report.Rows), rowCount)
		}
		if report.Watermark != "Matrix QA" {
			t.Fatalf("export watermark = %q", report.Watermark)
		}
		if report.Filters.Search != request.Search || !report.Filters.Differences || report.Filters.PeriodDays != 30 {
			t.Fatalf("export filters = %+v", report.Filters)
		}
		if report.Filters.Suite == nil || *report.Filters.Suite != suite || report.Filters.Protocol != scope.Protocol {
			t.Fatalf("export scope = %+v", report.Filters)
		}
		return report
	}
	across := readExport(request)
	if len(across.Columns) != 2 || across.Rows[0].Cells[0].Status != matrixFailed {
		t.Fatalf("unexpected across-channel columns: %+v", across.Columns)
	}

	request.Mode = matrixTimeline
	request.ChannelID = channelA.ID
	request.BaselineID = runIDs[1]
	history := readExport(request)
	if len(history.Columns) != runCount || history.Columns[0].ID != runIDs[0] {
		t.Fatalf("unexpected history columns: %+v", history.Columns)
	}
	if history.Filters.Channel == nil || *history.Filters.Channel != channelA ||
		history.Filters.BaselineID != request.BaselineID {
		t.Fatalf("history export channel or baseline mismatch: %+v", history.Filters)
	}
	newest := history.Rows[0].Cells[runCount-1]
	if newest.Change != "regressed" || newest.RunID != runIDs[runCount-1] || newest.ReportID == "" {
		t.Fatalf("history export changed or lost the archived result: %+v", newest)
	}

	visual, err := service.CaseMatrixForExport(t.Context(), request, "<Matrix QA>")
	if err != nil {
		t.Fatal(err)
	}
	if len(visual.Rows) != rowCount || len(visual.Columns) != runCount || visual.Watermark != "<Matrix QA>" {
		t.Fatal("visual export snapshot lost rows, columns or watermark")
	}
	request.BaselineID = uuid.NewString()
	_, err = service.CaseMatrixForExport(t.Context(), request, "")
	if !errors.Is(err, ErrInvalidCaseMatrix) {
		t.Fatalf("export with unavailable baseline: %v", err)
	}
}
