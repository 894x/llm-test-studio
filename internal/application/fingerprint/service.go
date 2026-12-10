// Package fingerprint derives local model evidence from archived probe runs.
package fingerprint

import (
	"bytes"
	"cmp"
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"math"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"time"

	casebundle "github.com/894x/llm-test-studio/data/cases"
	fingerprintbundle "github.com/894x/llm-test-studio/data/fingerprints"
	suitebundle "github.com/894x/llm-test-studio/data/suites"
	"github.com/894x/llm-test-studio/internal/application/reporting"
	"github.com/894x/llm-test-studio/internal/canonicaljson"
	"github.com/894x/llm-test-studio/internal/casecodec"
	"github.com/894x/llm-test-studio/internal/domain"
	"github.com/894x/llm-test-studio/internal/fileconfig"
	"github.com/894x/llm-test-studio/internal/protocol"
	"github.com/894x/llm-test-studio/internal/testspec"
)

const stateSchema = 1

type Profile struct {
	SchemaVersion            int              `json:"schema_version"`
	LibraryVersion           string           `json:"library_version"`
	Model                    string           `json:"model"`
	DocumentedVersion        string           `json:"documented_version"`
	Endpoint                 string           `json:"endpoint"`
	Protocol                 domain.Protocol  `json:"protocol"`
	SuiteID                  string           `json:"suite_id"`
	PlanName                 string           `json:"plan_name"`
	SamplesPerProbe          int              `json:"samples_per_probe"`
	ReferenceSamplesPerProbe int              `json:"reference_samples_per_probe"`
	SamplingRequest          *SamplingRequest `json:"sampling_request,omitempty"`
}

type SamplingRequest = fingerprintbundle.SamplingRequest

// Counts is ordered A, B, C, D, OTHER.
type Counts [5]int

func (counts *Counts) UnmarshalJSON(raw []byte) error {
	var values []int
	if err := json.Unmarshal(raw, &values); err != nil {
		return err
	}
	if len(values) != len(counts) {
		return errors.New("fingerprint counts require five values")
	}
	copy(counts[:], values)
	return nil
}

type Probe struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	Category string `json:"category"`
	Prompt   string `json:"prompt"`
	Counts   Counts `json:"counts"`
}

type Snapshot struct {
	Profile
	Probes                 []Probe         `json:"probes"`
	ReferenceSamples       int             `json:"reference_samples"`
	ReferenceSourceVersion string          `json:"reference_source_version,omitempty"`
	ReferenceBatches       int             `json:"reference_batches"`
	ReferenceConsistency   []CategoryScore `json:"reference_consistency,omitempty"`
}

type Library struct {
	Snapshot
	References        []Snapshot         `json:"references"`
	BuiltinPairs      []BuiltinPair      `json:"builtin_pairs,omitempty"`
	BuiltinReferences []BuiltinReference `json:"builtin_references,omitempty"`
}

type CategoryScore struct {
	Category string  `json:"category"`
	Score    float64 `json:"score"`
}

type BuiltinReference struct {
	Model            string `json:"model"`
	SourceVersion    string `json:"source_version"`
	ReferenceSamples int    `json:"reference_samples"`
}

type BuiltinPair struct {
	LeftModel          string          `json:"left_model"`
	RightModel         string          `json:"right_model"`
	Similarity         float64         `json:"similarity"`
	CategorySimilarity []CategoryScore `json:"category_similarity"`
}

type CandidateScore struct {
	Model              string          `json:"model"`
	Rank               int             `json:"rank"`
	Similarity         float64         `json:"similarity"`
	ReferenceSamples   int             `json:"reference_samples"`
	SamplingMode       string          `json:"sampling_mode"`
	CategorySimilarity []CategoryScore `json:"category_similarity"`
}

type Inspection struct {
	SchemaVersion      int               `json:"schema_version"`
	ReportID           string            `json:"report_id"`
	Note               string            `json:"note,omitempty"`
	Compatible         bool              `json:"compatible"`
	Official           bool              `json:"official"`
	Complete           bool              `json:"complete"`
	Recorded           bool              `json:"recorded"`
	RecordedModel      string            `json:"recorded_model,omitempty"`
	CanRecord          bool              `json:"can_record"`
	ValidSamples       int               `json:"valid_samples"`
	ProbeCounts        map[string]Counts `json:"probe_counts"`
	Similarity         *float64          `json:"similarity,omitempty"`
	CategorySimilarity []CategoryScore   `json:"category_similarity,omitempty"`
	Reference          Library           `json:"reference"`
	Candidates         []CandidateScore  `json:"candidates"`
}

