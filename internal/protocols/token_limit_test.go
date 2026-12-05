package protocols_test

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/894x/llm-test-studio/internal/domain"
	"github.com/894x/llm-test-studio/internal/protocols"
	"github.com/894x/llm-test-studio/internal/testspec"
)

func TestChatOutputTokenLimitWarnings(t *testing.T) {
	const truncated = `{"choices":[{"message":{"content":"{\"city\":"},"finish_reason":"length"}],` +
		`"usage":{"completion_tokens":8}}`
	const checkJSON = `{"id":"json","source":"text","operator":"json_valid"}`
	const checkLength = `{"id":"finish","source":"response","pointer":"/choices/0/finish_reason","operator":"equals","value":"length"}`
	const checkStatus = `{"id":"status","source":"http.status","operator":"equals","value":400}`
	const checkMissingUsage = `{"id":"usage","source":"usage","pointer":"/completion_tokens","operator":"equals","value":8}`
	const checkArguments = `{"id":"json","source":"response","operator":"json_valid",` +
		`"pointer":"/choices/0/message/tool_calls/0/function/arguments"}`
	const checkToolName = `{"id":"name","source":"response","operator":"equals","value":"weather",` +
		`"pointer":"/choices/0/message/tool_calls/0/function/name"}`
	const partialTool = `{"choices":[{"message":{"tool_calls":[{"function":{"name":"wrong","arguments":"{\"city\":"}}]},` +
		`"finish_reason":"length"}],"usage":{"completion_tokens":8}}`
	const chatSSE = `{"choices":[{"index":0,"delta":{"content":"{\"city\":"},"finish_reason":"length"}]}`

	for _, test := range []struct {
		name, request, response, assertions string
		stream, warning                     bool
		want                                testspec.VerdictStatus
	}{
		{name: "max_completion_tokens", request: `{"max_completion_tokens":8}`, response: truncated,
			assertions: checkJSON, warning: true, want: testspec.VerdictIndeterminate},
		{name: "max_tokens", request: `{"max_tokens":8}`, response: truncated,
			assertions: checkJSON, warning: true, want: testspec.VerdictIndeterminate},
		{name: "empty trimmed output", request: `{"max_tokens":8}`,
			response:   `{"choices":[{"message":{"content":"  "},"finish_reason":"length"}]}`,
			assertions: `{"id":"text","source":"text","operator":"non_empty","transform":"trim"}`,
			warning:    true, want: testspec.VerdictIndeterminate},
		{name: "completed SSE without optional usage", request: `{"max_tokens":8,"stream":true}`,
			response: streamEvents(chatSSE, "[DONE]"), stream: true,
			assertions: checkJSON, warning: true, want: testspec.VerdictIndeterminate},
		{name: "disconnected SSE", request: `{"max_tokens":8,"stream":true}`,
			response: streamEvents(chatSSE), stream: true, assertions: checkJSON, want: testspec.VerdictFailed},
		{name: "cap not reached", request: `{"max_tokens":20}`, response: truncated,
			assertions: checkJSON, want: testspec.VerdictFailed},
		{name: "no requested cap", request: `{}`, response: truncated,
			assertions: checkJSON, want: testspec.VerdictFailed},
		{name: "max_completion_tokens takes precedence", request: `{"max_tokens":20,"max_completion_tokens":8}`,
			response: truncated, assertions: checkJSON, warning: true, want: testspec.VerdictIndeterminate},
		{name: "independent HTTP status", request: `{"max_tokens":8}`, response: truncated,
			assertions: checkJSON + "," + checkStatus, want: testspec.VerdictFailed},
		{name: "mixed missing sources", request: `{"max_tokens":8,"stream":true}`,
			response: streamEvents(chatSSE, "[DONE]"), stream: true,
			assertions: checkJSON + "," + checkMissingUsage, want: testspec.VerdictIndeterminate},
		{name: "budget boundary passes", request: `{"max_tokens":8}`, response: truncated,
			assertions: checkLength + "," + checkMissingUsage, want: testspec.VerdictPassed},
		{name: "explicit budget case stays strict", request: `{"max_tokens":8}`, response: truncated,
			assertions: checkLength + "," + checkJSON, want: testspec.VerdictFailed},
		{name: "wrong tool name and partial arguments", request: `{"max_tokens":8}`, response: partialTool,
			assertions: `{"id":"tool","all":[` + checkArguments + "," + checkToolName + `]}`, want: testspec.VerdictFailed},
		{name: "wrong JSON syntax", request: `{"max_tokens":8}`,
			response:   `{"choices":[{"message":{"content":"{\"city\":?"},"finish_reason":"length"}]}`,
			assertions: checkJSON, want: testspec.VerdictFailed},
		{name: "complete JSON with wrong content", request: `{"max_tokens":8}`,
			response:   `{"choices":[{"message":{"content":"{\"city\":\"Tokyo\"}"},"finish_reason":"length"}]}`,
			assertions: `{"id":"city","source":"text","pointer":"/city","transform":"json","operator":"equals","value":"Beijing"}`,
			want:       testspec.VerdictFailed},
		{name: "different choice is complete", request: `{"max_tokens":8,"n":2}`,
			response: `{"choices":[{"message":{"content":"{}"},"finish_reason":"length"},` +
				`{"message":{"content":"{"},"finish_reason":"stop"}]}`,
			assertions: `{"id":"second","source":"response","pointer":"/choices/1/message/content","operator":"json_valid"}`,
			want:       testspec.VerdictFailed},
	} {
		t.Run(test.name, func(t *testing.T) {
			result := runOutputLimitCase(t, domain.ProtocolOpenAIChat, test.request, test.response, test.assertions, test.stream)
			if result.Verdict.Status != test.want || testspec.HasOutputTokenLimitWarning(result.Verdict) != test.warning {
				t.Fatalf("verdict = %+v", result.Verdict)
			}
			if test.name == "wrong tool name and partial arguments" {
				checks := result.Verdict.Assertions[0].Children
				if checks[0].Status != testspec.VerdictIndeterminate || checks[1].Status != testspec.VerdictFailed {
					t.Fatalf("tool checks = %+v", checks)
				}
			}
		})
	}
}

