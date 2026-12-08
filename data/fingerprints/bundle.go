package fingerprintbundle

import "embed"

const (
	ArchivedPlanID   = "7f626c44-a953-5ba6-9a92-cdb84099d573"
	ArchivedSuiteID  = "fc225780-2bd0-5b50-9d8e-a5e19ffa7f66"
	ArchivedPlanName = "模型指纹采样 · 48 × 5"
	PlanID           = "2f499b73-4ead-5027-81ff-f5fc519ed2b3"
	SuiteID          = "cace24b9-e6d1-5659-aa37-8f062457de6a"
	PlanName         = "模型指纹采样 V2 · 48 × 5"
	ProbeCount       = 48
	V3PlanID         = "c9cf69b1-3e14-54b8-9ede-6dc6fb10ca63"
	V3SuiteID        = "6675f7eb-c98c-5e92-a46a-ce854d3123b6"
	V3PlanName       = "模型指纹采样 V3 · 96 × 5"
	V3ProbeCount     = 96
	SamplesPerProbe  = 5
)

//go:embed v1/*.json v2/*.json v3/*.json
var Profiles embed.FS
