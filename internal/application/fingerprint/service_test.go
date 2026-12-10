package fingerprint

import (
	"bytes"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"testing"
	"time"

	fingerprintbundle "github.com/894x/llm-test-studio/data/fingerprints"
	"github.com/894x/llm-test-studio/internal/application/reporting"
	"github.com/894x/llm-test-studio/internal/domain"
	"github.com/894x/llm-test-studio/internal/testspec"
)

func TestBuiltinPairsIgnoreWorkspaceOverrides(t *testing.T) {
	service, err := v3TestService(t, t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	bundled, err := service.Snapshot()
	if err != nil {
		t.Fatal(err)
	}
	modelCount := len(bundled.References)
	if modelCount < 2 || len(bundled.BuiltinPairs) != modelCount*(modelCount-1)/2 {
		t.Fatalf("unexpected number of built-in pairs: %d for %d models", len(bundled.BuiltinPairs), modelCount)
	}

	writeEmptyReference(t, service.path, service)
	workspace, err := service.Snapshot()
	if err != nil {
		t.Fatal(err)
	}
	if workspace.ReferenceSamples != 0 || !reflect.DeepEqual(workspace.BuiltinPairs, bundled.BuiltinPairs) {
		t.Fatal("the built-in comparison changed with the workspace reference")
	}
}

func TestCandidateRanksShareTheDisplayedScore(t *testing.T) {
	candidates := []CandidateScore{
		{Model: "lower", Similarity: 84},
		{Model: "similar", Similarity: 91.01},
		{Model: "higher", Similarity: 91.04},
	}
	rankCandidates(candidates)
	if candidates[0].Model != "higher" || candidates[0].Rank != 1 || candidates[1].Rank != 1 || candidates[2].Rank != 3 {
		t.Fatalf("incorrect order or tie: %+v", candidates)
	}
}

func TestV2WithoutReferencesDoesNotUseArchivedReferences(t *testing.T) {
	root := t.TempDir()
	service := v2TestService(t, root)
	writeEmptyReference(t, service.path, service)
	service.bundled = []Snapshot{}
	library, err := service.Snapshot()
	if err != nil || library.LibraryVersion != "2" || library.ReferenceSamples != 0 || len(library.References) != 1 {
		t.Fatalf("V2 should start with an empty reference: profile=%+v err=%v", library.Profile, err)
	}
	expected := map[string]int{
		"preferences": 12, "wording": 10, "boundaries": 10, "decision_strategy": 6,
		"instructions": 4, "code": 3, "reasoning": 3,
	}
	for _, probe := range library.Probes {
		expected[probe.Category]--
	}
	for category, difference := range expected {
		if difference != 0 {
			t.Errorf("V2 category %q differs by %d probes", category, difference)
		}
	}

	current := samplingReport(t, service.referenceLibrary, 2, "A")
	result, err := service.Inspect(t.Context(), current, false)
	if err != nil || !result.Complete || result.ValidSamples != 240 || len(result.Candidates) != 0 ||
		result.Reference.LibraryVersion != "2" || !result.CanRecord {
		t.Fatalf("V2 should expose samples without a cross-version score: profile=%+v err=%v", result.Reference.Profile, err)
	}
	recorded, err := service.Inspect(t.Context(), current, true)
	if err != nil || !recorded.Recorded || recorded.Reference.ReferenceSamples != 240 {
		t.Fatalf("V2 sample should create its own state: profile=%+v err=%v", recorded.Reference.Profile, err)
	}

}

func TestV3ProbeReplacementsPreservePositionsAndCategories(t *testing.T) {
	service, err := v3TestService(t, t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	v2 := service.historical[fingerprintbundle.SuiteID]
	replaced := map[int]bool{7: true, 12: true, 15: true, 16: true, 18: true, 22: true, 27: true, 28: true, 45: true}
	for index, oldProbe := range v2.probes {
		number := index + 1
		probe := service.probes[index]
		if !replaced[number] {
			if probe != oldProbe {
				t.Errorf("V3 probe %02d should reuse %s, got %s", number, oldProbe.ID, probe.ID)
			}
			continue
		}
		wantID := fmt.Sprintf("89400000-2026-5f30-8000-%012d", number)
		matches := probe.ID == wantID && probe.Category == oldProbe.Category && probe.Prompt != oldProbe.Prompt
		if !matches {
			t.Errorf("V3 probe %02d did not replace %s in category %s", number, oldProbe.ID, oldProbe.Category)
		}
	}
}

func TestArchivedV1ReportUsesOnlyV1References(t *testing.T) {
	service := v2TestService(t, t.TempDir())
	archived := service.historical[fingerprintbundle.ArchivedSuiteID]
	archive := samplingReport(t, archived, 1, "A")
	result, err := service.Inspect(t.Context(), archive, true)
	if err != nil || !result.Compatible || !result.Complete || result.ValidSamples != 240 ||
		result.Reference.LibraryVersion != "1" || result.CanRecord || result.Recorded || len(result.Candidates) != 2 {
		t.Fatalf("unexpected archived report comparison: %+v, %v", result.Candidates, err)
	}
	referenceSizes := map[string]int{}
	for _, candidate := range result.Candidates {
		referenceSizes[candidate.Model] = candidate.ReferenceSamples
		if len(candidate.CategorySimilarity) != 6 {
			t.Fatalf("expected six V1 categories: %+v", candidate)
		}
	}
	if referenceSizes["deepseek-flash"] != 960 || referenceSizes["kimi-k3.1-pro"] != 240 {
		t.Fatalf("incorrect archived baselines: %v", referenceSizes)
	}
	if _, err := os.Stat(archived.path); !os.IsNotExist(err) {
		t.Fatalf("reading an archived report wrote a baseline: %v", err)
	}

	writeEmptyReference(t, service.path, service)
	service.bundled = []Snapshot{}
	current := samplingReport(t, service.referenceLibrary, 2, "A")
	active, err := service.Inspect(t.Context(), current, false)
	if err != nil || !active.Compatible || active.Reference.LibraryVersion != "2" || len(active.Candidates) != 0 {
		t.Fatalf("V2 must not compare against V1 references: %+v, %v", active.Candidates, err)
	}
	archive.Report.PlanSnapshot.Entries[0].CaseDefinitions[0] = current.Report.PlanSnapshot.Entries[0].CaseDefinitions[0]
	mixed, err := service.Inspect(t.Context(), archive, false)
	if err != nil || mixed.Compatible || len(mixed.Candidates) != 0 {
		t.Fatalf("mixed probe versions must not be scored: %+v, %v", mixed.Candidates, err)
	}
}

func TestV2RanksAllBundledOfficialBaselines(t *testing.T) {
	service := v2TestService(t, t.TempDir())
	library, err := service.Snapshot()
	if err != nil {
		t.Fatal(err)
	}
	var kimi Snapshot
	for _, reference := range library.References {
		if reference.Model == "kimi-k3" {
			kimi = reference
		}
	}
	if kimi.LibraryVersion != "2" || kimi.ReferenceSamples != 240 || len(kimi.Probes) != 48 {
		t.Fatalf("expected 240 V2 Kimi K3 samples: %+v", kimi.Profile)
	}

	report := samplingReport(t, service.referenceLibrary, 1, "A")
	const labels = "ABCD?"
	for index, probe := range kimi.Probes {
		requestIndex := index * kimi.SamplesPerProbe
		for choice, count := range probe.Counts {
			for range count {
				sample := &report.RequestResults[requestIndex]
				if sample.CaseID != probe.ID {
					t.Fatalf("bundled reference probe %q did not match report probe %q", probe.ID, sample.CaseID)
				}
				answer := string(labels[choice])
				sample.Observation.Text = &answer
				requestIndex++
			}
		}
	}
	result, err := service.Inspect(t.Context(), report, false)
	validResult := result.Complete && result.Compatible && len(result.Candidates) == len(library.References)
	if err != nil || !validResult {
		t.Fatalf("expected all %d V2 candidates: %+v, %v", len(library.References), result.Candidates, err)
	}
	scores := map[string]CandidateScore{}
	for _, candidate := range result.Candidates {
		scores[candidate.Model] = candidate
	}
	for _, reference := range library.References {
		if scores[reference.Model].ReferenceSamples != reference.ReferenceSamples {
			t.Errorf("missing or incomplete score for %q", reference.Model)
		}
	}
	kimiScore := scores["kimi-k3"]
	proScore := scores["kimi-k3.1-pro"]
	deepSeekScore := scores["deepseek-flash"]
	if kimiScore.Rank != 1 || kimiScore.Similarity != 100 || kimiScore.ReferenceSamples != 240 ||
		proScore.ReferenceSamples != 240 || proScore.Similarity >= kimiScore.Similarity ||
		deepSeekScore.ReferenceSamples != 240 || deepSeekScore.Similarity >= kimiScore.Similarity {
		t.Fatalf("unexpected V2 candidate ranking: %+v", result.Candidates)
	}
}

func TestReferenceFromArchivedReports(t *testing.T) {
	root := t.TempDir()
	service, err := v3TestService(t, root)
	if err != nil {
		t.Fatal(err)
	}
	writeEmptyReference(t, service.path, service)
	empty, err := service.Snapshot()
	if err != nil || len(empty.Probes) != 96 || empty.ReferenceSamples != 0 {
		t.Fatalf("empty reference: %+v, %v", empty.Profile, err)
	}
	detail := samplingReport(t, service.referenceLibrary, 1, " b. ")
	look, err := service.Inspect(t.Context(), detail, false)
	if err != nil || !look.CanRecord || look.ValidSamples != 480 {
		t.Fatalf("complete official sample: %+v, %v", look, err)
	}
	saved, err := service.Inspect(t.Context(), detail, true)
	if err != nil || !saved.Recorded || saved.Reference.ReferenceSamples != 480 {
		t.Fatalf("record official sample: %+v, %v", saved, err)
	}
	again, err := service.Inspect(t.Context(), detail, true)
	if err != nil || !again.Recorded || again.Reference.ReferenceSamples != 480 {
		t.Fatalf("idempotent record: %+v, %v", again, err)
	}
	batchesNeeded := service.profile.ReferenceSamplesPerProbe / service.profile.SamplesPerProbe
	for run := 2; run <= batchesNeeded; run++ {
		if _, err := service.Inspect(t.Context(), samplingReport(t, service.referenceLibrary, run, "B"), true); err != nil {
			t.Fatal(err)
		}
	}
	reopened, err := v3TestService(t, root)
	if err != nil {
		t.Fatal(err)
	}
	reference, err := reopened.Snapshot()
	perProbe := service.profile.ReferenceSamplesPerProbe
	if err != nil || reference.ReferenceSamples != len(service.probes)*perProbe || reference.Probes[0].Counts != (Counts{1: perProbe}) {
		t.Fatalf("reopened reference: %+v, %v", reference.Profile, err)
	}
	compare := samplingReport(t, service.referenceLibrary, 5, "B")
	compare.Report.PlanSnapshot.Channel.BaseURL = "https://example.test/chat/completions"
	compare.Report.PlanSnapshot.Entries[0].Load.Concurrency = 12
	same, err := reopened.Inspect(t.Context(), compare, true)
	if err != nil || same.Official || same.CanRecord || same.Recorded || same.Similarity == nil || *same.Similarity != 100 {
		t.Fatalf("matching channel sample: %+v, %v", same, err)
	}
	if len(same.CategorySimilarity) != 7 {
		t.Fatalf("expected seven channel radar axes, got %v", same.CategorySimilarity)
	}
	for _, axis := range same.CategorySimilarity {
		if axis.Score != 100 {
			t.Fatalf("expected perfect category similarity, got %+v", axis)
		}
	}
	compare = samplingReport(t, service.referenceLibrary, 6, "A")
	different, err := reopened.Inspect(t.Context(), compare, false)
	if err != nil || different.Similarity == nil || *different.Similarity != 0 {
		t.Fatalf("disjoint sample: %+v, %v", different, err)
	}
	alternate := reference.Snapshot
	alternate.Model = "synthetic-reference"
	for i := range alternate.Probes {
		alternate.Probes[i].Counts = Counts{perProbe}
	}
	reopened.bundled = []Snapshot{alternate}
	ranked, err := reopened.Inspect(t.Context(), compare, false)
	if err != nil || len(ranked.Candidates) != 2 || ranked.Candidates[0].Model != alternate.Model ||
		ranked.Candidates[0].Similarity != 100 || ranked.Candidates[1].Similarity != 0 {
		t.Fatalf("same archived samples should be ranked against both V3 references: %+v, %v", ranked.Candidates, err)
	}
}

func TestPartialArchivedReportComparesOnlyCoveredProbes(t *testing.T) {
	root := t.TempDir()
	service, err := v3TestService(t, root)
	if err != nil {
		t.Fatal(err)
	}
	writeEmptyReference(t, service.path, service)
	batchesNeeded := service.profile.ReferenceSamplesPerProbe / service.profile.SamplesPerProbe
	for run := 1; run <= batchesNeeded; run++ {
		if _, err := service.Inspect(t.Context(), samplingReport(t, service.referenceLibrary, run, "B"), true); err != nil {
			t.Fatal(err)
		}
	}

	detail := samplingReport(t, service.referenceLibrary, 5, "B")
	requests := detail.RequestResults
	detail.RequestResults = requests[:3]
	for _, status := range []domain.RunStatus{domain.RunCancelled, domain.RunFailed, domain.RunCompleted} {
		t.Run(string(status), func(t *testing.T) {
			detail.Report.RunStatus = status
			result, err := service.Inspect(t.Context(), detail, true)
			if err != nil || !result.Compatible || result.Complete || result.CanRecord || result.Recorded ||
				result.ValidSamples != 3 || result.Similarity == nil || *result.Similarity != 100 ||
				len(result.CategorySimilarity) != 1 || result.CategorySimilarity[0].Score != 100 ||
				result.CategorySimilarity[0].Category != service.probes[0].Category {
				t.Fatalf("unexpected partial comparison: %+v, %v", result, err)
			}
		})
	}

	detail.Report.RunStatus = domain.RunCancelled
	detail.RequestResults = nil
	empty, err := service.Inspect(t.Context(), detail, false)
	if err != nil || !empty.Compatible || empty.Similarity != nil || len(empty.Candidates) != 0 {
		t.Fatalf("empty archive should have no comparison: %+v, %v", empty, err)
	}
}

func TestRejectsIncompatibleOrIncompleteReportAndCorruptReference(t *testing.T) {
	root := t.TempDir()
	service, err := v3TestService(t, root)
	if err != nil {
		t.Fatal(err)
	}
	writeEmptyReference(t, service.path, service)
	detail := samplingReport(t, service.referenceLibrary, 1, "A。。")
	detail.RequestResults[0].Observation.Response = json.RawMessage(`{"choices":[{"finish_reason":"length"}]}`)
	detail.RequestResults[1].Dimensions["phase"] = "warmup"
	incomplete, err := service.Inspect(t.Context(), detail, true)
	if err != nil || !incomplete.Compatible || incomplete.Complete || incomplete.CanRecord || incomplete.ValidSamples != 478 ||
		incomplete.ProbeCounts[service.probes[0].ID] != (Counts{4: 3}) {
		t.Fatalf("incomplete sample: compatible=%v complete=%v valid=%d count=%v, %v",
			incomplete.Compatible, incomplete.Complete, incomplete.ValidSamples,
			incomplete.ProbeCounts[service.probes[0].ID], err)
	}
	entry := &detail.Report.PlanSnapshot.Entries[0]
	entry.CaseDefinitions[0].Definitions["openai-chat"] = json.RawMessage(`{"changed":true}`)
	changed, err := service.Inspect(t.Context(), detail, true)
	if err != nil || changed.Compatible || changed.CanRecord {
		t.Fatalf("changed case accepted: %+v, %v", changed, err)
	}
	if current, err := service.Snapshot(); err != nil || current.ReferenceSamples != 0 {
		t.Fatalf("reference unexpectedly changed: %d samples, %v", current.ReferenceSamples, err)
	}
	bad := []byte(`{"batches":[]}`)
	if err := os.WriteFile(service.path, bad, 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err := service.Snapshot(); err == nil {
		t.Fatal("accepted missing schema and digest")
	}
	after, err := os.ReadFile(service.path)
	if err != nil || !bytes.Equal(after, bad) {
		t.Fatalf("reference changed on rejection: %s, %v", after, err)
	}
}

func v2TestService(t *testing.T, root string) *Service {
	t.Helper()
	service, err := New(root)
	if err != nil {
		t.Fatal(err)
	}
	service.referenceLibrary = service.historical[fingerprintbundle.SuiteID]
	return service
}

func writeEmptyReference(t *testing.T, path string, service *Service) {
	t.Helper()
	raw, err := json.Marshal(state{
		SchemaVersion: stateSchema, ProfileDigest: service.profileDigest, Batches: []batch{},
	})
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, raw, 0o600); err != nil {
		t.Fatal(err)
	}
}

func samplingReport(t *testing.T, library *referenceLibrary, run int, answer string) reporting.Detail {
	t.Helper()
	runID := fmt.Sprintf("755c96c4-ba6b-434a-85d3-%012d", run)
	entry := domain.RunEntrySnapshot{
		EntryID: "local-test-entry", TargetID: library.profile.SuiteID,
		Load: domain.LoadProfile{
			Mode: domain.LoadFixedConcurrency, Concurrency: 1,
			RequestCount: uint64(len(library.probes) * library.profile.SamplesPerProbe),
		},
		CaseDefinitions: []domain.TestCase{},
	}
	results := []domain.Result{}
	for _, probe := range library.probes {
		entry.CaseDefinitions = append(entry.CaseDefinitions, domain.TestCase{
			EntityMeta: domain.EntityMeta{ID: probe.ID}, Definitions: map[domain.Protocol]json.RawMessage{
				library.profile.Protocol: bytes.Clone(library.specs[probe.ID]),
			},
		})
		for range library.profile.SamplesPerProbe {
			status := 200
			results = append(results, domain.Result{
				EntryID: entry.EntryID, CaseID: probe.ID, RunID: runID,
				ExecutionStatus: domain.ExecutionCompleted, Dimensions: map[string]string{"phase": "measured"},
				Observation: &testspec.Observation{
					HTTPStatus: &status, Text: &answer,
					Response: json.RawMessage(`{"choices":[{"finish_reason":"stop"}]}`),
				},
			})
		}
	}
	return reporting.Detail{
		Source: reporting.SourceRun, RequestResults: results,
		Report: domain.Report{
			ID: runID, RunID: runID, RunStatus: domain.RunCompleted,
			Protocol: domain.Protocol("openai-chat"), GeneratedAt: time.Now().UTC(),
			PlanSnapshot: domain.RunSnapshot{
				Channel: domain.ChannelSnapshot{
					BaseURL: library.profile.Endpoint, Protocol: library.profile.Protocol,
					UpstreamModelName: library.profile.Model,
				},
				Entries: []domain.RunEntrySnapshot{entry},
			},
		},
	}
}

func v3TestService(t *testing.T, root string) (*Service, error) {
	t.Helper()
	service, err := New(root)
	if err == nil {
		service.referenceLibrary = service.historical[fingerprintbundle.V3SuiteID]
	}
	return service, err
}

func TestV4SamplingAndInheritedReferences(t *testing.T) {
	service, err := New(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	view, err := service.Snapshot()
	if err != nil {
		t.Fatal(err)
	}
	if view.LibraryVersion != "4" || view.SamplesPerProbe != 10 || len(view.Probes) != 96 {
		t.Fatalf("expected 96 × 10 default, got %+v", view.Profile)
	}
	v3 := service.historical[fingerprintbundle.V3SuiteID]
	legacy, err := v3.Snapshot()
	if err != nil {
		t.Fatal(err)
	}
	if len(view.References) != 6 || !reflect.DeepEqual(view.BuiltinPairs, legacy.BuiltinPairs) {
		t.Fatal("lost inherited comparison")
	}
	if len(view.BuiltinReferences) != 6 || !reflect.DeepEqual(view.BuiltinReferences, legacy.BuiltinReferences) {
		t.Fatal("lost V3 provenance for the built-in comparison")
	}
	for _, reference := range view.BuiltinReferences {
		if reference.SourceVersion != "3" || reference.ReferenceSamples != 480 {
			t.Fatalf("incorrect bundled reference: %+v", reference)
		}
	}
	for i, reference := range view.References {
		if reference.ReferenceSourceVersion != "3" || reference.ReferenceSamples != 480 || !reflect.DeepEqual(reference.Probes, legacy.References[i].Probes) {
			t.Fatalf("reference %s inflated or changed V3 counts", reference.Model)
		}
	}
	historical, err := service.Inspect(t.Context(), samplingReport(t, v3, 1, "B"), false)
	if err != nil || !historical.Complete || historical.ValidSamples != 480 || historical.Reference.LibraryVersion != "3" {
		t.Fatalf("V3 archive no longer works: %v", err)
	}
	run := samplingReport(t, service.referenceLibrary, 2, "A")
	full, err := service.Inspect(t.Context(), run, false)
	if err != nil || !full.Complete || full.ValidSamples != 960 || len(full.Candidates) != 6 || !full.CanRecord {
		t.Fatalf("V4 complete run: complete=%t samples=%d candidates=%d canRecord=%t err=%v", full.Complete, full.ValidSamples, len(full.Candidates), full.CanRecord, err)
	}
	short := run
	short.RequestResults = run.RequestResults[1:]
	partial, err := service.Inspect(t.Context(), short, true)
	if err != nil || partial.Complete || partial.ValidSamples != 959 || partial.Recorded {
		t.Fatalf("V4 incomplete sample: %v", err)
	}
	saved, err := service.Inspect(t.Context(), run, true)
	recordedPrimary := saved.Recorded && saved.RecordedModel == service.profile.Model
	if err != nil || !recordedPrimary || saved.Reference.ReferenceSamples != 960 || len(saved.Candidates) != 5 {
		t.Fatalf("local V4 reference not saved or compared against itself: %v", err)
	}
	reopened, err := New(filepath.Dir(service.path))
	if err != nil {
		t.Fatal(err)
	}
	savedView, err := reopened.Snapshot()
	if err != nil || savedView.ReferenceSamples != 960 || !reflect.DeepEqual(savedView.BuiltinPairs, legacy.BuiltinPairs) {
		t.Fatalf("reopen lost V4 reference or changed built-in matrix: %v", err)
	}
	untouched, err := v3.Snapshot()
	if err != nil || !reflect.DeepEqual(untouched, legacy) {
		t.Fatalf("V3 library was changed: %v", err)
	}
}

func TestV4SecondaryReferenceRequiresFullAlignedOfficialRun(t *testing.T) {
	root := t.TempDir()
	service, err := New(root)
	if err != nil {
		t.Fatal(err)
	}
	legacy, err := service.Snapshot()
	if err != nil {
		t.Fatal(err)
	}

	recordedReports := make([]reporting.Detail, 0, len(legacy.References)-1)
	for _, reference := range legacy.References[1:] {
		t.Run(reference.Model, func(t *testing.T) {
			run := samplingReport(t, service.referenceLibrary, 17, "A")
			channel := &run.Report.PlanSnapshot.Channel
			channel.UpstreamModelName = reference.Model
			channel.BaseURL = reference.Endpoint
			check := func(detail reporting.Detail, record, official, recorded bool) Inspection {
				t.Helper()
				result, err := service.Inspect(t.Context(), detail, record)
				if err != nil || !result.Compatible || result.Official != official || result.Recorded != recorded {
					t.Fatalf("compatible=%t official=%t recorded=%t err=%v", result.Compatible, result.Official, result.Recorded, err)
				}
				expectedModel := ""
				if recorded {
					expectedModel = reference.Model
				}
				if result.RecordedModel != expectedModel {
					t.Fatalf("recorded model = %q, want %q", result.RecordedModel, expectedModel)
				}
				return result
			}
			check(run, true, false, false) // Generic requests do not match the official sampling profile.
			sampling, err := fingerprintbundle.ModelSampling(reference.SuiteID, reference.Model)
			if err != nil || !sampling.Enabled() {
				t.Fatalf("missing official sampling profile: %v", err)
			}
			for _, item := range run.Report.PlanSnapshot.Entries[0].CaseDefinitions {
				original := item.Definitions[domain.ProtocolOpenAIChat]
				aligned, err := sampling.Apply(original)
				if err != nil {
					t.Fatal(err)
				}
				item.Definitions[domain.ProtocolOpenAIChat] = aligned
			}
			channel.BaseURL = "https://relay.example.test/v1/chat/completions"
			check(run, true, false, false)
			channel.BaseURL = reference.Endpoint + "?proxy_override=true"
			check(run, true, false, false)
			channel.BaseURL = reference.Endpoint
			short := run
			short.RequestResults = run.RequestResults[1:]
			if result := check(short, true, true, false); result.CanRecord || result.ValidSamples != 959 {
				t.Fatal("an incomplete run must not create a V4 reference")
			}
			if !check(run, false, true, false).CanRecord {
				t.Fatal("the full official run cannot be added")
			}
			for _, candidate := range check(run, true, true, true).Candidates {
				if candidate.Model == reference.Model {
					t.Fatal("reference was compared to itself")
				}
			}
			check(run, true, true, true) // Re-recording the same run is idempotent.
			recordedReports = append(recordedReports, run)
		})
	}

	reopened, err := New(root)
	if err != nil {
		t.Fatal(err)
	}
	view, err := reopened.Snapshot()
	if err != nil {
		t.Fatal(err)
	}
	for i, reference := range view.References[1:] {
		if reference.ReferenceSamples != 960 || reference.ReferenceBatches != 1 || reference.ReferenceSourceVersion != "" {
			t.Fatalf("%s did not retain its own V4 baseline: %d samples", reference.Model, reference.ReferenceSamples)
		}
		if reference.Model != legacy.References[i+1].Model || reference.Probes[0].Counts != (Counts{10}) {
			t.Fatalf("%s counts did not come from the V4 run", reference.Model)
		}
	}
	for _, report := range recordedReports {
		inspection, err := reopened.Inspect(t.Context(), report, false)
		model := report.Report.PlanSnapshot.Channel.UpstreamModelName
		if err != nil || !inspection.Recorded || inspection.RecordedModel != model {
			t.Fatalf("reopened recording for %s: recorded=%t model=%q err=%v", model, inspection.Recorded, inspection.RecordedModel, err)
		}
		for _, candidate := range inspection.Candidates {
			if candidate.Model == model {
				t.Fatalf("reopened reference compared to its own recording: %s", model)
			}
		}
	}
	observation := samplingReport(t, reopened.referenceLibrary, 100, "A")
	result, err := reopened.Inspect(t.Context(), observation, false)
	if err != nil || len(result.Candidates) != 6 {
		t.Fatalf("read V4 comparison: %v", err)
	}
	for _, candidate := range result.Candidates {
		if candidate.Model != reopened.profile.Model && (candidate.ReferenceSamples != 960 || candidate.Similarity != 100) {
			t.Fatalf("comparison did not use the collected V4 reference: %+v", candidate)
		}
	}
	if view.ReferenceSamples != 480 || !reflect.DeepEqual(view.BuiltinPairs, legacy.BuiltinPairs) {
		t.Fatal("upgrading a reference changed the untouched primary or the bundled matrix")
	}
	if !reflect.DeepEqual(view.BuiltinReferences, legacy.BuiltinReferences) {
		t.Fatal("upgrading a local reference changed the bundled baseline provenance")
	}
}

func TestV4RejectsUnsupportedSecondaryReferenceWithoutMutation(t *testing.T) {
	root := t.TempDir()
	service, err := New(root)
	if err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(root, "kimi-k3.1-pro-v4.json")
	raw := []byte(`{"schema_version":99,"profile_digest":"unknown","batches":[]}`)
	if err := os.WriteFile(path, raw, 0600); err != nil {
		t.Fatal(err)
	}
	if _, err := service.Snapshot(); err == nil {
		t.Fatal("unsupported V4 state did not stop the reference read")
	}
	if _, err := service.Inspect(t.Context(), samplingReport(t, service.referenceLibrary, 49, "A"), true); err == nil {
		t.Fatal("unsupported V4 state did not stop recording")
	}
	remaining, err := os.ReadFile(path)
	if err != nil || !bytes.Equal(remaining, raw) {
		t.Fatalf("unsupported V4 state was altered: %v", err)
	}
	if _, err := os.Stat(service.path); !os.IsNotExist(err) {
		t.Fatalf("primary reference write was not blocked: %v", err)
	}
}
