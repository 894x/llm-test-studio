package casebundle_test

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"io/fs"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	casebundle "github.com/894x/llm-test-studio/data/cases"
	"github.com/894x/llm-test-studio/internal/casecodec"
	"github.com/894x/llm-test-studio/internal/credentials"
	"github.com/894x/llm-test-studio/internal/domain"
	"github.com/894x/llm-test-studio/internal/protocols"
	"github.com/894x/llm-test-studio/internal/testspec"
)

func TestKimiRemediationVerdicts(t *testing.T) {
	const (
		chat      = domain.ProtocolOpenAIChat
		messages  = domain.ProtocolAnthropicMessages
		responses = domain.ProtocolOpenAIResponses
		errorJSON = `{"error":{"type":"invalid_request_error","message":"invalid request"}}`
		textChat  = `{"choices":[{"message":{"content":"OK"},"finish_reason":"stop"}]}`
	)
	checks := []struct {
		directory string
		protocol  domain.Protocol
		field     string
		wire      string
		status    int
		body      string
		passed    bool
	}{
		{"instructions-object", responses, "instructions", `{"not":"an-object"}`, 400, errorJSON, true},
		{"instructions-object", responses, "instructions", `{"not":"an-object"}`, 500, errorJSON, false},
		{"instructions-object", responses, "instructions", `{"not":"an-object"}`, 400, `{"error":{"type":"internal_error","message":"bad"}}`, false},
		{"logprobs-five-default", chat, "top_logprobs", `5`, 200, `{"choices":[{"message":{"content":"好"},"finish_reason":"stop","logprobs":{"content":[{"token":"好","logprob":-0.1,"top_logprobs":[{"token":"好","logprob":-0.1}]}]}}]}`, true},
		{"logprobs-five-disabled", chat, "thinking", `{"type":"disabled"}`, 200, textChat, false},
		{"logprobs-five-disabled", chat, "thinking", `{"type":"disabled"}`, 400, errorJSON, false},
		{"messages-max-tokens-missing", messages, "max_tokens", "", 400, `{"type":"error","error":{"type":"invalid_request_error","message":"max_tokens is required"}}`, true},
		{"messages-max-tokens-zero", messages, "max_tokens", `0`, 200, `{"content":[{"type":"text","text":"OK"}]}`, false},
		{"thinking-template-enable-off", chat, "chat_template_kwargs", `{"enable_thinking":false}`, 200, textChat, true},
		{"thinking-template-enable-off", chat, "chat_template_kwargs", `{"enable_thinking":false}`, 200, `{"choices":[{"message":{"content":"OK","reasoning_content":"still thinking"},"finish_reason":"stop"}]}`, false},
		{"thinking-template-enable-off", chat, "chat_template_kwargs", `{"enable_thinking":false}`, 400, `{"error":{"type":"invalid_request_error","message":"enable_thinking is unsupported"}}`, true},
		{"max-tokens-one", chat, "max_tokens", `1`, 200, `{"choices":[{"message":{"content":"春"},"finish_reason":"length"}],"usage":{"completion_tokens":1}}`, true},
		{"max-tokens-one", chat, "max_tokens", `1`, 200, textChat, false},
		{"max-tokens-one", chat, "max_tokens", `1`, 503, errorJSON, false},
		{"messages-shape", messages, "stream", `false`, 200, `{"id":"msg_good","type":"message","content":[{"type":"text","text":"OK"}],"stop_reason":"end_turn","stop_sequence":null,"usage":{"input_tokens":3,"output_tokens":1}}`, true},
		{"messages-shape", messages, "stream", `false`, 200, `{"id":"chatcmpl-bad","type":"message","content":[{"type":"text","text":"OK"}],"stop_reason":"end_turn","stop_sequence":null,"usage":{"input_tokens":3,"output_tokens":1}}`, false},
		{"messages-shape", messages, "stream", `false`, 200, `{"id":"msg_good","type":"message","content":[{"type":"text","text":"OK"}],"stop_reason":"end_turn","usage":{"input_tokens":3,"output_tokens":1}}`, false},
		{"messages-shape", messages, "stream", `false`, 200, `{"id":"msg_good","type":"message","content":[{"type":"text","text":"OK"}],"stop_reason":"end_turn","stop_sequence":null,"usage":{"input_tokens":3,"output_tokens":1,"inference_geo":"unexpected"}}`, false},
		{"thinking-native-off", messages, "thinking", `{"type":"disabled"}`, 200, `{"type":"message","stop_reason":"end_turn","content":[{"type":"text","text":"OK"}]}`, true},
		{"thinking-native-off", messages, "thinking", `{"type":"disabled"}`, 200, `{"type":"message","stop_reason":"end_turn","content":[{"type":"text","text":"OK"},{"type":"redacted_thinking","data":"fixture"}]}`, false},
		{"messages-strict-usage-plain", messages, "stream", `false`, 200, `{"id":"msg_good","type":"message","content":[{"type":"text","text":"OK"}],"stop_reason":"end_turn","stop_sequence":null,"usage":{"input_tokens":3,"output_tokens":1,"output_tokens_details":{"thinking_tokens":1}}}`, false},
	}
	for _, check := range checks {
		t.Run(check.directory, func(t *testing.T) {
			spec := kimiRemediationSpec(t, check.directory, check.protocol)
			result := runKimiRemediation(t, t.Context(), spec, check.protocol, func(w http.ResponseWriter, r *http.Request) {
				var body map[string]json.RawMessage
				if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
					t.Error(err)
				}
				if got := string(body[check.field]); got != check.wire {
					t.Errorf("request field %s = %q, want %q", check.field, got, check.wire)
				}
				w.Header().Set("Content-Type", "application/json")
				w.WriteHeader(check.status)
				_, _ = io.WriteString(w, check.body)
			})
			verdict := result.Verdict
			if (verdict.Status == testspec.VerdictPassed) != check.passed {
				t.Fatalf("verdict status = %s, want passed=%t; results=%+v", verdict.Status, check.passed, verdict)
			}
		})
	}
}

