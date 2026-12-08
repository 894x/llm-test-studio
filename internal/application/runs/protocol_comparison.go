package runs

import (
	"context"
	"crypto/sha256"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"net/url"
	"strings"

	"github.com/894x/llm-test-studio/internal/credentials"
	"github.com/894x/llm-test-studio/internal/domain"
	"github.com/894x/llm-test-studio/internal/protocol"
)

type ProtocolComparisonCommand struct {
	Plan  *StartCommand     `json:"plan,omitempty"`
	Suite *QuickTaskCommand `json:"suite,omitempty"`
}

func (command ProtocolComparisonCommand) String() string {
	return "ProtocolComparisonCommand{redacted}"
}
func (command ProtocolComparisonCommand) GoString() string { return command.String() }

func (command ProtocolComparisonCommand) Validate() error {
	switch {
	case command.Plan != nil && command.Suite == nil:
		plan := command.Plan
		hasConnection := plan.Connection != nil && plan.Connection.CredentialRunID == ""
		if domain.IsUUID(plan.PlanID) && hasConnection && plan.FingerprintLoad == nil {
			return nil
		}
	case command.Suite != nil && command.Plan == nil:
		if domain.IsUUID(command.Suite.SuiteID) && command.Suite.CredentialRunID == "" {
			return nil
		}
	}
	return ErrInvalid
}

var errNoProtocolCases = errors.New("protocol has no runnable Cases")

func (service *Preparer) BuildProtocolTargets(
	ctx context.Context,
	command ProtocolComparisonCommand,
	batch domain.EntityMeta,
) ([]PreparedRun, map[string]*credentials.Lease, error) {
	if service == nil || ctx == nil || command.Validate() != nil {
		return nil, nil, ErrInvalid
	}
	catalog, err := service.readPreparationCatalog(ctx, true)
	if err != nil {
		return nil, nil, err
	}
	var plan domain.Plan
	var anchor domain.Suite
	if command.Plan != nil {
		plan, err = service.repository.GetPlan(ctx, command.Plan.PlanID)
		if err != nil {
			return nil, nil, err
		}
		if !domain.IsComparisonProtocol(plan.Protocol) {
			return nil, nil, ErrNotRunnable
		}
		// A new batch should begin with fresh cache keys. Participating runs
		// share its seed and retain their protocol-native request templates.
		digest := sha256.Sum256([]byte(batch.ID))
		plan.Seed = uint64(binary.BigEndian.Uint32(digest[:4]))
	} else {
		anchor = catalog.suites[command.Suite.SuiteID]
		if !domain.IsComparisonProtocol(anchor.Protocol) {
			return nil, nil, ErrNotRunnable
		}
	}

	prepared := make([]PreparedRun, 0, 3)
	leases := make(map[string]*credentials.Lease, 3)
	transferred := false
	defer func() {
		if !transferred {
			for _, lease := range leases {
				_ = lease.Close()
			}
		}
	}()
	for _, protocol := range domain.ComparisonProtocols() {
		var input PreparedRun
		var lease *credentials.Lease
		if command.Plan != nil {
			input, lease, err = service.buildProtocolPlan(ctx, *command.Plan, plan, protocol, catalog)
		} else {
			input, lease, err = service.buildProtocolSuite(ctx, *command.Suite, anchor, protocol, catalog)
		}
		if errors.Is(err, errNoProtocolCases) {
			continue
		}
		if err != nil {
			_ = lease.Close()
			return nil, nil, fmt.Errorf("%s: %w", protocol, err)
		}
		if lease == nil || leases[input.Meta.ID] != nil {
			_ = lease.Close()
			return nil, nil, ErrNotRunnable
		}
		leases[input.Meta.ID] = lease
		input.Snapshot.Channel.BaseURL = protocolComparisonBaseURL(input.Snapshot.Channel.BaseURL)
		if command.Suite != nil {
			// Standalone quick tasks use a plan ID equal to their Run ID.
			// A batch owns one synthetic plan and retains its suite provenance
			// on the comparison, with independent Run identities.
			input.Snapshot.QuickTask = nil
			input.PlanID = batch.ID
			input.Snapshot.Plan = domain.EntityRevisionRef{ID: batch.ID, Revision: batch.Revision}
			input.Snapshot.PlanDocument.EntityMeta = batch
			input.Snapshot.PlanDocument.Name = anchor.Name
			input.Snapshot.PlanDocument.Entries[0].EntryID = batch.ID
			input.Snapshot.Entries[0].EntryID = batch.ID
			input.Snapshot.Entries[0].Name = anchor.Name
		}
		if len(prepared) > 0 {
			first := prepared[0].Snapshot
			input.Snapshot.Model.EntityRevisionRef = first.Model.EntityRevisionRef
			input.Snapshot.Mapping.ModelID = first.Model.ID
		}
		prepared = append(prepared, input)
	}
	if len(prepared) < 2 {
		return nil, nil, fmt.Errorf("%w: comparison requires at least two runnable protocols", ErrNotRunnable)
	}
	alignProtocolSuiteParameters(prepared)
	transferred = true
	return prepared, leases, nil
}

