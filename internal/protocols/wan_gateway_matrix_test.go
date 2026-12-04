package protocols_test

import (
	"encoding/json"
	"io"
	"io/fs"
	"net/http"
	"slices"
	"strings"
	"testing"

	casebundle "github.com/894x/llm-test-studio/data/cases"
	suitebundle "github.com/894x/llm-test-studio/data/suites"
	"github.com/894x/llm-test-studio/internal/casecodec"
	"github.com/894x/llm-test-studio/internal/credentials"
	"github.com/894x/llm-test-studio/internal/domain"
	"github.com/894x/llm-test-studio/internal/protocols"
	"github.com/894x/llm-test-studio/internal/testspec"
)

const wanVideoFixtureURL = "https://media.example.test/wan.mp4"

func TestWanGatewayMatrixUsesSharedCaseIDsAndExecutionModes(t *testing.T) {
	cases := bundledWanCases(t)
	ids := wanSuiteCaseIDs(t, domain.ProtocolWanVideo, "")
	if len(ids) != 187 {
		t.Fatalf("complete Wan suite has %d members, want 187", len(ids))
	}
	modes := map[domain.CaseExecutionMode]int{}
	for _, id := range ids {
		item, exists := cases[id]
		if !exists {
			t.Fatalf("missing Wan Case %s", id)
		}
		if item.Enabled != (item.ExecutionMode == domain.CaseExecutionAutomatic) {
			t.Fatalf("unexpected execution policy for %s", item.Key)
		}
		modes[item.ExecutionMode]++
	}
	if modes[domain.CaseExecutionAutomatic] != 70 || modes[domain.CaseExecutionManual] != 117 {
		t.Fatalf("unexpected Wan Case execution policies: %v", modes)
	}
	for _, selected := range []domain.Protocol{domain.ProtocolOpenAIVideo, domain.ProtocolVideoGenerations} {
		for _, suffix := range []string{"", "-automatic", "-basic", "-connectivity", "-negative"} {
			original := wanSuiteCaseIDs(t, domain.ProtocolWanVideo, suffix)
			adapted := wanSuiteCaseIDs(t, selected, suffix)
			if !slices.Equal(adapted, original) {
				t.Fatalf("%s has different Wan membership for %q", selected, suffix)
			}
		}
		for _, id := range ids {
			if _, err := cases[id].SpecFor(selected); err != nil {
				t.Fatalf("%s / %s: %v", selected, id, err)
			}
		}
	}
}

func TestWanGatewayAutomaticSuitesRunBothModels(t *testing.T) {
	cases := bundledWanCases(t)
	automatic := wanSuiteCaseIDs(t, domain.ProtocolWanVideo, "-automatic")
	negative := wanSuiteCaseIDs(t, domain.ProtocolWanVideo, "-negative")
	if len(automatic) != 70 || len(negative) != 35 {
		t.Fatalf("Wan automatic=%d negative=%d, want 70/35", len(automatic), len(negative))
	}
	for _, selected := range []domain.Protocol{domain.ProtocolOpenAIVideo, domain.ProtocolVideoGenerations} {
		for _, model := range []string{"wan3.0-video", "wan3.0-video-prime"} {
			for _, id := range automatic {
				item := cases[id]
				t.Run(string(selected)+"/"+model+"/"+item.Key, func(t *testing.T) {
					result := wanMockGatewayRun(
						t,
						item,
						selected,
						model,
						wanFixtureReplies(t, item, selected, slices.Contains(negative, id)),
					)
					if result.Verdict.Status != testspec.VerdictPassed {
						t.Fatalf("Wan gateway fixture did not pass: %+v", result.Verdict)
					}
				})
			}
		}
	}
}

