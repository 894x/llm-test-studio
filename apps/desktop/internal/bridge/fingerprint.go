package bridge

import (
	"context"
	"fmt"

	"github.com/894x/llm-test-studio/internal/application/fingerprint"
	"github.com/894x/llm-test-studio/internal/domain"
)

type fingerprintQuery interface {
	ModelFingerprint() (fingerprint.Library, error)
	InspectFingerprintReport(context.Context, string, bool) (fingerprint.Inspection, error)
}

func (app *DesktopApp) GetModelFingerprint() (fingerprint.Library, error) {
	lease, err := app.acquire(desktopRequirements{reports: true})
	if err != nil {
		return fingerprint.Library{}, app.safeBindingError(err)
	}
	defer lease.release()
	query, ok := lease.reports.(fingerprintQuery)
	if !ok || isNilInterface(query) {
		return fingerprint.Library{}, app.safeBindingError(ErrReportingUnavailable)
	}
	result, err := query.ModelFingerprint()
	if err != nil {
		return fingerprint.Library{}, app.safeBindingError(fmt.Errorf("read model fingerprint: %w", err))
	}
	return result, nil
}

func (app *DesktopApp) InspectFingerprintReport(reportID string, record bool) (fingerprint.Inspection, error) {
	if !domain.IsUUID(reportID) {
		return fingerprint.Inspection{}, app.safeBindingError(ErrInvalidIdentifier)
	}
	lease, err := app.acquire(desktopRequirements{reports: true})
	if err != nil {
		return fingerprint.Inspection{}, app.safeBindingError(err)
	}
	defer lease.release()
	query, ok := lease.reports.(fingerprintQuery)
	if !ok || isNilInterface(query) {
		return fingerprint.Inspection{}, app.safeBindingError(ErrReportingUnavailable)
	}
	result, err := query.InspectFingerprintReport(lease.ctx, reportID, record)
	if err != nil {
		return fingerprint.Inspection{}, app.safeBindingError(fmt.Errorf("inspect fingerprint report: %w", err))
	}
	return result, nil
}
