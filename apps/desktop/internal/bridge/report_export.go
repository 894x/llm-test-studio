package bridge

import (
	"context"
	"errors"
	"fmt"

	native "github.com/894x/llm-test-studio/apps/desktop/internal/native"
	"github.com/894x/llm-test-studio/internal/application/reporting"
)

type reportExportSaver func(context.Context, native.ExportFile) (bool, error)

type reportPNGClipboardWriter func(context.Context, []byte) error

func (app *DesktopApp) GetCaseMatrixExport(
	request reporting.CaseMatrixRequest,
	watermark string,
) (reporting.CaseMatrixExportSnapshot, error) {
	lease, err := app.acquire(desktopRequirements{reports: true})
	if err != nil {
		return reporting.CaseMatrixExportSnapshot{}, app.safeBindingError(err)
	}
	defer lease.release()
	exporter, ok := lease.reports.(CaseMatrixExporter)
	if !ok || isNilInterface(exporter) {
		return reporting.CaseMatrixExportSnapshot{}, app.safeBindingError(ErrReportingUnavailable)
	}
	report, err := exporter.CaseMatrixForExport(lease.ctx, request, watermark)
	if err != nil {
		return reporting.CaseMatrixExportSnapshot{}, app.safeBindingError(caseMatrixReportError(err))
	}
	return report, nil
}

func (app *DesktopApp) SaveReportExport(filename, mediaType, dataBase64, locale string) (bool, error) {
	exported, err := native.ParseReportExport(filename, mediaType, dataBase64, locale)
	if err != nil {
		return false, app.safeBindingError(fmt.Errorf("validate report export: %w", err))
	}
	lease, err := app.acquire(desktopRequirements{})
	if err != nil {
		return false, app.safeBindingError(err)
	}
	defer lease.release()
	return app.saveReportExportFile(lease.ctx, exported)
}

func (app *DesktopApp) SaveCaseMatrixJSON(
	request reporting.CaseMatrixRequest,
	watermark string,
	locale string,
) (bool, error) {
	if locale != "zh-CN" && locale != "en-US" {
		return false, app.safeBindingError(ErrInvalidIdentifier)
	}
	lease, err := app.acquire(desktopRequirements{reports: true})
	if err != nil {
		return false, app.safeBindingError(err)
	}
	defer lease.release()
	exporter, ok := lease.reports.(CaseMatrixExporter)
	if !ok || isNilInterface(exporter) {
		return false, app.safeBindingError(ErrReportingUnavailable)
	}
	document, err := exporter.ExportCaseMatrixJSON(lease.ctx, request, watermark)
	if err != nil {
		return false, app.safeBindingError(caseMatrixReportError(err))
	}
	exported, err := native.NewReportExport(
		document.Filename,
		document.MediaType,
		document.Data,
		locale,
	)
	if err != nil {
		return false, app.safeBindingError(fmt.Errorf("prepare case matrix export: %w", err))
	}
	return app.saveReportExportFile(lease.ctx, exported)
}

func caseMatrixReportError(err error) error {
	switch {
	case errors.Is(err, reporting.ErrInvalidCaseMatrix),
		errors.Is(err, reporting.ErrInvalidWatermark):
		return ErrInvalidIdentifier
	default:
		return fmt.Errorf("export desktop case matrix: %w", err)
	}
}

func (app *DesktopApp) saveReportExportFile(ctx context.Context, exported native.ExportFile) (bool, error) {
	app.mu.Lock()
	save := app.saveReportExport
	app.mu.Unlock()
	if save == nil {
		return false, app.safeBindingError(errors.New("report export saver is unavailable"))
	}
	saved, err := save(ctx, exported)
	if err != nil {
		return false, app.safeBindingError(fmt.Errorf("save desktop report export: %w", err))
	}
	return saved, nil
}

func (app *DesktopApp) CopyReportPNG(dataBase64 string) error {
	exported, err := native.ParseReportExport("llm-test-studio-report.png", "image/png", dataBase64, "zh-CN")
	if err != nil {
		return app.safeBindingError(errors.New("invalid PNG report export"))
	}
	lease, err := app.acquire(desktopRequirements{})
	if err != nil {
		return app.safeBindingError(err)
	}
	defer lease.release()

	app.mu.Lock()
	copyPNG := app.copyReportPNG
	app.mu.Unlock()
	if copyPNG == nil {
		return app.safeBindingError(errors.New("PNG clipboard writer is unavailable"))
	}
	if err := copyPNG(lease.ctx, exported.Data); err != nil {
		return app.safeBindingError(fmt.Errorf("copy desktop report PNG: %w", err))
	}
	return nil
}
