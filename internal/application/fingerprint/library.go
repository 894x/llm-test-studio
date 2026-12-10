package fingerprint

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"path/filepath"
	"slices"
	"strings"

	fingerprintbundle "github.com/894x/llm-test-studio/data/fingerprints"
)

func (service *referenceLibrary) library(states map[string]state) Library {
	primary := service.primarySnapshot(states[service.profile.Model])
	references := make([]Snapshot, 0, 1+len(service.bundled))
	references = append(references, primary)
	for _, reference := range service.bundled {
		if local := service.localReferences[reference.Model]; local != nil {
			if stored := states[reference.Model]; len(stored.Batches) > 0 {
				reference = snapshot(local.profile, service.probes, stored)
			}
		}
		references = append(references, reference)
	}
	return Library{Snapshot: primary, References: references}
}

func (service *referenceLibrary) addBuiltinComparison(library *Library) error {
	stored, err := service.readBundledSeed()
	if err != nil {
		return err
	}
	primary := service.primarySnapshot(stored)
	references := make([]Snapshot, 0, 1+len(service.bundled))
	if primary.ready() {
		references = append(references, primary)
	}
	for _, reference := range service.bundled {
		if reference.ready() {
			references = append(references, reference)
		}
	}

	library.BuiltinPairs = make([]BuiltinPair, 0, len(references)*(len(references)-1)/2)
	library.BuiltinReferences = make([]BuiltinReference, 0, len(references))
	for leftIndex, left := range references {
		version := left.ReferenceSourceVersion
		if version == "" {
			version = left.LibraryVersion
		}
		library.BuiltinReferences = append(library.BuiltinReferences, BuiltinReference{
			Model: left.Model, SourceVersion: version, ReferenceSamples: left.ReferenceSamples,
		})
		for _, right := range references[leftIndex+1:] {
			counts := make(map[string]Counts, len(right.Probes))
			for _, probe := range right.Probes {
				counts[probe.ID] = probe.Counts
			}
			score, categories := similarity(left.Probes, counts)
			library.BuiltinPairs = append(library.BuiltinPairs, BuiltinPair{
				LeftModel: left.Model, RightModel: right.Model,
				Similarity: score, CategorySimilarity: categories,
			})
		}
	}
	return nil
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

// inheritReferences exposes the original V3 distributions without copying, doubling,
// or importing those samples into the writable V4 reference state.
func (service *referenceLibrary) inheritReferences(source *referenceLibrary) error {
	if !slices.Equal(service.probes, source.probes) {
		return errors.New("reference probe order or metadata differs")
	}
	for _, probe := range service.probes {
		if !bytes.Equal(service.specs[probe.ID], source.specs[probe.ID]) {
			return errors.New("reference probe request differs")
		}
	}
	stored, err := source.readBundledSeed()
	if err != nil {
		return err
	}
	project := func(reference Snapshot) Snapshot {
		reference.ReferenceSourceVersion = reference.LibraryVersion
		reference.LibraryVersion = service.profile.LibraryVersion
		reference.SuiteID = service.profile.SuiteID
		reference.PlanName = service.profile.PlanName
		reference.SamplesPerProbe = service.profile.SamplesPerProbe
		return reference
	}
	primary := project(snapshot(source.profile, source.probes, stored))
	service.inheritedPrimary = &primary
	service.localReferences = make(map[string]*referenceLibrary, len(source.bundled))
	for _, reference := range source.bundled {
		inherited := project(reference)
		service.bundled = append(service.bundled, inherited)
		profile := inherited.Profile
		profile.ReferenceSamplesPerProbe = service.profile.ReferenceSamplesPerProbe
		sampling, err := fingerprintbundle.ModelSampling(profile.SuiteID, profile.Model)
		if err != nil {
			return err
		}
		if !sampling.Enabled() {
			return fmt.Errorf("missing V4 sampling options for %q", profile.Model)
		}
		// Bind the local state to the full wire options, including GLM's thinking and token fields.
		raw, err := json.Marshal(struct {
			Profile
			WireSampling fingerprintbundle.ProbeSampling `json:"wire_sampling"`
		}{Profile: profile, WireSampling: sampling})
		if err != nil {
			return err
		}
		digest, err := service.digest(raw)
		if err != nil {
			return err
		}
		service.localReferences[profile.Model] = &referenceLibrary{
			profile: profile, profileDigest: digest, probes: service.probes,
			path: filepath.Join(filepath.Dir(service.path), profile.Model+"-v4.json"),
		}
	}
	return nil
}

func (service *referenceLibrary) primarySnapshot(stored state) Snapshot {
	if len(stored.Batches) == 0 && service.inheritedPrimary != nil {
		inherited := *service.inheritedPrimary
		inherited.Probes = slices.Clone(inherited.Probes)
		return inherited
	}
	return snapshot(service.profile, service.probes, stored)
}

// Read the reference files under the owning library's lock, so comparison and recording use one view.
func (service *referenceLibrary) readReferences() (map[string]state, error) {
	primary, err := service.read()
	if err != nil {
		return nil, err
	}
	states := map[string]state{service.profile.Model: primary}
	for model, local := range service.localReferences {
		stored, err := local.read()
		if err != nil {
			return nil, fmt.Errorf("read %s V4 reference: %w", model, err)
		}
		states[model] = stored
	}
	return states, nil
}

func (service *referenceLibrary) referenceFor(model string) *referenceLibrary {
	if model == service.profile.Model {
		return service
	}
	return service.localReferences[model]
}