type batch struct {
	ID          string            `json:"id"`
	Source      string            `json:"source"`
	CollectedAt time.Time         `json:"collected_at"`
	Counts      map[string]Counts `json:"counts"`
}

type state struct {
	SchemaVersion int     `json:"schema_version"`
	ProfileDigest string  `json:"profile_digest"`
	Batches       []batch `json:"batches"`
}

type Service struct {
	*referenceLibrary
	historical map[string]*referenceLibrary
}

type libraryDefinition struct {
	version         string
	suiteID         string
	planName        string
	probeCount      int
	samplesPerProbe int
	catalogVersions []string
	readOnly        bool
}

type referenceLibrary struct {
	mu               sync.Mutex
	path             string
	definition       libraryDefinition
	profile          Profile
	probes           []Probe
	specs            map[string][]byte
	profileDigest    string
	bundled          []Snapshot
	profileFiles     fs.FS
	seedReference    []byte
	inheritedPrimary *Snapshot
	localReferences  map[string]*referenceLibrary
}

func New(directory string) (*Service, error) {
	active, err := newReferenceLibrary(directory, libraryDefinition{
		version: "4", suiteID: fingerprintbundle.V4SuiteID, planName: fingerprintbundle.V4PlanName,
		probeCount: fingerprintbundle.V3ProbeCount, samplesPerProbe: fingerprintbundle.V4SamplesPerProbe,
		catalogVersions: []string{"2", "3"},
	})
	if err != nil {
		return nil, fmt.Errorf("load V4 fingerprint: %w", err)
	}
	historical := map[string]*referenceLibrary{}
	for _, definition := range []libraryDefinition{
		{
			version: "1", suiteID: fingerprintbundle.ArchivedSuiteID, planName: fingerprintbundle.ArchivedPlanName,
			probeCount: fingerprintbundle.ProbeCount, samplesPerProbe: fingerprintbundle.SamplesPerProbe, readOnly: true,
		},
		{
			version: "2", suiteID: fingerprintbundle.SuiteID, planName: fingerprintbundle.PlanName,
			probeCount: fingerprintbundle.ProbeCount, samplesPerProbe: fingerprintbundle.SamplesPerProbe, catalogVersions: []string{"2"},
		},
		{
			version: "3", suiteID: fingerprintbundle.V3SuiteID, planName: fingerprintbundle.V3PlanName,
			probeCount: fingerprintbundle.V3ProbeCount, samplesPerProbe: fingerprintbundle.SamplesPerProbe, catalogVersions: []string{"2", "3"},
		},
	} {
		library, err := newReferenceLibrary(directory, definition)
		if err != nil {
			return nil, fmt.Errorf("load V%s fingerprint: %w", definition.version, err)
		}
		historical[definition.suiteID] = library
	}
	if err := active.inheritReferences(historical[fingerprintbundle.V3SuiteID]); err != nil {
		return nil, fmt.Errorf("load V4 reference provenance: %w", err)
	}
	return &Service{referenceLibrary: active, historical: historical}, nil
}