func TestWanGatewayMatrixRejectsUnprovenOutcomes(t *testing.T) {
	cases := bundledWanCases(t)
	byKey := map[string]domain.TestCase{}
	for _, item := range cases {
		byKey[item.Key] = item
	}
	const durationRejected = "wan30.t2v.duration_below_min"
	const durationMeasured = "wan30.t2v.min_duration"
	for _, selected := range []domain.Protocol{domain.ProtocolOpenAIVideo, domain.ProtocolVideoGenerations} {
		for _, tc := range []struct {
			name    string
			item    string
			replies []gatewayVideoReply
			want    testspec.VerdictStatus
		}{
			{
				name: "gateway_validation", item: durationRejected, want: testspec.VerdictPassed,
				replies: []gatewayVideoReply{{
					status: http.StatusBadRequest,
					body:   `{"code":"plugin_request_invalid","message":"duration must be between 2 and 30"}`,
				}},
			},
			{
				name: "different_field", item: durationRejected, want: testspec.VerdictFailed,
				replies: []gatewayVideoReply{{
					status: http.StatusBadRequest,
					body:   `{"error":{"code":"invalid_request","message":"resolution is unsupported"}}`,
				}},
			},
			{
				name: "quota", item: durationRejected, want: testspec.VerdictFailed,
				replies: []gatewayVideoReply{{
					status: http.StatusBadRequest,
					body:   `{"error":{"code":"insufficient_quota","message":"duration exceeds quota"}}`,
				}},
			},
			{
				name: "auth", item: durationRejected, want: testspec.VerdictFailed,
				replies: []gatewayVideoReply{{
					status: http.StatusUnauthorized,
					body:   `{"error":{"code":"invalid_request","message":"duration is invalid"}}`,
				}},
			},
			{
				name: "generic_terminal_failure", item: durationRejected, want: testspec.VerdictFailed,
				replies: []gatewayVideoReply{
					{status: http.StatusOK, body: `{"id":"wan-gateway-task"}`},
					{status: http.StatusOK, body: `{"status":"failed","error":{"code":"task_failed","message":"task failed"}}`},
				},
			},
			{
				name: "wrong_actual_duration", item: durationMeasured, want: testspec.VerdictFailed,
				replies: []gatewayVideoReply{
					{status: http.StatusOK, body: `{"id":"wan-gateway-task"}`},
					{status: http.StatusOK, body: `{"status":"completed","video_url":"` + wanVideoFixtureURL + `",
						"metadata":{"usage":{"duration":2,"output_video_duration":3}}}`},
				},
			},
		} {
			t.Run(string(selected)+"/"+tc.name, func(t *testing.T) {
				result := wanMockGatewayRun(t, byKey[tc.item], selected, "wan3.0-video", tc.replies)
				if result.Verdict.Status != tc.want {
					t.Fatalf("verdict = %+v, want %s", result.Verdict, tc.want)
				}
			})
		}
	}
}

func bundledWanCases(t *testing.T) map[string]domain.TestCase {
	t.Helper()
	paths, err := fs.Glob(casebundle.Bundle, "wan-video/*/case.json")
	if err != nil || len(paths) == 0 {
		t.Fatalf("read bundled Wan Cases: %v", err)
	}
	cases := make(map[string]domain.TestCase, len(paths))
	for _, path := range paths {
		raw, err := casebundle.Bundle.ReadFile(path)
		if err != nil {
			t.Fatal(err)
		}
		item, err := casecodec.DecodeFilesystemCase(path, raw)
		if err != nil {
			t.Fatalf("read Case %s: %v", path, err)
		}
		cases[item.ID] = item
	}
	return cases
}

func wanSuiteCaseIDs(t *testing.T, selected domain.Protocol, suffix string) []string {
	t.Helper()
	path := string(selected) + "/wan3.0-video" + suffix + "/suite.json"
	raw, err := suitebundle.Bundle.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	var suite domain.Suite
	if err := json.Unmarshal(raw, &suite); err != nil {
		t.Fatal(err)
	}
	if suite.Protocol != selected {
		t.Fatalf("%s uses protocol %s", path, suite.Protocol)
	}
	ids := make([]string, 0, len(suite.Cases))
	for _, item := range suite.Cases {
		ids = append(ids, item.CaseID)
	}
	return ids
}

