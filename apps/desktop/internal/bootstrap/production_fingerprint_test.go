package bootstrap

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/894x/llm-test-studio/apps/desktop/internal/bridge"
	fingerprintbundle "github.com/894x/llm-test-studio/data/fingerprints"
	"github.com/894x/llm-test-studio/internal/application/catalog"
	"github.com/894x/llm-test-studio/internal/application/fingerprint"
	"github.com/894x/llm-test-studio/internal/application/jobs"
	"github.com/894x/llm-test-studio/internal/application/runs"
	"github.com/894x/llm-test-studio/internal/credentials"
	"github.com/894x/llm-test-studio/internal/domain"
	"github.com/894x/llm-test-studio/internal/jobcontract"
	"github.com/894x/llm-test-studio/internal/persistence/sqlite"
)

func TestProductionFingerprintV2Runs48ProbesFiveTimesOnLoopback(t *testing.T) {
	for _, model := range []string{"kimi-k3.1-pro", "glm-5.3", "glm-5.3-flash"} {
		t.Run(model, func(t *testing.T) {
			testProductionFingerprintOnLoopback(
				t,
				"2",
				fingerprintbundle.PlanID,
				48,
				model,
			)
		})
	}
}

func TestProductionFingerprintV3Runs96ProbesFiveTimesOnLoopback(t *testing.T) {
	t.Run("default parameters", func(t *testing.T) {
		testProductionFingerprintOnLoopback(t,
			"3",
			fingerprintbundle.V3PlanID,
			96,
			"local-fingerprint",
		)
	})
	t.Run("Kimi parameters", func(t *testing.T) {
		testProductionFingerprintOnLoopback(t,
			"3",
			fingerprintbundle.V3PlanID,
			96,
			"kimi-k3.1-pro",
		)
	})
	t.Run("GLM parameters", func(t *testing.T) {
		testProductionFingerprintOnLoopback(
			t,
			"3",
			fingerprintbundle.V3PlanID,
			96,
			"glm-5.4",
		)
	})
}

func TestProductionFingerprintV4Runs96ProbesTenTimesOnLoopback(t *testing.T) {
	for _, model := range []string{"deepseek-flash", "deepseek-v4-pro", "kimi-k3.1-pro", "MiniMax-M4", "MiniMax-M3", "qwen4-max", "qwen3.8-max"} {
		t.Run(model, func(t *testing.T) {
			testProductionFingerprintOnLoopback(t, "4", fingerprintbundle.V4PlanID, 96, model)
		})
	}
}

