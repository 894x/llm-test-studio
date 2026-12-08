// Package workspace exposes the secret-free read model used by interactive
// adapters such as Wails. It deliberately returns presentation-neutral values
// instead of database rows or complete domain snapshots.
package workspace

import (
	"context"
	"errors"
	"sort"
	"strings"
	"time"

	"github.com/894x/llm-test-studio/internal/domain"
)

const CurrentSchemaVersion = 1

var (
	ErrUnavailable  = errors.New("workspace service unavailable")
	ErrInconsistent = errors.New("workspace data is inconsistent")
)

// Catalog supplies two bounded workspace reads. Implementations aggregate run
// list data in their storage layer; detail records are deliberately excluded.
type Catalog interface {
	ListPlans(context.Context) ([]domain.Plan, error)
	ListSuites(context.Context) ([]domain.Suite, error)
	ListRunProjections(context.Context) ([]RunProjection, error)
}

// Conclusion is the authoritative, sealed report conclusion for a run.
// ConclusionNone means that no sealed report exists yet; it is not inferred
// from request counts or the run lifecycle status.
type Conclusion string

const (
	ConclusionNone   Conclusion = "none"
	ConclusionPassed Conclusion = "passed"
	ConclusionFailed Conclusion = "failed"
)

func (conclusion Conclusion) Validate() error {
	switch conclusion {
	case ConclusionNone, ConclusionPassed, ConclusionFailed:
		return nil
	default:
		return errors.New("unknown workspace conclusion")
	}
}

// RunProjection contains only fields displayed by the workspace. Full Run
// snapshots and authored Case definitions belong to explicit detail reads.
type RunProjection struct {
	Meta          domain.EntityMeta
	JobID         string
	Plan          domain.EntityRevisionRef
	PlanName      string
	Model         TargetProjection
	Channel       TargetProjection
	Status        domain.RunStatus
	Source        string
	SuiteID       string
	Failure       *domain.RunFailure
	Entries       []RunEntryProjection
	ReportID      string
	Completed     uint64
	Passed        uint64
	Failed        uint64
	Observed      uint64
	Indeterminate uint64
	ArtifactCount uint64
	Conclusion    Conclusion
	EntryResults  []EntryResultProjection

	ProtocolComparisonID string
	FingerprintNote      string
}

type TargetProjection struct {
	domain.EntityRevisionRef
	Name string
}

type RunEntryProjection struct {
	Performance bool               `json:"performance,omitempty"`
	EntryID     string             `json:"entry_id"`
	Name        string             `json:"name"`
	CaseCount   uint64             `json:"case_count"`
	Load        domain.LoadProfile `json:"load"`
}

// EntryResultProjection counts distinct Cases with persisted results, not requests.
type EntryResultProjection struct {
	EntryID       string
	ObservedCases uint64
	Status        domain.EntryExecutionStatus
}

type EntryProgress struct {
	EntryID           string `json:"entry_id"`
	Name              string `json:"name"`
	CaseCount         uint64 `json:"case_count"`
	ObservedCaseCount uint64 `json:"observed_case_count"`
	Status            string `json:"status"`
}

type Service struct {
	catalog Catalog
}

func New(catalog Catalog) Service {
	return Service{catalog: catalog}
}

type Snapshot struct {
	SchemaVersion int           `json:"schema_version"`
	Plans         []PlanSummary `json:"plans"`
	Runs          []RunSummary  `json:"runs"`
	ActiveRunID   string        `json:"active_run_id,omitempty"`
}

type PlanSummary struct {
	ID             string          `json:"id"`
	Revision       uint64          `json:"revision"`
	Name           string          `json:"name"`
	Protocol       domain.Protocol `json:"protocol"`
	CaseCount      int             `json:"case_count"`
	RunCount       int             `json:"run_count"`
	LoadMode       domain.LoadMode `json:"load_mode"`
	Concurrency    uint32          `json:"concurrency"`
	RequestCount   uint64          `json:"request_count"`
	RatePerSecond  float64         `json:"rate_per_second"`
	DurationMS     uint64          `json:"duration_ms"`
	RequestTimeout uint64          `json:"request_timeout_ms"`
}

