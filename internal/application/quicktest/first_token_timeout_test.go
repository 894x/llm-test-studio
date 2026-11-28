package quicktest

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/894x/llm-test-studio/internal/domain"
	"github.com/894x/llm-test-studio/internal/execution/load"
)

func TestQuickPerformanceFirstTokenTimeout(t *testing.T) {
	const budget = 300 * time.Millisecond
	protocols := []struct {
		id        domain.Protocol
		metadata  []string
		reasoning string
		tail      []string
	}{
		{
			id:        domain.ProtocolOpenAIChat,
			metadata:  []string{`{"choices":[{"delta":{"role":"assistant","content":""}}]}`},
			reasoning: `{"choices":[{"delta":{"reasoning_content":"thinking"}}]}`,
			tail:      []string{`{"choices":[{"delta":{"content":"ok"}}]}`, "[DONE]"},
		},
		{
			id: domain.ProtocolOpenAIResponses,
			metadata: []string{
				`{"type":"response.created","response":{"id":"r","status":"in_progress","output":[]}}`,
			},
			reasoning: `{"type":"response.reasoning_text.delta","delta":"thinking"}`,
			tail: []string{
				`{"type":"response.completed","response":{"id":"r","status":"completed","output":[` +
					`{"type":"message","content":[{"type":"output_text","text":"ok"}]}]}}`,
			},
		},
		{
			id: domain.ProtocolAnthropicMessages,
			metadata: []string{
				`{"type":"message_start","message":{"id":"m","type":"message","content":[]}}`,
				`{"type":"content_block_start","index":0,"content_block":{"type":"thinking","thinking":""}}`,
			},
			reasoning: `{"type":"content_block_delta","index":0,"delta":{"type":"thinking_delta","thinking":"thinking"}}`,
			tail: []string{
				`{"type":"content_block_stop","index":0}`,
				`{"type":"message_delta","delta":{"stop_reason":"end_turn"}}`,
				`{"type":"message_stop"}`,
			},
		},
	}
	for _, protocol := range protocols {
		for _, scenario := range []string{"no_headers", "metadata_only", "slow_tail", "legacy"} {
			t.Run(string(protocol.id)+"/"+scenario, func(t *testing.T) {
				t.Parallel()
				server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
					_, _ = io.Copy(io.Discard, r.Body)
					ctx, cancel := context.WithTimeout(r.Context(), 4*time.Second)
					defer cancel()
					if scenario == "no_headers" {
						<-ctx.Done()
						return
					}
					w.Header().Set("Content-Type", "text/event-stream")
					_, _ = fmt.Fprint(w, ": keepalive\n\n")
					for _, event := range protocol.metadata {
						_, _ = fmt.Fprintf(w, "data: %s\n\n", event)
					}
					if scenario == "metadata_only" {
						w.(http.Flusher).Flush()
						<-ctx.Done()
						return
					}
					_, _ = fmt.Fprintf(w, "data: %s\n\n", protocol.reasoning)
					w.(http.Flusher).Flush()
					timer := time.NewTimer(2 * budget)
					defer timer.Stop()
					select {
					case <-ctx.Done():
						return
					case <-timer.C:
					}
					for _, event := range protocol.tail {
						_, _ = fmt.Fprintf(w, "data: %s\n\n", event)
					}
				}))
				defer server.Close()
				ctx, cancel := context.WithTimeout(t.Context(), 4*time.Second)
				defer cancel()
				service := New(Dependencies{Transport: server.Client().Transport})
				prepared, lease, code := service.BuildPerformance(ctx, PerformanceCommand{
					Protocol: protocol.id, AddressMode: AddressModeBaseURL, URL: server.URL,
					APIKey: "test-key", ModelID: "model", RequestCount: 1, Concurrency: 1,
					TimeoutMS: uint64(budget.Milliseconds()), InputTokens: 2, OutputTokens: 2,
				})
				if code != "" || !prepared.FirstTokenTimeout {
					t.Fatalf("new quick performance job must use first-token mode: %q", code)
				}
				if scenario == "legacy" {
					prepared.FirstTokenTimeout = false
				}
				report, err := service.ExecutePrepared(ctx, prepared, lease, ExecutionOptions{})
				if err != nil || ctx.Err() != nil || len(report.Samples) != 1 {
					t.Fatalf("expected the request to settle within the job's deadline: %v / %v", err, ctx.Err())
				}
				sample := report.Samples[0]
				if scenario == "slow_tail" {
					finishedAfterBudget := sample.E2EMS > float64(budget.Milliseconds())
					successfulStream := sample.Success && !sample.TimedOut
					if !successfulStream || !sample.TTFTObserved || !finishedAfterBudget {
						t.Fatalf("the first token must allow the stream to finish past the budget: %+v", sample)
					}
					return
				}
				if sample.Success || !sample.TimedOut || sample.ErrorCode != load.ErrorTimeout {
					t.Fatalf("expected a timeout: %+v", sample)
				}
				if scenario != "legacy" && sample.TTFTObserved {
					t.Fatalf("headers and metadata must not count as first tokens: %+v", sample)
				}
			})
		}
	}
}
