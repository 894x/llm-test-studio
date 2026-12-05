package runs_test

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"
	"testing"

	"github.com/894x/llm-test-studio/internal/application/runs"
	"github.com/894x/llm-test-studio/internal/credentials"
	"github.com/894x/llm-test-studio/internal/domain"
	"github.com/894x/llm-test-studio/internal/testspec"
)

type protocolRoundTrip func(*http.Request) (*http.Response, error)

func (roundTrip protocolRoundTrip) RoundTrip(request *http.Request) (*http.Response, error) {
	return roundTrip(request)
}

func TestOutputTokenLimitWarningLetsStopOnFailurePlanContinue(t *testing.T) {
	fixture := newRunFixture(t)
	fixture.testCase.Definitions[domain.ProtocolOpenAIChat] = json.RawMessage(
		`{"inputs":{},"request":{"body":{"max_tokens":8}},` +
			`"assertions":[{"id":"json","source":"text","operator":"json_valid"}]}`,
	)
	first := &fixture.plan.Entries[0]
	first.OnFailure = "stop"
	first.SLA = domain.SLAProfile{Thresholds: map[string]float64{"e2e_p95_ms": 1000}}
	second := *first
	second.EntryID = "85000000-0000-4000-8000-000000000051"
	fixture.plan.Entries = append(fixture.plan.Entries, second)
	repository := &fakeRepository{fixture: fixture}
	store := credentials.NewMemoryStore()
	storeRef, err := credentials.StoreRefFromCredential(fixture.credential)
	if err != nil {
		t.Fatal(err)
	}
	if err := store.Set(context.Background(), storeRef, []byte("test-secret")); err != nil {
		t.Fatal(err)
	}
	executor := runs.NewProtocolExecutor(protocolRoundTrip(func(*http.Request) (*http.Response, error) {
		return &http.Response{
			StatusCode: 200, Header: http.Header{"Content-Type": {"application/json"}},
			Body: io.NopCloser(strings.NewReader(
				`{"choices":[{"message":{"content":"{"},"finish_reason":"length"}],"usage":{"completion_tokens":8}}`,
			)),
		}, nil
	}))
	service, err := runs.New(runs.Dependencies{
		Repository: repository, Credentials: store, Executor: executor,
		Clock: &stepClock{next: fixture.now}, Environment: func() domain.EnvironmentSnapshot { return fixture.environment },
	})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = service.Close() })
	if err := startFixtureRun(service, context.Background(), fixture); err != nil {
		t.Fatal(err)
	}
	waitForStatus(t, repository, domain.RunCompleted)

	repository.mu.Lock()
	defer repository.mu.Unlock()
	requests := 0
	for _, result := range repository.results {
		if result.RequestID == "" {
			continue
		}
		requests++
		if result.ExecutionStatus != domain.ExecutionCompleted || result.ErrorCode != "" ||
			!testspec.HasOutputTokenLimitWarning(result.Verification) {
			t.Fatalf("unexpected request result: %+v", result)
		}
	}
	if requests != 2 {
		t.Fatalf("executed %d requests, want both plan items", requests)
	}
}

func TestProtocolExecutorValidatesAllCasesBeforeSending(t *testing.T) {
	fixture := newRunFixture(t)
	snapshot := fixture.snapshot()
	run, err := domain.NewRun(fixture.plan.EntityMeta, fixture.plan.ID, snapshot)
	if err != nil {
		t.Fatal(err)
	}
	lease, err := credentials.NewTemporaryLease([]byte("protocol-executor-secret"))
	if err != nil {
		t.Fatal(err)
	}
	defer lease.Close()
	invalidCase := fixture.testCase
	invalidCase.Definitions = domain.ProtocolDefinitions{domain.ProtocolOpenAIChat: json.RawMessage(
		`{"operation":"unknown","inputs":{},"request":{"body":{}},"assertions":[]}`,
	)}
	request := runs.ExecutionRequest{
		Run: run, Entry: snapshot.Entries[0], Cases: []domain.TestCase{fixture.testCase, invalidCase}, Credential: lease,
	}
	var calls int
	executor := runs.NewProtocolExecutor(protocolRoundTrip(func(*http.Request) (*http.Response, error) {
		calls++
		return nil, errors.New("unexpected transport call")
	}))
	var emitted int
	err = executor.Execute(context.Background(), request, func(runs.ResultDraft) error {
		emitted++
		return nil
	})
	rejected := err != nil && err.Error() == "unsupported openai-chat operation"
	if !rejected {
		t.Fatalf("preparation error = %v", err)
	}
	if calls != 0 || emitted != 0 {
		t.Fatalf("preparation: error = %v, transport calls = %d, results = %d", err, calls, emitted)
	}
}

