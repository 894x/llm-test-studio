package workspace

import (
	"bytes"
	"context"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"testing"

	builtinbundle "github.com/894x/llm-test-studio/data"
	"github.com/894x/llm-test-studio/internal/application/runs"
	"github.com/894x/llm-test-studio/internal/domain"
)

func TestSharedCatalogDiscoversFilesAndPreservesExistingPlanOverrides(t *testing.T) {
	root := t.TempDir()
	ctx := context.Background()
	files, err := fs.ReadDir(builtinbundle.Bundle, "plans")
	if err != nil {
		t.Fatal(err)
	}
	var id string
	var original []byte
	for _, file := range files {
		if file.IsDir() || filepath.Ext(file.Name()) != ".json" {
			continue
		}
		id = file.Name()[:len(file.Name())-len(".json")]
		original, err = fs.ReadFile(builtinbundle.Bundle, "plans/"+file.Name())
		if err != nil {
			t.Fatal(err)
		}
		break
	}
	if id == "" {
		t.Fatal("no built-in plan discovered")
	}
	if err := os.Mkdir(filepath.Join(root, "plans"), 0o700); err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(root, "plans", id+".json")
	if err := os.WriteFile(path, original, 0o600); err != nil {
		t.Fatal(err)
	}
	repository, err := OpenCatalog(root, CatalogOptions{})
	if err != nil {
		t.Fatal(err)
	}
	for range 2 {
		plan, err := repository.GetPlan(ctx, id)
		if err != nil || plan.Builtin {
			t.Fatalf("existing user plan no longer wins: %#v, %v", plan, err)
		}
		plans, err := repository.ListPlans(ctx)
		if err != nil || len(plans) <= len(files) {
			t.Fatalf("default plans were not merged: %d, %v", len(plans), err)
		}
	}
	after, err := os.ReadFile(path)
	if err != nil || !bytes.Equal(after, original) {
		t.Fatalf("opening the shared catalog modified a user plan: %v", err)
	}
}

func TestBuiltinKimiSuitePlansScheduleEveryCaseOnce(t *testing.T) {
	repository, err := OpenCatalog(t.TempDir(), CatalogOptions{})
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	suites, err := repository.ListSuites(ctx)
	if err != nil {
		t.Fatal(err)
	}
	byID := make(map[string]domain.Suite, len(suites))
	for _, suite := range suites {
		byID[suite.ID] = suite
	}
	plans := []struct {
		name    string
		id      string
		entries int
	}{
		{name: "pro_admission", id: "28875399-9c8a-5358-b02c-ebceef9e6c0b", entries: 5},
		{name: "cache_and_delayed_ttl", id: "c6c6b79c-1f26-4b4e-9716-fb121b3110b9", entries: 2},
		{name: "pro_extended", id: "7fe751dd-fc6f-5f5e-88d7-910e7afdcad9", entries: 1},
		{name: "highspeed_regression", id: "9111af86-22fe-59b5-8a61-337dd65cc826", entries: 2},
		{name: "highspeed_extended", id: "f1931c35-bb66-55e2-af3e-99c034af36e9", entries: 1},
	}
	for _, test := range plans {
		t.Run(test.name, func(t *testing.T) {
			plan, err := repository.GetPlan(ctx, test.id)
			if err != nil {
				t.Fatal(err)
			}
			if !plan.Builtin || len(plan.Entries) != test.entries {
				t.Fatalf("unexpected built-in suite plan: %+v", plan)
			}
			for _, entry := range plan.Entries {
				suite, found := byID[entry.TargetID]
				validSuite := found && len(suite.Cases) > 1
				if entry.TargetKind != domain.PlanTargetSuite || !validSuite {
					t.Fatalf("entry does not resolve to a multi-case suite: %+v", entry)
				}
				request := runs.ExecutionRequest{
					Entry: domain.RunEntrySnapshot{Load: entry.Load},
					Cases: make([]domain.TestCase, len(suite.Cases)),
				}
				profile := request.LoadProfile()
				if entry.Load.Mode != domain.LoadSingle || profile.RequestCount != uint64(len(suite.Cases)) {
					t.Fatalf(
						"suite %s schedules %d requests for %d cases with mode %s",
						suite.Key,
						profile.RequestCount,
						len(suite.Cases),
						entry.Load.Mode,
					)
				}
				// An explicit request budget retains its published meaning for load tests.
				request.Entry.Load.Mode = domain.LoadFixedConcurrency
				request.Entry.Load.RequestCount = 1
				if request.LoadProfile().RequestCount != 1 {
					t.Fatal("fixed-concurrency request budget was expanded into a suite pass")
				}
			}
		})
	}
}