func kimiRemediationSpec(t *testing.T, directory string, protocol domain.Protocol) testspec.Spec {
	t.Helper()
	path := "kimi-k31-remediation/" + directory + "/case.json"
	raw, err := fs.ReadFile(casebundle.Bundle, path)
	if err != nil {
		t.Fatal(err)
	}
	item, err := casecodec.DecodeFilesystemCase(path, raw)
	if err != nil {
		t.Fatal(err)
	}
	spec, err := item.SpecFor(protocol)
	if err != nil {
		t.Fatal(err)
	}
	return spec
}

func runKimiRemediation(
	t *testing.T,
	ctx context.Context,
	spec testspec.Spec,
	protocol domain.Protocol,
	handler http.HandlerFunc,
) testspec.Result {
	t.Helper()
	return executeKimiFixture(t, ctx, protocols.Execution{Spec: spec}, protocol, handler)
}

func executeKimiFixture(t *testing.T, ctx context.Context, execution protocols.Execution, protocol domain.Protocol, handler http.HandlerFunc) testspec.Result {
	t.Helper()
	server := httptest.NewServer(handler)
	defer server.Close()
	lease, err := credentials.NewTemporaryLease([]byte("local-remediation-fixture"))
	if err != nil {
		t.Fatal(err)
	}
	defer lease.Close()
	channel := domain.ChannelSnapshot{
		EntityRevisionRef: domain.EntityRevisionRef{ID: "00000000-0000-4000-8000-000000000001", Revision: 1},
		Name:              "local remediation fixture", Protocol: protocol, BaseURL: server.URL,
		UpstreamModelName: "kimi-k3.1-pro",
	}
	client, err := protocols.NewClient(protocols.NewRegistry(), lease, channel, server.Client().Transport)
	if err != nil {
		t.Fatal(err)
	}
	defer client.Close()
	result, err := client.Execute(ctx, execution)
	if err != nil {
		t.Fatal(err)
	}
	return result
}

