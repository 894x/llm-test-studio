package reporting

import "github.com/894x/llm-test-studio/internal/domain"

// EntryFailed checks whether measured verification results or SLA violations
// should stop the plan before its next item.
func EntryFailed(entry domain.RunEntrySnapshot, results []domain.Result) bool {
	for _, result := range results {
		phase := result.Dimensions["phase"]
		if result.EntryStatus != "" || phase == "warmup" || phase == "checkpoint" {
			continue
		}
		if result.Verification.BlocksExecution() {
			return true
		}
	}
	_, issues := evaluateSLA(entry.SLA, results, aggregateMetrics(results))
	return len(issues) > 0
}
