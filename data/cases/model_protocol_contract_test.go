package casebundle_test

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"image/png"
	"io"
	"io/fs"
	"net/http"
	"strings"
	"testing"

	casebundle "github.com/894x/llm-test-studio/data/cases"
	"github.com/894x/llm-test-studio/internal/casecodec"
	"github.com/894x/llm-test-studio/internal/credentials"
	"github.com/894x/llm-test-studio/internal/domain"
	"github.com/894x/llm-test-studio/internal/protocols"
	"github.com/894x/llm-test-studio/internal/testspec"
)

type contractTransport func(*http.Request) (*http.Response, error)

func (send contractTransport) RoundTrip(request *http.Request) (*http.Response, error) {
	return send(request)
}

func TestDeepSeekChatUsageCaseChecksNativeSSEPlacement(t *testing.T) {
	const (
		begin              = `{"id":"chat-1","model":"deepseek-flash","choices":[{"index":0,"delta":{"content":"CONTRACT_482"},"finish_reason":null}]}`
		withNull           = `{"id":"chat-1","model":"deepseek-flash","choices":[{"index":0,"delta":{"content":"CONTRACT_482"},"finish_reason":null}],"usage":null}`
		finish             = `{"id":"chat-1","model":"deepseek-flash","choices":[{"index":0,"delta":{},"finish_reason":"stop"}],"usage":{"prompt_tokens":9,"completion_tokens":3,"total_tokens":12}}`
		finishWithoutUsage = `{"id":"chat-1","model":"deepseek-flash","choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}`
		usageOnly          = `{"id":"chat-1","model":"deepseek-flash","choices":[],"usage":{"prompt_tokens":9,"completion_tokens":3,"total_tokens":12}}`
	)
	for _, scenario := range []struct {
		name   string
		mode   string
		frames []string
		want   testspec.VerdictStatus
	}{
		{name: "enabled", mode: "on", frames: []string{withNull, finish, "[DONE]"}, want: testspec.VerdictPassed},
		{name: "disabled", mode: "off", frames: []string{begin, finish, "[DONE]"}, want: testspec.VerdictPassed},
		{name: "omitted", mode: "omitted", frames: []string{begin, finish, "[DONE]"}, want: testspec.VerdictPassed},
		{name: "missing null", mode: "on", frames: []string{begin, finish, "[DONE]"}, want: testspec.VerdictFailed},
		{name: "unexpected null", mode: "off", frames: []string{withNull, finish, "[DONE]"}, want: testspec.VerdictFailed},
		{name: "separate usage", mode: "on", frames: []string{withNull, finishWithoutUsage, usageOnly, "[DONE]"}, want: testspec.VerdictFailed},
		{name: "truncated stream", mode: "on", frames: []string{withNull, finish}, want: testspec.VerdictFailed},
	} {
		t.Run(scenario.name, func(t *testing.T) {
			stream := "data: " + strings.Join(scenario.frames, "\n\ndata: ") + "\n\n"
			result := executeContractFixture(
				t,
				"deepseek-flash/stream-usage_"+scenario.mode+"/case.json",
				domain.ProtocolOpenAIChat,
				"deepseek-flash",
				func(request *http.Request) (*http.Response, error) {
					var body struct {
						Stream  bool `json:"stream"`
						Options *struct {
							IncludeUsage bool `json:"include_usage"`
						} `json:"stream_options"`
					}
					if err := json.NewDecoder(request.Body).Decode(&body); err != nil {
						return nil, err
					}
					if !body.Stream || (body.Options == nil) != (scenario.mode == "omitted") {
						t.Error("fixture received the wrong streaming options")
					}
					if body.Options != nil && body.Options.IncludeUsage != (scenario.mode == "on") {
						t.Error("fixture received the wrong include_usage value")
					}
					return contractResponse("text/event-stream", stream), nil
				},
			)
			if result.Verdict.Status != scenario.want {
				t.Fatalf("verdict = %s, want %s: %+v", result.Verdict.Status, scenario.want, result.Verdict.Assertions)
			}
		})
	}
}

func TestGLMResponsesHistoryCaseReplaysStoredID(t *testing.T) {
	for _, badReply := range []bool{false, true} {
		name := "matching answer"
		if badReply {
			name = "unrelated answer"
		}
		t.Run(name, func(t *testing.T) {
			calls := 0
			result := executeContractFixture(
				t,
				"glm-5.3/history-replay/case.json",
				domain.ProtocolOpenAIResponses,
				"glm-5.3",
				func(request *http.Request) (*http.Response, error) {
					calls++
					var body struct {
						Store    bool   `json:"store"`
						Previous string `json:"previous_response_id"`
					}
					if err := json.NewDecoder(request.Body).Decode(&body); err != nil {
						return nil, err
					}
					if calls == 1 {
						if !body.Store || body.Previous != "" {
							t.Error("initial response must be stored without a prior ID")
						}
						return contractResponse("application/json", glmStoredResponse), nil
					}
					if body.Store || body.Previous != "resp-contract-7" {
						t.Error("second request must replay the first response ID")
					}
					reply := glmReplayedResponse
					if badReply {
						reply = strings.Replace(reply, "Z_STORE_613", "UNRELATED", 1)
					}
					return contractResponse("application/json", reply), nil
				},
			)
			passed := result.Verdict.Status == testspec.VerdictPassed
			if calls != 2 || passed == badReply {
				t.Fatalf("requests = %d, verdict = %+v", calls, result.Verdict)
			}
		})
	}
}