func TestMessagesOutputTokenLimitWarnings(t *testing.T) {
	const checkInput = `{"id":"tool","source":"response","pointer":"/content/0/input/city","operator":"exists"}`
	const checkText = `{"id":"json","source":"text","operator":"json_valid"}`
	const request = `{"max_tokens":8}`
	for _, test := range []struct {
		name, response, assertion string
		stream, warning           bool
		wantIssue                 string
	}{
		{
			name: "native JSON", assertion: checkText, warning: true,
			response: `{"type":"message","content":[{"type":"text","text":"{"}],"stop_reason":"max_tokens","usage":{"output_tokens":8}}`,
		},
		{
			name: "context window", assertion: checkText,
			response: `{"type":"message","content":[{"type":"text","text":"{"}],"stop_reason":"model_context_window_exceeded"}`,
		},
		{
			name: "truncated tool input", assertion: checkInput, stream: true, warning: true,
			response: messagesToolStream(`{`, "max_tokens", 8),
		},
		{
			name: "already malformed tool input", assertion: checkInput, stream: true, wantIssue: "invalid_tool_arguments",
			response: messagesToolStream(`{?`, "max_tokens", 8),
		},
		{
			name: "early stop below budget", assertion: checkInput, stream: true, wantIssue: "invalid_tool_arguments",
			response: messagesToolStream(`{`, "max_tokens", 5),
		},
	} {
		t.Run(test.name, func(t *testing.T) {
			result := runOutputLimitCase(t, domain.ProtocolAnthropicMessages, request, test.response, test.assertion, test.stream)
			if testspec.HasOutputTokenLimitWarning(result.Verdict) != test.warning {
				t.Fatalf("verdict = %+v", result.Verdict)
			}
			issues := result.Observation.Issues
			if test.wantIssue == "" {
				if len(issues) != 0 {
					t.Fatalf("unexpected issues: %+v", issues)
				}
			} else if len(issues) != 1 || issues[0].Code != test.wantIssue {
				t.Fatalf("issues = %+v, want %s", issues, test.wantIssue)
			}
		})
	}
}

func TestOutputTokenLimitWarningUsesTheAssertedWorkflowStep(t *testing.T) {
	status := http.StatusOK
	first := json.RawMessage(`{"choices":[{"message":{"content":"{"},"finish_reason":"length"}]}`)
	second := json.RawMessage(`{"choices":[{"message":{"content":"{"},"finish_reason":"stop"}]}`)
	spec := decodeSpec(t, `{"inputs":{},"request":{"body":{}},"assertions":[`+
		`{"id":"first","source":"requests","pointer":"/0/response/choices/0/message/content","operator":"json_valid"},`+
		`{"id":"last","source":"response","pointer":"/choices/0/message/content","operator":"json_valid"}]}`)
	verdict := testspec.Evaluate(spec.Assertions, testspec.Observation{
		Protocol: string(domain.ProtocolOpenAIChat), HTTPStatus: &status, Response: second,
		Exchanges: []testspec.Exchange{
			{HTTPStatus: &status, RequestBody: json.RawMessage(`{"max_tokens":8}`), Response: first},
			{HTTPStatus: &status, RequestBody: json.RawMessage(`{"max_tokens":8}`), Response: second},
		},
	})
	if verdict.Status != testspec.VerdictFailed || verdict.Assertions[0].Status != testspec.VerdictIndeterminate ||
		verdict.Assertions[1].Status != testspec.VerdictFailed {
		t.Fatalf("workflow verdict = %+v", verdict)
	}
}

func messagesToolStream(partial, reason string, tokens int) string {
	return streamEvents(
		messagesStart,
		`{"type":"content_block_start","index":0,"content_block":{"type":"tool_use","name":"weather","input":{}}}`,
		fmt.Sprintf(`{"type":"content_block_delta","index":0,"delta":{"type":"input_json_delta","partial_json":%q}}`, partial),
		`{"type":"content_block_stop","index":0}`,
		fmt.Sprintf(`{"type":"message_delta","delta":{"stop_reason":%q},"usage":{"output_tokens":%d}}`, reason, tokens),
		`{"type":"message_stop"}`,
	)
}

func runOutputLimitCase(
	t *testing.T,
	id domain.Protocol,
	request, response, assertions string,
	stream bool,
) testspec.Result {
	t.Helper()
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		if stream {
			w.Header().Set("Content-Type", "text/event-stream")
		} else {
			w.Header().Set("Content-Type", "application/json")
		}
		_, _ = io.WriteString(w, response)
	}))
	defer server.Close()
	spec := decodeSpec(t, `{"inputs":{},"request":{"body":`+request+`},"assertions":[`+assertions+`]}`)
	client := testClient(t, server, id)
	result, err := client.Execute(context.Background(), protocols.Execution{Spec: spec})
	if err != nil {
		t.Fatal(err)
	}
	return result
}
