package jobhost

import (
	"bytes"
	"context"
	"io"
	"testing"
	"time"

	"github.com/894x/llm-test-studio/internal/domain"
	"github.com/894x/llm-test-studio/internal/jobcontract"
)

type terminalJobRepository struct{ Repository }

func (terminalJobRepository) GetJob(context.Context, string) (jobcontract.Snapshot, error) {
	return jobcontract.Snapshot{Receipt: jobcontract.Receipt{Status: domain.RunCancelled}}, nil
}

func (terminalJobRepository) MarkJobSettled(context.Context, string) error { return nil }

type terminalJobExecutor struct{ Executor }

func (terminalJobExecutor) Settle(context.Context, jobcontract.JobSpec, Outcome) error { return nil }

func TestDispatchClearsDequeuedJobReference(t *testing.T) {
	first := &jobControl{reservation: io.NopCloser(bytes.NewReader(nil)), units: 1}
	second := &jobControl{reservation: io.NopCloser(bytes.NewReader(nil)), units: 1}
	queue := []*jobControl{first, second}
	host := &Host{
		repository:        terminalJobRepository{},
		executor:          terminalJobExecutor{},
		policy:            Policy{MaxActiveJobs: 1, MaxConcurrency: 1, ExecutionTimeout: time.Minute},
		queue:             queue,
		settlementContext: t.Context(),
	}

	host.mu.Lock()
	host.dispatchLocked()
	retained := queue[0] != nil
	remaining := len(host.queue) == 1 && host.queue[0] == second
	host.mu.Unlock()
	host.wg.Wait()

	if retained {
		t.Error("the queue backing array still references the dispatched job")
	}
	if !remaining {
		t.Error("the next job should remain queued")
	}
}