func (service *Preparer) buildProtocolPlan(
	ctx context.Context,
	command StartCommand,
	plan domain.Plan,
	protocol domain.Protocol,
	catalog protocolComparisonCatalog,
) (PreparedRun, *credentials.Lease, error) {
	projected, projectedSuites, err := catalog.projectPlan(plan, protocol)
	if err != nil {
		return PreparedRun{}, nil, err
	}
	connection := *command.Connection
	connection.Protocol = protocol
	command.Connection = &connection
	return service.buildTarget(ctx, command, &projected, &protocolComparisonCatalog{
		suites: projectedSuites, cases: catalog.cases,
	})
}

func (catalog protocolComparisonCatalog) projectPlan(
	plan domain.Plan,
	protocol domain.Protocol,
) (domain.Plan, map[string]domain.Suite, error) {
	entries := make([]domain.PlanEntry, 0, len(plan.Entries))
	suites := map[string]domain.Suite{}
	missingEntry := ""
	plan.Protocol = protocol
	for _, entry := range plan.Entries {
		selection, err := catalog.selectEntry(entry, protocol)
		if err != nil {
			return domain.Plan{}, nil, err
		}
		if selection.noCases() {
			missingEntry = entry.EntryID
			continue
		}
		if selection.suite != nil {
			entry.TargetID = selection.suite.ID
			entry.Parameters = selection.projectInputs(entry.Parameters)
			suites[entry.TargetID] = *selection.suite
		}
		entries = append(entries, entry)
	}
	if len(entries) == 0 && missingEntry != "" {
		return domain.Plan{}, nil, errNoProtocolCases
	}
	if missingEntry != "" {
		return domain.Plan{}, nil, fmt.Errorf("%w: no runnable Cases for %s in entry %s", ErrNotRunnable, protocol, missingEntry)
	}
	plan.Entries = entries
	return plan, suites, nil
}

// The frozen entry keeps its effective inputs. The common plan parameters
// contain only Suite inputs that still have a binding in every projection.
func alignProtocolSuiteParameters(prepared []PreparedRun) {
	for index, entry := range prepared[0].Snapshot.Entries {
		if entry.Suite == nil {
			continue
		}
		common := map[string]int{}
		for _, run := range prepared {
			for _, input := range run.Snapshot.Entries[index].Suite.Inputs {
				common[input.Key]++
			}
		}
		for _, run := range prepared {
			item := &run.Snapshot.PlanDocument.Entries[index]
			item.Parameters = maps.Clone(item.Parameters)
			maps.DeleteFunc(item.Parameters, func(key string, _ json.RawMessage) bool {
				return common[key] < len(prepared)
			})
		}
	}
}

func (service *Preparer) buildProtocolSuite(
	ctx context.Context,
	command QuickTaskCommand,
	anchor domain.Suite,
	protocol domain.Protocol,
	catalog protocolComparisonCatalog,
) (PreparedRun, *credentials.Lease, error) {
	selection, err := catalog.selectSuite(anchor, protocol)
	if err != nil {
		return PreparedRun{}, nil, err
	}
	if selection.noCases() {
		return PreparedRun{}, nil, errNoProtocolCases
	}
	if selection.suite.ID != command.SuiteID {
		command.SourceRunID = ""
	}
	command.SuiteID = selection.suite.ID
	command.Inputs = selection.projectInputs(command.Inputs)
	return service.buildQuickTask(ctx, command, &selection)
}

// A saved channel or a temporary connection can contain a complete native
// endpoint. Preserve its version and proxy prefix when switching protocols.
func protocolComparisonBaseURL(address string) string {
	parsed, err := url.Parse(address)
	if err != nil {
		return address
	}
	fullPath := strings.TrimRight(parsed.EscapedPath(), "/")
	for _, requestPath := range []string{
		protocol.OpenAIChatPath, protocol.OpenAIResponsesPath, protocol.AnthropicMessagesPath,
	} {
		suffix := strings.TrimPrefix(requestPath, "/v1")
		if strings.HasSuffix(fullPath, suffix) {
			return strings.TrimSuffix(strings.TrimRight(address, "/"), suffix)
		}
	}
	return address
}

// Protocol-prefixed keys are used by the built-in cache suites. Other suites
// can opt into the same stable key across their protocol-specific documents.
func protocolSuite(
	source domain.Suite,
	protocol domain.Protocol,
	suites map[string]domain.Suite,
) (domain.Suite, error) {
	if source.Protocol == protocol {
		return source, nil
	}
	key := suiteFamilyKey(source)
	var match domain.Suite
	for _, suite := range suites {
		if suite.Protocol != protocol || suiteFamilyKey(suite) != key {
			continue
		}
		if match.ID != "" {
			return domain.Suite{}, fmt.Errorf("%w: ambiguous suite %s", ErrNotRunnable, source.Key)
		}
		match = suite
	}
	return match, nil
}

