package fingerprintbundle

import (
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
)

// ModelSampling reads the sampling settings from the matching official profile.
// Other models use the probe definitions as authored.
func ModelSampling(suiteID, upstreamModel string) (ProbeSampling, error) {
	var version string
	switch suiteID {
	case SuiteID:
		version = "v2"
	case V3SuiteID:
		version = "v3"
	case V4SuiteID:
		version = "v4"
	default:
		return ProbeSampling{}, nil
	}
	switch upstreamModel {
	case "kimi-k3", "kimi-k3.1-pro", "glm-5.3", "glm-5.3-flash", "glm-5.4", "MiniMax-M4", "MiniMax-M3", "qwen4-max", "qwen3.8-max", "deepseek-v4-pro":
	case "deepseek-flash":
		if suiteID != V4SuiteID {
			return ProbeSampling{}, nil
		}
	default:
		return ProbeSampling{}, nil
	}

	raw, err := Profiles.ReadFile(version + "/" + upstreamModel + ".json")
	if errors.Is(err, fs.ErrNotExist) {
		return ProbeSampling{}, nil
	}
	if err != nil {
		return ProbeSampling{}, err
	}
	var profile struct {
		Model    string        `json:"model"`
		SuiteID  string        `json:"suite_id"`
		Sampling ProbeSampling `json:"sampling_request"`
	}
	if err := json.Unmarshal(raw, &profile); err != nil {
		return ProbeSampling{}, err
	}
	sampling := profile.Sampling
	valid := sampling.ReasoningEffort != "" && sampling.Enabled() && !sampling.Stream
	if profile.Model != upstreamModel || profile.SuiteID != suiteID || !valid {
		return ProbeSampling{}, fmt.Errorf("invalid %s sampling profile for %q", version, upstreamModel)
	}
	if sampling.TokenLimitParameter != "" && sampling.TokenLimitParameter != "max_tokens" {
		return ProbeSampling{}, fmt.Errorf("invalid token limit field in %s sampling profile for %q", version, upstreamModel)
	}
	if sampling.Thinking != nil && sampling.Thinking.Type != "enabled" {
		return ProbeSampling{}, fmt.Errorf("invalid thinking mode in %s sampling profile for %q", version, upstreamModel)
	}
	return sampling, nil
}

type SamplingRequest struct {
	ReasoningEffort     string `json:"reasoning_effort"`
	MaxCompletionTokens int    `json:"max_completion_tokens"`
	Stream              bool   `json:"stream"`
}

type ProbeSampling struct {
	SamplingRequest
	Thinking *struct {
		Type string `json:"type"`
	} `json:"thinking"`
	TokenLimitParameter string `json:"token_limit_parameter"`
	ReasoningSplit      bool   `json:"reasoning_split,omitempty"`
}

func (sampling ProbeSampling) Enabled() bool {
	return sampling.MaxCompletionTokens > 0
}

// Apply replaces the generation options of a frozen probe definition.
func (sampling ProbeSampling) Apply(definition json.RawMessage) (json.RawMessage, error) {
	var spec map[string]json.RawMessage
	if err := json.Unmarshal(definition, &spec); err != nil {
		return nil, err
	}
	var request map[string]json.RawMessage
	if err := json.Unmarshal(spec["request"], &request); err != nil {
		return nil, err
	}
	var body map[string]json.RawMessage
	if err := json.Unmarshal(request["body"], &body); err != nil {
		return nil, err
	}
	if body == nil {
		return nil, errors.New("fingerprint probe request body must be an object")
	}
	delete(body, "thinking")
	delete(body, "max_tokens")
	delete(body, "reasoning_split")
	options, err := json.Marshal(sampling.SamplingRequest)
	if err != nil {
		return nil, err
	}
	if err := json.Unmarshal(options, &body); err != nil {
		return nil, err
	}
	if sampling.TokenLimitParameter == "max_tokens" {
		body["max_tokens"] = body["max_completion_tokens"]
		delete(body, "max_completion_tokens")
	}
	if sampling.Thinking != nil {
		body["thinking"], err = json.Marshal(sampling.Thinking)
		if err != nil {
			return nil, err
		}
	}
	if sampling.ReasoningSplit {
		body["reasoning_split"] = json.RawMessage("true")
	}
	request["body"], err = json.Marshal(body)
	if err != nil {
		return nil, err
	}
	spec["request"], err = json.Marshal(request)
	if err != nil {
		return nil, err
	}
	return json.Marshal(spec)
}
