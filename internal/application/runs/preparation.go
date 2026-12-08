package runs

import (
	"context"
	"fmt"
	"strings"
	"sync"
	"time"

	fingerprintbundle "github.com/894x/llm-test-studio/data/fingerprints"
	"github.com/894x/llm-test-studio/internal/application/quicktest"
	"github.com/894x/llm-test-studio/internal/casetypes"
	"github.com/894x/llm-test-studio/internal/credentials"
	"github.com/894x/llm-test-studio/internal/domain"
)

// PreparationRepository is read-only. Preparing a submission cannot start or
// persist a run in the desktop's operational repository.
type PreparationRepository interface {
	GetPlan(context.Context, string) (domain.Plan, error)
	ResolvePlanTargetSelection(
		context.Context, domain.Plan, string, string,
	) (domain.Model, domain.Channel, domain.ChannelModel, error)
	ListTestCases(context.Context) ([]domain.TestCase, error)
	ListSuites(context.Context) ([]domain.Suite, error)
	GetTestCase(context.Context, string) (domain.TestCase, error)
	GetSuite(context.Context, string) (domain.Suite, error)
	GetRun(context.Context, string) (domain.Run, error)
}

type PreparationDependencies struct {
	Repository           PreparationRepository
	QuickTasks           QuickTaskCatalog
	CaseTypes            *casetypes.Registry
	Credentials          CredentialStore
	QuickTaskCredentials credentials.Store
	// MissingRun declares the repository adapter's private not-found sentinel
	// so a quick task whose draft references a deleted source run can start
	// from the submitted form values instead of failing.
	MissingRun  error
	Clock       Clock
	MetaFactory MetaFactory
	Environment EnvironmentProvider
}

// Preparer resolves all catalog references before input crosses a host boundary.
type Preparer struct {
	repository           PreparationRepository
	quickTasks           QuickTaskCatalog
	caseTypes            *casetypes.Registry
	credentials          CredentialStore
	quickTaskCredentials credentials.Store
	missingRun           error
	clock                Clock
	metaFactory          MetaFactory
	environment          EnvironmentProvider
	reportDiagnostic     func(Diagnostic)
	mu                   sync.Mutex
	closed               bool
}

func NewPreparer(dependencies PreparationDependencies) (*Preparer, error) {
	invalid := isNil(dependencies.Repository) || isNil(dependencies.Credentials) || isNil(dependencies.Clock)
	if invalid || dependencies.Environment == nil {
		return nil, ErrInvalid
	}
	if err := dependencies.Environment().Validate(); err != nil {
		return nil, fmt.Errorf("%w: environment: %v", ErrInvalid, err)
	}
	factory := dependencies.MetaFactory
	if factory == nil {
		factory = domain.NewEntityMeta
	}
	caseTypes := dependencies.CaseTypes
	if caseTypes == nil {
		caseTypes = casetypes.MustBuiltinRegistry()
	}
	return &Preparer{
		repository: dependencies.Repository, quickTasks: dependencies.QuickTasks,
		caseTypes: caseTypes, credentials: dependencies.Credentials,
		quickTaskCredentials: dependencies.QuickTaskCredentials,
		missingRun:           dependencies.MissingRun,
		clock:                dependencies.Clock, metaFactory: factory, environment: dependencies.Environment,
	}, nil
}

func (service *Preparer) Close() {
	if service == nil {
		return
	}
	service.mu.Lock()
	service.closed = true
	service.mu.Unlock()
}

func (service *Preparer) reportPreparationTiming(runID, operation string, duration time.Duration) {
	if service.reportDiagnostic != nil {
		service.reportDiagnostic(Diagnostic{
			RunID: runID, Operation: operation, ErrorCode: "phase_timing", Duration: duration,
		})
	}
}

// BuildTarget freezes a target without creating a queued Run. The caller owns
// the returned lease and must either transfer it to a host or close it.
func (service *Preparer) BuildTarget(
	ctx context.Context,
	command StartCommand,
) (PreparedRun, *credentials.Lease, error) {
	invalid := service == nil || ctx == nil || !domain.IsUUID(command.PlanID)
	if invalid {
		return PreparedRun{}, nil, ErrInvalid
	}
	return service.buildTarget(ctx, command, nil, nil)
}

