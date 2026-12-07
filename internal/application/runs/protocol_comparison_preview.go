package runs

import (
	"context"

	"github.com/894x/llm-test-studio/internal/domain"
)

type ProtocolComparisonPreview struct {
	Targets []ProtocolComparisonTarget `json:"targets"`
}

type ProtocolComparisonTarget struct {
	Protocol     domain.Protocol `json:"protocol"`
	Cases        int             `json:"cases"`
	SkippedCases int             `json:"skipped_cases,omitempty"`
	Skipped      bool            `json:"skipped,omitempty"`
	Requests     *int            `json:"requests"`
	Available    bool            `json:"available"`
	MissingItem  string          `json:"missing_item,omitempty"`
}

func (service *Preparer) PreviewProtocolComparison(
	ctx context.Context,
	planID, suiteID string,
) (ProtocolComparisonPreview, error) {
	isPlan := planID != "" && suiteID == "" && domain.IsUUID(planID)
	isSuite := suiteID != "" && planID == "" && domain.IsUUID(suiteID)
	if service == nil || ctx == nil || (!isPlan && !isSuite) {
		return ProtocolComparisonPreview{}, ErrInvalid
	}
	catalog, err := service.readPreparationCatalog(ctx, true)
	if err != nil {
		return ProtocolComparisonPreview{}, err
	}

	var plan domain.Plan
	if isPlan {
		plan, err = service.repository.GetPlan(ctx, planID)
		if err != nil {
			return ProtocolComparisonPreview{}, err
		}
	} else {
		suite, exists := catalog.suites[suiteID]
		if !exists {
			return ProtocolComparisonPreview{}, ErrNotRunnable
		}
		plan = domain.Plan{
			Name: suite.Name, Protocol: suite.Protocol,
			Entries: []domain.PlanEntry{{
				TargetKind: domain.PlanTargetSuite, TargetID: suite.ID,
				Load: domain.LoadProfile{Mode: domain.LoadSingle},
			}},
		}
	}
	if !domain.IsComparisonProtocol(plan.Protocol) {
		return ProtocolComparisonPreview{}, ErrNotRunnable
	}

	preview := ProtocolComparisonPreview{Targets: make([]ProtocolComparisonTarget, 0, 3)}
	for _, protocol := range domain.ComparisonProtocols() {
		target := ProtocolComparisonTarget{Protocol: protocol}
		requests, countKnown := 0, true
		hasRunnable, hasEmpty, invalid := false, false, false
		for _, entry := range plan.Entries {
			selection, err := catalog.selectEntry(entry, protocol)
			target.SkippedCases += selection.skipped
			if err != nil || selection.noCases() {
				hasEmpty = true
				target.MissingItem = entry.Name
				if suite, exists := catalog.suites[entry.TargetID]; exists {
					target.MissingItem = suite.Name
				}
				if err != nil {
					invalid = true
					break
				}
				continue
			}
			hasRunnable = true
			if entry.TargetKind == domain.PlanTargetPerformance || entry.Load.Mode != domain.LoadSingle || entry.WarmupCount != 0 {
				countKnown = false
			}
			for _, testCase := range selection.cases {
				definition, err := testCase.SpecFor(protocol)
				if err != nil {
					invalid, target.MissingItem = true, testCase.Name
					break
				}
				target.Cases++
				requests++
				if definition.Workflow != nil {
					requests += len(definition.Workflow.Steps)
				}
			}
			if invalid {
				break
			}
		}
		target.Available = hasRunnable && !hasEmpty && !invalid
		target.Skipped = hasEmpty && !hasRunnable && !invalid
		if target.Skipped {
			target.MissingItem = ""
		}
		if countKnown && target.Available {
			target.Requests = &requests
		}
		preview.Targets = append(preview.Targets, target)
	}
	return preview, nil
}
