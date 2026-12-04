package reporting

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/894x/llm-test-studio/internal/domain"
	"github.com/894x/llm-test-studio/internal/testspec"
	"github.com/google/uuid"
)

const (
	caseMatrixPageSize    = 40
	caseMatrixRunPageSize = 3
	caseMatrixHistorySize = 25
)

const (
	matrixAcross   = "channels"
	matrixTimeline = "history"

	matrixPassed    = "passed"
	matrixFailed    = "failed"
	matrixPending   = "indeterminate"
	matrixObserved  = "observed"
	matrixNotRun    = "not_run"
	matrixUncovered = "not_covered"
	matrixMissing   = "no_record"
)

var ErrInvalidCaseMatrix = errors.New("invalid case matrix query")

type CaseMatrixRequest struct {
	Mode        string          `json:"mode"`
	ModelID     string          `json:"model_id"`
	Protocol    domain.Protocol `json:"protocol"`
	ChannelID   string          `json:"channel_id"`
	SuiteID     string          `json:"suite_id"`
	PeriodDays  int             `json:"period_days"`
	Search      string          `json:"search"`
	Differences bool            `json:"differences"`
	Page        int             `json:"page"`
	RunPage     int             `json:"run_page"`
	BaselineID  string          `json:"baseline_id"`
	CaseID      string          `json:"case_id"`
}

func (request CaseMatrixRequest) validate() error {
	if request.Mode != matrixAcross && request.Mode != matrixTimeline {
		return ErrInvalidCaseMatrix
	}
	for _, id := range []string{request.ModelID, request.ChannelID, request.SuiteID, request.BaselineID, request.CaseID} {
		if id != "" && !domain.IsUUID(id) {
			return ErrInvalidCaseMatrix
		}
	}
	if request.Protocol != "" && request.Protocol.Validate() != nil {
		return ErrInvalidCaseMatrix
	}
	switch request.PeriodDays {
	case 0, 7, 30, 90:
	default:
		return ErrInvalidCaseMatrix
	}
	if len(request.Search) > 400 || request.Page < 0 || request.Page > 1_000_000 {
		return ErrInvalidCaseMatrix
	}
	if request.RunPage < 0 || request.RunPage > 1_000_000 {
		return ErrInvalidCaseMatrix
	}
	if request.CaseID != "" && request.ChannelID == "" {
		return ErrInvalidCaseMatrix
	}
	return nil
}

type CaseMatrixScope struct {
	Model    domain.ReportSubject `json:"model"`
	Protocol domain.Protocol      `json:"protocol"`
}

type CaseMatrixColumn struct {
	ID        string     `json:"id"`
	Name      string     `json:"name"`
	ChannelID string     `json:"channel_id"`
	At        *time.Time `json:"at,omitempty"`
	Tested    int        `json:"tested"`
	Total     int        `json:"total"`
}

type CaseMatrixCell struct {
	Status    string     `json:"status"`
	Change    string     `json:"change"`
	At        *time.Time `json:"at,omitempty"`
	ReportID  string     `json:"report_id,omitempty"`
	RunID     string     `json:"run_id,omitempty"`
	EntryID   string     `json:"entry_id,omitempty"`
	EntryName string     `json:"entry_name,omitempty"`
	Upstream  string     `json:"upstream_model,omitempty"`
	Revision  uint64     `json:"revision,omitempty"`
}

type CaseMatrixRow struct {
	ID        string           `json:"id"`
	Key       string           `json:"key"`
	Name      string           `json:"name"`
	Dimension string           `json:"dimension"`
	Cells     []CaseMatrixCell `json:"cells"`
}

type CaseMatrix struct {
	SchemaVersion int                    `json:"schema_version"`
	Scopes        []CaseMatrixScope      `json:"scopes"`
	Channels      []domain.ReportSubject `json:"channels"`
	Suites        []domain.ReportSubject `json:"suites"`
	Columns       []CaseMatrixColumn     `json:"columns"`
	Rows          []CaseMatrixRow        `json:"rows"`
	History       []CaseMatrixCell       `json:"history"`
	ModelID       string                 `json:"model_id"`
	Protocol      domain.Protocol        `json:"protocol"`
	ChannelID     string                 `json:"channel_id"`
	BaselineID    string                 `json:"baseline_id"`
	TotalRows     int                    `json:"total_rows"`
	MoreRows      bool                   `json:"more_rows"`
	MoreRuns      bool                   `json:"more_runs"`
}

type CaseMatrixSubject struct {
	Scope   CaseMatrixScope
	Channel domain.ReportSubject
}