func TestProtocolWarmupPreservesMeasuredSeedAndStopsBeforeMeasurement(t *testing.T) {
	fixture := newRunFixture(t)
	fixture.testCase.Definitions[domain.ProtocolOpenAIChat] = json.RawMessage(`{"inputs":{"prompt":{"type":"string","default":"hello"}},"request":{"body":{"messages":[{"role":"user","content":{"$generate":"random_text","length":16,"alphabet":"abcXYZ012"}}]}},"assertions":[{"id":"http","source":"http.status","operator":"equals","value":200}]}`)
	snapshot := fixture.snapshot()
	run, err := domain.NewRun(fixture.plan.EntityMeta, fixture.plan.ID, snapshot)
	if err != nil {
		t.Fatal(err)
	}
	lease, err := credentials.NewTemporaryLease([]byte("protocol-executor-secret"))
	if err != nil {
		t.Fatal(err)
	}
	defer lease.Close()
	request := runs.ExecutionRequest{Run: run, Entry: snapshot.Entries[0], Cases: []domain.TestCase{fixture.testCase}, Credential: lease}
	calls := 0
	executor := runs.NewProtocolExecutor(protocolRoundTrip(func(r *http.Request) (*http.Response, error) {
		calls++
		return &http.Response{StatusCode: 200, Header: http.Header{"Content-Type": []string{"application/json"}}, Body: io.NopCloser(strings.NewReader(`{"choices":[{"message":{"content":"OK"}}]}`))}, nil
	}))
	var measured []runs.ResultDraft
	if err := executor.Execute(context.Background(), request, func(result runs.ResultDraft) error { measured = append(measured, result); return nil }); err != nil {
		t.Fatal(err)
	}
	if calls != 1 || len(measured) != 1 {
		t.Fatal("single execution count")
	}
	request.Entry.WarmupCount = 2
	var withWarmup []runs.ResultDraft
	if err := executor.Execute(context.Background(), request, func(result runs.ResultDraft) error { withWarmup = append(withWarmup, result); return nil }); err != nil {
		t.Fatal(err)
	}
	if calls != 4 || len(withWarmup) != 3 {
		t.Fatalf("warmup execution counts = %d/%d", calls, len(withWarmup))
	}
	if string(measured[0].Observation.Exchanges[0].RequestBody) != string(withWarmup[2].Observation.Exchanges[0].RequestBody) {
		t.Fatal("warmup changed deterministic measurement")
	}
	if withWarmup[0].Dimensions["phase"] != "warmup" || withWarmup[1].Dimensions["phase"] != "warmup" || withWarmup[2].Dimensions["phase"] != "measured" {
		t.Fatal("phase attribution lost")
	}
	if withWarmup[0].RequestID == withWarmup[2].RequestID || withWarmup[2].Metrics["started_offset_ms"] < withWarmup[1].Metrics["finished_offset_ms"] {
		t.Fatal("request identity or timing overlaps phases")
	}
	for _, cancelRun := range []bool{false, true} {
		ctx, cancel := context.WithCancel(context.Background())
		stop := make(chan struct{})
		request.StopSending = stop
		emitted := 0
		err := executor.Execute(ctx, request, func(result runs.ResultDraft) error {
			emitted++
			if result.Dimensions["phase"] != "warmup" {
				t.Error("measurement began after stop")
			}
			if emitted == 1 {
				if cancelRun {
					cancel()
				} else {
					close(stop)
				}
			}
			return nil
		})
		cancel()
		if emitted != 1 {
			t.Fatalf("executions after stop = %d", emitted)
		}
		if cancelRun && !errors.Is(err, context.Canceled) {
			t.Fatalf("cancellation = %v", err)
		}
		if !cancelRun && err != nil {
			t.Fatal(err)
		}
	}
}