func newReferenceLibrary(directory string, definition libraryDefinition) (*referenceLibrary, error) {
	profileFiles, err := fs.Sub(fingerprintbundle.Profiles, "v"+definition.version)
	if err != nil {
		return nil, err
	}
	service := &referenceLibrary{
		path:         filepath.Join(directory, "deepseek-flash-v"+definition.version+".json"),
		profileFiles: profileFiles, definition: definition, probes: []Probe{}, specs: map[string][]byte{},
	}
	rawProfile, err := fs.ReadFile(profileFiles, "deepseek-flash.json")
	if err != nil {
		return nil, err
	}
	if err := json.Unmarshal(rawProfile, &service.profile); err != nil {
		return nil, err
	}
	profile := service.profile
	if !service.validProfile(profile) {
		return nil, errors.New("invalid bundled fingerprint profile")
	}
	if err := service.loadProbes(); err != nil {
		return nil, err
	}
	if len(service.probes) != definition.probeCount {
		return nil, fmt.Errorf("model fingerprint requires %d bundled probes", definition.probeCount)
	}
	service.profileDigest, err = service.digest(rawProfile)
	if err != nil {
		return nil, err
	}
	service.bundled, err = service.loadBundledReferences()
	if err != nil {
		return nil, err
	}
	service.seedReference, err = fs.ReadFile(profileFiles, "deepseek-flash-reference.json")
	if err != nil && !errors.Is(err, fs.ErrNotExist) {
		return nil, err
	}
	if definition.readOnly {
		if _, err := decodeState(service.seedReference, service.profileDigest, service.profile, service.probes); err != nil {
			return nil, err
		}
	}
	return service, nil
}

func (service *referenceLibrary) loadProbes() error {
	if service.definition.readOnly {
		raw, err := fs.ReadFile(service.profileFiles, "probes.json")
		if err != nil {
			return err
		}
		var probes []json.RawMessage
		if err := json.Unmarshal(raw, &probes); err != nil {
			return err
		}
		for index, raw := range probes {
			path := fmt.Sprintf("fingerprint-v%s/%02d/case.json", service.definition.version, index+1)
			testCase, err := casecodec.DecodeFilesystemCase(path, raw)
			if err != nil {
				return err
			}
			if err := service.loadProbe(testCase); err != nil {
				return err
			}
		}
		return nil
	}
	suitePath := "openai-chat/model-fingerprint-v" + service.definition.version + "/suite.json"
	raw, err := suitebundle.Bundle.ReadFile(suitePath)
	if err != nil {
		return err
	}
	var suite struct {
		Cases []domain.CaseRef `json:"cases"`
	}
	if err := json.Unmarshal(raw, &suite); err != nil {
		return fmt.Errorf("read probe order from %s: %w", suitePath, err)
	}
	catalog := make(map[string]domain.TestCase, len(suite.Cases))
	for _, version := range service.definition.catalogVersions {
		paths, err := fs.Glob(casebundle.Bundle, "fingerprint-v"+version+"/*/case.json")
		if err != nil {
			return err
		}
		for _, path := range paths {
			raw, err := casebundle.Bundle.ReadFile(path)
			if err != nil {
				return err
			}
			testCase, err := casecodec.DecodeFilesystemCase(path, raw)
			if err != nil {
				return err
			}
			if _, duplicate := catalog[testCase.ID]; duplicate {
				return fmt.Errorf("duplicate fingerprint case %q in %s", testCase.ID, path)
			}
			catalog[testCase.ID] = testCase
		}
	}
	for _, member := range suite.Cases {
		testCase, exists := catalog[member.CaseID]
		if !exists {
			return fmt.Errorf("fingerprint suite %s references unknown case %q", suitePath, member.CaseID)
		}
		if err := service.loadProbe(testCase); err != nil {
			return fmt.Errorf("load fingerprint case %q: %w", member.CaseID, err)
		}
	}
	return nil
}

func (service *referenceLibrary) validProfile(profile Profile) bool {
	return profile.SchemaVersion == stateSchema && profile.Protocol == "openai-chat" &&
		profile.SuiteID == service.definition.suiteID && profile.LibraryVersion == service.definition.version &&
		profile.PlanName == service.definition.planName &&
		profile.SamplesPerProbe == service.definition.samplesPerProbe &&
		profile.ReferenceSamplesPerProbe >= profile.SamplesPerProbe &&
		profile.ReferenceSamplesPerProbe%profile.SamplesPerProbe == 0
}

func (service *referenceLibrary) digest(profile []byte) (string, error) {
	definition, err := canonicaljson.Normalize(profile)
	if err != nil {
		return "", err
	}
	digest := sha256.New()
	digest.Write(definition)
	for _, probe := range service.probes {
		fmt.Fprintf(digest, "\n%s\n", probe.ID)
		digest.Write(service.specs[probe.ID])
	}
	return fmt.Sprintf("%x", digest.Sum(nil)), nil
}