func TestKimiRemediationStreamHeaders(t *testing.T) {
	const chatEvents = `data: {"choices":[{"index":0,"delta":{"content":"OK"},"finish_reason":null}]}

data: {"choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}

data: [DONE]

`
	const proto = domain.ProtocolOpenAIChat
	spec := kimiRemediationSpec(t, "sse-utf8", proto)
	for _, check := range []struct {
		name        string
		contentType string
		want        testspec.VerdictStatus
	}{
		{"utf8", `text/event-stream; charset="UTF-8"`, testspec.VerdictPassed},
		{"missing_charset", "text/event-stream", testspec.VerdictFailed},
		{"wrong_charset", "text/event-stream; charset=iso-8859-1", testspec.VerdictFailed},
		{"no_evidence", "text/event-stream; charset=utf-8", testspec.VerdictIndeterminate},
	} {
		t.Run(check.name, func(t *testing.T) {
			ctx := t.Context()
			if check.want != testspec.VerdictIndeterminate {
				ctx = protocols.WithHeaderEvidence(ctx)
			}
			result := runKimiRemediation(t, ctx, spec, proto, func(w http.ResponseWriter, _ *http.Request) {
				w.Header().Set("Content-Type", check.contentType)
				_, _ = io.WriteString(w, chatEvents)
			})
			if got := result.Verdict; got.Status != check.want {
				t.Fatalf("verdict = %+v, want %s", got, check.want)
			}
		})
	}
}

func TestKimiRemediationMessagesStream(t *testing.T) {
	const proto = domain.ProtocolAnthropicMessages
	const events = `event: message_start
data: {"type":"message_start","message":{"id":"msg_good","type":"message","role":"assistant","content":[],"usage":{"input_tokens":8,"output_tokens":0}}}

event: content_block_start
data: {"type":"content_block_start","index":0,"content_block":{"type":"thinking","thinking":"","signature":""}}

event: content_block_delta
data: {"type":"content_block_delta","index":0,"delta":{"type":"thinking_delta","thinking":"local fixture"}}

SIGNATURE_EVENTevent: content_block_stop
data: {"type":"content_block_stop","index":0}

event: content_block_start
data: {"type":"content_block_start","index":1,"content_block":{"type":"text","text":""}}

event: content_block_delta
data: {"type":"content_block_delta","index":1,"delta":{"type":"text_delta","text":"OK"}}

event: content_block_stop
data: {"type":"content_block_stop","index":1}

event: message_delta
data: {"type":"message_delta","delta":{"stop_reason":"end_turn","stop_sequence":null},"usage":{"output_tokens":2}}

event: message_stop
data: {"type":"message_stop"}

`
	const signature = `event: content_block_delta
data: {"type":"content_block_delta","index":0,"delta":{"type":"signature_delta","signature":"local-signature"}}

`
	for _, check := range []struct {
		name      string
		directory string
		stream    string
		want      testspec.VerdictStatus
	}{
		{"signed", "messages-thinking-signature", strings.Replace(events, "SIGNATURE_EVENT", signature, 1), testspec.VerdictPassed},
		{"empty_signature", "messages-thinking-signature", strings.Replace(events, "SIGNATURE_EVENT", "", 1), testspec.VerdictFailed},
		{"native_id", "messages-stream-id", strings.Replace(events, "SIGNATURE_EVENT", "", 1), testspec.VerdictPassed},
		{"leaked_id", "messages-stream-id", strings.NewReplacer("SIGNATURE_EVENT", "", "msg_good", "chatcmpl-bad").Replace(events), testspec.VerdictFailed},
		{"strict_clean", "messages-strict-usage-stream", strings.Replace(events, "SIGNATURE_EVENT", signature, 1), testspec.VerdictPassed},
		{"strict_polluted", "messages-strict-usage-stream", strings.NewReplacer("SIGNATURE_EVENT", signature, `"output_tokens":2`, `"output_tokens":2,"output_tokens_details":{"thinking_tokens":1}`).Replace(events), testspec.VerdictFailed},
	} {
		t.Run(check.name, func(t *testing.T) {
			spec := kimiRemediationSpec(t, check.directory, proto)
			result := runKimiRemediation(t, t.Context(), spec, proto, func(w http.ResponseWriter, _ *http.Request) {
				w.Header().Set("Content-Type", "text/event-stream; charset=utf-8")
				_, _ = io.WriteString(w, check.stream)
			})
			if got := result.Verdict; got.Status != check.want {
				t.Fatalf("verdict = %+v, want %s", got, check.want)
			}
		})
	}
}

