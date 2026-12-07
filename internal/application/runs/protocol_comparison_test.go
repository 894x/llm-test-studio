package runs_test

import (
	"encoding/json"
	"errors"
	"testing"

	"github.com/894x/llm-test-studio/internal/application/comparisons"
	"github.com/894x/llm-test-studio/internal/application/runs"
	"github.com/894x/llm-test-studio/internal/credentials"
	"github.com/894x/llm-test-studio/internal/domain"
)

func TestProtocolComparisonProjectsSuiteWithChatOnlyCase(t *testing.T) {
	fixture := newRunFixture(t)
	shared := fixture.testCase
	chatOnly := fixture.testCase
	chatOnly.ID, chatOnly.Key = "30000000-0000-4000-8000-000000000009", "chat.only"
	shared.Definitions = domain.ProtocolDefinitions{
		domain.ProtocolOpenAIChat: shared.Definitions[domain.ProtocolOpenAIChat],
		domain.ProtocolOpenAIResponses: json.RawMessage(
			`{"inputs":{},"request":{"body":{"input":"hi"}},"assertions":[]}`,
		),
		domain.ProtocolAnthropicMessages: json.RawMessage(
			`{"inputs":{},"request":{"body":{"messages":[{"role":"user","content":"hi"}],"max_tokens":20}},"assertions":[]}`,
		),
	}
	suite := quickTaskSuite(fixture)
	suite.Cases = append(suite.Cases, domain.CaseRef{CaseID: chatOnly.ID})
	suite.Inputs[0].Bindings[0].CaseID = chatOnly.ID
	fixture.suite = suite
	values := map[string]json.RawMessage{"prompt": json.RawMessage(`"local fixture"`)}
	fixture.plan.Entries[0].Parameters = values
	caseDefinitions := map[string]domain.TestCase{shared.ID: shared, chatOnly.ID: chatOnly}
	repository := readOnlyPreparationRepository{delegate: &fakeRepository{
		fixture:   fixture,
		testCases: caseDefinitions,
	}}
	preparer, err := runs.NewPreparer(runs.PreparationDependencies{
		Repository: repository, QuickTasks: quickTaskCatalog{suite: suite},
		Credentials: credentials.NewMemoryStore(), Clock: &stepClock{next: fixture.now},
		Environment: func() domain.EnvironmentSnapshot { return fixture.environment },
	})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(preparer.Close)
	compare, err := comparisons.NewPreparer(comparisons.PreparationDependencies{
		Repository: repository, Targets: preparer, Clock: &stepClock{next: fixture.now},
	})
	if err != nil {
		t.Fatal(err)
	}
	for _, target := range []struct {
		name, suiteID, planID string
		command               runs.ProtocolComparisonCommand
	}{
		{name: "suite", suiteID: suite.ID, command: runs.ProtocolComparisonCommand{Suite: &runs.QuickTaskCommand{
			SuiteID: suite.ID, Model: "model", BaseURL: "https://fixture.test/v1", APIKey: "local-key",
			RequestTimeoutSeconds: 1, Inputs: values,
		}}},
		{name: "plan", planID: fixture.plan.ID, command: runs.ProtocolComparisonCommand{Plan: &runs.StartCommand{
			PlanID: fixture.plan.ID, Connection: &runs.ConnectionCommand{
				Protocol: domain.ProtocolOpenAIChat, Model: "model", BaseURL: "https://fixture.test/v1", APIKey: "local-key",
			},
		}}},
	} {
		t.Run(target.name, func(t *testing.T) {
			preview, err := preparer.PreviewProtocolComparison(t.Context(), target.planID, target.suiteID)
			if err != nil {
				t.Fatal(err)
			}
			prepared, leases, err := compare.Build(t.Context(), comparisons.StartCommand{Protocols: &target.command})
			if err != nil {
				t.Fatal(err)
			}
			t.Cleanup(func() {
				for _, lease := range leases {
					_ = lease.Close()
				}
			})
			for index, item := range preview.Targets {
				wantCases, wantSkipped := 1, 1
				if item.Protocol == domain.ProtocolOpenAIChat {
					wantCases, wantSkipped = 2, 0
				}
				if !item.Available || item.Cases != wantCases || item.SkippedCases != wantSkipped {
					t.Fatalf("preview mismatch: %+v", item)
				}
				entry := prepared.Runs[index].Snapshot.Entries[0]
				if len(entry.Cases) != wantCases || entry.Cases[0].CaseID != shared.ID {
					t.Fatalf("%s cases = %+v", item.Protocol, entry.Cases)
				}
				if wantSkipped == 0 && string(entry.CaseInputs[chatOnly.ID]["prompt"]) != string(values["prompt"]) {
					t.Fatal("Chat-only override was lost")
				}
				if wantSkipped == 1 && len(entry.Suite.Inputs) != 0 {
					t.Fatal("unused binding was carried into the projected Suite")
				}
			}
			t.Run("skip empty protocol", func(t *testing.T) {
				messages := shared.Definitions[domain.ProtocolAnthropicMessages]
				delete(shared.Definitions, domain.ProtocolAnthropicMessages)
				defer func() { shared.Definitions[domain.ProtocolAnthropicMessages] = messages }()
				preview, err := preparer.PreviewProtocolComparison(t.Context(), target.planID, target.suiteID)
				if err != nil || !preview.Targets[0].Available || !preview.Targets[1].Available {
					t.Fatalf("preview: %+v, %v", preview, err)
				}
				skipped := preview.Targets[2]
				if skipped.Available || !skipped.Skipped || skipped.Cases != 0 || skipped.SkippedCases != 2 || skipped.Requests != nil || skipped.MissingItem != "" {
					t.Fatalf("skipped lane: %+v", skipped)
				}
				prepared, leases, err := compare.Build(t.Context(), comparisons.StartCommand{Protocols: &target.command})
				for _, lease := range leases {
					_ = lease.Close()
				}
				if err != nil || len(prepared.Runs) != 2 || len(leases) != 2 {
					t.Fatalf("two protocol build: runs=%d, leases=%d, %v", len(prepared.Runs), len(leases), err)
				}
				responses := shared.Definitions[domain.ProtocolOpenAIResponses]
				delete(shared.Definitions, domain.ProtocolOpenAIResponses)
				defer func() { shared.Definitions[domain.ProtocolOpenAIResponses] = responses }()
				_, leases, err = compare.Build(t.Context(), comparisons.StartCommand{Protocols: &target.command})
				if !errors.Is(err, runs.ErrNotRunnable) || len(leases) != 0 {
					t.Fatalf("one protocol build: leases=%d, %v", len(leases), err)
				}
			})
			t.Run("skip disabled Case and discard its input", func(t *testing.T) {
				disabled := chatOnly
				disabled.Enabled = false
				disabled.Default = false
				disabled.ExecutionMode = domain.CaseExecutionManual
				caseDefinitions[chatOnly.ID] = disabled
				defer func() { caseDefinitions[chatOnly.ID] = chatOnly }()

				preview, err := preparer.PreviewProtocolComparison(t.Context(), target.planID, target.suiteID)
				if err != nil || len(preview.Targets) != 3 {
					t.Fatalf("preview: %+v, %v", preview, err)
				}
				for _, item := range preview.Targets {
					if !item.Available || item.Cases != 1 || item.SkippedCases != 1 || item.Requests == nil || *item.Requests != 1 {
						t.Fatalf("preview mismatch: %+v", item)
					}
				}
				prepared, leases, err := compare.Build(t.Context(), comparisons.StartCommand{Protocols: &target.command})
				for _, lease := range leases {
					_ = lease.Close()
				}
				if err != nil || len(prepared.Runs) != 3 {
					t.Fatalf("build: runs=%d, %v", len(prepared.Runs), err)
				}
				for _, run := range prepared.Runs {
					entry := run.Snapshot.Entries[0]
					if len(entry.Cases) != 1 || entry.Cases[0].CaseID != shared.ID || len(entry.Suite.Inputs) != 0 {
						t.Fatalf("unexpected projected cases or inputs: %+v, %+v", entry.Cases, entry.Suite.Inputs)
					}
				}
			})
		})
	}
	if len(suite.Cases) != 2 || len(suite.Inputs[0].Bindings) != 1 || suite.Protocol != domain.ProtocolOpenAIChat {
		t.Fatal("the source Suite was mutated")
	}
}
