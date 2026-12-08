package runs

import (
	"fmt"
	"maps"

	fingerprintbundle "github.com/894x/llm-test-studio/data/fingerprints"
	"github.com/894x/llm-test-studio/internal/domain"
)

const maxFingerprintTimeoutSeconds = 600

// FingerprintLoad overrides scheduling for a single fingerprint run.
type FingerprintLoad struct {
	Concurrency           uint32 `json:"concurrency"`
	RequestTimeoutSeconds uint64 `json:"request_timeout_seconds"`
	Note                  string `json:"note,omitempty"`
}

func applyFingerprintSampling(entries []domain.RunEntrySnapshot, upstreamModel string) error {
	for _, entry := range entries {
		sampling, err := fingerprintbundle.ModelSampling(entry.TargetID, upstreamModel)
		if err != nil {
			return err
		}
		if !sampling.Enabled() {
			continue
		}
		for index := range entry.CaseDefinitions {
			testCase := &entry.CaseDefinitions[index]
			definition, err := sampling.Apply(testCase.Definitions[domain.ProtocolOpenAIChat])
			if err != nil {
				return fmt.Errorf("Case %s: %w", testCase.Key, err)
			}
			testCase.Definitions = maps.Clone(testCase.Definitions)
			testCase.Definitions[domain.ProtocolOpenAIChat] = definition
		}
	}
	return nil
}

func applyFingerprintLoad(plan *domain.Plan, load FingerprintLoad) error {
	var suiteID string
	var probeCount uint32
	switch plan.ID {
	case fingerprintbundle.V3PlanID:
		suiteID, probeCount = fingerprintbundle.V3SuiteID, fingerprintbundle.V3ProbeCount
	case fingerprintbundle.PlanID:
		suiteID, probeCount = fingerprintbundle.SuiteID, fingerprintbundle.ProbeCount
	}
	eligible := suiteID != "" && plan.Protocol == "openai-chat" && len(plan.Entries) == 1
	if !eligible {
		return fmt.Errorf("%w: fingerprint scheduling requires the built-in sampling plan", ErrInvalid)
	}
	entry := &plan.Entries[0]
	rightSuite := entry.TargetKind == domain.PlanTargetSuite && entry.TargetID == suiteID
	fixedBudget := entry.Load.Mode == domain.LoadFixedConcurrency &&
		entry.Load.RequestCount == uint64(probeCount)*fingerprintbundle.SamplesPerProbe &&
		entry.Load.DurationMS == 0 && entry.Load.RatePerSecond == 0 && entry.WarmupCount == 0
	if !rightSuite || !fixedBudget {
		return fmt.Errorf("%w: fingerprint sampling plan must keep its fixed probe schedule", ErrInvalid)
	}
	validConcurrency := load.Concurrency >= 1 && load.Concurrency <= probeCount
	validTimeout := load.RequestTimeoutSeconds >= 1 && load.RequestTimeoutSeconds <= maxFingerprintTimeoutSeconds
	if !validConcurrency || !validTimeout {
		return fmt.Errorf("%w: fingerprint concurrency or request timeout is outside its supported range", ErrInvalid)
	}
	entry.Load.Concurrency = load.Concurrency
	entry.Load.RequestTimeoutMS = load.RequestTimeoutSeconds * 1_000
	return nil
}