type CaseMatrixArchive struct {
	ReportID string
	RunID    string
	Channel  domain.ReportSubject
	PlanName string
	Upstream string
	At       time.Time
	Entries  []CaseMatrixEntry
	Seed     uint64
	Results  []CaseMatrixResult
}

// CaseMatrixEntry reads the frozen case identity and comparison inputs.
// The full executable definitions are loaded by the report detail.
type CaseMatrixEntry struct {
	EntryID         string                                `json:"entry_id"`
	TargetKind      domain.PlanTargetKind                 `json:"target_kind"`
	TargetID        string                                `json:"target_id"`
	Name            string                                `json:"name"`
	Suite           *domain.ReportSubject                 `json:"suite"`
	Cases           []domain.CaseRevisionRef              `json:"cases"`
	CaseDefinitions []matrixCaseDefinition                `json:"case_definitions"`
	CaseInputs      map[string]map[string]json.RawMessage `json:"case_inputs"`
	Parameters      map[string]json.RawMessage            `json:"parameters"`
	Load            domain.LoadProfile                    `json:"load"`
	SLA             domain.SLAProfile                     `json:"sla"`
	Settings        testspec.RunSettings                  `json:"settings"`
	WarmupCount     uint32                                `json:"warmup_count"`
}

type matrixCaseDefinition struct {
	ID        string `json:"id"`
	Revision  uint64 `json:"revision"`
	Key       string `json:"key"`
	Name      string `json:"name"`
	Dimension string `json:"dimension"`
}

type CaseMatrixResult struct {
	CaseID         string                 `json:"case_id"`
	EntryID        string                 `json:"entry_id"`
	At             time.Time              `json:"at"`
	Status         testspec.VerdictStatus `json:"status"`
	ExecutionCount *int                   `json:"execution_count"`
}

// CaseMatrixReader reads the subjects and archives from one repository snapshot.
// The consumer treats its archive values as read-only.
type CaseMatrixReader interface {
	CaseMatrixSubjects(context.Context) ([]CaseMatrixSubject, error)
	VisitCaseMatrixArchives(context.Context, CaseMatrixScope, time.Time, func(CaseMatrixArchive) error) error
}

type caseMatrixCatalog interface {
	ReadCaseMatrix(context.Context, func(CaseMatrixReader) error) error
}

func (service Service) CaseMatrix(ctx context.Context, request CaseMatrixRequest) (CaseMatrix, error) {
	return service.readCaseMatrix(ctx, request, false)
}

func (service Service) readCaseMatrix(ctx context.Context, request CaseMatrixRequest, full bool) (CaseMatrix, error) {
	if err := request.validate(); err != nil {
		return CaseMatrix{}, err
	}
	catalog, ok := service.catalog.(caseMatrixCatalog)
	if !ok {
		return CaseMatrix{}, ErrUnavailable
	}
	result := CaseMatrix{
		SchemaVersion: 1, Scopes: []CaseMatrixScope{}, Channels: []domain.ReportSubject{},
		Suites: []domain.ReportSubject{}, Columns: []CaseMatrixColumn{}, Rows: []CaseMatrixRow{},
		History: []CaseMatrixCell{}, ChannelID: request.ChannelID,
	}
	state := matrixRead{
		request: request, data: &result, full: full, rows: map[string]*matrixRow{},
		runs: []CaseMatrixColumn{}, suites: map[string]domain.ReportSubject{}, history: []CaseMatrixCell{},
	}
	var since time.Time
	if request.PeriodDays != 0 {
		since = time.Now().UTC().AddDate(0, 0, -request.PeriodDays)
	}
	err := catalog.ReadCaseMatrix(ctx, func(reader CaseMatrixReader) error {
		subjects, err := reader.CaseMatrixSubjects(ctx)
		if err != nil {
			return err
		}
		scope := result.selectScope(subjects, request)
		if scope.Model.ID == "" {
			return nil
		}
		if request.Mode == matrixTimeline && result.ChannelID == "" && len(result.Channels) > 0 {
			result.ChannelID = result.Channels[0].ID
		}
		return reader.VisitCaseMatrixArchives(ctx, scope, since, state.read)
	})
	if err != nil {
		return CaseMatrix{}, classifyPortError(ctx, err)
	}
	if result.ModelID != "" {
		state.project()
	}
	return result, nil
}