func TestKimiRemediationCacheVerdicts(t *testing.T) {
	const responses = domain.ProtocolOpenAIResponses
	for _, check := range []struct {
		name    string
		options string
		want    testspec.VerdictStatus
	}{
		{"echo", `,"prompt_cache_options":{"mode":"implicit","ttl":"1h"}`, testspec.VerdictPassed},
		{"absent", "", testspec.VerdictFailed},
		{"null", `,"prompt_cache_options":null`, testspec.VerdictFailed},
		{"downgraded", `,"prompt_cache_options":{"mode":"implicit","ttl":"5m"}`, testspec.VerdictFailed},
	} {
		t.Run(check.name, func(t *testing.T) {
			spec := kimiRemediationSpec(t, "responses-cache-echo-1h-plain", responses)
			result := runKimiRemediation(t, t.Context(), spec, responses, func(w http.ResponseWriter, r *http.Request) {
				var request struct {
					Options struct {
						Mode string `json:"mode"`
						TTL  string `json:"ttl"`
					} `json:"prompt_cache_options"`
				}
				if err := json.NewDecoder(r.Body).Decode(&request); err != nil {
					t.Error(err)
				}
				if request.Options.Mode != "implicit" || request.Options.TTL != "1h" {
					t.Errorf("unexpected requested cache options: %+v", request.Options)
				}
				w.Header().Set("Content-Type", "application/json")
				const result = `{"id":"resp_fixture","object":"response","status":"completed","output":[],"usage":{"input_tokens":2048,"input_tokens_details":{"cached_tokens":0,"cache_write_tokens":1024}}`
				_, _ = io.WriteString(w, result+check.options+"}")
			})
			if got := result.Verdict; got.Status != check.want {
				t.Fatalf("verdict = %+v, want %s", got, check.want)
			}
		})
	}
}

func TestKimiRemediationBlockTTLRequiresOneHourWriteAndDelayedHit(t *testing.T) {
	const messages = domain.ProtocolAnthropicMessages
	spec := kimiRemediationSpec(t, "messages-block-ttl-plain", messages)
	var request struct {
		System []struct {
			Cache struct {
				TTL string `json:"ttl"`
			} `json:"cache_control"`
		} `json:"system"`
		TopLevelCache json.RawMessage `json:"cache_control"`
	}
	if err := json.Unmarshal(spec.Request.Body, &request); err != nil {
		t.Fatal(err)
	}
	if len(request.TopLevelCache) != 0 || len(request.System) != 1 || request.System[0].Cache.TTL != "1h" {
		t.Fatalf("must send 1h TTL at system[0].cache_control only: %+v", request)
	}
	if steps := spec.Workflow.Steps; len(steps) != 1 || steps[0].DelayMS != 360000 || steps[0].ReuseRequestFrom != "initial" {
		t.Fatalf("workflow must wait six minutes and replay: %+v", steps)
	}
	for _, check := range []struct {
		name string
		cold string
		read string
		wait float64
		want testspec.VerdictStatus
	}{
		{"real_hit", `{"usage":{"cache_creation":{"ephemeral_1h_input_tokens":1024,"ephemeral_5m_input_tokens":0}}}`, `{"usage":{"cache_read_input_tokens":1024}}`, 360000, testspec.VerdictPassed},
		{"five_minute_write", `{"usage":{"cache_creation":{"ephemeral_1h_input_tokens":0,"ephemeral_5m_input_tokens":1024}}}`, `{"usage":{"cache_read_input_tokens":1024}}`, 360000, testspec.VerdictFailed},
		{"miss", `{"usage":{"cache_creation":{"ephemeral_1h_input_tokens":1024,"ephemeral_5m_input_tokens":0}}}`, `{"usage":{"cache_read_input_tokens":0}}`, 360000, testspec.VerdictFailed},
		{"too_early", `{"usage":{"cache_creation":{"ephemeral_1h_input_tokens":1024,"ephemeral_5m_input_tokens":0}}}`, `{"usage":{"cache_read_input_tokens":1024}}`, 299999, testspec.VerdictFailed},
	} {
		t.Run(check.name, func(t *testing.T) {
			ok := http.StatusOK
			const request = `{"system":[{"type":"text","text":"same prefix","cache_control":{"type":"ephemeral","ttl":"1h"}}]}`
			result := testspec.Observation{
				Issues: []testspec.Issue{},
				Exchanges: []testspec.Exchange{
					{RequestBody: json.RawMessage(request), HTTPStatus: &ok, Response: json.RawMessage(check.cold)},
					{
						RequestBody: json.RawMessage(request), HTTPStatus: &ok, Response: json.RawMessage(check.read),
						Metrics: map[string]float64{"sequence_wait_ms": check.wait},
					},
				},
			}
			if got := testspec.Evaluate(spec.Assertions, result); got.Status != check.want {
				t.Fatalf("verdict = %+v, want %s", got, check.want)
			}
		})
	}
}

