package fingerprint

import (
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"strings"
)

func (service *referenceLibrary) library(stored state) Library {
	primary := snapshot(service.profile, service.probes, stored)
	references := make([]Snapshot, 0, 1+len(service.bundled))
	references = append(references, primary)
	references = append(references, service.bundled...)
	return Library{Snapshot: primary, References: references}
}

func (service *referenceLibrary) builtinPairs() ([]BuiltinPair, error) {
	stored, err := service.readBundledSeed()
	if err != nil {
		return nil, err
	}
	primary := snapshot(service.profile, service.probes, stored)
	references := make([]Snapshot, 0, 1+len(service.bundled))
	if primary.ready() {
		references = append(references, primary)
	}
	for _, reference := range service.bundled {
		if reference.ready() {
			references = append(references, reference)
		}
	}

	pairs := make([]BuiltinPair, 0, len(references)*(len(references)-1)/2)
	for leftIndex, left := range references {
		for _, right := range references[leftIndex+1:] {
			counts := make(map[string]Counts, len(right.Probes))
			for _, probe := range right.Probes {
				counts[probe.ID] = probe.Counts
			}
			score, categories := similarity(left.Probes, counts)
			pairs = append(pairs, BuiltinPair{
				LeftModel: left.Model, RightModel: right.Model,
				Similarity: score, CategorySimilarity: categories,
			})
		}
	}
	return pairs, nil
}

func (service *referenceLibrary) loadBundledReferences() ([]Snapshot, error) {
	files, err := fs.Glob(service.profileFiles, "*-reference.json")
	if err != nil {
		return nil, err
	}
	references := make([]Snapshot, 0, len(files))
	for _, file := range files {
		model := strings.TrimSuffix(file, "-reference.json")
		if model == service.profile.Model {
			// This profile can also load the legacy writable workspace file.
			continue
		}
		reference, err := service.loadBundledReference(model, file)
		if err != nil {
			return nil, fmt.Errorf("load bundled fingerprint %q: %w", model, err)
		}
		references = append(references, reference)
	}
	return references, nil
}

func (service *referenceLibrary) loadBundledReference(model, file string) (Snapshot, error) {
	raw, err := fs.ReadFile(service.profileFiles, model+".json")
	if err != nil {
		return Snapshot{}, err
	}
	var profile Profile
	if err := json.Unmarshal(raw, &profile); err != nil {
		return Snapshot{}, err
	}
	request := profile.SamplingRequest
	validRequest := request == nil || (!request.Stream && request.MaxCompletionTokens > 0 &&
		(request.ReasoningEffort == "" || request.ReasoningEffort == "low"))
	if !service.validProfile(profile) || profile.Model != model || !validRequest {
		return Snapshot{}, errors.New("incompatible bundled profile")
	}
	digest, err := service.digest(raw)
	if err != nil {
		return Snapshot{}, err
	}
	counts, err := fs.ReadFile(service.profileFiles, file)
	if err != nil {
		return Snapshot{}, err
	}
	stored, err := decodeState(counts, digest, profile, service.probes)
	if err != nil {
		return Snapshot{}, err
	}
	return snapshot(profile, service.probes, stored), nil
}

func (reference Snapshot) ready() bool {
	return reference.ReferenceSamples >= len(reference.Probes)*reference.ReferenceSamplesPerProbe
}

func (reference Snapshot) samplingMode() string {
	if reference.SamplingRequest != nil && reference.SamplingRequest.ReasoningEffort == "low" {
		return "reasoning_low"
	}
	if reference.Model == "deepseek-flash" {
		return "thinking_disabled"
	}
	return "standard"
}