func (service *referenceLibrary) loadProbe(testCase domain.TestCase) error {
	definition, err := canonicaljson.Normalize(testCase.Definitions[service.profile.Protocol])
	if err != nil {
		return err
	}
	spec, err := testspec.Decode(definition)
	if err != nil {
		return err
	}
	var request struct {
		Messages []struct {
			Content string `json:"content"`
		} `json:"messages"`
	}
	if err := json.Unmarshal(spec.Request.Body, &request); err != nil {
		return err
	}
	if len(request.Messages) != 1 || request.Messages[0].Content == "" || service.specs[testCase.ID] != nil {
		return errors.New("invalid model fingerprint probe")
	}
	service.specs[testCase.ID] = definition
	service.probes = append(service.probes, Probe{
		ID: testCase.ID, Name: testCase.Name,
		Category: testCase.Dimension, Prompt: request.Messages[0].Content,
	})
	return nil
}

func (service *referenceLibrary) Snapshot() (Library, error) {
	service.mu.Lock()
	defer service.mu.Unlock()
	states, err := service.readReferences()
	if err != nil {
		return Library{}, err
	}
	library := service.library(states)
	if err := service.addBuiltinComparison(&library); err != nil {
		return Library{}, err
	}
	return library, nil
}

func (service *Service) Inspect(ctx context.Context, detail reporting.Detail, record bool) (Inspection, error) {
	library := service.referenceLibrary
	entries := detail.Report.PlanSnapshot.Entries
	if len(entries) == 1 {
		if historical, exists := service.historical[entries[0].TargetID]; exists {
			library = historical
		}
	}
	return library.inspectReport(ctx, detail, record)
}

func (service *referenceLibrary) inspectReport(ctx context.Context, detail reporting.Detail, record bool) (Inspection, error) {
	service.mu.Lock()
	defer service.mu.Unlock()
	states, err := service.readReferences()
	if err != nil {
		return Inspection{}, err
	}

	result := service.inspect(detail, states)
	if !record || result.Recorded {
		return result, nil
	}
	if !result.CanRecord {
		return result, nil
	}

	target := service.referenceFor(detail.Report.PlanSnapshot.Channel.UpstreamModelName)
	stored := states[target.profile.Model]
	stored.Batches = append(stored.Batches, batch{
		ID: detail.Report.RunID, Source: "run", CollectedAt: detail.Report.GeneratedAt, Counts: result.ProbeCounts,
	})
	raw, err := json.MarshalIndent(stored, "", "  ")
	if err != nil {
		return Inspection{}, err
	}
	if err := fileconfig.WriteAtomically(ctx, target.path, raw); err != nil {
		return Inspection{}, err
	}
	states[target.profile.Model] = stored
	return service.inspect(detail, states), nil
}

func (service *referenceLibrary) inspect(detail reporting.Detail, states map[string]state) Inspection {
	result := Inspection{
		SchemaVersion: stateSchema, ReportID: detail.Report.ID,
		Note:        detail.Report.PlanSnapshot.FingerprintNote,
		ProbeCounts: map[string]Counts{}, Reference: service.library(states),
		Candidates: []CandidateScore{},
	}
	entry, compatible, aligned := service.compatibleEntry(detail)
	result.Compatible = compatible
	if !compatible {
		return result
	}
	channel := detail.Report.PlanSnapshot.Channel
	target := service.referenceFor(channel.UpstreamModelName)
	result.Official = target != nil && target.isOfficial(channel) && (target == service || aligned)
	result.ProbeCounts = service.count(detail.RequestResults, entry.EntryID, detail.Report.RunID)
	for _, counts := range result.ProbeCounts {
		result.ValidSamples += sum(counts)
	}
	result.Complete = detail.Report.RunStatus == domain.RunCompleted &&
		result.ValidSamples == len(service.probes)*service.profile.SamplesPerProbe
	if result.Official {
		stored := states[target.profile.Model]
		result.Recorded = slices.ContainsFunc(stored.Batches, func(item batch) bool {
			return item.Source == "run" && item.ID == detail.Report.RunID
		})
		if result.Recorded {
			result.RecordedModel = target.profile.Model
		}
		referenceReady := len(stored.Batches)*target.profile.SamplesPerProbe >= target.profile.ReferenceSamplesPerProbe
		result.CanRecord = !service.definition.readOnly && result.Complete && !result.Recorded && !referenceReady
	}
	if result.ValidSamples == 0 {
		return result
	}
	for _, reference := range result.Reference.References {
		primary := reference.Model == service.profile.Model
		if !reference.ready() || reference.Model == result.RecordedModel {
			continue
		}
		candidate := compareReference(reference, result.ProbeCounts)
		if primary {
			result.Similarity = &candidate.Similarity
			result.CategorySimilarity = candidate.CategorySimilarity
		}
		result.Candidates = append(result.Candidates, candidate)
	}
	rankCandidates(result.Candidates)
	return result
}