func testProductionFingerprintOnLoopback(
	t *testing.T,
	version, planID string,
	probeCount int,
	model string,
) {
	t.Helper()
	repeats := 5
	if version == "4" {
		repeats = 10
	}
	var mu sync.Mutex
	observed := map[string]int{}
	provider := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		var body struct {
			Messages []struct {
				Role    string `json:"role"`
				Content string `json:"content"`
			} `json:"messages"`
			Thinking *struct {
				Type string `json:"type"`
			} `json:"thinking"`
			Stream              *bool  `json:"stream"`
			Model               string `json:"model"`
			MaxTokens           *int   `json:"max_tokens"`
			ReasoningEffort     string `json:"reasoning_effort"`
			MaxCompletionTokens *int   `json:"max_completion_tokens"`
			ReasoningSplit      *bool  `json:"reasoning_split"`
		}
		err := json.NewDecoder(request.Body).Decode(&body)
		validBody := body.Stream != nil && !*body.Stream && body.Model == model &&
			len(body.Messages) == 1 && body.Messages[0].Role == "user"
		if err != nil || !validBody {
			t.Errorf("unexpected fingerprint request: %v", err)
			http.Error(writer, "unexpected request", http.StatusBadRequest)
			return
		}
		switch {
		case strings.HasPrefix(model, "kimi-"):
			aligned := body.ReasoningEffort == "low" && body.MaxCompletionTokens != nil &&
				*body.MaxCompletionTokens == 2048 && body.MaxTokens == nil && body.Thinking == nil && body.ReasoningSplit == nil
			if !aligned {
				t.Error("Kimi request did not use the official sampling options")
			}
		case model == "MiniMax-M4":
			aligned := body.ReasoningEffort == "low" && body.MaxCompletionTokens != nil &&
				*body.MaxCompletionTokens == 2048 && body.MaxTokens == nil && body.Thinking == nil && body.ReasoningSplit == nil
			if !aligned {
				t.Error("MiniMax-M4 request did not use the official sampling options")
			}
		case model == "MiniMax-M3":
			aligned := body.ReasoningEffort == "low" && body.MaxCompletionTokens != nil &&
				*body.MaxCompletionTokens == 2048 && body.MaxTokens == nil && body.Thinking == nil &&
				body.ReasoningSplit != nil && *body.ReasoningSplit
			if !aligned {
				t.Error("MiniMax-M3 request did not use the official sampling options")
			}
		case strings.HasPrefix(model, "qwen"):
			aligned := body.ReasoningEffort == "low" && body.MaxTokens != nil && *body.MaxTokens == 2048 &&
				body.MaxCompletionTokens == nil && body.Thinking == nil && body.ReasoningSplit == nil
			if !aligned {
				t.Error("Qwen request did not use the official sampling options")
			}
		case strings.HasPrefix(model, "glm-") || model == "deepseek-v4-pro" || (version == "4" && model == "deepseek-flash"):
			aligned := body.ReasoningEffort == "low" && body.MaxTokens != nil && *body.MaxTokens == 2048 &&
				body.MaxCompletionTokens == nil && body.Thinking != nil && body.Thinking.Type == "enabled" && body.ReasoningSplit == nil
			if !aligned {
				t.Errorf("%s request did not use the official sampling options", model)
			}
		default:
			valid := body.MaxTokens != nil && *body.MaxTokens == 64 &&
				body.Thinking != nil && body.Thinking.Type == "disabled" && body.ReasoningSplit == nil
			if !valid {
				t.Error("default probe request lost its authored options")
			}
		}
		mu.Lock()
		observed[body.Messages[0].Content]++
		mu.Unlock()
		writer.Header().Set("Content-Type", "application/json")
		_, _ = io.WriteString(writer, `{"id":"local","object":"chat.completion","model":"local-fingerprint",`+
			`"choices":[{"index":0,"message":{"role":"assistant","content":"A"},"finish_reason":"stop"}],`+
			`"usage":{"prompt_tokens":40,"completion_tokens":1,"total_tokens":41}}`)
	}))
	defer provider.Close()

	transport := &http.Transport{
		DialContext: func(ctx context.Context, network, address string) (net.Conn, error) {
			if address != provider.Listener.Addr().String() {
				return nil, fmt.Errorf("fingerprint test only permits access to its loopback server")
			}
			return (&net.Dialer{}).DialContext(ctx, network, address)
		},
	}
	defer transport.CloseIdleConnections()
	root, executableRoot := t.TempDir(), t.TempDir()
	initialize := NewInitializer(Options{
		UserConfigDir:  func() (string, error) { return root, nil },
		ExecutablePath: func() (string, error) { return filepath.Join(executableRoot, "desktop.exe"), nil },
		AppVersion:     "fingerprint-test", CredentialStore: credentials.NewMemoryStore(), ProtocolTransport: transport,
	})
	app, err := initialize(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = app.Close() }()
	catalogView, err := app.Catalog.Snapshot(t.Context(), catalog.ScopeAll)
	if err != nil {
		t.Fatal(err)
	}
	numV2 := 0
	for _, probe := range catalogView.TestCases {
		if strings.HasPrefix(probe.Key, "fingerprint.v1.") {
			t.Fatalf("V1 probe remains selectable: %s", probe.Key)
		}
		if strings.HasPrefix(probe.Key, "fingerprint.v2.") {
			numV2++
		}
	}
	if numV2 != fingerprintbundle.ProbeCount {
		t.Fatalf("expected 48 V2 cases, got %d", numV2)
	}
	for _, suite := range catalogView.Suites {
		if suite.Key == "openai-chat.model-fingerprint.v1" {
			t.Fatal("V1 suite remains selectable")
		}
	}
	for _, plan := range catalogView.Plans {
		if plan.Name == "模型指纹采样 · 48 × 5" {
			t.Fatal("V1 plan remains selectable")
		}
	}

	note := ""
	if model == "local-fingerprint" || version == "4" {
		note = "渠道回归\n对照官方基线"
	}
	accepted, err := app.Launcher.Launch(t.Context(), jobs.LaunchCommand{
		Location: jobs.Location{Kind: jobcontract.TargetLocal},
		Kind:     jobs.LaunchPlan,
		Plan: &runs.StartCommand{
			PlanID:          planID,
			FingerprintLoad: &runs.FingerprintLoad{Concurrency: 8, RequestTimeoutSeconds: 30, Note: note},
			Connection: &runs.ConnectionCommand{
				Protocol: domain.ProtocolOpenAIChat, Model: model, BaseURL: provider.URL, APIKey: "local-only",
			},
		},
	})
	if err != nil || accepted.State != jobs.SubmissionAccepted {
		t.Fatalf("launch V%s: %v", version, err)
	}

	dbPath := filepath.Join(root, "llm-test-studio", "llm-test-studio.db")
	repository, err := sqlite.OpenRepository(t.Context(), dbPath, sqlite.RepositoryOptions{})
	if err != nil {
		t.Fatal(err)
	}
	defer repository.Close()

	reportID := ""
	deadline := time.Now().Add(30 * time.Second)
	for reportID == "" {
		job, err := repository.GetJob(t.Context(), accepted.Prepared.Spec.JobID)
		if err != nil {
			t.Fatal(err)
		}
		if job.Receipt.Status == domain.RunFailed || time.Now().After(deadline) {
			t.Fatalf("V%s run did not settle: status=%s failure=%+v", version, job.Receipt.Status, job.Failure)
		}
		reports, err := repository.ListReportsForRuns(t.Context(), accepted.Receipt.RunIDs)
		if err != nil {
			t.Fatal(err)
		}
		if job.Receipt.Status == domain.RunCompleted && len(reports) == 1 {
			reportID = reports[0].ID
			break
		}
		time.Sleep(20 * time.Millisecond)
	}
	if note != "" {
		if err := app.Close(); err != nil {
			t.Fatal(err)
		}
		reopened, err := initialize(t.Context())
		if err != nil {
			t.Fatal(err)
		}
		app = reopened
		page, err := app.RunHistory.(bridge.FingerprintRunHistoryQuery).FingerprintPage(t.Context(), "")
		if err != nil || len(page.Runs) != 1 || page.Runs[0].FingerprintNote != note {
			t.Fatalf("reopened history lost fingerprint note: %+v, %v", page.Runs, err)
		}
		archived, err := app.Reports.(bridge.ReportDocumentQuery).Detail(t.Context(), reportID)
		if err != nil || archived.Report.PlanSnapshot.FingerprintNote != note {
			t.Fatalf("archived snapshot lost fingerprint note: %q, %v", archived.Report.PlanSnapshot.FingerprintNote, err)
		}
	}
	fingerprintQuery := app.Reports.(interface {
		ModelFingerprint() (fingerprint.Library, error)
		InspectFingerprintReport(context.Context, string, bool) (fingerprint.Inspection, error)
	})
	library, err := fingerprintQuery.ModelFingerprint()
	validReference := library.LibraryVersion == "4" && library.SamplesPerProbe == 10 && library.ReferenceSourceVersion == "" && len(library.Probes) == fingerprintbundle.V3ProbeCount &&
		library.ReferenceSamples == fingerprintbundle.V3ProbeCount*fingerprintbundle.V4SamplesPerProbe &&
		library.ReferenceBatches == 1
	if err != nil || !validReference {
		t.Fatalf("read current library: samples=%d batches=%d source=%q err=%v",
			library.ReferenceSamples, library.ReferenceBatches, library.ReferenceSourceVersion, err)
	}
	inspection, err := fingerprintQuery.InspectFingerprintReport(t.Context(), reportID, false)
	if inspection.Note != note {
		t.Fatalf("inspection note: got %q, want %q", inspection.Note, note)
	}
	complete := inspection.Complete && inspection.ValidSamples == probeCount*repeats && inspection.Reference.LibraryVersion == version
	expectedReferences := make(map[string]int, len(inspection.Reference.References))
	for _, reference := range inspection.Reference.References {
		if reference.ReferenceSamples > 0 {
			expectedReferences[reference.Model] = reference.ReferenceSamples
		}
	}
	requiredModels := []string{"deepseek-flash", "glm-5.3", "glm-5.3-flash", "glm-5.4", "kimi-k3.1-pro"}
	if version == "3" || version == "4" {
		requiredModels = append(requiredModels, "kimi-k3")
	}
	if version == "4" {
		requiredModels = append(requiredModels, "deepseek-v4-pro", "MiniMax-M4", "MiniMax-M3", "qwen4-max", "qwen3.8-max")
	}
	samplesPerModel := probeCount * repeats
	for _, model := range requiredModels {
		if expectedReferences[model] != samplesPerModel {
			t.Fatalf("V%s reference %q has %d samples, want %d",
				version, model, expectedReferences[model], samplesPerModel)
		}
	}
	if err != nil || !complete || len(inspection.Candidates) != len(expectedReferences) {
		t.Fatalf("inspect V%s: complete=%t samples=%d candidates=%d err=%v",
			version, inspection.Complete, inspection.ValidSamples, len(inspection.Candidates), err)
	}
	for _, candidate := range inspection.Candidates {
		count, exists := expectedReferences[candidate.Model]
		if !exists || candidate.ReferenceSamples != count {
			t.Fatalf("unexpected V%s reference: %+v", version, candidate)
		}
		delete(expectedReferences, candidate.Model)
	}
	mu.Lock()
	defer mu.Unlock()
	if len(observed) != probeCount {
		t.Fatalf("distinct loopback probes: %d", len(observed))
	}
	for _, probe := range inspection.Reference.Probes {
		if observed[probe.Prompt] != repeats || inspection.ProbeCounts[probe.ID] != (fingerprint.Counts{repeats}) {
			t.Errorf("probe %s was sent %d times and sampled as %v",
				probe.Name, observed[probe.Prompt], inspection.ProbeCounts[probe.ID])
		}
	}
}
