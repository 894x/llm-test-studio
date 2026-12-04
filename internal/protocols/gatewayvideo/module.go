package gatewayvideo

import (
	"encoding/json"

	"github.com/894x/llm-test-studio/internal/protocol"
	"github.com/894x/llm-test-studio/internal/protocols/runtime"
)

const defaultBody = `{"prompt":"A quiet landscape","duration":5}`

func NewOpenAIVideo() runtime.Module {
	return runtime.TaskProtocol{
		ID: protocol.OpenAIVideo, Label: protocol.OpenAIVideoPath,
		SubmitPath: protocol.OpenAIVideoPath, PollPath: protocol.OpenAIVideoPath + "/",
		IDPointers:       []string{"/id", "/task_id"},
		Responses:        []runtime.TaskResponse{videoObject()},
		TerminalStatuses: []string{"completed", "failed", "cancelled", "canceled", "expired"},
		DefaultBody:      json.RawMessage(defaultBody),
	}
}

func NewVideoGenerations() runtime.Module {
	return runtime.TaskProtocol{
		ID: protocol.VideoGenerations, Label: protocol.VideoGenerationsPath,
		SubmitPath: protocol.VideoGenerationsPath, PollPath: protocol.VideoGenerationsPath + "/",
		IDPointers: []string{"/id", "/task_id", "/data/task_id"},
		Responses: []runtime.TaskResponse{
			{
				StatusPointer: "/data/status",
				UsagePointers: []string{"/data/data/usage", "/data/data/task/usage"},
				ArtifactPointers: map[string][]string{
					"video": {"/data/result_url"},
					"image": {
						"/data/data/content/last_frame_url",
						"/data/data/task/last_frame_url",
						"/data/data/task/metadata/content/last_frame_url",
					},
				},
			},
			// ModelSell also documents a video object on this route for Wan 3.0.
			videoObject(),
		},
		TerminalStatuses: []string{"SUCCESS", "FAILURE", "completed", "failed", "cancelled", "canceled", "expired"},
		DefaultBody:      json.RawMessage(defaultBody),
	}
}

func videoObject() runtime.TaskResponse {
	return runtime.TaskResponse{
		StatusPointer: "/status",
		UsagePointers: []string{"/metadata/usage"},
		ArtifactPointers: map[string][]string{
			"video": {"/video_url", "/metadata/url"},
			"image": {"/metadata/last_frame_url"},
		},
	}
}