func compareReference(reference Snapshot, counts map[string]Counts) CandidateScore {
	score, categories := similarity(reference.Probes, counts)
	return CandidateScore{
		Model: reference.Model, Similarity: score, CategorySimilarity: categories,
		ReferenceSamples: reference.ReferenceSamples, SamplingMode: reference.samplingMode(),
	}
}

func rankCandidates(candidates []CandidateScore) {
	slices.SortFunc(candidates, func(left, right CandidateScore) int {
		if order := cmp.Compare(right.Similarity, left.Similarity); order != 0 {
			return order
		}
		return cmp.Compare(left.Model, right.Model)
	})
	for index := range candidates {
		rank := index + 1
		// Scores that round to the same displayed tenth share a rank.
		if index > 0 && math.Round(candidates[index].Similarity*10) == math.Round(candidates[index-1].Similarity*10) {
			rank = candidates[index-1].Rank
		}
		candidates[index].Rank = rank
	}
}

func (service *referenceLibrary) compatibleEntry(detail reporting.Detail) (domain.RunEntrySnapshot, bool, bool) {
	snapshot := detail.Report.PlanSnapshot
	validRun := detail.Source == reporting.SourceRun && detail.Report.Protocol == service.profile.Protocol
	switch detail.Report.RunStatus {
	case domain.RunCompleted, domain.RunCancelled, domain.RunFailed:
	default:
		return domain.RunEntrySnapshot{}, false, false
	}
	if !validRun || len(snapshot.Entries) != 1 {
		return domain.RunEntrySnapshot{}, false, false
	}
	entry := snapshot.Entries[0]
	boundedConcurrency := entry.Load.Concurrency >= 1 && entry.Load.Concurrency <= uint32(len(service.probes))
	validLoad := entry.Load.Mode == domain.LoadFixedConcurrency && boundedConcurrency &&
		entry.Load.RequestCount == uint64(len(service.probes)*service.profile.SamplesPerProbe) &&
		entry.Load.RatePerSecond == 0 && entry.Load.DurationMS == 0 && entry.WarmupCount == 0
	if !validLoad || entry.TargetID != service.profile.SuiteID || len(entry.CaseDefinitions) != len(service.probes) {
		return domain.RunEntrySnapshot{}, false, false
	}
	sampling, err := fingerprintbundle.ModelSampling(entry.TargetID, snapshot.Channel.UpstreamModelName)
	if err != nil {
		return domain.RunEntrySnapshot{}, false, false
	}
	matchesOriginal, matchesAligned := true, sampling.Enabled()
	seen := make(map[string]bool, len(service.probes))
	for _, testCase := range entry.CaseDefinitions {
		expected, exists := service.specs[testCase.ID]
		if !exists || seen[testCase.ID] {
			return domain.RunEntrySnapshot{}, false, false
		}
		definition, err := canonicaljson.Normalize(testCase.Definitions[service.profile.Protocol])
		if err != nil {
			return domain.RunEntrySnapshot{}, false, false
		}
		seen[testCase.ID] = true
		if bytes.Equal(expected, definition) {
			matchesAligned = false
		} else {
			matchesOriginal = false
			if matchesAligned {
				aligned, err := sampling.Apply(expected)
				matchesAligned = err == nil && bytes.Equal(aligned, definition)
			}
		}
		if !matchesOriginal && !matchesAligned {
			return domain.RunEntrySnapshot{}, false, false
		}
	}
	return entry, true, matchesAligned
}

