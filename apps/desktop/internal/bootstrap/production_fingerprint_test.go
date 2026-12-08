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
	var mu sync.Mutex
	observed := map[string]int{}
	provider := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		var body struct {
			Messages []struct {
				Role    string `json:"role"`
				Content string `json:"content"`
			} `json:"messages"`
			Stream bool `json:"stream"`
		}
		err := json.NewDecoder(request.Body).Decode(&body)
		if err != nil || len(body.Messages) != 1 || body.Stream || body.Messages[0].Role != "user" {
			t.Errorf("unexpected fingerprint request: %v", err)
			http.Error(writer, "unexpected request", http.StatusBadRequest)
			return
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
	app, err := NewInitializer(Options{
		UserConfigDir:  func() (string, error) { return root, nil },
		ExecutablePath: func() (string, error) { return filepath.Join(executableRoot, "desktop.exe"), nil },
		AppVersion:     "fingerprint-v2-test", CredentialStore: credentials.NewMemoryStore(), ProtocolTransport: transport,
	})(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	defer app.Close()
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

	accepted, err := app.Launcher.Launch(t.Context(), jobs.LaunchCommand{
		Location: jobs.Location{Kind: jobcontract.TargetLocal},
		Kind:     jobs.LaunchPlan,
		Plan: &runs.StartCommand{
			PlanID:          fingerprintbundle.PlanID,
			FingerprintLoad: &runs.FingerprintLoad{Concurrency: 8, RequestTimeoutSeconds: 30},
			Connection: &runs.ConnectionCommand{
				Protocol: domain.ProtocolOpenAIChat, Model: "local-fingerprint", BaseURL: provider.URL, APIKey: "local-only",
			},
		},
	})
	if err != nil || accepted.State != jobs.SubmissionAccepted {
		t.Fatalf("launch V2: %v", err)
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
			t.Fatalf("V2 run did not settle: status=%s failure=%+v", job.Receipt.Status, job.Failure)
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
	fingerprintQuery := app.Reports.(interface {
		ModelFingerprint() (fingerprint.Library, error)
		InspectFingerprintReport(context.Context, string, bool) (fingerprint.Inspection, error)
	})
	library, err := fingerprintQuery.ModelFingerprint()
	validReference := library.LibraryVersion == "2" && library.ReferenceSamples == 240 && library.ReferenceBatches == 1
	if err != nil || !validReference {
		t.Fatalf("read V2 library: samples=%d batches=%d err=%v",
			library.ReferenceSamples, library.ReferenceBatches, err)
	}
	inspection, err := fingerprintQuery.InspectFingerprintReport(t.Context(), reportID, false)
	complete := inspection.Complete && inspection.ValidSamples == 240 && inspection.Reference.LibraryVersion == "2"
	if err != nil || !complete || len(inspection.Candidates) != 2 {
		t.Fatalf("inspect V2: complete=%t samples=%d candidates=%d err=%v",
			inspection.Complete, inspection.ValidSamples, len(inspection.Candidates), err)
	}
	expectedReferences := map[string]int{"deepseek-flash": 240, "kimi-k3.1-pro": 240}
	for _, candidate := range inspection.Candidates {
		count, exists := expectedReferences[candidate.Model]
		if !exists || candidate.ReferenceSamples != count {
			t.Fatalf("unexpected V2 reference: %+v", candidate)
		}
		delete(expectedReferences, candidate.Model)
	}
	mu.Lock()
	defer mu.Unlock()
	if len(observed) != len(library.Probes) {
		t.Fatalf("distinct loopback probes: %d", len(observed))
	}
	for _, probe := range library.Probes {
		if observed[probe.Prompt] != 5 || inspection.ProbeCounts[probe.ID] != (fingerprint.Counts{5}) {
			t.Errorf("probe %s was sent %d times and sampled as %v",
				probe.Name, observed[probe.Prompt], inspection.ProbeCounts[probe.ID])
		}
	}
}
