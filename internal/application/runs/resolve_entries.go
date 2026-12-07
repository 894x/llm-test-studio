package runs

import (
	"context"
	"encoding/json"
	"fmt"

	"github.com/894x/llm-test-studio/internal/domain"
	"github.com/894x/llm-test-studio/internal/testspec"
)

// resolveEntries reads each current reference once and freezes those same values.
// No provider request or credential access occurs during resolution.
func (service *Preparer) resolveEntries(
	ctx context.Context,
	plan domain.Plan,
	projected *protocolComparisonCatalog,
) ([]domain.RunEntrySnapshot, error) {
	if projected == nil {
		catalog, err := service.readPreparationCatalog(ctx, planContainsSuites(plan))
		if err != nil {
			return nil, err
		}
		projected = &catalog
	}
	cases, suites := projected.cases, projected.suites
	entries := make([]domain.RunEntrySnapshot, 0, len(plan.Entries))
	for _, item := range plan.Entries {
		entry := domain.RunEntrySnapshot{
			OnFailure: item.OnFailure, Performance: item.Performance,
			EntryID: item.EntryID, WarmupCount: item.WarmupCount, Settings: item.Settings, TargetKind: item.TargetKind, TargetID: item.TargetID,
			Parameters: map[string]json.RawMessage{}, CaseInputs: map[string]map[string]json.RawMessage{},
			Cases: []domain.CaseRevisionRef{}, CaseDefinitions: []domain.TestCase{}, Load: item.Load, SLA: item.SLA,
		}
		definitions := []domain.TestCase{}
		supplied := map[string]map[string]json.RawMessage{}
		switch item.TargetKind {
		case domain.PlanTargetPerformance:
			entry.Name, entry.Key = item.Name, "performance"
			if err := entry.Validate(plan.Protocol); err != nil {
				return nil, fmt.Errorf("invalid performance entry: %w", err)
			}
			entries = append(entries, entry)
			continue
		case domain.PlanTargetCase:
			testCase, err := service.resolveCase(ctx, cases, item.TargetID)
			if err != nil {
				return nil, fmt.Errorf(
					"%w: entry %s references unavailable Case %s: %w",
					ErrNotRunnable,
					item.EntryID,
					item.TargetID,
					err,
				)
			}
			entry.Name, entry.Key = testCase.Name, testCase.Key
			definitions = append(definitions, testCase)
			supplied[testCase.ID] = item.Parameters
		case domain.PlanTargetSuite:
			suite, found := suites[item.TargetID]
			if !found {
				var err error
				suite, err = service.repository.GetSuite(ctx, item.TargetID)
				if err != nil {
					return nil, fmt.Errorf(
						"%w: entry %s references unavailable Suite %s: %w",
						ErrNotRunnable,
						item.EntryID,
						item.TargetID,
						err,
					)
				}
				if suite.ID != item.TargetID {
					return nil, fmt.Errorf("%w: invalid referenced Suite %s", ErrNotRunnable, item.TargetID)
				}
				suites[suite.ID] = suite
			}
			if suite.Protocol != plan.Protocol {
				return nil, fmt.Errorf("%w: entry %s has a different protocol", ErrNotRunnable, item.EntryID)
			}
			entry.Suite, entry.Name, entry.Key = &suite, suite.Name, suite.Key
			for _, ref := range suite.Cases {
				testCase, err := service.resolveCase(ctx, cases, ref.CaseID)
				if err != nil {
					return nil, fmt.Errorf(
						"%w: entry %s references unavailable Case %s: %w",
						ErrNotRunnable,
						item.EntryID,
						ref.CaseID,
						err,
					)
				}
				definitions = append(definitions, testCase)
			}
			if err := suite.ValidateCases(definitions); err != nil {
				return nil, fmt.Errorf("%w: entry %s: %v", ErrNotRunnable, item.EntryID, err)
			}
			var err error
			entry.Parameters, supplied, err = suite.ResolveInputs(item.Parameters)
			if err != nil {
				return nil, fmt.Errorf("entry %s inputs: %w", item.EntryID, err)
			}
			if suite.HasFileInputs() {
				return nil, fmt.Errorf("%w: %w", ErrNotRunnable, testspec.ErrFileInputsUnsupported)
			}
		default:
			return nil, ErrNotRunnable
		}
		for _, testCase := range definitions {
			if !testCase.Enabled || testCase.ExecutionMode != domain.CaseExecutionAutomatic || !testCase.SupportsProtocol(plan.Protocol) {
				return nil, fmt.Errorf("%w: Case %s is disabled, nonautomatic or belongs to another protocol", ErrNotRunnable, testCase.Key)
			}
			if err := service.caseTypes.Validate(plan.Protocol, testCase.Definitions[plan.Protocol]); err != nil {
				return nil, fmt.Errorf("Case %s: %w", testCase.Key, err)
			}
			spec, err := testCase.SpecFor(plan.Protocol)
			if err != nil {
				return nil, err
			}
			inputs, err := testspec.ValidateInputs(spec.Inputs, supplied[testCase.ID])
			if err != nil {
				return nil, fmt.Errorf("entry %s Case %s inputs: %w", item.EntryID, testCase.Key, err)
			}
			if len(inputs.Files) != 0 {
				return nil, fmt.Errorf("%w: %w", ErrNotRunnable, testspec.ErrFileInputsUnsupported)
			}
			entry.CaseInputs[testCase.ID] = inputs.SnapshotValues()
			if item.TargetKind == domain.PlanTargetCase {
				entry.Parameters = inputs.SnapshotValues()
			}
			entry.Cases = append(entry.Cases, domain.CaseRevisionRef{CaseID: testCase.ID, Revision: testCase.Revision})
			entry.CaseDefinitions = append(entry.CaseDefinitions, testCase)
		}
		if item.Name != "" {
			entry.Name = item.Name
		}
		if err := entry.Validate(plan.Protocol); err != nil {
			return nil, fmt.Errorf("%w: entry %s: %v", ErrNotRunnable, item.EntryID, err)
		}
		entries = append(entries, entry)
	}
	return entries, nil
}