func (service *referenceLibrary) isOfficial(channel domain.ChannelSnapshot) bool {
	if channel.UpstreamModelName != service.profile.Model || channel.Protocol != service.profile.Protocol {
		return false
	}
	address, err := url.Parse(channel.BaseURL)
	if err != nil {
		return false
	}
	if service.profile.Model != "deepseek-flash" {
		if address.RawPath != "" {
			return false
		}
		resolved, err := protocol.ResolveAddress(channel.BaseURL, protocol.OpenAIChatPath, nil)
		return err == nil && resolved.Endpoint == service.profile.Endpoint
	}
	officialOrigin := address.Scheme == "https" && address.Host == "api.deepseek.com" && address.User == nil
	plainURL := address.RawQuery == "" && !address.ForceQuery && address.Fragment == "" && address.RawPath == ""
	if !officialOrigin || !plainURL {
		return false
	}
	switch strings.TrimSuffix(address.Path, "/") {
	case "", "/v1", "/chat/completions", "/v1/chat/completions":
		return true
	}
	return false
}

func (service *referenceLibrary) count(results []domain.Result, entryID, runID string) map[string]Counts {
	output := make(map[string]Counts, len(service.probes))
	for _, probe := range service.probes {
		output[probe.ID] = Counts{}
	}
	for _, result := range results {
		counts, exists := output[result.CaseID]
		measured := result.EntryID == entryID && result.RunID == runID && result.Dimensions["phase"] == "measured"
		if !exists || !measured || sum(counts) >= service.profile.SamplesPerProbe {
			continue
		}
		answer, ok := visibleAnswer(result)
		if ok {
			counts[answer]++
			output[result.CaseID] = counts
		}
	}
	return output
}

func visibleAnswer(result domain.Result) (int, bool) {
	observation := result.Observation
	if result.ExecutionStatus != domain.ExecutionCompleted || observation == nil {
		return 0, false
	}
	if observation.HTTPStatus == nil || *observation.HTTPStatus != 200 {
		return 0, false
	}
	var response struct {
		Choices []struct {
			FinishReason string `json:"finish_reason"`
		} `json:"choices"`
	}
	if err := json.Unmarshal(observation.Response, &response); err != nil {
		return 0, false
	}
	if len(response.Choices) != 1 || response.Choices[0].FinishReason != "stop" {
		return 0, false
	}
	if observation.Text == nil {
		return 4, true
	}
	text := strings.ToUpper(strings.TrimSpace(*observation.Text))
	switch {
	case strings.HasSuffix(text, "."):
		text = strings.TrimSuffix(text, ".")
	case strings.HasSuffix(text, "。"):
		text = strings.TrimSuffix(text, "。")
	}
	if len(text) == 1 && text[0] >= 'A' && text[0] <= 'D' {
		return int(text[0] - 'A'), true
	}
	return 4, true
}

func (service *referenceLibrary) read() (state, error) {
	file, err := os.Open(service.path)
	if errors.Is(err, os.ErrNotExist) {
		return service.readBundledSeed()
	}
	if err != nil {
		return state{}, err
	}
	defer file.Close()
	const maxStateBytes = 64 * 1024
	raw, err := io.ReadAll(io.LimitReader(file, maxStateBytes+1))
	if err != nil {
		return state{}, err
	}
	if len(raw) > maxStateBytes {
		return state{}, errors.New("fingerprint reference exceeds its size limit")
	}
	return decodeState(raw, service.profileDigest, service.profile, service.probes)
}

func (service *referenceLibrary) readBundledSeed() (state, error) {
	seed := bytes.TrimSpace(service.seedReference)
	if len(seed) > 0 && !bytes.Equal(seed, []byte("null")) {
		return decodeState(seed, service.profileDigest, service.profile, service.probes)
	}
	return state{SchemaVersion: stateSchema, ProfileDigest: service.profileDigest, Batches: []batch{}}, nil
}

func decodeState(raw []byte, digest string, profile Profile, probes []Probe) (state, error) {
	var stored state
	decoder := json.NewDecoder(bytes.NewReader(raw))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&stored); err != nil {
		return state{}, fmt.Errorf("read fingerprint reference: %w", err)
	}
	if decoder.Decode(new(any)) != io.EOF || !validState(stored, digest, profile, probes) {
		return state{}, errors.New("invalid or unsupported fingerprint reference")
	}
	return stored, nil
}