func TestGLMFlashImageCaseSendsInlineFixture(t *testing.T) {
	result := executeContractFixture(
		t,
		"glm-5.3-flash/media-image_1/case.json",
		domain.ProtocolOpenAIChat,
		"glm-5.3-flash",
		func(request *http.Request) (*http.Response, error) {
			var body struct {
				Model    string `json:"model"`
				Messages []struct {
					Content []struct {
						Image struct {
							URL string `json:"url"`
						} `json:"image_url"`
					} `json:"content"`
				} `json:"messages"`
			}
			if err := json.NewDecoder(request.Body).Decode(&body); err != nil {
				return nil, err
			}
			if body.Model != "glm-5.3-flash" || len(body.Messages) != 1 || len(body.Messages[0].Content) != 2 {
				t.Fatal("expected the bound Flash model, prompt, and inline image")
			}
			encoded, ok := strings.CutPrefix(body.Messages[0].Content[1].Image.URL, "data:image/png;base64,")
			if !ok {
				t.Fatal("request lost the native image data URL")
			}
			raw, err := base64.StdEncoding.DecodeString(encoded)
			if err != nil {
				return nil, err
			}
			fixture, err := png.Decode(bytes.NewReader(raw))
			if err != nil {
				return nil, err
			}
			r, g, b, _ := fixture.At(0, 0).RGBA()
			if r != 0xffff || g != 0 || b != 0 {
				t.Fatal("fixture must be red")
			}
			return contractResponse("application/json", `{"choices":[{
				"finish_reason":"stop","message":{"role":"assistant","content":"RED"}
			}]}`), nil
		},
	)
	if result.Verdict.Status != testspec.VerdictPassed {
		t.Fatalf("verdict = %+v", result.Verdict)
	}
}

func TestDeepSeekToolRoundTripSharesOneCaseAcrossProtocols(t *testing.T) {
	for _, scenario := range []struct {
		protocol   domain.Protocol
		call       string
		completion string
	}{
		{
			protocol: domain.ProtocolOpenAIChat,
			call: `{"choices":[{"finish_reason":"tool_calls","message":{"role":"assistant","content":null,"tool_calls":[{
				"id":"local-call-4","type":"function","function":{"name":"read_fixture","arguments":"{\"label\":\"sample\"}"}
			}]}}]}`,
			completion: `{"choices":[{"finish_reason":"stop","message":{"role":"assistant","content":"TOOL_RESULT_731"}}]}`,
		},
		{
			protocol: domain.ProtocolOpenAIResponses,
			call: `{"status":"completed","output":[{"type":"function_call","call_id":"local-call-4",
				"name":"read_fixture","arguments":"{\"label\":\"sample\"}"}]}`,
			completion: `{"status":"completed","output":[{"type":"message","role":"assistant",
				"content":[{"type":"output_text","text":"TOOL_RESULT_731"}]}]}`,
		},
		{
			protocol: domain.ProtocolAnthropicMessages,
			call: `{"type":"message","stop_reason":"tool_use","content":[{"type":"tool_use","id":"local-call-4",
				"name":"read_fixture","input":{"label":"sample"}}]}`,
			completion: `{"type":"message","stop_reason":"end_turn","content":[{"type":"text","text":"TOOL_RESULT_731"}]}`,
		},
	} {
		t.Run(string(scenario.protocol), func(t *testing.T) {
			calls := 0
			result := executeContractFixture(
				t,
				"deepseek-flash/tools-roundtrip/case.json",
				scenario.protocol,
				"deepseek-flash",
				func(request *http.Request) (*http.Response, error) {
					calls++
					native, err := io.ReadAll(request.Body)
					if err != nil {
						return nil, err
					}
					if calls == 1 {
						return contractResponse("application/json", scenario.call), nil
					}
					if !strings.Contains(string(native), "TOOL_RESULT_731") {
						t.Error("follow-up request lost the synthetic tool result")
					}
					return contractResponse("application/json", scenario.completion), nil
				},
			)
			if calls != 2 || result.Verdict.Status != testspec.VerdictPassed {
				t.Fatalf("requests = %d, verdict = %+v", calls, result.Verdict)
			}
		})
	}
}

const glmStoredResponse = `{
	"id":"resp-contract-7","object":"response","model":"glm-5.3","status":"completed","store":true,
	"output":[{"type":"message","role":"assistant","content":[{"type":"output_text","text":"OK"}]}]
}`

const glmReplayedResponse = `{
	"id":"resp-contract-8","object":"response","model":"glm-5.3","status":"completed","store":false,
	"output":[{"type":"message","role":"assistant","content":[{"type":"output_text","text":"Z_STORE_613"}]}]
}`

func executeContractFixture(
	t *testing.T,
	path string,
	protocol domain.Protocol,
	model string,
	transport contractTransport,
) testspec.Result {
	t.Helper()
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
	lease, err := credentials.NewTemporaryLease([]byte("local-contract-fixture"))
	if err != nil {
		t.Fatal(err)
	}
	defer lease.Close()
	client, err := protocols.NewClient(
		protocols.NewRegistry(),
		lease,
		domain.ChannelSnapshot{
			EntityRevisionRef: domain.EntityRevisionRef{ID: "00000000-0000-4000-8000-000000000001", Revision: 1},
			Name:              "local contract fixture",
			Protocol:          protocol,
			BaseURL:           "https://contract-fixture.test",
			UpstreamModelName: model,
		},
		transport,
	)
	if err != nil {
		t.Fatal(err)
	}
	defer client.Close()
	result, err := client.Execute(context.Background(), protocols.Execution{Spec: spec})
	if err != nil {
		t.Fatal(err)
	}
	return result
}

func contractResponse(contentType, body string) *http.Response {
	return &http.Response{
		StatusCode: http.StatusOK,
		Header:     http.Header{"Content-Type": {contentType}},
		Body:       io.NopCloser(strings.NewReader(body)),
	}
}