func TestBuiltinMiniMaxM4PlansResolveSuitesAndScheduleEveryCaseOnce(t *testing.T) {
	repository, err := OpenCatalog(t.TempDir(), CatalogOptions{})
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	models, err := repository.ListModels(ctx)
	if err != nil {
		t.Fatal(err)
	}
	var model domain.Model
	for _, candidate := range models {
		if candidate.Name == "MiniMax-M4" {
			model = candidate
			break
		}
	}
	if !model.Builtin || len(model.Protocols) != 3 {
		t.Fatalf("unexpected MiniMax M4 model definition: %+v", model)
	}

	plans, err := repository.ListPlans(ctx)
	if err != nil {
		t.Fatal(err)
	}
	suites, err := repository.ListSuites(ctx)
	if err != nil {
		t.Fatal(err)
	}
	suitesByID := make(map[string]domain.Suite, len(suites))
	for _, suite := range suites {
		suitesByID[suite.ID] = suite
	}
	profiles := []string{"connectivity", "regression", "rejection", "multimodal"}
	for _, protocol := range model.Protocols {
		suiteUse := make(map[string]int, len(profiles))
		var planCount int
		for _, plan := range plans {
			if plan.Protocol != protocol || !strings.HasPrefix(plan.Name, "MiniMax M4 · ") {
				continue
			}
			if !plan.Builtin {
				t.Fatalf("MiniMax M4 plan %q is not built in", plan.Name)
			}
			planCount++
			for _, profile := range verifyBuiltinSuitePlan(t, plan, suitesByID, "minimax-m4") {
				suiteUse[profile]++
			}
		}
		if planCount != 3 {
			t.Fatalf("%s has %d MiniMax M4 plans, want 3", protocol, planCount)
		}
		for _, profile := range profiles {
			if suiteUse[profile] != 1 {
				t.Fatalf("%s profile %s is referenced %d times, want 1", protocol, profile, suiteUse[profile])
			}
		}
	}
}

func TestBuiltinQwen4PlansForCloudAndVLLM(t *testing.T) {
	repository, err := OpenCatalog(t.TempDir(), CatalogOptions{})
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	models, err := repository.ListModels(ctx)
	if err != nil {
		t.Fatal(err)
	}
	protocols := []domain.Protocol{
		domain.ProtocolOpenAIChat,
		domain.ProtocolOpenAIResponses,
		domain.ProtocolAnthropicMessages,
	}
	expectedModels := map[string][]domain.Protocol{
		"qwen4-max":          protocols,
		"qwen4-35b-a3b":      protocols,
		"Qwen/Qwen4-35B-A3B": {domain.ProtocolOpenAIChat},
	}
	for _, model := range models {
		expected, matched := expectedModels[model.Name]
		if !matched {
			continue
		}
		if !model.Builtin || len(model.Protocols) != len(expected) {
			t.Fatalf("Qwen 4 model %s exposes unexpected protocols: %v", model.Name, model.Protocols)
		}
		for _, protocol := range expected {
			if !model.SupportsProtocol(protocol) {
				t.Fatalf("Qwen 4 model %s is missing %s", model.Name, protocol)
			}
		}
		delete(expectedModels, model.Name)
	}
	if len(expectedModels) != 0 {
		t.Fatalf("missing Qwen 4 models: %v", expectedModels)
	}

	suites, err := repository.ListSuites(ctx)
	if err != nil {
		t.Fatal(err)
	}
	suitesByID := make(map[string]domain.Suite, len(suites))
	for _, suite := range suites {
		suitesByID[suite.ID] = suite
	}
	plans, err := repository.ListPlans(ctx)
	if err != nil {
		t.Fatal(err)
	}
	used := make(map[string]int)
	for _, plan := range plans {
		if !strings.HasPrefix(plan.Name, "Qwen 4 ") {
			continue
		}
		if !plan.Builtin || len(plan.Entries) != 1 {
			t.Fatalf("unexpected Qwen 4 plan: %q", plan.Name)
		}
		for _, profile := range verifyBuiltinSuitePlan(t, plan, suitesByID, "qwen4") {
			used[string(plan.Protocol)+"/"+profile]++
		}
	}
	for _, protocol := range protocols {
		profiles := []string{"connectivity", "regression", "media", "max-special"}
		if protocol == domain.ProtocolOpenAIChat {
			profiles = append(profiles, "vllm")
		}
		for _, profile := range profiles {
			key := string(protocol) + "/" + profile
			if used[key] != 1 {
				t.Fatalf("Qwen 4 profile %s is referenced %d times, want 1", key, used[key])
			}
			delete(used, key)
		}
	}
	if len(used) != 0 {
		t.Fatalf("unexpected Qwen 4 plan profiles: %v", used)
	}
}