func (service *Preparer) buildTarget(
	ctx context.Context,
	command StartCommand,
	projectedPlan *domain.Plan,
	projectedCatalog *protocolComparisonCatalog,
) (PreparedRun, *credentials.Lease, error) {
	if err := ctx.Err(); err != nil {
		return PreparedRun{}, nil, err
	}
	caseConcurrency, err := resolveCaseConcurrency(command.CaseConcurrency)
	if err != nil {
		return PreparedRun{}, nil, err
	}
	service.mu.Lock()
	if service.closed {
		service.mu.Unlock()
		return PreparedRun{}, nil, ErrClosed
	}
	service.mu.Unlock()

	timings := make([]startPhaseTiming, 0, 5)
	phaseStartedAt := time.Now()
	var plan domain.Plan
	if projectedPlan == nil {
		plan, err = service.repository.GetPlan(ctx, command.PlanID)
		if err != nil {
			return PreparedRun{}, nil, fmt.Errorf("load plan: %w", err)
		}
	} else {
		plan = *projectedPlan
	}
	if err := plan.Validate(); err != nil {
		return PreparedRun{}, nil, fmt.Errorf("invalid plan: %w", err)
	}
	// Freeze execution overrides in this run without editing the catalog.
	plan.Entries = append([]domain.PlanEntry{}, plan.Entries...)
	var fingerprintNote string
	if command.FingerprintLoad != nil {
		if projectedPlan != nil || command.CaseConcurrency != 0 {
			return PreparedRun{}, nil, ErrInvalid
		}
		if err := applyFingerprintLoad(&plan, *command.FingerprintLoad); err != nil {
			return PreparedRun{}, nil, err
		}
		fingerprintNote = strings.TrimSpace(command.FingerprintLoad.Note)
		if !domain.ValidFingerprintNote(fingerprintNote) {
			return PreparedRun{}, nil, fmt.Errorf("%w: invalid fingerprint note", ErrInvalid)
		}
	}
	timings = append(timings, startPhaseTiming{operation: "start_run_load_plan", duration: time.Since(phaseStartedAt)})
	phaseStartedAt = time.Now()
	var model domain.Model
	var channel domain.Channel
	var mapping domain.ChannelModel
	if command.Connection != nil {
		conflictingSelection := command.ModelID != "" || command.ChannelID != ""
		if conflictingSelection || command.Connection.Protocol != plan.Protocol {
			return PreparedRun{}, nil, ErrInvalid
		}
		model, channel, mapping, err = service.resolveRunConnection(ctx, *command.Connection)
	} else {
		if !domain.IsUUID(command.ModelID) || !domain.IsUUID(command.ChannelID) {
			return PreparedRun{}, nil, ErrNotRunnable
		}
		model, channel, mapping, err = service.repository.ResolvePlanTargetSelection(
			ctx,
			plan,
			command.ModelID,
			command.ChannelID,
		)
	}
	if err != nil {
		return PreparedRun{}, nil, fmt.Errorf("resolve run binding: %w", err)
	}
	protocolSupported := model.SupportsProtocol(plan.Protocol) && mapping.SupportsProtocol(plan.Protocol)
	bindingMatches := mapping.ModelID == model.ID && mapping.ChannelID == channel.ID
	if !channel.Enabled || !bindingMatches || !protocolSupported {
		return PreparedRun{}, nil, ErrNotRunnable
	}
	timings = append(timings, startPhaseTiming{
		operation: "start_run_resolve_binding", duration: time.Since(phaseStartedAt),
	})
	phaseStartedAt = time.Now()
	entries, err := service.resolveEntries(ctx, plan, projectedCatalog)
	if err != nil {
		return PreparedRun{}, nil, err
	}
	if command.FingerprintLoad != nil {
		entry := entries[0]
		if entry.Load.RequestCount != uint64(len(entry.Cases))*fingerprintbundle.SamplesPerProbe {
			return PreparedRun{}, nil, fmt.Errorf("%w: fingerprint sampling requires all bundled probes", ErrNotRunnable)
		}
	}
	if plan.ID == fingerprintbundle.PlanID || plan.ID == fingerprintbundle.V3PlanID {
		if err := applyFingerprintSampling(entries, mapping.UpstreamModelName); err != nil {
			return PreparedRun{}, nil, fmt.Errorf("prepare fingerprint request: %w", err)
		}
	}
	for _, entry := range entries {
		if entry.Performance == nil {
			continue
		}
		_, err := quicktest.PreparePlanEntry(entry.EntryID, domain.ChannelSnapshot{
			Protocol: plan.Protocol, BaseURL: channel.BaseURL, UpstreamModelName: mapping.UpstreamModelName,
		}, *entry.Performance)
		if err != nil {
			return PreparedRun{}, nil, fmt.Errorf("invalid performance item %s: %w", entry.EntryID, err)
		}
	}
	for index := range entries {
		if entries[index].Load.Mode == domain.LoadSingle {
			concurrency := min(caseConcurrency, uint32(len(entries[index].Cases)))
			entries[index].Load.Concurrency = concurrency
			plan.Entries[index].Load.Concurrency = concurrency
		}
	}
	timings = append(timings, startPhaseTiming{
		operation: "start_run_resolve_entries", duration: time.Since(phaseStartedAt),
	})
	if channel.Validate() != nil {
		return PreparedRun{}, nil, ErrNotRunnable
	}
	phaseStartedAt = time.Now()
	var lease *credentials.Lease
	var leaseErr error
	if command.Connection != nil {
		lease, leaseErr = service.leaseRunConnection(ctx, channel, *command.Connection)
	} else {
		storeRef, refErr := credentials.NewStoreRef(domain.CredentialChannelAPIKey, channel.CredentialID)
		if refErr != nil {
			return PreparedRun{}, nil, ErrNotRunnable
		}
		lease, leaseErr = service.credentials.Get(ctx, storeRef)
	}
	if leaseErr != nil {
		return PreparedRun{}, nil, fmt.Errorf("lease channel credential: %w", leaseErr)
	}
	timings = append(timings, startPhaseTiming{
		operation: "start_run_lease_credential", duration: time.Since(phaseStartedAt),
	})
	meta, metaErr := service.metaFactory(service.clock.Now())
	if metaErr != nil {
		_ = lease.Close()
		return PreparedRun{}, nil, fmt.Errorf("create run identity: %w", metaErr)
	}
	planDocument := plan
	mappingDocument := mapping
	snapshot := domain.RunSnapshot{
		SchemaVersion: domain.CurrentRunSnapshotSchemaVersion,
		Plan:          domain.EntityRevisionRef{ID: plan.ID, Revision: plan.Revision},
		Model: domain.ModelSnapshot{
			EntityRevisionRef: domain.EntityRevisionRef{ID: model.ID, Revision: model.Revision},
			Name:              model.Name, Protocol: plan.Protocol, Capabilities: append([]string{}, model.Capabilities...),
		},
		Channel: domain.ChannelSnapshot{
			EntityRevisionRef: domain.EntityRevisionRef{ID: channel.ID, Revision: channel.Revision},
			Name:              channel.Name, BaseURL: channel.BaseURL, Protocol: plan.Protocol,
			UpstreamModelName: mapping.UpstreamModelName,
		},
		Environment: service.environment(), PlanDocument: &planDocument, Mapping: &mappingDocument, Entries: entries,
		FingerprintNote: fingerprintNote,
	}
	prepared, err := freezePreparedRun(meta, plan.ID, snapshot)
	if err != nil {
		_ = lease.Close()
		return PreparedRun{}, nil, err
	}
	for _, timing := range timings {
		service.reportPreparationTiming(meta.ID, timing.operation, timing.duration)
	}
	return prepared, lease, nil
}
