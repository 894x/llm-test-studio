package runs

import (
	"context"
	"errors"
	"fmt"
	"math"
	"strings"
	"time"
	"unicode"

	"github.com/894x/llm-test-studio/internal/credentials"
	"github.com/894x/llm-test-studio/internal/domain"
	"github.com/894x/llm-test-studio/internal/testspec"
)

func (service *Preparer) BuildQuickTask(
	ctx context.Context,
	command QuickTaskCommand,
) (PreparedRun, *credentials.Lease, error) {
	return service.buildQuickTask(ctx, command, nil)
}

func (service *Preparer) buildQuickTask(
	ctx context.Context,
	command QuickTaskCommand,
	selection *protocolSelection,
) (PreparedRun, *credentials.Lease, error) {
	if service == nil || ctx == nil {
		return PreparedRun{}, nil, ErrInvalid
	}
	invalidTarget := isNil(service.quickTasks) || !domain.IsUUID(command.SuiteID)
	invalidModel := command.Model == "" || command.Model != strings.TrimSpace(command.Model) || len(command.Model) > 256
	if invalidTarget || invalidModel || strings.ContainsFunc(command.Model, unicode.IsControl) {
		return PreparedRun{}, nil, ErrInvalid
	}
	if err := ctx.Err(); err != nil {
		return PreparedRun{}, nil, err
	}
	timeout, err := quickTaskTimeoutMS(command.RequestTimeoutSeconds)
	if err != nil {
		return PreparedRun{}, nil, err
	}
	caseConcurrency, err := resolveCaseConcurrency(command.CaseConcurrency)
	if err != nil {
		return PreparedRun{}, nil, err
	}
	service.mu.Lock()
	closed := service.closed
	service.mu.Unlock()
	if closed {
		return PreparedRun{}, nil, ErrClosed
	}
	conflictingConnection := command.BaseURL != "" || command.APIKey != "" || command.CredentialRunID != ""
	if command.ChannelID != "" && (!domain.IsUUID(command.ChannelID) || conflictingConnection) {
		return PreparedRun{}, nil, ErrInvalid
	}
	if command.CredentialRunID != "" && (!domain.IsUUID(command.CredentialRunID) || command.APIKey != "") {
		return PreparedRun{}, nil, ErrInvalid
	}
	suite, cases, err := service.quickTaskDefinitions(ctx, command, selection)
	if err != nil {
		return PreparedRun{}, nil, fmt.Errorf("load quick task: %w", err)
	}
	if suite.ID != command.SuiteID || suite.Validate() != nil {
		return PreparedRun{}, nil, ErrNotRunnable
	}
	if err := suite.ValidateCases(cases); err != nil {
		return PreparedRun{}, nil, fmt.Errorf("%w: %v", ErrNotRunnable, err)
	}
	inputs, caseInputs, err := suite.ResolveInputs(command.Inputs)
	if err != nil {
		return PreparedRun{}, nil, fmt.Errorf("%w: %v", ErrInvalid, err)
	}
	if suite.HasFileInputs() {
		return PreparedRun{}, nil, fmt.Errorf("%w: %w", ErrNotRunnable, testspec.ErrFileInputsUnsupported)
	}
	for _, testCase := range cases {
		invalidCase := testCase.Validate() != nil || !testCase.Enabled
		if invalidCase || service.caseTypes.Validate(suite.Protocol, testCase.Definitions[suite.Protocol]) != nil {
			return PreparedRun{}, nil, ErrNotRunnable
		}
		spec, err := testCase.SpecFor(suite.Protocol)
		if err != nil {
			return PreparedRun{}, nil, err
		}
		values, err := testspec.ValidateInputs(spec.Inputs, caseInputs[testCase.ID])
		if err != nil {
			return PreparedRun{}, nil, err
		}
		if len(values.Files) != 0 {
			return PreparedRun{}, nil, fmt.Errorf("%w: %w", ErrNotRunnable, testspec.ErrFileInputsUnsupported)
		}
		caseInputs[testCase.ID] = values.SnapshotValues()
	}

	now := service.clock.Now()
	meta, err := service.metaFactory(now)
	if err != nil {
		return PreparedRun{}, nil, err
	}
	connection := ConnectionCommand{
		Protocol: suite.Protocol, Model: command.Model, ChannelID: command.ChannelID,
		BaseURL: command.BaseURL, APIKey: command.APIKey, CredentialRunID: command.CredentialRunID,
	}
	model, channel, mapping, err := service.resolveRunConnection(ctx, connection)
	if err != nil {
		return PreparedRun{}, nil, err
	}
	load := domain.LoadProfile{
		Mode: domain.LoadSingle, Concurrency: min(caseConcurrency, uint32(len(cases))),
		RequestCount: 1, RequestTimeoutMS: timeout,
	}
	sla := domain.SLAProfile{Thresholds: map[string]float64{}}
	entry := domain.RunEntrySnapshot{
		EntryID: meta.ID, TargetKind: domain.PlanTargetSuite, TargetID: suite.ID,
		Name: suite.Name, Key: suite.Key, Suite: &suite,
		Cases: []domain.CaseRevisionRef{}, CaseDefinitions: cases,
		Parameters: inputs, CaseInputs: caseInputs, Load: load, SLA: sla,
	}
	for _, testCase := range cases {
		entry.Cases = append(entry.Cases, domain.CaseRevisionRef{CaseID: testCase.ID, Revision: testCase.Revision})
	}
	plan := domain.Plan{
		EntityMeta: meta, Name: suite.Name, Protocol: suite.Protocol, Seed: command.Seed,
		Entries: []domain.PlanEntry{{
			EntryID: meta.ID, TargetKind: domain.PlanTargetSuite, TargetID: suite.ID,
			Parameters: inputs, Load: load, SLA: sla,
		}},
	}
	snapshot := domain.RunSnapshot{
		SchemaVersion: domain.CurrentRunSnapshotSchemaVersion,
		Plan:          domain.EntityRevisionRef{ID: meta.ID, Revision: meta.Revision},
		PlanDocument:  &plan, Mapping: &mapping,
		Model: domain.ModelSnapshot{
			EntityRevisionRef: domain.EntityRevisionRef{ID: model.ID, Revision: model.Revision},
			Name:              command.Model, Protocol: suite.Protocol,
		},
		Channel: domain.ChannelSnapshot{
			EntityRevisionRef: domain.EntityRevisionRef{ID: channel.ID, Revision: channel.Revision},
			Name:              channel.Name, BaseURL: channel.BaseURL,
			Protocol: suite.Protocol, UpstreamModelName: command.Model,
		},
		Environment: service.environment(), Entries: []domain.RunEntrySnapshot{entry},
		QuickTask: &domain.QuickTaskSnapshot{
			SavedChannelID: command.ChannelID, CredentialRunID: command.CredentialRunID,
		},
	}

	if snapshot.Validate() != nil {
		return PreparedRun{}, nil, ErrNotRunnable
	}
	if err := ctx.Err(); err != nil {
		return PreparedRun{}, nil, err
	}
	lease, err := service.leaseRunConnection(ctx, channel, connection)
	if err != nil {
		return PreparedRun{}, nil, fmt.Errorf("lease quick task credential: %w", err)
	}
	prepared, err := freezePreparedRun(meta, meta.ID, snapshot)
	if err != nil {
		_ = lease.Close()
		return PreparedRun{}, nil, err
	}
	return prepared, lease, nil
}

