package suitebundle_test

import (
	"context"
	"encoding/json"
	"io/fs"
	"path/filepath"
	"strings"
	"testing"

	casebundle "github.com/894x/llm-test-studio/data/cases"
	suitebundle "github.com/894x/llm-test-studio/data/suites"
	"github.com/894x/llm-test-studio/internal/application/casecatalog"
	"github.com/894x/llm-test-studio/internal/application/suitecatalog"
	"github.com/894x/llm-test-studio/internal/domain"
	"github.com/894x/llm-test-studio/internal/testspec"
)

func TestBundledSuiteReferencesAndInputMappings(t *testing.T) {
	ctx := context.Background()
	root := t.TempDir()
	cases, err := casecatalog.New(casecatalog.Options{Builtin: casebundle.Bundle, UserRoot: filepath.Join(root, "cases")})
	if err != nil {
		t.Fatal(err)
	}
	caseEntries, err := cases.Entries(ctx)
	if err != nil {
		t.Fatal(err)
	}
	byID := map[string]domain.TestCase{}
	for _, entry := range caseEntries {
		byID[entry.TestCase.ID] = entry.TestCase
	}
	suites, err := suitecatalog.New(suitecatalog.Options{Builtin: suitebundle.Bundle, UserRoot: filepath.Join(root, "suites")})
	if err != nil {
		t.Fatal(err)
	}
	entries, err := suites.Entries(ctx)
	if err != nil {
		t.Fatal(err)
	}
	wantSuites, err := fs.Glob(suitebundle.Bundle, "*/*/suite.json")
	if err != nil {
		t.Fatal(err)
	}
	wantCases, err := fs.Glob(casebundle.Bundle, "*/*/case.json")
	if err != nil {
		t.Fatal(err)
	}
	if len(entries) != len(wantSuites) || len(byID) != len(wantCases) {
		t.Fatalf("loaded %d/%d Suites and %d/%d Cases", len(entries), len(wantSuites), len(byID), len(wantCases))
	}
	protocols := map[domain.Protocol]int{}
	for _, entry := range entries {
		suite := entry.Suite
		protocols[suite.Protocol]++
		before, _ := json.Marshal(suite)
		if len(suite.Cases) == 0 {
			t.Fatalf("empty bundled Suite %s", suite.Key)
		}
		supplied := map[string]json.RawMessage{}
		switch suite.Key {
		case "anthropic-messages.kimi-k31-remediation-video-url", "anthropic-messages.kimi-k31-remediation-video-url-recognize":
			supplied["video_url"] = json.RawMessage(`"https://example.test/test.mp4"`)
		case "openai-chat.kimi-k31-remediation-context":
			supplied["prompt_near"] = json.RawMessage(`"window admission fixture"`)
			supplied["prompt_over"] = json.RawMessage(`"window rejection fixture"`)
		}
		if len(supplied) > 0 {
			if _, _, err := suite.ResolveInputs(map[string]json.RawMessage{}); err == nil {
				t.Fatalf("%s must require explicit inputs", suite.Key)
			}
		}
		_, inputs, err := suite.ResolveInputs(supplied)
		if err != nil {
			t.Fatalf("%s inputs: %v", suite.Key, err)
		}
		for _, member := range suite.Cases {
			candidate, exists := byID[member.CaseID]
			if !exists || !candidate.SupportsProtocol(suite.Protocol) {
				t.Fatalf("%s has missing or cross-protocol member %s", suite.Key, member.CaseID)
			}
			if strings.Contains(suite.Key, ".kimi-k31-remediation") {
				if !candidate.Enabled || candidate.Default || !candidate.ExecutionMode.Runnable() {
					t.Fatalf("%s includes non-selectable or default remediation Case %s", suite.Key, candidate.Key)
				}
			}
			if strings.Contains(suite.Key, ".qwen4.") {
				if !candidate.Enabled || candidate.ExecutionMode != domain.CaseExecutionAutomatic {
					t.Fatalf("%s includes non-runnable Qwen 4 Case %s", suite.Key, candidate.Key)
				}
			}
			spec, err := candidate.SpecFor(suite.Protocol)
			if err != nil {
				t.Fatal(err)
			}
			if _, err := testspec.ValidateInputs(spec.Inputs, inputs[candidate.ID]); err != nil {
				t.Fatalf("%s / %s input binding: %v", suite.Key, candidate.Key, err)
			}
			for _, input := range suite.Inputs {
				for _, binding := range input.Bindings {
					if binding.CaseID == candidate.ID {
						if _, declared := spec.Inputs[binding.Input]; !declared {
							t.Fatalf("%s maps undeclared input %s", suite.Key, binding.Input)
						}
					}
				}
			}
		}
		for _, input := range suite.Inputs {
			if input.Key != "prompt" {
				continue
			}
			_, mapped, err := suite.ResolveInputs(map[string]json.RawMessage{"prompt": json.RawMessage(`"A cat walking in a garden"`)})
			if err != nil {
				t.Fatalf("%s prompt override: %v", suite.Key, err)
			}
			for _, binding := range input.Bindings {
				if string(mapped[binding.CaseID][binding.Input]) != `"A cat walking in a garden"` {
					t.Fatalf("%s lost explicit prompt mapping", suite.Key)
				}
			}
		}
		after, _ := json.Marshal(suite)
		if string(before) != string(after) {
			t.Fatalf("%s mutated by input resolution", suite.Key)
		}
	}
	if len(protocols) != 8 {
		t.Fatalf("bundled protocols = %v", protocols)
	}
	if protocols[domain.ProtocolWanVideo] != 5 {
		t.Fatalf("selectable Wan Suites = %d, want five shared scenarios", protocols[domain.ProtocolWanVideo])
	}
	membersBySuite := map[string]map[string]string{}
	for _, entry := range entries {
		members := map[string]string{}
		for _, ref := range entry.Suite.Cases {
			members[byID[ref.CaseID].Key] = ref.CaseID
		}
		membersBySuite[entry.Suite.Key] = members
	}
	for _, scenario := range []struct {
		key    string
		suites []string
	}{
		{key: "glm53.connectivity", suites: []string{
			"openai-chat.glm-5.3.connectivity", "openai-chat.glm-5.3-flash.connectivity",
			"openai-responses.glm-5.3.connectivity", "anthropic-messages.glm-5.3.connectivity",
		}},
		{key: "glm53.tools.roundtrip", suites: []string{
			"openai-chat.glm-5.3.basic", "openai-chat.glm-5.3-flash.basic",
			"openai-responses.glm-5.3.basic", "anthropic-messages.glm-5.3.basic",
		}},
		{key: "ds41.connectivity", suites: []string{
			"openai-chat.deepseek-flash.connectivity", "openai-responses.deepseek-flash.connectivity",
			"anthropic-messages.deepseek-flash.connectivity",
		}},
		{key: "ds41.tools.roundtrip", suites: []string{
			"openai-chat.deepseek-flash.basic", "openai-responses.deepseek-flash.basic",
			"anthropic-messages.deepseek-flash.basic",
		}},
	} {
		want := membersBySuite[scenario.suites[0]][scenario.key]
		for _, suite := range scenario.suites {
			if got := membersBySuite[suite][scenario.key]; got == "" || got != want {
				t.Fatalf("%s uses %q for %s, want shared Case %q", suite, got, scenario.key, want)
			}
		}
	}
	// Scenario membership stays authored; model/channel binding happens once at Run start.
	for _, profile := range []struct{ prefix, automatic, complete string }{
		{"openai-chat.glm-5.3", ".automatic-regression", ".complete"},
		{"minimax-video.MiniMax-H3", ".automatic-regression", ""},
		{"wan-video.wan3.0-video", ".automatic", ""},
	} {
		groups := map[string]map[string]bool{}
		for _, entry := range entries {
			suite := entry.Suite
			if suite.Key != profile.prefix && !strings.HasPrefix(suite.Key, profile.prefix+".") {
				continue
			}
			members := map[string]bool{}
			for _, ref := range suite.Cases {
				candidate := byID[ref.CaseID]
				members[candidate.Key] = true
				isRunnable := strings.HasSuffix(suite.Key, ".connectivity") || strings.HasSuffix(suite.Key, profile.automatic)
				if isRunnable && (!candidate.Enabled || candidate.ExecutionMode != domain.CaseExecutionAutomatic) {
					t.Fatalf("%s includes non-runnable %s", suite.Key, candidate.Key)
				}
			}
			groups[strings.TrimPrefix(suite.Key, profile.prefix)] = members
		}
		for _, suffix := range []string{".connectivity", ".basic", profile.automatic, profile.complete} {
			if len(groups[suffix]) == 0 {
				t.Fatalf("missing %s%s", profile.prefix, suffix)
			}
		}
		for _, pair := range [][2]string{{".connectivity", ".basic"}, {profile.automatic, profile.complete}, {".basic", profile.complete}} {
			for key := range groups[pair[0]] {
				if !groups[pair[1]][key] {
					t.Fatalf("%s%s is missing %s from %s", profile.prefix, pair[1], key, pair[0])
				}
			}
		}
	}
}
