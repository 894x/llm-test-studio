package bridge

import (
	"context"
	"errors"
	"fmt"

	"github.com/894x/llm-test-studio/internal/application/reporting"
	"github.com/894x/llm-test-studio/internal/domain"
)

func (app *DesktopApp) GetCaseMatrix(request reporting.CaseMatrixRequest) (reporting.CaseMatrix, error) {
	lease, err := app.acquire(desktopRequirements{reports: true})
	if err != nil {
		return reporting.CaseMatrix{}, app.safeBindingError(err)
	}
	defer lease.release()
	query, ok := lease.reports.(interface {
		CaseMatrix(context.Context, reporting.CaseMatrixRequest) (reporting.CaseMatrix, error)
	})
	if !ok || isNilInterface(query) {
		return reporting.CaseMatrix{}, app.safeBindingError(ErrReportingUnavailable)
	}
	matrix, err := query.CaseMatrix(lease.ctx, request)
	if errors.Is(err, reporting.ErrInvalidCaseMatrix) {
		err = ErrInvalidIdentifier
	}
	if err != nil {
		return reporting.CaseMatrix{}, app.safeBindingError(fmt.Errorf("query case matrix: %w", err))
	}
	return matrix, nil
}

func (app *DesktopApp) CompareReports(reportIDs []string, baselineID string) (reporting.Comparison, error) {
	if len(reportIDs) < 2 || len(reportIDs) > reporting.MaxComparisonReports || !domain.IsUUID(baselineID) {
		return reporting.Comparison{}, app.safeBindingError(ErrInvalidIdentifier)
	}
	seen := make(map[string]bool, len(reportIDs))
	for _, id := range reportIDs {
		if !domain.IsUUID(id) || seen[id] {
			return reporting.Comparison{}, app.safeBindingError(ErrInvalidIdentifier)
		}
		seen[id] = true
	}
	if !seen[baselineID] {
		return reporting.Comparison{}, app.safeBindingError(ErrInvalidIdentifier)
	}
	lease, err := app.acquire(desktopRequirements{reports: true})
	if err != nil {
		return reporting.Comparison{}, app.safeBindingError(err)
	}
	defer lease.release()
	documents, ok := lease.reports.(ReportDocumentQuery)
	if !ok || isNilInterface(documents) {
		return reporting.Comparison{}, app.safeBindingError(ErrReportingUnavailable)
	}
	details := make([]reporting.Detail, 0, len(reportIDs))
	for _, id := range reportIDs {
		if err := lease.ctx.Err(); err != nil {
			return reporting.Comparison{}, app.safeBindingError(err)
		}
		detail, err := documents.Detail(lease.ctx, id)
		if err != nil {
			return reporting.Comparison{}, app.safeBindingError(fmt.Errorf("read comparison report: %w", err))
		}
		actualID := detail.Report.ID
		if detail.Source == reporting.SourceQuickPerformance && detail.Performance != nil {
			actualID = detail.Performance.ReportID
		}
		if actualID != id {
			return reporting.Comparison{}, app.safeBindingError(reporting.ErrInconsistent)
		}
		details = append(details, detail)
	}
	skipped, err := skippedProtocolForReports(lease, details)
	if err != nil {
		return reporting.Comparison{}, app.safeBindingError(fmt.Errorf("read protocol comparison: %w", err))
	}
	var comparison reporting.Comparison
	if skipped != "" {
		comparison, err = reporting.ComparePartialProtocol(details, baselineID, skipped)
	} else {
		comparison, err = reporting.Compare(details, baselineID)
	}
	if err != nil {
		return reporting.Comparison{}, app.safeBindingError(fmt.Errorf("compare reports: %w", err))
	}
	return comparison, nil
}

func skippedProtocolForReports(lease desktopLease, details []reporting.Detail) (domain.Protocol, error) {
	if len(details) != 2 || isNilInterface(lease.runHistory) || isNilInterface(lease.comparisonHistory) {
		return "", nil
	}
	protocolsByRun := map[string]domain.Protocol{}
	runIDs := make([]string, 0, len(details))
	for _, detail := range details {
		if detail.Source != reporting.SourceRun || !domain.IsComparisonProtocol(detail.Report.Protocol) {
			return "", nil
		}
		protocolsByRun[detail.Report.RunID] = detail.Report.Protocol
		runIDs = append(runIDs, detail.Report.RunID)
	}
	if protocolsByRun[runIDs[0]] == protocolsByRun[runIDs[1]] {
		return "", nil
	}
	history, err := lease.runHistory.Refresh(lease.ctx, runIDs)
	if err != nil {
		return "", err
	}
	if len(history.Runs) != len(runIDs) {
		return "", nil
	}
	batchID := history.Runs[0].ProtocolComparisonID
	if batchID == "" || history.Runs[1].ProtocolComparisonID != batchID {
		return "", nil
	}
	page, err := lease.comparisonHistory.ComparisonHistory(lease.ctx, "", []string{batchID})
	if err != nil {
		return "", err
	}
	if len(page.Comparisons) != 1 || len(page.Comparisons[0].Channels) != len(runIDs) {
		return "", nil
	}
	used := map[domain.Protocol]bool{}
	for _, channel := range page.Comparisons[0].Channels {
		if protocol, exists := protocolsByRun[channel.RunID]; !exists || protocol != channel.Protocol || used[protocol] {
			return "", reporting.ErrInconsistent
		}
		used[channel.Protocol] = true
	}
	for _, protocol := range domain.ComparisonProtocols() {
		if !used[protocol] {
			return protocol, nil
		}
	}
	return "", reporting.ErrInconsistent
}