type RunSummary struct {
	JobID             string           `json:"job_id,omitempty"`
	ReportID          string           `json:"report_id,omitempty"`
	CaseCount         uint64           `json:"case_count"`
	ObservedCaseCount uint64           `json:"observed_case_count"`
	EntryProgress     []EntryProgress  `json:"entry_progress"`
	Source            string           `json:"source,omitempty"`
	SuiteID           string           `json:"suite_id,omitempty"`
	ID                string           `json:"id"`
	Revision          uint64           `json:"revision"`
	PlanID            string           `json:"plan_id"`
	PlanRevision      uint64           `json:"plan_revision"`
	PlanName          string           `json:"plan_name"`
	Status            domain.RunStatus `json:"status"`
	Conclusion        Conclusion       `json:"conclusion"`
	FailurePhase      domain.ErrorCode `json:"failure_phase,omitempty"`
	ErrorCode         domain.ErrorCode `json:"error_code,omitempty"`
	ModelID           string           `json:"model_id"`
	ModelRevision     uint64           `json:"model_revision"`
	ModelName         string           `json:"model_name"`
	ChannelID         string           `json:"channel_id"`
	ChannelRevision   uint64           `json:"channel_revision"`
	ChannelName       string           `json:"channel_name"`
	LoadMode          domain.LoadMode  `json:"load_mode"`
	Concurrency       uint32           `json:"concurrency"`
	RatePerSecond     float64          `json:"rate_per_second"`
	Planned           uint64           `json:"planned"`
	DurationMS        uint64           `json:"duration_ms"`
	Completed         uint64           `json:"completed"`
	Passed            uint64           `json:"passed"`
	Failed            uint64           `json:"failed"`
	Observed          uint64           `json:"observed"`
	Indeterminate     uint64           `json:"indeterminate"`
	ArtifactCount     uint64           `json:"artifact_count"`
	StartedAt         time.Time        `json:"started_at"`
	UpdatedAt         time.Time        `json:"updated_at"`

	ProtocolComparisonID string `json:"protocol_comparison_id,omitempty"`
	FingerprintNote      string `json:"fingerprint_note,omitempty"`
}

func (service Service) Snapshot(ctx context.Context) (Snapshot, error) {
	if service.catalog == nil {
		return Snapshot{}, ErrUnavailable
	}
	if ctx == nil {
		ctx = context.Background()
	}
	if err := ctx.Err(); err != nil {
		return Snapshot{}, err
	}

	plans, err := service.catalog.ListPlans(ctx)
	if err != nil {
		return Snapshot{}, safePortError(ctx, err)
	}
	if err := ctx.Err(); err != nil {
		return Snapshot{}, err
	}
	planByID := make(map[string]domain.Plan, len(plans))
	for _, plan := range plans {
		if err := plan.Validate(); err != nil {
			return Snapshot{}, ErrInconsistent
		}
		if _, duplicate := planByID[plan.ID]; duplicate {
			return Snapshot{}, ErrInconsistent
		}
		planByID[plan.ID] = plan
	}

	projections, err := service.catalog.ListRunProjections(ctx)
	if err != nil {
		return Snapshot{}, safePortError(ctx, err)
	}
	if err := ctx.Err(); err != nil {
		return Snapshot{}, err
	}

	runCounts := make(map[string]int, len(plans))
	runSummaries := make([]RunSummary, 0, len(projections))
	runIDs := make(map[string]struct{}, len(projections))
	for _, projection := range projections {
		if err := ctx.Err(); err != nil {
			return Snapshot{}, err
		}
		meta := projection.Meta
		if _, duplicate := runIDs[meta.ID]; duplicate {
			return Snapshot{}, ErrInconsistent
		}
		runIDs[meta.ID] = struct{}{}
		if err := projection.Validate(); err != nil {
			return Snapshot{}, ErrInconsistent
		}
		runCounts[projection.Plan.ID]++
		runSummaries = append(runSummaries, summarizeRun(projection))
	}

	planSummaries := make([]PlanSummary, 0, len(plans))
	suitesByID := map[string]domain.Suite{}
	if len(plans) > 0 {
		suites, err := service.catalog.ListSuites(ctx)
		if err != nil {
			return Snapshot{}, safePortError(ctx, err)
		}
		for _, suite := range suites {
			suitesByID[suite.ID] = suite
		}
	}
	for _, plan := range plans {
		load := summarizeEntryLoads(plan.Entries)
		caseCount := 0
		for _, entry := range plan.Entries {
			if entry.TargetKind == domain.PlanTargetCase {
				caseCount++
				continue
			}
			if suite, exists := suitesByID[entry.TargetID]; exists {
				caseCount += len(suite.Cases)
			}
		}
		planSummaries = append(planSummaries, PlanSummary{
			ID: plan.ID, Revision: plan.Revision, Name: plan.Name, Protocol: plan.Protocol,
			CaseCount: caseCount, RunCount: runCounts[plan.ID],
			LoadMode: load.Mode, Concurrency: load.Concurrency,
			RequestCount: load.RequestCount, RatePerSecond: load.RatePerSecond,
			DurationMS: load.DurationMS, RequestTimeout: load.RequestTimeoutMS,
		})
	}
	sort.Slice(planSummaries, func(left, right int) bool {
		if planSummaries[left].Name == planSummaries[right].Name {
			return planSummaries[left].ID < planSummaries[right].ID
		}
		return planSummaries[left].Name < planSummaries[right].Name
	})
	sort.Slice(runSummaries, func(left, right int) bool {
		if runSummaries[left].StartedAt.Equal(runSummaries[right].StartedAt) {
			return runSummaries[left].ID > runSummaries[right].ID
		}
		return runSummaries[left].StartedAt.After(runSummaries[right].StartedAt)
	})

	return Snapshot{
		SchemaVersion: CurrentSchemaVersion,
		Plans:         planSummaries,
		Runs:          runSummaries,
		ActiveRunID:   newestActiveRun(runSummaries),
	}, nil
}