func wanFixtureReplies(
	t *testing.T,
	item domain.TestCase,
	selected domain.Protocol,
	negative bool,
) []gatewayVideoReply {
	t.Helper()
	submitted := gatewayVideoReply{status: http.StatusAccepted, body: `{"id":"wan-gateway-task"}`}
	if negative {
		body := `{"status":"failed","error":{"code":"InvalidParameter","message":"Invalid Wan parameter"}}`
		if selected == domain.ProtocolVideoGenerations {
			body = `{"code":"success","data":{"status":"FAILURE","data":{"output":{
				"code":"InvalidParameter","message":"Invalid Wan parameter"}}}}`
		}
		return []gatewayVideoReply{submitted, {status: http.StatusOK, body: body}}
	}
	seconds := map[string]int{
		"wan30.t2v.min_duration": 2, "wan30.duration.omitted_default_5": 5,
		"wan30.duration.explicit_5": 5, "wan30.duration.max_30": 30,
	}
	usage, err := json.Marshal(map[string]int{"output_video_duration": seconds[item.Key]})
	if err != nil {
		t.Fatal(err)
	}
	body := `{"status":"completed","video_url":"` + wanVideoFixtureURL + `","metadata":{"usage":` + string(usage) + `}}`
	if selected == domain.ProtocolVideoGenerations {
		body = `{"code":"success","data":{"status":"SUCCESS","result_url":"` + wanVideoFixtureURL +
			`","data":{"usage":` + string(usage) + `}}}`
	}
	return []gatewayVideoReply{submitted, {status: http.StatusOK, body: body}}
}

func wanMockGatewayRun(
	t *testing.T,
	item domain.TestCase,
	selected domain.Protocol,
	model string,
	replies []gatewayVideoReply,
) testspec.Result {
	t.Helper()
	spec, err := item.SpecFor(selected)
	if err != nil {
		t.Fatal(err)
	}
	path := "/v1/videos"
	if selected == domain.ProtocolVideoGenerations {
		path = "/v1/video/generations"
	}
	lease, err := credentials.NewTemporaryLease([]byte("fixture-only"))
	if err != nil {
		t.Fatal(err)
	}
	defer lease.Close()
	channel := domain.ChannelSnapshot{
		EntityRevisionRef: domain.EntityRevisionRef{ID: "00000000-0000-4000-8000-000000000001", Revision: 1},
		Name:              "Mock Wan Gateway", BaseURL: "https://gateway.example.test",
		Protocol: selected, UpstreamModelName: model,
	}
	requests := 0
	transport := sequenceRoundTrip(func(request *http.Request) (*http.Response, error) {
		if requests >= len(replies) {
			t.Fatalf("unexpected request %s %s", request.Method, request.URL.Path)
		}
		if requests == 0 {
			if request.Method != http.MethodPost || request.URL.Path != path {
				t.Fatalf("create request = %s %s", request.Method, request.URL.Path)
			}
			defer request.Body.Close()
			var body map[string]any
			if err := json.NewDecoder(request.Body).Decode(&body); err != nil {
				t.Fatal(err)
			}
			if _, native := body["input"]; native || body["model"] != model {
				t.Fatalf("incorrect gateway envelope for %s", item.Key)
			}
		} else if request.Method != http.MethodGet || request.URL.Path != path+"/wan-gateway-task" {
			t.Fatalf("poll request = %s %s", request.Method, request.URL.Path)
		}
		reply := replies[requests]
		requests++
		return &http.Response{
			StatusCode: reply.status, Header: http.Header{},
			Body: io.NopCloser(strings.NewReader(reply.body)),
		}, nil
	})
	client, err := protocols.NewClient(protocols.NewRegistry(), lease, channel, transport)
	if err != nil {
		t.Fatal(err)
	}
	defer client.Close()
	result, err := client.Execute(t.Context(), protocols.Execution{
		Spec: spec, Settings: testspec.RunSettings{PollIntervalMS: 1, TaskTimeoutMS: 2000},
	})
	if err != nil {
		t.Fatal(err)
	}
	if requests != len(replies) {
		t.Fatalf("observed %d requests, want %d", requests, len(replies))
	}
	return result
}