func TestKimiRemediationCompleteSuccessEvidence(t *testing.T) {
	const chat = domain.ProtocolOpenAIChat
	const good = `{"choices":[{"message":{"content":"OK"},"finish_reason":"stop","logprobs":{"content":[{"token":"O","logprob":-0.1,"top_logprobs":[{"token":"O","logprob":-0.1},{"token":"A","logprob":-2}]},{"token":"K","logprob":-0.2,"top_logprobs":[{"token":"K","logprob":-0.2}]}]}}]}`
	const bounded = `{"choices":[{"message":{"content":"春"},"finish_reason":"length"}],"usage":{"completion_tokens":1}}`
	checks := []struct {
		name      string
		directory string
		body      string
		passed    bool
	}{
		{"candidates", "logprobs-five-disabled", good, true},
		{"empty_candidate_token", "logprobs-five-disabled", strings.Replace(good, `"token":"A"`, `"token":""`, 1), false},
		{"second_token_invalid", "logprobs-five-disabled", strings.Replace(good, `"logprob":-0.2`, `"logprob":"bad"`, 1), false},
		{"second_candidate_invalid", "logprobs-five-disabled", strings.Replace(good, `"logprob":-2`, `"logprob":"bad"`, 1), false},
		{"reasoning_still_visible", "logprobs-five-disabled", strings.Replace(good, `"content":"OK"`, `"content":"OK","reasoning_content":"still thinking"`, 1), false},
		{"one_token", "max-tokens-one", bounded, true},
		{"two_tokens", "max-tokens-one", strings.Replace(bounded, `"completion_tokens":1`, `"completion_tokens":2`, 1), false},
		{"missing_usage", "max-tokens-one", strings.Replace(bounded, `,"usage":{"completion_tokens":1}`, "", 1), false},
	}
	for _, check := range checks {
		t.Run(check.name, func(t *testing.T) {
			spec := kimiRemediationSpec(t, check.directory, chat)
			result := runKimiRemediation(t, t.Context(), spec, chat, func(w http.ResponseWriter, _ *http.Request) {
				w.Header().Set("Content-Type", "application/json")
				_, _ = io.WriteString(w, check.body)
			})
			got := result.Verdict
			if (got.Status == testspec.VerdictPassed) != check.passed {
				t.Fatalf("verdict = %s, want passed=%t", got.Status, check.passed)
			}
		})
	}
}

