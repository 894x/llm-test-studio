package testspec

import (
	"encoding/json"
	"errors"
	"io"
	"strconv"
	"strings"

	"github.com/894x/llm-test-studio/internal/jsonpointer"
	"github.com/894x/llm-test-studio/internal/protocol"
)

const outputTokenLimitReason = "output_token_limit_reached"

type outputTokenLimit struct {
	protocol string
	response map[string]any
	tokens   int64
	stream   bool
}

func outputTokenLimits(observation Observation, assertions []Assertion) map[int]outputTokenLimit {
	limits := map[int]outputTokenLimit{}
	switch observation.Protocol {
	case protocol.OpenAIChat, protocol.AnthropicMessages:
	default:
		return limits
	}
	if len(observation.Issues) != 0 || expectsTokenLimit(assertions) {
		return limits
	}
	for index, exchange := range observation.Exchanges {
		if limit, ok := detectOutputTokenLimit(observation.Protocol, exchange); ok {
			limits[index] = limit
		}
	}
	return limits
}

func detectOutputTokenLimit(id string, exchange Exchange) (outputTokenLimit, bool) {
	status := exchange.HTTPStatus
	incompleteStream := exchange.StreamCompleted != nil && !*exchange.StreamCompleted
	if status == nil || incompleteStream {
		return outputTokenLimit{}, false
	}
	if *status < 200 || *status >= 300 || exchange.Metrics["stream_provider_error_count"] > 0 {
		return outputTokenLimit{}, false
	}
	body, _ := decodeValue(exchange.RequestBody)
	request, _ := body.(map[string]any)
	budget := request["max_tokens"]
	if id == protocol.OpenAIChat && request["max_completion_tokens"] != nil {
		budget = request["max_completion_tokens"]
	}
	count, ok := budget.(json.Number)
	if !ok {
		return outputTokenLimit{}, false
	}
	maxTokens, err := count.Int64()
	if err != nil || maxTokens <= 0 {
		return outputTokenLimit{}, false
	}
	decoded, _ := decodeValue(exchange.Response)
	response, ok := decoded.(map[string]any)
	if !ok || response["error"] != nil {
		return outputTokenLimit{}, false
	}
	usageKey := "output_tokens"
	singleOutput := true
	if id == protocol.OpenAIChat {
		usageKey = "completion_tokens"
		choices, _ := response["choices"].([]any)
		singleOutput = len(choices) == 1
	} else if response["stop_reason"] != "max_tokens" {
		return outputTokenLimit{}, false
	}
	// Compatibility endpoints can also use a length stop for other limits.
	// When usage is available, require it to agree with the request.
	if !usageMatchesBudget(response, usageKey, maxTokens, singleOutput) {
		return outputTokenLimit{}, false
	}
	return outputTokenLimit{
		protocol: id, response: response, tokens: maxTokens, stream: exchange.StreamCompleted != nil,
	}, true
}

func usageMatchesBudget(response map[string]any, key string, budget int64, singleOutput bool) bool {
	usage, _ := response["usage"].(map[string]any)
	used := usage[key]
	if used == nil {
		return true
	}
	tokens, valid := numeric(used)
	if singleOutput {
		return valid && tokens == float64(budget)
	}
	return valid && tokens >= float64(budget)
}

func expectsTokenLimit(assertions []Assertion) bool {
	for _, assertion := range assertions {
		if expectsTokenLimit(assertion.All) || expectsTokenLimit(assertion.Any) || expectsTokenLimit(assertion.Each) {
			return true
		}
		path := assertion.Pointer
		if assertion.Source == "requests" {
			_, responsePath, found := strings.Cut(path, "/response/")
			if !found {
				continue
			}
			path = "/" + responsePath
		} else if assertion.Source != "response" {
			continue
		}
		expected, _ := decodeValue(assertion.Value)
		reason := "length"
		if path == "/stop_reason" {
			reason = "max_tokens"
		} else if !strings.HasPrefix(path, "/choices/") || !strings.HasSuffix(path, "/finish_reason") {
			continue
		}
		if assertion.Operator == "equals" && expected == reason {
			return true
		}
		if values, ok := expected.([]any); assertion.Operator == "in" && ok && len(values) == 1 {
			if values[0] == reason {
				return true
			}
		}
	}
	return false
}