func (service *Preparer) readPreparationCatalog(
	ctx context.Context,
	includeSuites bool,
) (protocolComparisonCatalog, error) {
	allCases, err := service.repository.ListTestCases(ctx)
	if err != nil {
		return protocolComparisonCatalog{}, fmt.Errorf("load Case catalog: %w", err)
	}
	cases, err := indexTestCases(allCases)
	if err != nil {
		return protocolComparisonCatalog{}, err
	}
	catalog := protocolComparisonCatalog{cases: cases, suites: map[string]domain.Suite{}}
	if !includeSuites {
		return catalog, nil
	}
	allSuites, err := service.repository.ListSuites(ctx)
	if err != nil {
		return protocolComparisonCatalog{}, fmt.Errorf("load Suite catalog: %w", err)
	}
	catalog.suites, err = indexSuites(allSuites)
	return catalog, err
}

func (service *Preparer) resolveCase(
	ctx context.Context,
	cases map[string]domain.TestCase,
	id string,
) (domain.TestCase, error) {
	if testCase, found := cases[id]; found {
		return testCase, nil
	}
	testCase, err := service.repository.GetTestCase(ctx, id)
	if err != nil {
		return domain.TestCase{}, err
	}
	if testCase.ID != id {
		return domain.TestCase{}, fmt.Errorf("%w: invalid referenced Case %s", ErrNotRunnable, id)
	}
	cases[id] = testCase
	return testCase, nil
}

func indexTestCases(testCases []domain.TestCase) (map[string]domain.TestCase, error) {
	indexed := make(map[string]domain.TestCase, len(testCases))
	for _, testCase := range testCases {
		if !domain.IsUUID(testCase.ID) {
			return nil, fmt.Errorf("%w: Case catalog contains an invalid identifier", ErrNotRunnable)
		}
		if _, duplicate := indexed[testCase.ID]; duplicate {
			return nil, fmt.Errorf("%w: Case catalog contains duplicate identifier %s", ErrNotRunnable, testCase.ID)
		}
		indexed[testCase.ID] = testCase
	}
	return indexed, nil
}

func indexSuites(suites []domain.Suite) (map[string]domain.Suite, error) {
	indexed := make(map[string]domain.Suite, len(suites))
	for _, suite := range suites {
		if !domain.IsUUID(suite.ID) {
			return nil, fmt.Errorf("%w: Suite catalog contains an invalid identifier", ErrNotRunnable)
		}
		if _, duplicate := indexed[suite.ID]; duplicate {
			return nil, fmt.Errorf("%w: Suite catalog contains duplicate identifier %s", ErrNotRunnable, suite.ID)
		}
		indexed[suite.ID] = suite
	}
	return indexed, nil
}

func planContainsSuites(plan domain.Plan) bool {
	for _, entry := range plan.Entries {
		if entry.TargetKind == domain.PlanTargetSuite {
			return true
		}
	}
	return false
}