func verifyBuiltinSuitePlan(
	t *testing.T,
	plan domain.Plan,
	suitesByID map[string]domain.Suite,
	catalogKey string,
) []string {
	t.Helper()
	seen := make(map[string]bool)
	profiles := make([]string, 0, len(plan.Entries))
	prefix := string(plan.Protocol) + "." + catalogKey + "."
	for _, entry := range plan.Entries {
		suite, found := suitesByID[entry.TargetID]
		profile, matches := strings.CutPrefix(suite.Key, prefix)
		validTarget := found && matches && suite.Protocol == plan.Protocol
		if entry.TargetKind != domain.PlanTargetSuite || !validTarget {
			t.Fatalf("plan %q targets an invalid %s Suite: %s", plan.Name, catalogKey, entry.TargetID)
		}
		profiles = append(profiles, profile)
		for _, member := range suite.Cases {
			if seen[member.CaseID] {
				t.Fatalf("plan %q schedules Case %s twice", plan.Name, member.CaseID)
			}
			seen[member.CaseID] = true
		}
		execution := runs.ExecutionRequest{
			Entry: domain.RunEntrySnapshot{Load: entry.Load},
			Cases: make([]domain.TestCase, len(suite.Cases)),
		}
		singlePass := entry.Load.Mode == domain.LoadSingle && entry.Load.Concurrency == 1 && entry.WarmupCount == 0
		if !singlePass || execution.LoadProfile().RequestCount != uint64(len(suite.Cases)) {
			t.Fatalf("plan %q does not execute each member of %s once", plan.Name, suite.Key)
		}
	}
	return profiles
}

func TestBuiltinKimiRemediationPlans(t *testing.T) {
	repository, err := OpenCatalog(t.TempDir(), CatalogOptions{})
	if err != nil {
		t.Fatal(err)
	}
	plans, err := repository.ListPlans(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	counts := map[domain.Protocol]uint64{
		domain.ProtocolOpenAIChat:        8,
		domain.ProtocolAnthropicMessages: 14,
		domain.ProtocolOpenAIResponses:   4,
	}
	seen := map[domain.Protocol]bool{}
	stability := false
	for _, plan := range plans {
		if !strings.HasPrefix(plan.Name, "Kimi K3.1 Pro 渠道整改 · ") {
			continue
		}
		if !plan.Builtin || len(plan.Entries) != 1 {
			t.Fatalf("invalid remediation Plan: %+v", plan)
		}
		entry := plan.Entries[0]
		if entry.TargetKind == domain.PlanTargetCase {
			candidate, err := repository.GetTestCase(t.Context(), entry.TargetID)
			if err != nil || stability || plan.Protocol != domain.ProtocolOpenAIChat || candidate.Key != "k31.remediation.max_tokens_one" || entry.Load.Mode != domain.LoadFixedConcurrency || entry.Load.Concurrency != 1 || entry.Load.RequestCount != 10 {
				t.Fatalf("invalid dedicated stability Plan: %+v, %v", plan, err)
			}
			stability = true
			continue
		}
		suite, err := repository.GetSuite(t.Context(), entry.TargetID)
		if err != nil || seen[plan.Protocol] || suite.Protocol != plan.Protocol || suite.Key != string(plan.Protocol)+".kimi-k31-remediation" {
			t.Fatalf("invalid short-request Plan: %+v, %v", plan, err)
		}
		seen[plan.Protocol] = true
		if uint64(len(suite.Cases)) != counts[plan.Protocol] || entry.Load.Mode != domain.LoadSingle {
			t.Fatalf("unexpected short-request membership: %+v", suite)
		}
		for _, ref := range suite.Cases {
			candidate, err := repository.GetTestCase(t.Context(), ref.CaseID)
			if err != nil || !candidate.Enabled || candidate.ExecutionMode != domain.CaseExecutionAutomatic || !candidate.SupportsProtocol(plan.Protocol) {
				t.Fatalf("short-request Plan includes unavailable or opt-in Case: %+v, %v", ref, err)
			}
		}
	}
	if len(seen) != len(counts) || !stability {
		t.Fatalf("missing remediation plans: %v / stability=%t", seen, stability)
	}
}