func (evaluation *assertionEvaluation) outputWasTruncated(assertion Assertion, result AssertionResult) bool {
	if len(evaluation.limits) == 0 || result.Status == VerdictPassed || len(result.Children) != 0 {
		return false
	}
	if result.Reason == "operator_cannot_evaluate" || strings.HasPrefix(result.Reason, "expected_") {
		return false
	}
	path, ok := jsonpointer.Parse(assertion.Pointer)
	if !ok {
		return false
	}
	index := len(evaluation.observation.Exchanges) - 1
	switch assertion.Source {
	case "requests":
		if len(path) < 3 || path[1] != "response" {
			return false
		}
		index = arrayIndex(path[0])
		path = path[2:]
	case "response", "text":
	default:
		return false
	}
	limit, ok := evaluation.limits[index]
	if !ok {
		return false
	}
	if assertion.Source == "text" {
		if limit.protocol == protocol.OpenAIChat && !limit.chatChoiceTruncated("0") {
			return false
		}
		if limit.protocol == protocol.OpenAIChat && limit.stream {
			value, _ := jsonpointer.Lookup(limit.response, "/choices/0/index")
			if index, ok := numeric(value); !ok || index != 0 {
				return false
			}
		}
		var text any
		if evaluation.observation.Text != nil {
			text = *evaluation.observation.Text
		}
		return assertionNeedsMoreOutput(assertion, result, text)
	}
	if !limit.generatedField(path) {
		return false
	}
	pointer := assertion.Pointer
	if assertion.Source == "requests" {
		_, suffix, _ := strings.Cut(pointer, "/response/")
		pointer = "/" + suffix
	}
	actual, _ := jsonpointer.Lookup(limit.response, pointer)
	return assertionNeedsMoreOutput(assertion, result, actual)
}

func (limit outputTokenLimit) chatChoiceTruncated(index string) bool {
	choices, _ := limit.response["choices"].([]any)
	position := arrayIndex(index)
	if position < 0 || position >= len(choices) {
		return false
	}
	choice, _ := choices[position].(map[string]any)
	_, hasMessage := choice["message"].(map[string]any)
	return hasMessage && choice["finish_reason"] == "length" &&
		usageMatchesBudget(choice, "completion_tokens", limit.tokens, true)
}

func (limit outputTokenLimit) generatedField(path []string) bool {
	if limit.protocol == protocol.AnthropicMessages {
		return limit.anthropicGeneratedField(path)
	}
	if len(path) < 4 || path[0] != "choices" || path[2] != "message" {
		return false
	}
	if !limit.chatChoiceTruncated(path[1]) {
		return false
	}
	switch path[3] {
	case "content", "reasoning", "reasoning_content":
		return len(path) == 4
	case "tool_calls":
		if len(path) == 4 {
			return true
		}
		value, _ := jsonpointer.Lookup(limit.response, "/choices/"+path[1]+"/message/tool_calls")
		if missingOutputItem(value, path[4]) {
			return true
		}
		if len(path) != 7 || path[5] != "function" || path[6] != "arguments" {
			return false
		}
		functionPath := "/choices/" + path[1] + "/message/tool_calls/" + path[4] + "/function"
		function, _ := jsonpointer.Lookup(limit.response, functionPath)
		_, valid := function.(map[string]any)
		return valid
	case "function_call":
		value, _ := jsonpointer.Lookup(limit.response, "/choices/"+path[1]+"/message/function_call")
		_, valid := value.(map[string]any)
		return value == nil || (valid && len(path) == 5 && path[4] == "arguments")
	default:
		return false
	}
}

func (limit outputTokenLimit) anthropicGeneratedField(path []string) bool {
	if len(path) == 0 || path[0] != "content" {
		return false
	}
	blocks, ok := limit.response["content"].([]any)
	if !ok || len(path) == 1 {
		return ok
	}
	if missingOutputItem(blocks, path[1]) {
		return true
	}
	index := arrayIndex(path[1])
	if index < 0 || len(path) < 3 {
		return false
	}
	block, _ := blocks[index].(map[string]any)
	switch path[2] {
	case "text":
		return len(path) == 3 && block["type"] == "text"
	case "thinking":
		return len(path) == 3 && block["type"] == "thinking"
	case "input":
		_, hasInput := block["input"]
		return limit.stream && block["type"] == "tool_use" && !hasInput
	default:
		return false
	}
}

