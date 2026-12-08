package bootstrap

import (
	"context"
	"sync"

	bridge "github.com/894x/llm-test-studio/apps/desktop/internal/bridge"
	"github.com/894x/llm-test-studio/internal/application/catalog"
	"github.com/894x/llm-test-studio/internal/application/channelconfig"
	"github.com/894x/llm-test-studio/internal/application/fingerprint"
	"github.com/894x/llm-test-studio/internal/application/quicktest"
	"github.com/894x/llm-test-studio/internal/application/reporting"
	"github.com/894x/llm-test-studio/internal/application/workspace"
	"github.com/894x/llm-test-studio/internal/credentials"
	"github.com/894x/llm-test-studio/internal/domain"
)

// productionServiceGate serializes desktop workflows whose projections span
// the operational SQLite repository and file-backed authored catalog.
type productionServiceGate struct {
	mu sync.Mutex
}

func (gate *productionServiceGate) enter() func() {
	gate.mu.Lock()
	return gate.mu.Unlock
}

type serializedWorkspaceQuery struct {
	gate  *productionServiceGate
	query bridge.WorkspaceQuery
}

func (query serializedWorkspaceQuery) Snapshot(ctx context.Context) (workspace.Snapshot, error) {
	release := query.gate.enter()
	defer release()
	return query.query.Snapshot(ctx)
}

type serializedReportingQuery struct {
	gate         *productionServiceGate
	query        bridge.ReportingQuery
	fingerprints *fingerprint.Service
}

func (query serializedReportingQuery) ModelFingerprint() (fingerprint.Library, error) {
	if query.fingerprints == nil {
		return fingerprint.Library{}, bridge.ErrReportingUnavailable
	}
	return query.fingerprints.Snapshot()
}

func (query serializedReportingQuery) InspectFingerprintReport(
	ctx context.Context,
	reportID string,
	record bool,
) (fingerprint.Inspection, error) {
	if query.fingerprints == nil {
		return fingerprint.Inspection{}, bridge.ErrReportingUnavailable
	}
	detail, err := query.Detail(ctx, reportID)
	if err != nil {
		return fingerprint.Inspection{}, err
	}
	return query.fingerprints.Inspect(ctx, detail, record)
}

func (query serializedReportingQuery) Snapshot(ctx context.Context) (reporting.Snapshot, error) {
	// Report summaries depend only on operational data. Their repository owns
	// the read transaction; catalog file workflows must not delay this read.
	return query.query.Snapshot(ctx)
}

func (query serializedReportingQuery) CaseMatrix(
	ctx context.Context,
	request reporting.CaseMatrixRequest,
) (reporting.CaseMatrix, error) {
	matrix, ok := query.query.(interface {
		CaseMatrix(context.Context, reporting.CaseMatrixRequest) (reporting.CaseMatrix, error)
	})
	if !ok || isNilInterface(matrix) {
		return reporting.CaseMatrix{}, bridge.ErrReportingUnavailable
	}
	return matrix.CaseMatrix(ctx, request)
}

func (query serializedReportingQuery) ExportCaseMatrixJSON(
	ctx context.Context,
	request reporting.CaseMatrixRequest,
	watermark string,
) (reporting.CaseMatrixDocument, error) {
	exporter, ok := query.query.(bridge.CaseMatrixExporter)
	if !ok || isNilInterface(exporter) {
		return reporting.CaseMatrixDocument{}, bridge.ErrReportingUnavailable
	}
	return exporter.ExportCaseMatrixJSON(ctx, request, watermark)
}

func (query serializedReportingQuery) CaseMatrixForExport(
	ctx context.Context,
	request reporting.CaseMatrixRequest,
	watermark string,
) (reporting.CaseMatrixExportSnapshot, error) {
	exporter, ok := query.query.(bridge.CaseMatrixExporter)
	if !ok || isNilInterface(exporter) {
		return reporting.CaseMatrixExportSnapshot{}, bridge.ErrReportingUnavailable
	}
	return exporter.CaseMatrixForExport(ctx, request, watermark)
}

func (query serializedReportingQuery) Detail(ctx context.Context, reportID string) (reporting.Detail, error) {
	// Sealed report documents and their frozen definitions are read from one
	// SQLite snapshot; they do not participate in authored catalog workflows.
	documents, ok := query.query.(interface {
		Detail(context.Context, string) (reporting.Detail, error)
	})
	if !ok || isNilInterface(documents) {
		return reporting.Detail{}, bridge.ErrReportingUnavailable
	}
	return documents.Detail(ctx, reportID)
}

func (query serializedReportingQuery) Export(ctx context.Context, reportID string, format reporting.ExportFormat, watermark string) (reporting.ExportedDocument, error) {
	documents, ok := query.query.(interface {
		Export(context.Context, string, reporting.ExportFormat, string) (reporting.ExportedDocument, error)
	})
	if !ok || isNilInterface(documents) {
		return reporting.ExportedDocument{}, bridge.ErrReportingUnavailable
	}
	return documents.Export(ctx, reportID, format, watermark)
}

