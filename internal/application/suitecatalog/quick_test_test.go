package suitecatalog

import (
	"context"
	"io/fs"
	"os"
	"path/filepath"
	"runtime"
	"testing"
	"testing/fstest"
)

func TestAllAuthoredSuitesUseCurrentReferenceContract(t *testing.T) {
	_, source, _, _ := runtime.Caller(0)
	root := filepath.Join(filepath.Dir(source), "..", "..", "..", "data", "suites")
	catalog := os.DirFS(root)
	want, err := fs.Glob(catalog, "*/*/suite.json")
	if err != nil || len(want) == 0 {
		t.Fatalf("discover authored suites: %v", err)
	}
	service, err := New(Options{Builtin: catalog, UserRoot: t.TempDir()})
	if err != nil {
		t.Fatal(err)
	}
	entries, err := service.Entries(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if len(entries) != len(want) {
		t.Fatalf("suite count %d, want %d", len(entries), len(want))
	}
	for _, entry := range entries {
		if err := entry.Suite.Validate(); err != nil {
			t.Fatalf("%s: %v", entry.Suite.Key, err)
		}
	}
}

func TestSuiteRejectsDuplicateIdentities(t *testing.T) {
	data := suiteDocument(t, "Same")
	service, err := New(Options{Builtin: fstest.MapFS{"openai-chat/one/suite.json": &fstest.MapFile{Data: data}, "openai-chat/two/suite.json": &fstest.MapFile{Data: data}}, UserRoot: t.TempDir()})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := service.Entries(context.Background()); err == nil {
		t.Fatal("accepted duplicate identity")
	}
	if _, err := service.Find(context.Background(), "not-uuid"); err == nil {
		t.Fatal("accepted invalid id")
	}
}