func (data *CaseMatrix) selectScope(subjects []CaseMatrixSubject, request CaseMatrixRequest) CaseMatrixScope {
	models := map[string]domain.ReportSubject{}
	var requestedName string
	for _, subject := range subjects {
		model := subject.Scope.Model
		if _, exists := models[model.Name]; !exists {
			id := uuid.NewSHA1(uuid.NameSpaceURL, []byte("llm-test-studio/case-matrix/model/"+model.Name)).String()
			models[model.Name] = domain.ReportSubject{ID: id, Name: model.Name}
		}
		if requestedName == "" && (request.ModelID == models[model.Name].ID || request.ModelID == model.ID) {
			requestedName = model.Name
		}
	}
	var selected CaseMatrixScope
	seen := map[CaseMatrixScope]bool{}
	for _, subject := range subjects {
		scope := subject.Scope
		scope.Model = models[scope.Model.Name]
		if !seen[scope] {
			seen[scope] = true
			data.Scopes = append(data.Scopes, scope)
		}
		modelMatches := request.ModelID == "" || requestedName == scope.Model.Name
		protocolMatches := request.Protocol == "" || request.Protocol == scope.Protocol
		if selected.Model.ID == "" && modelMatches && protocolMatches {
			selected = scope
		}
	}
	channels := map[string]bool{}
	for _, subject := range subjects {
		scopeMatches := subject.Scope.Model.Name == selected.Model.Name && subject.Scope.Protocol == selected.Protocol
		if !scopeMatches || channels[subject.Channel.ID] {
			continue
		}
		channels[subject.Channel.ID] = true
		data.Channels = append(data.Channels, subject.Channel)
	}
	slices.SortFunc(data.Channels, compareMatrixSubjects)
	data.ModelID = selected.Model.ID
	data.Protocol = selected.Protocol
	return selected
}

func compareMatrixSubjects(left, right domain.ReportSubject) int {
	if cmp := strings.Compare(left.Name, right.Name); cmp != 0 {
		return cmp
	}
	return strings.Compare(left.ID, right.ID)
}

type matrixObservation struct {
	cell       CaseMatrixCell
	conditions [sha256.Size]byte
}

type matrixRow struct {
	row          CaseMatrixRow
	observations map[string]matrixObservation
}

type matrixRead struct {
	request  CaseMatrixRequest
	data     *CaseMatrix
	full     bool
	rows     map[string]*matrixRow
	suites   map[string]domain.ReportSubject
	runs     []CaseMatrixColumn
	history  []CaseMatrixCell
	runCount int
}

func (state *matrixRead) read(archive CaseMatrixArchive) error {
	results := make(map[string]CaseMatrixResult, len(archive.Results))
	for _, result := range archive.Results {
		key := detailResultKey(result.EntryID, result.CaseID)
		if _, exists := results[key]; !exists {
			results[key] = result
		}
	}
	historyMode := state.request.Mode == matrixTimeline
	channelMatches := state.data.ChannelID == "" || state.data.ChannelID == archive.Channel.ID
	observations := map[string]matrixObservation{}
	for index := range archive.Entries {
		entry := &archive.Entries[index]
		if entry.TargetKind == domain.PlanTargetPerformance {
			continue
		}
		if entry.TargetKind == domain.PlanTargetSuite {
			if _, exists := state.suites[entry.TargetID]; !exists {
				name := entry.Name
				if entry.Suite != nil {
					name = entry.Suite.Name
				}
				state.suites[entry.TargetID] = domain.ReportSubject{ID: entry.TargetID, Name: name}
			}
		}
		if state.request.SuiteID != "" && (entry.TargetKind != domain.PlanTargetSuite || entry.TargetID != state.request.SuiteID) {
			continue
		}
		if !channelMatches && (historyMode || state.request.CaseID != "") {
			continue
		}
		if err := state.readEntry(&archive, entry, results, observations); err != nil {
			return err
		}
	}
	if len(observations) == 0 {
		return nil
	}
	if state.request.CaseID != "" {
		if observation, ok := observations[state.request.CaseID]; ok {
			state.history = append(state.history, observation.cell)
		}
		return nil
	}
	if historyMode {
		state.readHistoryRun(archive, observations)
		return nil
	}
	if channelMatches {
		for id, observation := range observations {
			state.rows[id].keep(archive.Channel.ID, observation)
		}
	}
	return nil
}

