package protocols_test

import (
	"encoding/json"
	"io"
	"maps"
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

const gatewayVideoURL = "https://media.example.test/video.mp4"
const gatewayFrameURL = "https://media.example.test/frame.jpg"

type gatewayVideoReply struct {
	status int
	body   string
}

type gatewayVideoFixture struct {
	protocol domain.Protocol
	model    string
	replies  []gatewayVideoReply
}

func TestGatewayVideoConnectivity(t *testing.T) {
	const (
		created        = `{"id":"task_video","task_id":"deprecated","status":"queued"}`
		createdAlias   = `{"task_id":"task_video"}`
		createdRecord  = `{"code":"success","data":{"task_id":"task_video"}}`
		runningObject  = `{"object":"video","status":"in_progress"}`
		runningRecord  = `{"code":"success","data":{"status":"IN_PROGRESS"}}`
		completed      = `{"object":"video","status":"completed","video_url":"` + gatewayVideoURL + `"}`
		completedH3    = `{"status":"completed","metadata":{"url":"` + gatewayVideoURL + `","usage":{"total_seconds":5}}}`
		completedFrame = `{"status":"completed","video_url":"` + gatewayVideoURL + `",
			"metadata":{"last_frame_url":"` + gatewayFrameURL + `"}}`
		successH3 = `{"code":"success","data":{"status":"SUCCESS","result_url":"` + gatewayVideoURL + `",
			"data":{"task":{"usage":{"total_seconds":5}}}}}`
		successSeedance = `{"code":"success","data":{"status":"SUCCESS","result_url":"` + gatewayVideoURL + `",
			"data":{"content":{"last_frame_url":"` + gatewayFrameURL + `"}}}}`
	)
	for _, tc := range []struct {
		protocol             domain.Protocol
		model                string
		submit, poll, result string
		wantStatus           string
		wantFrame, wantUsage bool
	}{
		{
			protocol: domain.ProtocolOpenAIVideo, model: "wan3.0-video",
			submit: created, poll: runningObject, result: completed, wantStatus: "completed",
		},
		{
			protocol: domain.ProtocolOpenAIVideo, model: "minimax-h3",
			submit: createdAlias, poll: runningObject, result: completedH3, wantStatus: "completed", wantUsage: true,
		},
		{
			protocol: domain.ProtocolOpenAIVideo, model: "doubao-seedance-2-5-260628",
			submit: created, poll: runningObject, result: completedFrame, wantStatus: "completed", wantFrame: true,
		},
		{
			protocol: domain.ProtocolVideoGenerations, model: "wan3.0-video-prime",
			submit: created, poll: runningObject, result: completed, wantStatus: "completed",
		},
		{
			protocol: domain.ProtocolVideoGenerations, model: "minimax-h3",
			submit: created, poll: runningRecord, result: successH3, wantStatus: "SUCCESS", wantUsage: true,
		},
		{
			protocol: domain.ProtocolVideoGenerations, model: "doubao-seedance-2-5-260628",
			submit: createdRecord, poll: runningRecord, result: successSeedance, wantStatus: "SUCCESS", wantFrame: true,
		},
	} {
		t.Run(string(tc.protocol)+"/"+tc.model, func(t *testing.T) {
			result := executeGatewayVideo(t, gatewayVideoFixture{
				protocol: tc.protocol,
				model:    tc.model,
				replies: []gatewayVideoReply{
					{status: http.StatusAccepted, body: tc.submit},
					{status: http.StatusOK, body: tc.poll},
					{status: http.StatusOK, body: tc.result},
				},
			})
			if result.Verdict.Status != testspec.VerdictPassed {
				t.Fatalf("verdict = %+v", result.Verdict)
			}
			task := result.Observation.Task
			if task == nil || !task.Terminal || task.ID != "task_video" || task.Status != tc.wantStatus {
				t.Fatalf("task = %+v", task)
			}
			artifacts := map[string]string{}
			for _, artifact := range result.Observation.Artifacts {
				artifacts[artifact.Kind] = artifact.URL
			}
			expected := map[string]string{"video": gatewayVideoURL}
			if tc.wantFrame {
				expected["image"] = gatewayFrameURL
			}
			if !maps.Equal(artifacts, expected) || len(result.Observation.Artifacts) != len(expected) {
				t.Fatalf("artifacts = %+v, want %v", result.Observation.Artifacts, expected)
			}
			if tc.wantUsage && string(result.Observation.Usage) != `{"total_seconds":5}` {
				t.Fatalf("usage = %s", result.Observation.Usage)
			}
			if count := result.Observation.Metrics["poll_count"]; count != 2 {
				t.Fatalf("poll count = %v, want 2", count)
			}
			var response map[string]any
			if err := json.Unmarshal([]byte(tc.result), &response); err != nil {
				t.Fatal(err)
			}
			expectedJSON, err := json.Marshal(response)
			if err != nil || string(result.Observation.Response) != string(expectedJSON) {
				t.Fatalf("response = %s, want %s, error = %v", result.Observation.Response, expectedJSON, err)
			}
		})
	}
}

func TestGatewayVideoDoesNotPassWithoutSuccessfulVideo(t *testing.T) {
	for _, tc := range []struct {
		name     string
		protocol domain.Protocol
		replies  []gatewayVideoReply
	}{
		{
			name: "rejected_create", protocol: domain.ProtocolOpenAIVideo,
			replies: []gatewayVideoReply{{status: http.StatusBadRequest, body: `{"error":{"code":"invalid_request"}}`}},
		},
		{
			name: "failure_at_poll", protocol: domain.ProtocolVideoGenerations,
			replies: []gatewayVideoReply{
				{status: http.StatusOK, body: `{"id":"task_video"}`},
				{status: http.StatusOK, body: `{"code":"success","data":{"status":"FAILURE"}}`},
			},
		},
		{
			name: "completed_without_video", protocol: domain.ProtocolOpenAIVideo,
			replies: []gatewayVideoReply{
				{status: http.StatusOK, body: `{"id":"task_video"}`},
				{status: http.StatusOK, body: `{"status":"completed","video_url":"not a URL"}`},
			},
		},
	} {
		t.Run(tc.name, func(t *testing.T) {
			result := executeGatewayVideo(t, gatewayVideoFixture{
				protocol: tc.protocol, model: "wan3.0-video", replies: tc.replies,
			})
			if result.Verdict.Status != testspec.VerdictFailed || len(result.Observation.Artifacts) != 0 {
				t.Fatalf("verdict = %+v, artifacts = %+v", result.Verdict, result.Observation.Artifacts)
			}
		})
	}
}

func executeGatewayVideo(t *testing.T, fixture gatewayVideoFixture) testspec.Result {
	t.Helper()
	const casePath = "gateway-video/GEN001-text-video/case.json"
	raw, err := casebundle.Bundle.ReadFile(casePath)
	if err != nil {
		t.Fatal(err)
	}
	testCase, err := casecodec.DecodeFilesystemCase(casePath, raw)
	if err != nil {
		t.Fatal(err)
	}
	spec, err := testCase.SpecFor(fixture.protocol)
	if err != nil {
		t.Fatal(err)
	}
	path := "/proxy/v1/videos"
	if fixture.protocol == domain.ProtocolVideoGenerations {
		path = "/proxy/v1/video/generations"
	}
	lease, err := credentials.NewTemporaryLease([]byte("gateway-video-fixture"))
	if err != nil {
		t.Fatal(err)
	}
	defer lease.Close()
	channel := domain.ChannelSnapshot{
		EntityRevisionRef: domain.EntityRevisionRef{ID: "00000000-0000-4000-8000-000000000001", Revision: 1},
		Name:              "Gateway", BaseURL: "https://gateway.example.test" + path,
		Protocol: fixture.protocol, UpstreamModelName: fixture.model,
	}
	requests := 0
	client, err := protocols.NewClient(
		protocols.NewRegistry(),
		lease,
		channel,
		sequenceRoundTrip(func(request *http.Request) (*http.Response, error) {
			if requests >= len(fixture.replies) {
				t.Fatalf("unexpected request: %s %s", request.Method, request.URL.Path)
			}
			if request.Header.Get("Authorization") != "Bearer gateway-video-fixture" {
				t.Fatal("fixture credential was not sent")
			}
			if requests == 0 {
				assertGatewayVideoSubmission(
					t,
					request,
					path,
					fixture.model,
				)
			} else if request.Method != http.MethodGet || request.URL.Path != path+"/task_video" {
				t.Fatalf("poll request = %s %s", request.Method, request.URL.Path)
			}
			reply := fixture.replies[requests]
			requests++
			return &http.Response{
				StatusCode: reply.status, Header: http.Header{},
				Body: io.NopCloser(strings.NewReader(reply.body)),
			}, nil
		}),
	)
	if err != nil {
		t.Fatal(err)
	}
	defer client.Close()
	result, err := client.Execute(t.Context(), protocols.Execution{
		Spec: spec, Settings: testspec.RunSettings{PollIntervalMS: 1, TaskTimeoutMS: 2000},
	})
	if err != nil || requests != len(fixture.replies) {
		t.Fatalf("requests = %d, want %d, error = %v", requests, len(fixture.replies), err)
	}
	return result
}

func assertGatewayVideoSubmission(t *testing.T, request *http.Request, path string, expectedModel string) {
	t.Helper()
	if request.Method != http.MethodPost || request.URL.Path != path {
		t.Fatalf("submit request = %s %s", request.Method, request.URL.Path)
	}
	if request.Header.Get("Content-Type") != "application/json" {
		t.Fatalf("content type = %q", request.Header.Get("Content-Type"))
	}
	defer request.Body.Close()
	var body struct {
		Model    string
		Prompt   string
		Duration int
	}
	if err := json.NewDecoder(request.Body).Decode(&body); err != nil {
		t.Fatal(err)
	}
	if body.Model != expectedModel || body.Prompt == "" || body.Duration != 5 {
		t.Fatalf("submit body = %+v", body)
	}
}