func validState(stored state, digest string, profile Profile, probes []Probe) bool {
	current := stored.SchemaVersion == stateSchema && stored.ProfileDigest == digest
	bounded := len(stored.Batches)*profile.SamplesPerProbe <= profile.ReferenceSamplesPerProbe
	if !current || !bounded || stored.Batches == nil {
		return false
	}
	seen := map[string]bool{}
	for _, item := range stored.Batches {
		validID := domain.IsUUID(item.ID) && !seen[item.ID]
		validSource := item.Source == "run" || item.Source == "official_api"
		if !validID || !validSource || item.CollectedAt.IsZero() || len(item.Counts) != len(probes) {
			return false
		}
		seen[item.ID] = true
		for _, probe := range probes {
			counts := item.Counts[probe.ID]
			if sum(counts) != profile.SamplesPerProbe {
				return false
			}
			for _, count := range counts {
				if count < 0 || count > profile.SamplesPerProbe {
					return false
				}
			}
		}
	}
	return true
}

func snapshot(profile Profile, probes []Probe, stored state) Snapshot {
	view := Snapshot{Profile: profile, Probes: slices.Clone(probes)}
	view.ReferenceBatches = len(stored.Batches)
	view.ReferenceSamples = len(probes) * view.ReferenceBatches * profile.SamplesPerProbe
	for index := range view.Probes {
		probe := &view.Probes[index]
		for _, item := range stored.Batches {
			for answer, count := range item.Counts[probe.ID] {
				probe.Counts[answer] += count
			}
		}
	}
	if view.ReferenceBatches >= 2 {
		view.ReferenceConsistency = referenceConsistency(view.Probes, stored.Batches)
	}
	return view
}

func referenceConsistency(reference []Probe, batches []batch) []CategoryScore {
	scores := []CategoryScore{}
	for _, item := range batches {
		remainder := slices.Clone(reference)
		for index := range remainder {
			probe := &remainder[index]
			for answer, count := range item.Counts[probe.ID] {
				probe.Counts[answer] -= count
			}
		}
		_, categories := similarity(remainder, item.Counts)
		if len(scores) == 0 {
			scores = categories
			continue
		}
		for index, category := range categories {
			scores[index].Score += category.Score
		}
	}
	for index := range scores {
		scores[index].Score /= float64(len(batches))
	}
	return scores
}

func similarity(probes []Probe, candidate map[string]Counts) (float64, []CategoryScore) {
	var distance float64
	covered := 0
	categories := []CategoryScore{}
	frequencies := map[string]int{}
	indices := map[string]int{}
	for _, probe := range probes {
		counts := candidate[probe.ID]
		if sum(counts) == 0 {
			continue
		}
		covered++
		probeDistance := jensenShannonDistance(probe.Counts, counts)
		distance += probeDistance
		index, exists := indices[probe.Category]
		if !exists {
			index = len(categories)
			indices[probe.Category] = index
			categories = append(categories, CategoryScore{Category: probe.Category})
		}
		categories[index].Score += probeDistance
		frequencies[probe.Category]++
	}
	if covered == 0 {
		return 0, nil
	}
	for index, category := range categories {
		categories[index].Score = distanceScore(category.Score, frequencies[category.Category])
	}
	return distanceScore(distance, covered), categories
}

func distanceScore(distance float64, count int) float64 {
	return 100 * (1 - min(1, distance/float64(count)))
}

func jensenShannonDistance(reference, candidate Counts) float64 {
	referenceTotal, candidateTotal := float64(sum(reference)), float64(sum(candidate))
	var divergence float64
	for index := range candidate {
		p := float64(reference[index]) / referenceTotal
		q := float64(candidate[index]) / candidateTotal
		mean := (p + q) / 2
		if p > 0 {
			divergence += p * math.Log2(p/mean) / 2
		}
		if q > 0 {
			divergence += q * math.Log2(q/mean) / 2
		}
	}
	return math.Sqrt(max(0, divergence))
}

func sum(counts Counts) int {
	total := 0
	for _, count := range counts {
		total += count
	}
	return total
}
