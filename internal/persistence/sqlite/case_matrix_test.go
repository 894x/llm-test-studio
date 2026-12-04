package sqlite_test

import (
	"encoding/json"
	"testing"
	"time"

	"github.com/894x/llm-test-studio/internal/application/historyrecycle"
	"github.com/894x/llm-test-studio/internal/application/reporting"
)

func TestCaseMatrixReadsSealedArchivesBeyondReportCatalog(t *testing.T) {
	const count = reporting.MaxSnapshotReports + 3
	path, repository, fixture := openHardeningRepository(t)
	t.Cleanup(func() { _ = repository.Close() })
	storeFixtureReport(t, repository, fixture)
	closeForTamper(t, repository)
	cloneFixtureReports(t, path, fixture, count)
	repository = reopenHardeningRepository(t, path)
	defer repository.Close()
	view, err := repository.OpenDesktopReadOnlyView(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	defer view.Close()
	service := reporting.New(view)
	matrix, err := service.CaseMatrix(t.Context(), reporting.CaseMatrixRequest{Mode: "channels"})
	if err != nil {
		t.Fatal(err)
	}
	if len(matrix.Rows) != 1 || len(matrix.Columns) != 1 || matrix.Columns[0].Tested != 1 {
		t.Fatalf("unexpected matrix: %+v", matrix)
	}
	cell := matrix.Rows[0].Cells[0]
	if matrix.Rows[0].ID != fixture.testCase.ID || cell.Status != "passed" || cell.ReportID == "" {
		t.Fatalf("unexpected cell: %+v", cell)
	}
	history, err := service.CaseMatrix(t.Context(), reporting.CaseMatrixRequest{
		Mode: "history", CaseID: fixture.testCase.ID, ChannelID: fixture.channel.ID, Page: 4,
	})
	if err != nil {
		t.Fatal(err)
	}
	if history.TotalRows != count || len(history.History) != 3 || history.MoreRows {
		t.Fatalf("older results missing from Case history: %+v", history)
	}

	target := historyrecycle.Target{Kind: "report", ID: cell.ReportID}
	_, err = repository.RecycleHistory(t.Context(), target, time.Now().UTC())
	if err != nil {
		t.Fatal(err)
	}
	after, err := service.CaseMatrix(t.Context(), reporting.CaseMatrixRequest{Mode: "channels"})
	if err != nil {
		t.Fatal(err)
	}
	if len(after.Rows) != 1 || after.Rows[0].Cells[0].ReportID == cell.ReportID {
		t.Fatalf("recycled report is still shown: %+v", after)
	}
	exported, err := service.ExportCaseMatrixJSON(
		t.Context(),
		reporting.CaseMatrixRequest{Mode: "history", ChannelID: fixture.channel.ID, RunPage: 4},
		"",
	)
	if err != nil {
		t.Fatal(err)
	}
	var report struct {
		Columns []reporting.CaseMatrixColumn `json:"columns"`
		Rows    []reporting.CaseMatrixRow    `json:"rows"`
	}
	if err := json.Unmarshal(exported.Data, &report); err != nil {
		t.Fatal(err)
	}
	if len(report.Columns) != count-1 || len(report.Rows) != 1 || len(report.Rows[0].Cells) != count-1 {
		t.Fatalf("export included %d history columns, want %d", len(report.Columns), count-1)
	}
	for _, result := range report.Rows[0].Cells {
		if result.ReportID == cell.ReportID {
			t.Fatal("export included the recycled report")
		}
	}
	if _, err := repository.RestoreHistory(t.Context(), target); err != nil {
		t.Fatal(err)
	}
	restored, err := service.CaseMatrix(t.Context(), reporting.CaseMatrixRequest{Mode: "channels"})
	if err != nil {
		t.Fatal(err)
	}
	if len(restored.Rows) != 1 || restored.Rows[0].Cells[0].ReportID != cell.ReportID {
		t.Fatalf("restored report is missing: %+v", restored)
	}
}

func TestCaseMatrixRefreshesHistoryAfterArchivingAnotherRun(t *testing.T) {
	path, repository, fixture := openHardeningRepository(t)
	defer repository.Close()
	storeFixtureReport(t, repository, fixture)
	view, err := repository.OpenDesktopReadOnlyView(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	defer view.Close()
	service := reporting.New(view)
	request := reporting.CaseMatrixRequest{Mode: "history", CaseID: fixture.testCase.ID, ChannelID: fixture.channel.ID}
	before, err := service.CaseMatrix(t.Context(), request)
	if err != nil || len(before.History) != 1 {
		t.Fatalf("initial case history: count=%d error=%v", len(before.History), err)
	}

	cloneFixtureReports(t, path, fixture, 2)
	after, err := service.CaseMatrix(t.Context(), request)
	if err != nil || len(after.History) != 2 {
		t.Fatalf("updated case history: count=%d error=%v", len(after.History), err)
	}
}