func (query serializedReportingQuery) ExportLocalized(ctx context.Context, reportID string, format reporting.ExportFormat, watermark, locale string) (reporting.ExportedDocument, error) {
	documents, ok := query.query.(interface {
		ExportLocalized(context.Context, string, reporting.ExportFormat, string, string) (reporting.ExportedDocument, error)
	})
	if !ok || isNilInterface(documents) {
		return reporting.ExportedDocument{}, bridge.ErrReportingUnavailable
	}
	return documents.ExportLocalized(ctx, reportID, format, watermark, locale)
}

type serializedQuickPerformanceArchive struct {
	gate    *productionServiceGate
	archive quicktest.PerformanceArchive
}

func (archive serializedQuickPerformanceArchive) SaveQuickPerformanceReport(ctx context.Context, report quicktest.PerformanceReport) error {
	release := archive.gate.enter()
	defer release()
	return archive.archive.SaveQuickPerformanceReport(ctx, report)
}

type serializedCatalogService struct {
	gate     *productionServiceGate
	query    bridge.CatalogQuery
	commands bridge.CatalogCommands
	targets  interface {
		SaveTarget(context.Context, catalog.SaveQuickTestTargetCommand) (channelconfig.MutationResult, error)
	}
	targetCredential func(context.Context, string, string, domain.Protocol) (*credentials.Lease, error)
	channels         interface {
		Create(context.Context, channelconfig.CreateCommand) (channelconfig.MutationResult, error)
		Update(context.Context, channelconfig.UpdateCommand) (channelconfig.MutationResult, error)
		Delete(context.Context, string, uint64) error
	}
}

func (service serializedCatalogService) SaveQuickTestTarget(ctx context.Context, command catalog.SaveQuickTestTargetCommand) (catalog.MutationResult, error) {
	release := service.gate.enter()
	defer release()
	if service.targets == nil {
		return catalog.MutationResult{}, bridge.ErrCatalogUnavailable
	}
	if command.CredentialRunID != "" {
		if command.APIKey != "" || service.targetCredential == nil {
			return catalog.MutationResult{}, catalog.ErrInvalid
		}
		lease, err := service.targetCredential(ctx, command.CredentialRunID, command.BaseURL, command.Protocol)
		if err != nil {
			return catalog.MutationResult{}, err
		}
		defer lease.Close()
		secret, err := lease.Bytes()
		if err != nil {
			return catalog.MutationResult{}, err
		}
		defer clear(secret)
		command.APIKey = string(secret)
	}
	result, err := service.targets.SaveTarget(ctx, command)
	return catalog.MutationResult{ID: result.ChannelID, Revision: result.ChannelRevision}, err
}

func (service serializedCatalogService) Snapshot(ctx context.Context, scope catalog.Scope) (catalog.Snapshot, error) {
	release := service.gate.enter()
	defer release()
	return service.query.Snapshot(ctx, scope)
}

func (service serializedCatalogService) CreateModel(ctx context.Context, command catalog.CreateModelCommand) (catalog.MutationResult, error) {
	release := service.gate.enter()
	defer release()
	return service.commands.CreateModel(ctx, command)
}

func (service serializedCatalogService) UpdateModel(ctx context.Context, command catalog.UpdateModelCommand) (catalog.MutationResult, error) {
	release := service.gate.enter()
	defer release()
	return service.commands.UpdateModel(ctx, command)
}

func (service serializedCatalogService) DeleteModel(ctx context.Context, command catalog.DeleteCommand) error {
	release := service.gate.enter()
	defer release()
	return service.commands.DeleteModel(ctx, command)
}

func (service serializedCatalogService) CreateChannel(ctx context.Context, command catalog.CreateChannelCommand) (catalog.MutationResult, error) {
	release := service.gate.enter()
	defer release()
	if service.channels != nil {
		result, err := service.channels.Create(ctx, channelconfig.CreateCommand{
			Name: command.Name, BaseURL: command.BaseURL, APIKey: command.APIKey,
			Enabled: command.Enabled,
		})
		return catalog.MutationResult{ID: result.ChannelID, Revision: result.ChannelRevision}, err
	}
	return service.commands.CreateChannel(ctx, command)
}

func (service serializedCatalogService) UpdateChannel(ctx context.Context, command catalog.UpdateChannelCommand) (catalog.MutationResult, error) {
	release := service.gate.enter()
	defer release()
	if service.channels != nil {
		result, err := service.channels.Update(ctx, channelconfig.UpdateCommand{
			ID: command.ID, ExpectedRevision: command.ExpectedRevision,
			Name: command.Name, BaseURL: command.BaseURL, APIKey: command.APIKey,
			Enabled: command.Enabled,
		})
		return catalog.MutationResult{ID: result.ChannelID, Revision: result.ChannelRevision}, err
	}
	return service.commands.UpdateChannel(ctx, command)
}

