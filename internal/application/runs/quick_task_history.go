package runs

import (
	"context"
	"encoding/json"
	"fmt"

	"github.com/894x/llm-test-studio/internal/domain"
	"github.com/894x/llm-test-studio/internal/protocol"
)

// QuickTaskDetail exposes only fields needed to restore a task form. Credentials,
// request definitions, response bodies, and environment details stay in Core.
type QuickTaskDetail struct {
	Seed                  uint64                     `json:"seed"`
	RequestTimeoutSeconds float64                    `json:"request_timeout_seconds"`
	CaseConcurrency       uint32                     `json:"case_concurrency"`
	SchemaVersion         int                        `json:"schema_version"`
	RunID                 string                     `json:"run_id"`
	Suite                 QuickTaskSuite             `json:"suite"`
	Model                 string                     `json:"model"`
	BaseURL               string                     `json:"base_url"`
	ChannelID             string                     `json:"channel_id,omitempty"`
	CredentialRunID       string                     `json:"credential_run_id,omitempty"`
	Inputs                map[string]json.RawMessage `json:"inputs"`
}

// QuickTaskPerformancePath resolves the native create endpoint from the selected
// definitions; performance inputs remain owned by the performance service.
func (service *Preparer) QuickTaskPerformancePath(ctx context.Context, command QuickTaskCommand, selectedProtocol domain.Protocol) (string, error) {
	if service == nil || ctx == nil || !domain.IsUUID(command.SuiteID) || isNil(service.quickTasks) {
		return "", ErrInvalid
	}
	if err := ctx.Err(); err != nil {
		return "", err
	}
	suite, cases, err := service.quickTaskDefinitions(ctx, command, nil)
	if err != nil {
		return "", err
	}
	if suite.ID != command.SuiteID || suite.Protocol != selectedProtocol || suite.ValidateCases(cases) != nil {
		return "", ErrNotRunnable
	}
	for _, testCase := range cases {
		spec, err := testCase.SpecFor(selectedProtocol)
		if err != nil || spec.Operation != "" {
			return "", ErrNotRunnable
		}
	}
	switch selectedProtocol {
	case domain.ProtocolOpenAIChat, domain.ProtocolOpenAIResponses, domain.ProtocolAnthropicMessages:
		descriptor, _ := protocol.Lookup(string(selectedProtocol))
		return descriptor.RequestPaths[0].Path, nil
	default:
		return "", ErrNotRunnable
	}
}

type QuickTaskSuite struct {
	domain.Suite
	CaseCount int `json:"case_count"`
}

func (service *Preparer) QuickTask(ctx context.Context, runID string) (QuickTaskDetail, error) {
	snapshot, err := service.quickTaskSnapshot(ctx, runID)
	if err != nil {
		return QuickTaskDetail{}, err
	}
	task := snapshot.QuickTask
	entry := snapshot.Entries[0]
	return QuickTaskDetail{
		SchemaVersion: 1, RunID: runID,
		Suite:   QuickTaskSuite{Suite: *entry.Suite, CaseCount: len(entry.Cases)},
		Model:   snapshot.Channel.UpstreamModelName,
		BaseURL: snapshot.Channel.BaseURL, ChannelID: task.SavedChannelID,
		CredentialRunID: service.rememberedQuickTaskCredential(ctx, runID, snapshot),
		Inputs:          entry.Parameters, Seed: snapshot.PlanDocument.Seed,
		RequestTimeoutSeconds: float64(entry.Load.RequestTimeoutMS) / 1000,
		CaseConcurrency:       entry.Load.Concurrency,
	}, nil
}

func (service *Preparer) quickTaskSnapshot(ctx context.Context, runID string) (domain.RunSnapshot, error) {
	if service == nil || ctx == nil || !domain.IsUUID(runID) {
		return domain.RunSnapshot{}, ErrInvalid
	}
	if err := ctx.Err(); err != nil {
		return domain.RunSnapshot{}, err
	}
	run, err := service.repository.GetRun(ctx, runID)
	if err != nil {
		return domain.RunSnapshot{}, fmt.Errorf("load quick task history: %w", err)
	}
	if err := ctx.Err(); err != nil {
		return domain.RunSnapshot{}, err
	}
	snapshot := run.Snapshot()
	if run.Meta().ID != runID || snapshot.QuickTask == nil {
		return domain.RunSnapshot{}, ErrNotRunnable
	}
	return snapshot, nil
}