func suiteFamilyKey(suite domain.Suite) string {
	return strings.TrimPrefix(suite.Key, string(suite.Protocol)+".")
}

type protocolComparisonCatalog struct {
	suites map[string]domain.Suite
	cases  map[string]domain.TestCase
}

type protocolSelection struct {
	suite         *domain.Suite
	cases         []domain.TestCase
	skipped       int
	performance   bool
	removedInputs map[string]bool
}

func (selection protocolSelection) noCases() bool {
	return !selection.performance && len(selection.cases) == 0
}

func (selection protocolSelection) projectInputs(values map[string]json.RawMessage) map[string]json.RawMessage {
	if len(selection.removedInputs) == 0 {
		return values
	}
	projected := make(map[string]json.RawMessage, len(values))
	for key, value := range values {
		if !selection.removedInputs[key] {
			projected[key] = value
		}
	}
	return projected
}

func (catalog protocolComparisonCatalog) selectEntry(
	entry domain.PlanEntry,
	protocol domain.Protocol,
) (protocolSelection, error) {
	switch entry.TargetKind {
	case domain.PlanTargetPerformance:
		return protocolSelection{performance: true}, nil
	case domain.PlanTargetCase:
		testCase, exists := catalog.cases[entry.TargetID]
		runnable := testCase.Enabled && testCase.ExecutionMode == domain.CaseExecutionAutomatic
		if !exists || !runnable {
			return protocolSelection{}, ErrNotRunnable
		}
		if !testCase.SupportsProtocol(protocol) {
			return protocolSelection{skipped: 1}, nil
		}
		return protocolSelection{cases: []domain.TestCase{testCase}}, nil
	case domain.PlanTargetSuite:
		if suite, exists := catalog.suites[entry.TargetID]; exists {
			return catalog.selectSuite(suite, protocol)
		}
	}
	return protocolSelection{}, ErrNotRunnable
}

func (catalog protocolComparisonCatalog) selectSuite(
	source domain.Suite,
	protocol domain.Protocol,
) (protocolSelection, error) {
	target, err := protocolSuite(source, protocol, catalog.suites)
	if err != nil {
		return protocolSelection{}, err
	}
	projectMembership := target.ID == ""
	if projectMembership {
		target = source
		target.Protocol = protocol
	}
	selection := protocolSelection{suite: &target, cases: make([]domain.TestCase, 0, len(target.Cases))}
	selected := make([]domain.CaseRef, 0, len(target.Cases))
	skipped := map[string]bool{}
	for _, ref := range target.Cases {
		testCase, exists := catalog.cases[ref.CaseID]
		switch {
		case !exists:
			return protocolSelection{}, ErrNotRunnable
		case !testCase.Enabled:
			skipped[ref.CaseID] = true
			continue
		case testCase.ExecutionMode != domain.CaseExecutionAutomatic:
			return protocolSelection{}, ErrNotRunnable
		case !testCase.SupportsProtocol(protocol):
			skipped[ref.CaseID] = true
			continue
		}
		selected = append(selected, ref)
		selection.cases = append(selection.cases, testCase)
	}
	if projectMembership || len(skipped) != 0 {
		target.Cases = selected
		target.Inputs, selection.removedInputs, err = projectComparisonInputs(target, protocol, selection.cases)
		if err != nil {
			return protocolSelection{}, err
		}
	}
	if source.ID != target.ID {
		for _, ref := range source.Cases {
			testCase, exists := catalog.cases[ref.CaseID]
			if exists && (!testCase.Enabled || !testCase.SupportsProtocol(protocol)) {
				skipped[ref.CaseID] = true
			}
		}
	}
	selection.skipped = len(skipped)
	if target.HasFileInputs() {
		return protocolSelection{}, ErrNotRunnable
	}
	if err := target.ValidateCases(selection.cases); err != nil {
		return protocolSelection{}, fmt.Errorf("%w: %v", ErrNotRunnable, err)
	}
	return selection, nil
}

func projectComparisonInputs(
	source domain.Suite,
	protocol domain.Protocol,
	cases []domain.TestCase,
) ([]domain.SuiteInput, map[string]bool, error) {
	declared := make(map[string]map[string]bool, len(cases))
	for _, testCase := range cases {
		spec, err := testCase.SpecFor(protocol)
		if err != nil {
			return nil, nil, err
		}
		keys := make(map[string]bool, len(spec.Inputs))
		for key := range spec.Inputs {
			keys[key] = true
		}
		declared[testCase.ID] = keys
	}
	inputs := make([]domain.SuiteInput, 0, len(source.Inputs))
	removed := map[string]bool{}
	for _, input := range source.Inputs {
		bindings := make([]domain.SuiteInputBinding, 0, len(input.Bindings))
		for _, binding := range input.Bindings {
			if declared[binding.CaseID][binding.Input] {
				bindings = append(bindings, binding)
			}
		}
		if len(bindings) == 0 {
			removed[input.Key] = true
			continue
		}
		input.Bindings = bindings
		inputs = append(inputs, input)
	}
	return inputs, removed, nil
}