func TestKimiVideoPolicies(t *testing.T) {
	const proto = domain.ProtocolAnthropicMessages
	const address = "https://media.example.test/fixture.mp4"
	for _, source := range []string{"base64", "url"} {
		for _, policy := range []string{"reject", "recognize"} {
			for _, tc := range []struct {
				name, answer   string
				status, tokens int
			}{
				{"recognized", "GREEN", 200, 150}, {"stripped", "没有收到视频", 200, 30}, {"guessed", "GREEN", 200, 30}, {"unreliable_control", "GREEN", 200, 150}, {"unsupported", "", 400, 0},
			} {
				t.Run(source+"/"+policy+"/"+tc.name, func(t *testing.T) {
					dir := "messages-video-" + source
					if policy == "recognize" {
						dir += "-recognize"
					}
					execution := protocols.Execution{Spec: kimiRemediationSpec(t, dir, proto)}
					if source == "url" {
						execution.Inputs = map[string]json.RawMessage{"video_url": json.RawMessage(`"` + address + `"`)}
					}
					calls := 0
					got := executeKimiFixture(t, t.Context(), execution, proto, func(w http.ResponseWriter, r *http.Request) {
						calls++
						var body struct {
							Messages []struct {
								Content []struct {
									Type, Text string
									Source     struct{ Type, URL, Data string }
								}
							}
						}
						if err := json.NewDecoder(r.Body).Decode(&body); err != nil || len(body.Messages) != 1 {
							t.Errorf("invalid video request: %v", err)
							return
						}
						blocks := body.Messages[0].Content
						control := policy == "recognize" && calls == 1
						if control {
							if len(blocks) != 1 || blocks[0].Type != "text" {
								t.Error("control must be text-only")
							}
						} else if len(blocks) != 2 || blocks[0].Source.Type != source || (source == "url" && blocks[0].Source.URL != address) || (source == "base64" && blocks[0].Source.Data == "") {
							t.Error("video source missing or changed")
						}
						w.Header().Set("Content-Type", "application/json")
						if !control && tc.status != 200 {
							w.WriteHeader(tc.status)
							fmt.Fprint(w, `{"type":"error","error":{"type":"invalid_request_error","message":"unsupported video"}}`)
							return
						}
						answer, tokens := tc.answer, tc.tokens
						if control {
							answer, tokens = "NONE", 30
							if tc.name == "unreliable_control" {
								answer = "GREEN"
							}
						}
						fmt.Fprintf(w, `{"id":"msg_fixture","type":"message","content":[{"type":"text","text":%q}],"stop_reason":"end_turn","usage":{"input_tokens":%d,"output_tokens":1}}`, answer, tokens)
					})
					want := testspec.VerdictFailed
					if (policy == "reject" && tc.name == "unsupported") || (policy == "recognize" && tc.name == "recognized") {
						want = testspec.VerdictPassed
					}
					wantCalls := 1
					if policy == "recognize" {
						wantCalls = 2
					}
					if got.Verdict.Status != want || calls != wantCalls {
						t.Fatalf("calls=%d verdict=%+v; want %d, %s", calls, got.Verdict, wantCalls, want)
					}
				})
			}
		}
	}
}

func TestKimiResponsesNullableTypes(t *testing.T) {
	const proto = domain.ProtocolOpenAIResponses
	spec := kimiRemediationSpec(t, "responses-nullable-fields", proto)
	fields := map[string]any{"metadata": map[string]string{}, "previous_response_id": "resp_prior", "usage": map[string]int{"input_tokens": 8, "output_tokens": 1}, "instructions": "OK", "completed_at": 123, "conversation": map[string]string{"id": "conv_1"}, "error": nil, "incomplete_details": nil, "reasoning": map[string]string{"effort": "low"}}
	for _, mode := range []string{"typed", "null", "missing", "wrong"} {
		for key := range fields {
			t.Run(mode+"/"+key, func(t *testing.T) {
				body := map[string]any{"id": "resp_good", "object": "response", "status": "completed", "output": []any{map[string]any{"type": "message", "role": "assistant", "content": []any{map[string]string{"type": "output_text", "text": "OK"}}}}}
				for k, v := range fields {
					body[k] = v
				}
				switch mode {
				case "null":
					body[key] = nil
				case "missing":
					delete(body, key)
				case "wrong":
					body[key] = false
				}
				got := runKimiRemediation(t, t.Context(), spec, proto, func(w http.ResponseWriter, _ *http.Request) {
					w.Header().Set("Content-Type", "application/json")
					_ = json.NewEncoder(w).Encode(body)
				})
				want := testspec.VerdictPassed
				if mode == "missing" || mode == "wrong" {
					want = testspec.VerdictFailed
				}
				if got.Verdict.Status != want {
					t.Fatalf("got %s, want %s", got.Verdict.Status, want)
				}
			})
		}
	}
}