func (state *matrixRead) readEntry(
	archive *CaseMatrixArchive,
	entry *CaseMatrixEntry,
	results map[string]CaseMatrixResult,
	observations map[string]matrixObservation,
) error {
	if len(entry.Cases) != len(entry.CaseDefinitions) {
		return ErrInconsistent
	}
	for i, ref := range entry.Cases {
		if state.request.CaseID != "" && ref.CaseID != state.request.CaseID {
			continue
		}
		def := &entry.CaseDefinitions[i]
		if def.ID != ref.CaseID || def.Revision != ref.Revision {
			return ErrInconsistent
		}
		if state.rows[def.ID] == nil {
			state.rows[def.ID] = &matrixRow{
				row:          CaseMatrixRow{ID: def.ID, Key: def.Key, Name: def.Name, Dimension: def.Dimension},
				observations: map[string]matrixObservation{},
			}
		}
		result := results[detailResultKey(entry.EntryID, ref.CaseID)]
		status, err := matrixResultStatus(result)
		if err != nil {
			return err
		}
		at := archive.At
		if !result.At.IsZero() && status != matrixNotRun {
			at = result.At
		}
		conditions, err := json.Marshal(struct {
			Revision uint64
			Inputs   map[string]json.RawMessage
			Params   map[string]json.RawMessage
			Load     domain.LoadProfile
			SLA      domain.SLAProfile
			Settings testspec.RunSettings
			Warmup   uint32
			Seed     uint64
		}{Revision: ref.Revision, Inputs: entry.CaseInputs[ref.CaseID], Params: entry.Parameters,
			Load: entry.Load, SLA: entry.SLA, Settings: entry.Settings, Warmup: entry.WarmupCount, Seed: archive.Seed})
		if err != nil {
			return fmt.Errorf("case matrix conditions: %w", err)
		}
		observation := matrixObservation{conditions: sha256.Sum256(conditions), cell: CaseMatrixCell{
			Status: status, At: &at, ReportID: archive.ReportID, RunID: archive.RunID,
			EntryID: entry.EntryID, EntryName: entry.Name, Upstream: archive.Upstream, Revision: ref.Revision,
		}}
		if previous, ok := observations[ref.CaseID]; !ok || preferMatrixObservation(observation, previous) {
			observations[ref.CaseID] = observation
		}
	}
	return nil
}

func matrixResultStatus(result CaseMatrixResult) (string, error) {
	if result.CaseID == "" || (result.ExecutionCount != nil && *result.ExecutionCount == 0) {
		return matrixNotRun, nil
	}
	switch result.Status {
	case testspec.VerdictPassed:
		return matrixPassed, nil
	case testspec.VerdictFailed:
		return matrixFailed, nil
	case testspec.VerdictIndeterminate:
		return matrixPending, nil
	case testspec.VerdictNotApplicable:
		return matrixObserved, nil
	default:
		return "", ErrInconsistent
	}
}

func preferMatrixObservation(current, previous matrixObservation) bool {
	if current.cell.Status == matrixNotRun && previous.cell.Status != matrixNotRun {
		return false
	}
	if current.cell.Status != matrixNotRun && previous.cell.Status == matrixNotRun {
		return true
	}
	return current.cell.At.After(*previous.cell.At)
}

func (row *matrixRow) keep(id string, observation matrixObservation) {
	if previous, ok := row.observations[id]; !ok || preferMatrixObservation(observation, previous) {
		row.observations[id] = observation
	}
}

func (state *matrixRead) readHistoryRun(archive CaseMatrixArchive, observations map[string]matrixObservation) {
	index := state.runCount
	state.runCount++
	start := state.request.RunPage * caseMatrixRunPageSize
	if !state.full && (index < start || index >= start+caseMatrixRunPageSize) {
		return
	}
	at := archive.At
	state.runs = append(state.runs, CaseMatrixColumn{
		ID: archive.RunID, Name: archive.PlanName, ChannelID: archive.Channel.ID, At: &at,
	})
	for id, observation := range observations {
		state.rows[id].keep(archive.RunID, observation)
	}
}

