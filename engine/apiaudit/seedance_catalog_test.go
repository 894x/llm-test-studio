package apiaudit

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"sync/atomic"
	"testing"
	"time"

	"github.com/894x/llm-test-studio/internal/protocol"
)

func TestSeedanceCasesDistinguishSubmissionAndTaskFailures(t *testing.T) {
	t.Parallel()

	root := filepath.Join("..", "..", "data", "cases", "seedance")
	cases, err := LoadSuite(root, "seedance")
	if err != nil {
		t.Fatal(err)
	}

	const (
		terminalCase  = "s2.failure.first-frame-fixed-ratio"
		rejectionCase = "s2.duration.underflow"
		mediaCase     = "s2.content.video.invalid-url"
		taskID        = "cgt-test"
		model         = "doubao-seedance-2-5-260628"
	)
	type reply struct {
		status int
		body   string
	}
	admitted := reply{status: http.StatusOK, body: `{"id":"cgt-test"}`}
	running := reply{status: http.StatusOK, body: `{"id":"cgt-test","status":"running"}`}
	constraintError := `{"code":"InvalidParameter.TaskTypeConstraint","message":"Incompatible ratio"}`
	failed := reply{
		status: http.StatusOK,
		body:   `{"id":"cgt-test","status":"failed","error":` + constraintError + `}`,
	}
	expired := reply{
		status: http.StatusOK,
		body:   `{"id":"cgt-test","status":"expired","error":` + constraintError + `}`,
	}
	succeeded := reply{
		status: http.StatusOK,
		body:   `{"id":"cgt-test","status":"succeeded","content":{"video_url":"https://example.test/video.mp4"}}`,
	}
	taskTypeRejection := reply{status: http.StatusBadRequest, body: `{"error":` + constraintError + `}`}
	parameterRejection := reply{
		status: http.StatusBadRequest,
		body:   `{"error":{"code":"InvalidParameter","message":"Invalid input"}}`,
	}
	mediaFailed := reply{
		status: http.StatusOK,
		body:   `{"id":"cgt-test","status":"failed","error":{"code":"InvalidParameter","message":"Invalid input"}}`,
	}

	for _, scenario := range []struct {
		name    string
		caseKey string
		replies []reply
		want    string
	}{
		{
			name: "task fails after polling", caseKey: terminalCase,
			replies: []reply{admitted, running, failed}, want: StatusPass,
		},
		{name: "submit rejected", caseKey: terminalCase, replies: []reply{taskTypeRejection}, want: StatusFail},
		{name: "poll rejected", caseKey: terminalCase, replies: []reply{admitted, taskTypeRejection}, want: StatusFail},
		{name: "task expired", caseKey: terminalCase, replies: []reply{admitted, expired}, want: StatusFail},
		{name: "wrong terminal error", caseKey: terminalCase, replies: []reply{admitted, mediaFailed}, want: StatusFail},
		{name: "unexpected video", caseKey: terminalCase, replies: []reply{admitted, succeeded}, want: StatusFail},
		{
			name: "invalid duration rejected at submission", caseKey: rejectionCase,
			replies: []reply{parameterRejection}, want: StatusPass,
		},
		{name: "invalid duration is admitted", caseKey: rejectionCase, replies: []reply{admitted}, want: StatusFail},
		{name: "invalid media rejected", caseKey: mediaCase, replies: []reply{parameterRejection}, want: StatusPass},
		{
			name: "invalid media fails asynchronously", caseKey: mediaCase,
			replies: []reply{admitted, mediaFailed}, want: StatusPass,
		},
	} {
		t.Run(scenario.name, func(t *testing.T) {
			selected, err := SelectCases(cases, []string{scenario.caseKey}, false)
			if err != nil {
				t.Fatal(err)
			}
			var exchanges atomic.Int32
			server := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				index := int(exchanges.Add(1)) - 1
				if index >= len(scenario.replies) {
					t.Errorf("unexpected exchange %s %s", r.Method, r.URL.Path)
					w.WriteHeader(http.StatusInternalServerError)
					return
				}
				method, path := http.MethodGet, protocol.SeedancePath+"/"+taskID
				if index == 0 {
					method, path = http.MethodPost, protocol.SeedancePath
					var submitted struct {
						Model    string `json:"model"`
						Ratio    string `json:"ratio"`
						Duration int    `json:"duration"`
					}
					if err := json.NewDecoder(r.Body).Decode(&submitted); err != nil {
						t.Error(err)
					}
					if submitted.Model != model {
						t.Errorf("submitted model = %q, want %q", submitted.Model, model)
					}
					if scenario.caseKey == terminalCase && submitted.Ratio != "9:16" {
						t.Errorf("submitted ratio = %q, want 9:16", submitted.Ratio)
					}
					if scenario.caseKey == rejectionCase && submitted.Duration != 3 {
						t.Errorf("submitted duration = %d, want 3", submitted.Duration)
					}
				}
				if r.Method != method || r.URL.Path != path {
					t.Errorf(
						"exchange = %s %s, want %s %s",
						r.Method,
						r.URL.Path,
						method,
						path,
					)
				}
				response := scenario.replies[index]
				w.Header().Set("Content-Type", "application/json")
				w.WriteHeader(response.status)
				if _, err := io.WriteString(w, response.body); err != nil {
					t.Error(err)
				}
			}))
			t.Cleanup(server.Close)

			config := RunConfig{
				Suite: "seedance", BaseURL: server.URL, Model: model, APIKey: "fixture-credential",
				PollInterval: time.Millisecond, Timeout: time.Second,
			}
			planned := PlannedRun{Case: selected[0], Model: model, ResultID: scenario.caseKey}
			result, err := RunCase(
				t.Context(),
				server.Client(),
				config,
				planned,
			)
			if err != nil {
				t.Fatal(err)
			}
			if result.Status != scenario.want {
				t.Errorf(
					"verdict = %q, want %q: %+v",
					result.Status,
					scenario.want,
					result.Verification,
				)
			}
			if got := int(exchanges.Load()); got != len(scenario.replies) {
				t.Errorf("exchanges = %d, want %d", got, len(scenario.replies))
			}
		})
	}
}