func safePortError(ctx context.Context, err error) error {
	if contextErr := ctx.Err(); contextErr != nil {
		return contextErr
	}
	if errors.Is(err, context.Canceled) {
		return context.Canceled
	}
	if errors.Is(err, context.DeadlineExceeded) {
		return context.DeadlineExceeded
	}
	return ErrUnavailable
}

func (projection RunProjection) Validate() error {
	if !domain.ValidFingerprintNote(projection.FingerprintNote) {
		return errors.New("invalid run projection fingerprint note")
	}
	if err := projection.Meta.Validate(); err != nil {
		return err
	}
	if projection.ProtocolComparisonID != "" && !domain.IsUUID(projection.ProtocolComparisonID) {
		return errors.New("invalid protocol comparison identifier")
	}
	if projection.JobID != "" && !domain.IsUUID(projection.JobID) {
		return errors.New("invalid run job identity")
	}
	if err := projection.Plan.Validate("plan"); err != nil {
		return err
	}
	for _, target := range []TargetProjection{projection.Model, projection.Channel} {
		if err := target.EntityRevisionRef.Validate("target"); err != nil {
			return err
		}
		if strings.TrimSpace(target.Name) == "" {
			return errors.New("missing run target label")
		}
	}
	if strings.TrimSpace(projection.PlanName) == "" || len(projection.Entries) == 0 {
		return errors.New("missing run list plan or entries")
	}
	switch projection.Status {
	case domain.RunQueued, domain.RunStarting, domain.RunRunning, domain.RunDraining,
		domain.RunCompleted, domain.RunFailed, domain.RunCancelled:
	default:
		return errors.New("unknown run status")
	}
	if projection.Source != "" && projection.Source != "quick_task" {
		return errors.New("unknown run source")
	}
	if projection.Source == "quick_task" && projection.Plan.ID != projection.Meta.ID {
		return errors.New("quick task plan identity differs from run identity")
	}
	if projection.Source == "quick_task" && !domain.IsUUID(projection.SuiteID) {
		return errors.New("invalid quick task suite identity")
	}
	if projection.Source != "quick_task" && projection.SuiteID != "" {
		return errors.New("suite identity on a plan run")
	}
	if projection.ReportID != "" && !domain.IsUUID(projection.ReportID) {
		return errors.New("invalid report identity")
	}
	if projection.Failure != nil {
		if projection.Status != domain.RunFailed {
			return errors.New("failure on non-failed run")
		}
		if err := projection.Failure.Validate(); err != nil {
			return err
		}
	}
	entries := map[string]bool{}
	for _, entry := range projection.Entries {
		invalidIdentity := !domain.IsUUID(entry.EntryID) || entries[entry.EntryID]
		if invalidIdentity || strings.TrimSpace(entry.Name) == "" {
			return errors.New("invalid run entry identity or label")
		}
		entries[entry.EntryID] = true
		if entry.CaseCount == 0 && !entry.Performance {
			return errors.New("missing run entry cases")
		}
		if err := entry.Load.Validate(); err != nil {
			return err
		}
	}
	if err := projection.Conclusion.Validate(); err != nil {
		return err
	}
	if projection.Completed != projection.Passed+projection.Failed+projection.Observed+projection.Indeterminate {
		return errors.New("run result counts are inconsistent")
	}
	budget := entryRequestBudget(projection.Entries)
	if budget > 0 && projection.Completed > budget {
		return errors.New("run completed more requests than planned")
	}
	if err := validateEntryResults(projection); err != nil {
		return err
	}
	switch projection.Conclusion {
	case ConclusionPassed:
		if projection.Status != domain.RunCompleted {
			return errors.New("passing conclusion requires a completed run")
		}
	case ConclusionFailed:
		switch projection.Status {
		case domain.RunCompleted, domain.RunFailed, domain.RunCancelled:
		default:
			return errors.New("failed conclusion requires a terminal run")
		}
	}
	return nil
}

