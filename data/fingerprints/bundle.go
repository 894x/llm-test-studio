package fingerprintbundle

import "embed"

const (
	ArchivedPlanID    = "7f626c44-a953-5ba6-9a92-cdb84099d573"
	ArchivedSuiteID   = "fc225780-2bd0-5b50-9d8e-a5e19ffa7f66"
	ArchivedPlanName  = "模型指纹采样 · 48 × 5"
	PlanID            = "2f499b73-4ead-5027-81ff-f5fc519ed2b3"
	SuiteID           = "cace24b9-e6d1-5659-aa37-8f062457de6a"
	PlanName          = "模型指纹采样 V2 · 48 × 5"
	ProbeCount        = 48
	V3PlanID          = "c9cf69b1-3e14-54b8-9ede-6dc6fb10ca63"
	V3SuiteID         = "6675f7eb-c98c-5e92-a46a-ce854d3123b6"
	V3PlanName        = "模型指纹采样 V3 · 96 × 5"
	V3ProbeCount      = 96
	SamplesPerProbe   = 5
	V4PlanID          = "bce09561-5ba2-415a-8ed5-41f8ae9a12f1"
	V4SuiteID         = "0e84f4c0-549e-5c82-9f2a-c4c5beef725f"
	V4PlanName        = "模型指纹采样 V4 · 96 × 10"
	V4SamplesPerProbe = 10
)

//go:embed v1/*.json v2/*.json v3/*.json v4/*.json
var Profiles embed.FS

// Schedule describes the fixed sampling budget of a runnable fingerprint plan.
type Schedule struct {
	SuiteID         string
	ProbeCount      uint32
	SamplesPerProbe uint64
}

func SamplingSchedule(planID string) (Schedule, bool) {
	switch planID {
	case PlanID:
		return Schedule{SuiteID: SuiteID, ProbeCount: ProbeCount, SamplesPerProbe: SamplesPerProbe}, true
	case V3PlanID:
		return Schedule{SuiteID: V3SuiteID, ProbeCount: V3ProbeCount, SamplesPerProbe: SamplesPerProbe}, true
	case V4PlanID:
		return Schedule{SuiteID: V4SuiteID, ProbeCount: V3ProbeCount, SamplesPerProbe: V4SamplesPerProbe}, true
	default:
		return Schedule{}, false
	}
}

func (schedule Schedule) RequestCount() uint64 {
	return uint64(schedule.ProbeCount) * schedule.SamplesPerProbe
}
