// Package wanvideo registers the Wan video task lifecycle and observations.
package wanvideo

import (
	"encoding/json"

	"github.com/894x/llm-test-studio/internal/protocol"
	"github.com/894x/llm-test-studio/internal/protocols/runtime"
)

func New() runtime.Module {
	return runtime.TaskProtocol{
		ID: "wan-video", Label: "Wan Video",
		SubmitPath: protocol.WanVideoPath, PollPath: "/api/v1/tasks/",
		IDPointers: []string{"/output/task_id"},
		Responses: []runtime.TaskResponse{{
			StatusPointer: "/output/task_status", UsagePointers: []string{"/usage"},
			ArtifactPointers: map[string][]string{"video": {"/output/video_url"}},
		}},
		TerminalStatuses: []string{"SUCCEEDED", "FAILED", "CANCELED", "UNKNOWN"},
		DefaultBody:      json.RawMessage(`{"input":{"prompt":"A quiet landscape"}}`),
		Headers:          map[string]string{"X-DashScope-Async": "enable"},
	}
}
