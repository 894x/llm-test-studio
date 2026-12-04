package casecodec

import (
	"fmt"
	"io/fs"
	"strings"

	"github.com/894x/llm-test-studio/internal/domain"
)

type CompatibilityCase struct {
	Group     string
	Directory string
	TestCase  domain.TestCase
}

// ReadCompatibilityCase reads a retired Case using the current filesystem decoder.
func ReadCompatibilityCase(source fs.FS, name string) (CompatibilityCase, error) {
	parts := strings.Split(name, "/")
	if len(parts) != 4 || parts[0] != "compatibility" || !fs.ValidPath(name) {
		return CompatibilityCase{}, fmt.Errorf("invalid compatibility Case path %q", name)
	}
	id, group := parts[1], parts[2]
	directory, jsonFile := strings.CutSuffix(parts[3], ".json")
	validDirectory := fs.ValidPath(directory) && directory != "." &&
		directory == strings.TrimSpace(directory) && !strings.ContainsAny(directory, `\:`)
	if !domain.IsUUID(id) || !jsonFile || !validDirectory {
		return CompatibilityCase{}, fmt.Errorf("invalid compatibility Case path %q", name)
	}
	raw, err := fs.ReadFile(source, name)
	if err != nil {
		return CompatibilityCase{}, err
	}
	testCase, err := DecodeFilesystemCase(name, raw)
	if err != nil {
		return CompatibilityCase{}, fmt.Errorf("load compatibility Case %q: %w", name, err)
	}
	if testCase.ID != id || !testCase.SupportsProtocol(domain.Protocol(group)) {
		return CompatibilityCase{}, fmt.Errorf("compatibility Case %q has a different ID or protocol", name)
	}
	return CompatibilityCase{Group: group, Directory: directory, TestCase: testCase}, nil
}