func summarizeRun(projection RunProjection) RunSummary {
	loads := make([]domain.LoadProfile, len(projection.Entries))
	for index, entry := range projection.Entries {
		loads[index] = entry.Load
	}
	load := aggregateSequentialLoads(loads)
	summary := RunSummary{
		ID: projection.Meta.ID, Revision: projection.Meta.Revision,
		JobID: projection.JobID, ReportID: projection.ReportID, ProtocolComparisonID: projection.ProtocolComparisonID,
		PlanID: projection.Plan.ID, PlanRevision: projection.Plan.Revision, PlanName: projection.PlanName,
		FingerprintNote: projection.FingerprintNote,
		Status:          projection.Status, Conclusion: projection.Conclusion, Source: projection.Source,
		SuiteID: projection.SuiteID,
		ModelID: projection.Model.ID, ModelRevision: projection.Model.Revision, ModelName: projection.Model.Name,
		ChannelID: projection.Channel.ID, ChannelRevision: projection.Channel.Revision, ChannelName: projection.Channel.Name,
		LoadMode: load.Mode, Concurrency: load.Concurrency,
		RatePerSecond: load.RatePerSecond, Planned: entryRequestBudget(projection.Entries), DurationMS: load.DurationMS,
		Completed: projection.Completed, Passed: projection.Passed, Failed: projection.Failed,
		Observed: projection.Observed, Indeterminate: projection.Indeterminate, ArtifactCount: projection.ArtifactCount,
		StartedAt: projection.Meta.CreatedAt, UpdatedAt: projection.Meta.UpdatedAt,
	}
	summary.EntryProgress = summarizeEntryProgress(projection)
	for _, entry := range summary.EntryProgress {
		summary.CaseCount += entry.CaseCount
		summary.ObservedCaseCount += entry.ObservedCaseCount
	}
	if projection.Failure != nil {
		summary.FailurePhase = projection.Failure.Phase
		summary.ErrorCode = projection.Failure.ErrorCode
	}
	return summary
}

func summarizeEntryLoads(suites []domain.PlanEntry) domain.LoadProfile {
	loads := make([]domain.LoadProfile, len(suites))
	for index, suite := range suites {
		loads[index] = suite.Load
	}
	return aggregateSequentialLoads(loads)
}

func aggregateSequentialLoads(loads []domain.LoadProfile) domain.LoadProfile {
	if len(loads) == 0 {
		return domain.LoadProfile{}
	}
	aggregate := loads[0]
	for _, load := range loads[1:] {
		aggregate.RequestCount += load.RequestCount
		aggregate.DurationMS += load.DurationMS
		if load.Concurrency > aggregate.Concurrency {
			aggregate.Concurrency = load.Concurrency
		}
		if load.RatePerSecond > aggregate.RatePerSecond {
			aggregate.RatePerSecond = load.RatePerSecond
		}
		if load.RequestTimeoutMS > aggregate.RequestTimeoutMS {
			aggregate.RequestTimeoutMS = load.RequestTimeoutMS
		}
	}
	return aggregate
}

func newestActiveRun(runs []RunSummary) string {
	for _, run := range runs {
		switch run.Status {
		case domain.RunQueued, domain.RunStarting, domain.RunRunning, domain.RunDraining:
			return run.ID
		}
	}
	return ""
}

// Summary validates and projects a single bounded history record.
func (projection RunProjection) Summary() (RunSummary, error) {
	if err := projection.Validate(); err != nil {
		return RunSummary{}, err
	}
	return summarizeRun(projection), nil
}