func missingOutputItem(value any, token string) bool {
	index := arrayIndex(token)
	items, ok := value.([]any)
	return index >= 0 && (value == nil || (ok && index >= len(items)))
}

func arrayIndex(token string) int {
	index, err := strconv.Atoi(token)
	if err != nil || index < 0 || strconv.Itoa(index) != token {
		return -1
	}
	return index
}

func assertionNeedsMoreOutput(assertion Assertion, result AssertionResult, actual any) bool {
	text, isText := actual.(string)
	if actual == nil {
		if result.Reason == "field_missing" || result.Reason == "source_unavailable" {
			return true
		}
		// A null generated field can acquire content, but its presence is already observable.
		switch assertion.Operator {
		case "not_exists", "not_contains", "not_in", "not_equals":
			return false
		default:
			return true
		}
	}
	if result.Reason == "transform_failed" && isText {
		switch assertion.Transform {
		case "json":
			return IncompleteJSON(text)
		case "json_types":
			prefix := strings.TrimSpace(text)
			return (prefix == "" || strings.HasPrefix(prefix, "{")) && IncompleteJSON(text)
		}
	}
	trimmedEmpty := assertion.Transform == "trim" && isText && strings.TrimSpace(text) == ""
	if trimmedEmpty {
		actual, text = "", ""
	} else if assertion.Transform != "" {
		return false
	}
	expected, _ := decodeValue(result.Expected)
	switch assertion.Operator {
	case "non_empty":
		length, ok := outputLength(actual)
		return ok && length == 0
	case "length_equals", "length_gte":
		length, ok := outputLength(actual)
		minimum, valid := numeric(expected)
		return ok && valid && float64(length) < minimum
	}
	if !isText {
		return false
	}
	switch assertion.Operator {
	case "equals":
		target, ok := expected.(string)
		return ok && strings.HasPrefix(target, text)
	case "in":
		values, _ := expected.([]any)
		for _, value := range values {
			if target, ok := value.(string); ok && strings.HasPrefix(target, text) {
				return true
			}
		}
	case "contains":
		_, ok := expected.(string)
		return ok
	case "regex":
		return text == ""
	case "json_valid":
		return IncompleteJSON(text)
	case "json_prefix_valid":
		prefix, ok := expected.(string)
		return ok && IncompleteJSON(prefix+text)
	case "json_prefix_equals":
		prefix, _, err := jsonPrefixExpectation(expected)
		return err == nil && IncompleteJSON(prefix+text)
	}
	return false
}

func outputLength(value any) (int, bool) {
	switch value.(type) {
	case string, []any:
		return lengthOf(value)
	default:
		return 0, false
	}
}

// IncompleteJSON reports a JSON value that is empty or ends before its syntax is complete.
func IncompleteJSON(text string) bool {
	if len(text) > MaxDocumentBytes {
		return false
	}
	var value json.RawMessage
	err := json.NewDecoder(strings.NewReader(text)).Decode(&value)
	return errors.Is(err, io.ErrUnexpectedEOF) || errors.Is(err, io.EOF)
}

// HasOutputTokenLimitWarning reports whether truncation accounts for every unresolved assertion.
func HasOutputTokenLimitWarning(verdict Verdict) bool {
	return verdict.Status == VerdictIndeterminate && onlyOutputTokenLimitWarnings(verdict.Assertions)
}

// BlocksExecution applies verification to the plan's stop-on-failure policy.
func (verdict Verdict) BlocksExecution() bool {
	return verdict.Status == VerdictFailed ||
		(verdict.Status == VerdictIndeterminate && !HasOutputTokenLimitWarning(verdict))
}

func onlyOutputTokenLimitWarnings(results []AssertionResult) bool {
	found := false
	for _, result := range results {
		if result.Status != VerdictIndeterminate {
			continue
		}
		warning := result.Reason == outputTokenLimitReason
		if !warning && !onlyOutputTokenLimitWarnings(result.Children) {
			return false
		}
		found = true
	}
	return found
}
