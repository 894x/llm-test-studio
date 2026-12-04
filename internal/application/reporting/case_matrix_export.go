package reporting

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"time"

	"github.com/894x/llm-test-studio/internal/domain"
)

// CaseMatrixDocument contains a complete, rendered matrix for the desktop saver.
type CaseMatrixDocument struct {
	Filename  string
	MediaType string
	Data      []byte
}

type CaseMatrixExportSnapshot struct {
	SchemaVersion int                     `json:"schema_version"`
	ExportedAt    time.Time               `json:"exported_at"`
	Watermark     string                  `json:"watermark"`
	Filters       CaseMatrixExportFilters `json:"filters"`
	Columns       []CaseMatrixColumn      `json:"columns"`
	Rows          []CaseMatrixRow         `json:"rows"`
}

type CaseMatrixExportFilters struct {
	Mode        string                `json:"mode"`
	Model       *domain.ReportSubject `json:"model,omitempty"`
	Protocol    domain.Protocol       `json:"protocol"`
	Channel     *domain.ReportSubject `json:"channel,omitempty"`
	Suite       *domain.ReportSubject `json:"suite,omitempty"`
	PeriodDays  int                   `json:"period_days"`
	Search      string                `json:"search"`
	Differences bool                  `json:"differences"`
	BaselineID  string                `json:"baseline_id,omitempty"`
}

func (service Service) ExportCaseMatrixJSON(
	ctx context.Context,
	request CaseMatrixRequest,
	watermark string,
) (CaseMatrixDocument, error) {
	report, err := service.CaseMatrixForExport(ctx, request, watermark)
	if err != nil {
		return CaseMatrixDocument{}, err
	}
	data, err := json.Marshal(report)
	if err != nil {
		return CaseMatrixDocument{}, fmt.Errorf("encode case matrix report: %w", err)
	}
	return CaseMatrixDocument{
		Filename: "llm-test-studio-case-matrix-" + request.Mode + "-" +
			report.ExportedAt.Format("20060102T150405Z") + ".json",
		MediaType: "application/json",
		Data:      data,
	}, nil
}

func (service Service) CaseMatrixForExport(
	ctx context.Context,
	request CaseMatrixRequest,
	watermark string,
) (CaseMatrixExportSnapshot, error) {
	if request.CaseID != "" {
		return CaseMatrixExportSnapshot{}, ErrInvalidCaseMatrix
	}
	watermark, err := normalizeWatermark(watermark)
	if err != nil {
		return CaseMatrixExportSnapshot{}, err
	}

	matrix, err := service.readCaseMatrix(ctx, request, true)
	if err != nil {
		return CaseMatrixExportSnapshot{}, err
	}
	hasRequestedBaseline := request.Mode == matrixTimeline && request.BaselineID != ""
	if hasRequestedBaseline && request.BaselineID != matrix.BaselineID {
		return CaseMatrixExportSnapshot{}, ErrInvalidCaseMatrix
	}
	if err := ctx.Err(); err != nil {
		return CaseMatrixExportSnapshot{}, err
	}

	report := CaseMatrixExportSnapshot{
		SchemaVersion: 1,
		ExportedAt:    time.Now().UTC(),
		Watermark:     watermark,
		Filters: CaseMatrixExportFilters{
			Mode: request.Mode, Protocol: matrix.Protocol, PeriodDays: request.PeriodDays,
			Channel: caseMatrixExportSubject(matrix.Channels, matrix.ChannelID),
			Suite:   caseMatrixExportSubject(matrix.Suites, request.SuiteID),
			Search:  strings.TrimSpace(request.Search), Differences: request.Differences,
			BaselineID: matrix.BaselineID,
		},
		Columns: matrix.Columns,
		Rows:    matrix.Rows,
	}
	for _, scope := range matrix.Scopes {
		if scope.Model.ID == matrix.ModelID && scope.Protocol == matrix.Protocol {
			report.Filters.Model = &scope.Model
			break
		}
	}
	return report, nil
}

func caseMatrixExportSubject(subjects []domain.ReportSubject, id string) *domain.ReportSubject {
	if id == "" {
		return nil
	}
	for _, subject := range subjects {
		if subject.ID == id {
			return &subject
		}
	}
	return &domain.ReportSubject{ID: id}
}