func (state *matrixRead) project() {
	data := state.data
	for _, suite := range state.suites {
		data.Suites = append(data.Suites, suite)
	}
	slices.SortFunc(data.Suites, compareMatrixSubjects)
	if state.request.CaseID != "" {
		data.TotalRows = len(state.history)
		data.History, data.MoreRows = matrixPage(state.history, state.request.Page, caseMatrixHistorySize)
		return
	}
	history := state.request.Mode == matrixTimeline
	if history {
		data.MoreRuns = !state.full && state.runCount > (state.request.RunPage+1)*caseMatrixRunPageSize
		slices.Reverse(state.runs)
		data.Columns = state.runs
		if len(data.Columns) > 0 {
			data.BaselineID = data.Columns[0].ID
			for _, column := range data.Columns {
				if column.ID == state.request.BaselineID {
					data.BaselineID = column.ID
				}
			}
		}
	} else {
		for _, channel := range data.Channels {
			if data.ChannelID == "" || channel.ID == data.ChannelID {
				data.Columns = append(data.Columns, CaseMatrixColumn{
					ID: channel.ID, Name: channel.Name, ChannelID: channel.ID,
				})
			}
		}
	}
	rows := make([]CaseMatrixRow, 0, len(state.rows))
	query := strings.ToLower(strings.TrimSpace(state.request.Search))
	for _, source := range state.rows {
		row := source.row
		if len(data.Columns) == 0 || !matrixSearchMatches(row, query) {
			continue
		}
		row.Cells = projectMatrixCells(source, data, history)
		if !state.request.Differences || matrixRowHasDifference(row.Cells) {
			rows = append(rows, row)
		}
	}
	slices.SortFunc(rows, func(left, right CaseMatrixRow) int {
		if cmp := strings.Compare(left.Dimension, right.Dimension); cmp != 0 {
			return cmp
		}
		return compareMatrixSubjects(
			domain.ReportSubject{ID: left.ID, Name: left.Name},
			domain.ReportSubject{ID: right.ID, Name: right.Name},
		)
	})
	data.TotalRows = len(rows)
	if state.full {
		data.Rows = rows
		return
	}
	data.Rows, data.MoreRows = matrixPage(rows, state.request.Page, caseMatrixPageSize)
}

func matrixPage[T any](values []T, page, size int) ([]T, bool) {
	start := min(len(values), page*size)
	end := min(len(values), start+size)
	return values[start:end], end < len(values)
}

func matrixSearchMatches(row CaseMatrixRow, query string) bool {
	return query == "" || strings.Contains(strings.ToLower(row.Name+" "+row.Key+" "+row.ID), query)
}

func projectMatrixCells(row *matrixRow, data *CaseMatrix, history bool) []CaseMatrixCell {
	cells := make([]CaseMatrixCell, len(data.Columns))
	baseline := row.observations[data.BaselineID]
	baselineIndex := 0
	for index, column := range data.Columns {
		if column.ID == data.BaselineID {
			baselineIndex = index
		}
	}
	for index := range data.Columns {
		column := &data.Columns[index]
		observation := row.observations[column.ID]
		cell := observation.cell
		if cell.Status == "" {
			cell.Status = matrixMissing
			if history {
				cell.Status = matrixUncovered
			}
		}
		if matrixMeasured(cell.Status) {
			column.Tested++
		}
		column.Total++
		if history && column.ID != data.BaselineID {
			cell.Change = compareMatrixObservations(baseline, observation, index < baselineIndex)
		}
		cells[index] = cell
	}
	if !history {
		markMatrixChannelDifferences(row, data.Columns, cells)
	}
	return cells
}

func matrixMeasured(status string) bool {
	switch status {
	case matrixPassed, matrixFailed, matrixPending, matrixObserved:
		return true
	default:
		return false
	}
}

func compareMatrixObservations(baseline, current matrixObservation, older bool) string {
	left, right := baseline.cell.Status, current.cell.Status
	if !matrixMeasured(left) || !matrixMeasured(right) {
		if left != right {
			return "coverage_changed"
		}
		return ""
	}
	if baseline.conditions != current.conditions || baseline.cell.Upstream != current.cell.Upstream {
		return "conditions_changed"
	}
	if left == right {
		return ""
	}
	if !older && left == matrixPassed && right == matrixFailed {
		return "regressed"
	}
	if !older && left == matrixFailed && right == matrixPassed {
		return "recovered"
	}
	return "changed"
}

func markMatrixChannelDifferences(row *matrixRow, columns []CaseMatrixColumn, cells []CaseMatrixCell) {
	statuses := map[[sha256.Size]byte]string{}
	different := map[[sha256.Size]byte]bool{}
	for index, column := range columns {
		cell := cells[index]
		if !matrixMeasured(cell.Status) {
			continue
		}
		key := row.observations[column.ID].conditions
		if status, ok := statuses[key]; ok && status != cell.Status {
			different[key] = true
		}
		statuses[key] = cell.Status
	}
	for index, column := range columns {
		if matrixMeasured(cells[index].Status) && different[row.observations[column.ID].conditions] {
			cells[index].Change = "changed"
		}
	}
}

func matrixRowHasDifference(cells []CaseMatrixCell) bool {
	return slices.ContainsFunc(cells, func(cell CaseMatrixCell) bool { return cell.Change != "" })
}
