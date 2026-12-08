package runs

import (
	"fmt"

	fingerprintbundle "github.com/894x/llm-test-studio/data/fingerprints"
	"github.com/894x/llm-test-studio/internal/domain"
)

const maxFingerprintTimeoutSeconds = 600

// FingerprintLoad overrides scheduling for a single fingerprint run.
type FingerprintLoad struct {
	Concurrency           uint32 `json:"concurrency"`
	RequestTimeoutSeconds uint64 `json:"request_timeout_seconds"`
}

func applyFingerprintLoad(plan *domain.Plan, load FingerprintLoad) error {
	eligible := plan.ID == fingerprintbundle.PlanID && plan.Protocol == "openai-chat" && len(plan.Entries) == 1
	if !eligible {
		return fmt.Errorf("%w: fingerprint scheduling requires the built-in sampling plan", ErrInvalid)
	}
	entry := &plan.Entries[0]
	rightSuite := entry.TargetKind == domain.PlanTargetSuite && entry.TargetID == fingerprintbundle.SuiteID
	fixedBudget := entry.Load.Mode == domain.LoadFixedConcurrency &&
		entry.Load.RequestCount == fingerprintbundle.ProbeCount*fingerprintbundle.SamplesPerProbe &&
		entry.Load.DurationMS == 0 && entry.Load.RatePerSecond == 0 && entry.WarmupCount == 0
	if !rightSuite || !fixedBudget {
		return fmt.Errorf("%w: fingerprint sampling plan must keep its fixed probe schedule", ErrInvalid)
	}
	validConcurrency := load.Concurrency >= 1 && load.Concurrency <= fingerprintbundle.ProbeCount
	validTimeout := load.RequestTimeoutSeconds >= 1 && load.RequestTimeoutSeconds <= maxFingerprintTimeoutSeconds
	if !validConcurrency || !validTimeout {
		return fmt.Errorf("%w: fingerprint concurrency or request timeout is outside its supported range", ErrInvalid)
	}
	entry.Load.Concurrency = load.Concurrency
	entry.Load.RequestTimeoutMS = load.RequestTimeoutSeconds * 1_000
	return nil
}