func (app *DesktopApp) GetReportGeneration() (reporting.GenerationSnapshot, error) {
	lease, err := app.acquire(desktopRequirements{})
	if err != nil {
		return reporting.GenerationSnapshot{}, app.safeBindingError(err)
	}
	defer lease.release()
	app.mu.Lock()
	source := app.reportGeneration
	app.mu.Unlock()
	if source == nil {
		return reporting.GenerationSnapshot{SchemaVersion: 1, Runs: []reporting.GenerationProgress{}}, nil
	}
	return source.GenerationSnapshot(), nil
}

func (app *DesktopApp) GetReports() (reporting.Snapshot, error) {
	lease, err := app.acquire(desktopRequirements{reports: true})
	if err != nil {
		return reporting.Snapshot{}, app.safeBindingError(err)
	}
	defer lease.release()
	snapshot, err := lease.reports.Snapshot(lease.ctx)
	if err != nil {
		return reporting.Snapshot{}, app.safeBindingError(fmt.Errorf("query desktop reports: %w", err))
	}
	return snapshot, nil
}

type ReportDetail struct {
	reporting.Detail
	Summary *reporting.Summary `json:"summary,omitempty"`
}

func (app *DesktopApp) GetReportDetail(reportID string) (ReportDetail, error) {
	if !domain.IsUUID(reportID) {
		return ReportDetail{}, app.safeBindingError(ErrInvalidIdentifier)
	}
	lease, err := app.acquire(desktopRequirements{reports: true})
	if err != nil {
		return ReportDetail{}, app.safeBindingError(err)
	}
	defer lease.release()
	documents, ok := lease.reports.(ReportDocumentQuery)
	if !ok || isNilInterface(documents) {
		return ReportDetail{}, app.safeBindingError(ErrReportingUnavailable)
	}
	detail, err := documents.Detail(lease.ctx, reportID)
	if err != nil {
		return ReportDetail{}, app.safeBindingError(fmt.Errorf("query desktop report detail: %w", err))
	}
	return ReportDetail{Detail: detail, Summary: detail.ArchivedSummary()}, nil
}

func (app *DesktopApp) ExportReport(reportID, format, watermark, locale string) (reporting.ExportedDocument, error) {
	if !domain.IsUUID(reportID) {
		return reporting.ExportedDocument{}, app.safeBindingError(ErrInvalidIdentifier)
	}
	if locale != "zh-CN" && locale != "en-US" {
		return reporting.ExportedDocument{}, app.safeBindingError(ErrInvalidIdentifier)
	}
	exportFormat := reporting.ExportFormat(format)
	switch exportFormat {
	case reporting.ExportJSON, reporting.ExportHTML, reporting.ExportPNG, reporting.ExportPDF:
	default:
		return reporting.ExportedDocument{}, app.safeBindingError(ErrInvalidIdentifier)
	}
	lease, err := app.acquire(desktopRequirements{reports: true})
	if err != nil {
		return reporting.ExportedDocument{}, app.safeBindingError(err)
	}
	defer lease.release()
	documents, ok := lease.reports.(ReportDocumentQuery)
	if !ok || isNilInterface(documents) {
		return reporting.ExportedDocument{}, app.safeBindingError(ErrReportingUnavailable)
	}
	var exported reporting.ExportedDocument
	if localized, ok := lease.reports.(LocalizedReportExporter); ok && !isNilInterface(localized) {
		exported, err = localized.ExportLocalized(lease.ctx, reportID, exportFormat, watermark, locale)
	} else {
		exported, err = documents.Export(lease.ctx, reportID, exportFormat, watermark)
	}
	if err != nil {
		return reporting.ExportedDocument{}, app.safeBindingError(fmt.Errorf("export desktop report: %w", err))
	}
	return exported, nil
}