func (service *Preparer) isMissingRun(err error) bool {
	return service.missingRun != nil && errors.Is(err, service.missingRun)
}

func (service *Preparer) quickTaskDefinitions(
	ctx context.Context,
	command QuickTaskCommand,
	selection *protocolSelection,
) (domain.Suite, []domain.TestCase, error) {
	if command.SourceRunID != "" {
		snapshot, err := service.quickTaskSnapshot(ctx, command.SourceRunID)
		switch {
		case err == nil:
			if snapshot.Entries[0].Suite.ID != command.SuiteID {
				return domain.Suite{}, nil, fmt.Errorf("%w: source quick task uses a different Suite", ErrNotRunnable)
			}
		case service.isMissingRun(err):
			// A persisted draft can reference a source run that no longer
			// exists, for example after the operational database was replaced;
			// the new task then starts from the submitted form values.
		default:
			return domain.Suite{}, nil, err
		}
	}
	if selection != nil {
		return *selection.suite, selection.cases, nil
	}
	suite, err := service.quickTasks.GetSuite(ctx, command.SuiteID)
	if err != nil {
		return domain.Suite{}, nil, err
	}
	testCases, err := service.repository.ListTestCases(ctx)
	if err != nil {
		return domain.Suite{}, nil, fmt.Errorf("load quick task Case catalog: %w", err)
	}
	caseByID, err := indexTestCases(testCases)
	if err != nil {
		return domain.Suite{}, nil, err
	}
	cases := make([]domain.TestCase, 0, len(suite.Cases))
	for _, ref := range suite.Cases {
		testCase, err := service.resolveCase(ctx, caseByID, ref.CaseID)
		if err != nil {
			return domain.Suite{}, nil, fmt.Errorf(
				"%w: quick task references unavailable Case %s: %w",
				ErrNotRunnable,
				ref.CaseID,
				err,
			)
		}
		cases = append(cases, testCase)
	}
	return suite, cases, nil
}

func quickTaskTimeoutMS(seconds float64) (uint64, error) {
	maxMilliseconds := float64(math.MaxInt64 / int64(time.Millisecond))
	milliseconds := math.Round(seconds * 1000)
	finite := !math.IsNaN(seconds) && !math.IsInf(seconds, 0)
	if !finite || seconds < 0.001 {
		return 0, fmt.Errorf("%w: request_timeout_seconds must be at least 0.001", ErrInvalid)
	}
	if milliseconds > maxMilliseconds {
		return 0, fmt.Errorf("%w: request_timeout_seconds exceeds the supported duration", ErrInvalid)
	}
	return uint64(milliseconds), nil
}