func TestKimiRemediationStreamCacheEvidence(t *testing.T) {
	const proto = domain.ProtocolOpenAIResponses
	for _, ttl := range []string{"5m", "1h"} {
		spec := kimiRemediationSpec(t, "responses-cache-echo-"+ttl+"-stream", proto)
		for _, tc := range []struct {
			name  string
			echo  bool
			write int
			want  testspec.VerdictStatus
		}{
			{"echo_and_write", true, 1024, testspec.VerdictPassed}, {"missing_echo", false, 1024, testspec.VerdictFailed}, {"echo_only", true, 0, testspec.VerdictFailed},
		} {
			t.Run(ttl+"/"+tc.name, func(t *testing.T) {
				got := runKimiRemediation(t, t.Context(), spec, proto, func(w http.ResponseWriter, _ *http.Request) {
					w.Header().Set("Content-Type", "text/event-stream; charset=utf-8")
					echo := ""
					if tc.echo {
						echo = fmt.Sprintf(`,"prompt_cache_options":{"mode":"implicit","ttl":%q}`, ttl)
					}
					fmt.Fprint(w, "data: {\"type\":\"response.created\",\"sequence_number\":0,\"response\":{\"id\":\"resp_fixture\",\"object\":\"response\",\"status\":\"in_progress\",\"output\":[]}}\n\n")
					fmt.Fprintf(w, `data: {"type":"response.completed","sequence_number":1,"response":{"id":"resp_fixture","object":"response","status":"completed","output":[],"usage":{"input_tokens_details":{"cache_write_tokens":%d}}%s}}`+"\n\n", tc.write, echo)
				})
				if got.Verdict.Status != tc.want {
					t.Fatalf("verdict=%+v", got.Verdict)
				}
			})
		}
	}
}

func TestKimiRemediationDelayedTTLControls(t *testing.T) {
	const proto = domain.ProtocolAnthropicMessages
	const cold5 = `{"usage":{"cache_creation":{"ephemeral_5m_input_tokens":1024,"ephemeral_1h_input_tokens":0}}}`
	for _, tc := range []struct {
		directory, read string
		want            testspec.VerdictStatus
	}{
		{"messages-block-ttl-5m-plain", `{"usage":{"cache_read_input_tokens":0,"cache_creation":{"ephemeral_5m_input_tokens":1024}}}`, testspec.VerdictPassed},
		{"messages-block-ttl-5m-stream", `{"usage":{"cache_read_input_tokens":0,"cache_creation":{"ephemeral_5m_input_tokens":1024}}}`, testspec.VerdictPassed},
		{"messages-block-ttl-5m-stream", `{"usage":{"cache_read_input_tokens":0}}`, testspec.VerdictFailed},
		{"messages-block-ttl-5m-plain", `{"usage":{"cache_read_input_tokens":1024,"cache_creation":{"ephemeral_5m_input_tokens":1024}}}`, testspec.VerdictFailed},
		{"messages-block-ttl-stream", `{"usage":{"cache_read_input_tokens":1024}}`, testspec.VerdictFailed},
	} {
		t.Run(tc.directory, func(t *testing.T) {
			spec := kimiRemediationSpec(t, tc.directory, proto)
			httpOK, done := 200, true
			if steps := spec.Workflow.Steps; len(steps) != 1 || steps[0].DelayMS != 360000 || steps[0].ReuseRequestFrom != "initial" {
				t.Fatal("expected unchanged request replayed after six minutes")
			}
			obs := testspec.Observation{Issues: []testspec.Issue{}, Exchanges: []testspec.Exchange{{HTTPStatus: &httpOK, RequestBody: spec.Request.Body, Response: json.RawMessage(cold5), StreamCompleted: &done}, {HTTPStatus: &httpOK, RequestBody: spec.Request.Body, Response: json.RawMessage(tc.read), StreamCompleted: &done, Metrics: map[string]float64{"sequence_wait_ms": 360000}}}}
			if got := testspec.Evaluate(spec.Assertions, obs); got.Status != tc.want {
				t.Fatalf("verdict=%+v", got)
			}
		})
	}
}