func (service serializedCatalogService) DeleteChannel(ctx context.Context, command catalog.DeleteCommand) error {
	release := service.gate.enter()
	defer release()
	if service.channels != nil {
		return service.channels.Delete(ctx, command.ID, command.ExpectedRevision)
	}
	return service.commands.DeleteChannel(ctx, command)
}

func (service serializedCatalogService) CreateChannelModel(ctx context.Context, command catalog.CreateChannelModelCommand) (catalog.MutationResult, error) {
	release := service.gate.enter()
	defer release()
	return service.commands.CreateChannelModel(ctx, command)
}

func (service serializedCatalogService) UpdateChannelModel(ctx context.Context, command catalog.UpdateChannelModelCommand) (catalog.MutationResult, error) {
	release := service.gate.enter()
	defer release()
	return service.commands.UpdateChannelModel(ctx, command)
}

func (service serializedCatalogService) DeleteChannelModel(ctx context.Context, command catalog.DeleteCommand) error {
	release := service.gate.enter()
	defer release()
	return service.commands.DeleteChannelModel(ctx, command)
}

func (service serializedCatalogService) CreateTestCase(ctx context.Context, command catalog.CreateTestCaseCommand) (catalog.MutationResult, error) {
	release := service.gate.enter()
	defer release()
	result, err := service.commands.CreateTestCase(ctx, command)
	if err != nil {
		return result, err
	}
	return service.canonicalCaseMutationResult(ctx, command.Key, result)
}

func (service serializedCatalogService) UpdateTestCase(ctx context.Context, command catalog.UpdateTestCaseCommand) (catalog.MutationResult, error) {
	release := service.gate.enter()
	defer release()
	result, err := service.commands.UpdateTestCase(ctx, command)
	if err != nil {
		return result, err
	}
	return service.canonicalCaseMutationResult(ctx, command.Key, result)
}

func (service serializedCatalogService) DeleteTestCase(ctx context.Context, command catalog.DeleteCommand) error {
	release := service.gate.enter()
	defer release()
	return service.commands.DeleteTestCase(ctx, command)
}

func (service serializedCatalogService) CreateSuite(ctx context.Context, command catalog.CreateSuiteCommand) (catalog.MutationResult, error) {
	release := service.gate.enter()
	defer release()
	result, err := service.commands.CreateSuite(ctx, command)
	if err != nil {
		return result, err
	}
	return service.canonicalSuiteMutationResult(ctx, command.Protocol, command.Key, result)
}

func (service serializedCatalogService) UpdateSuite(ctx context.Context, command catalog.UpdateSuiteCommand) (catalog.MutationResult, error) {
	release := service.gate.enter()
	defer release()
	result, err := service.commands.UpdateSuite(ctx, command)
	if err != nil {
		return result, err
	}
	return service.canonicalSuiteMutationResult(ctx, command.Protocol, command.Key, result)
}

func (service serializedCatalogService) canonicalCaseMutationResult(
	ctx context.Context,
	key string,
	fallback catalog.MutationResult,
) (catalog.MutationResult, error) {
	snapshot, err := service.query.Snapshot(ctx, catalog.ScopeDefinitions)
	if err != nil {
		return fallback, nil
	}
	for _, testCase := range snapshot.TestCases {
		if testCase.Key == key {
			return catalog.MutationResult{ID: testCase.ID, Revision: testCase.Revision}, nil
		}
	}
	return fallback, nil
}

func (service serializedCatalogService) canonicalSuiteMutationResult(
	ctx context.Context,
	protocol domain.Protocol,
	key string,
	fallback catalog.MutationResult,
) (catalog.MutationResult, error) {
	snapshot, err := service.query.Snapshot(ctx, catalog.ScopeDefinitions)
	if err != nil {
		return fallback, nil
	}
	for _, suite := range snapshot.Suites {
		if suite.Protocol == protocol && suite.Key == key {
			return catalog.MutationResult{ID: suite.ID, Revision: suite.Revision}, nil
		}
	}
	return fallback, nil
}

func (service serializedCatalogService) DeleteSuite(ctx context.Context, command catalog.DeleteCommand) error {
	release := service.gate.enter()
	defer release()
	return service.commands.DeleteSuite(ctx, command)
}

func (service serializedCatalogService) CreatePlan(ctx context.Context, command catalog.CreatePlanCommand) (catalog.MutationResult, error) {
	release := service.gate.enter()
	defer release()
	return service.commands.CreatePlan(ctx, command)
}

func (service serializedCatalogService) UpdatePlan(ctx context.Context, command catalog.UpdatePlanCommand) (catalog.MutationResult, error) {
	release := service.gate.enter()
	defer release()
	return service.commands.UpdatePlan(ctx, command)
}

func (service serializedCatalogService) DeletePlan(ctx context.Context, command catalog.DeleteCommand) error {
	release := service.gate.enter()
	defer release()
	return service.commands.DeletePlan(ctx, command)
}
