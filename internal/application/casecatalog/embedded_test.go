package casecatalog_test

import (
	"bytes"
	"context"
	"errors"
	"testing"

	casebundle "github.com/894x/llm-test-studio/data/cases"
	"github.com/894x/llm-test-studio/internal/application/casecatalog"
)

func TestPreloadedCatalogIsolatesDefinitionsAndOverrides(t *testing.T) {
	files := casecatalog.PreloadEmbedded(casebundle.Bundle)
	open := func(root string) *casecatalog.Service {
		service, err := casecatalog.New(casecatalog.Options{Builtin: files, UserRoot: root})
		if err != nil {
			t.Fatal(err)
		}
		return service
	}
	root := t.TempDir()
	first := open(root)
	second := open(t.TempDir())
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	if _, err := first.Entries(ctx); !errors.Is(err, context.Canceled) {
		t.Fatal("cancelled catalog read succeeded")
	}
	entries, err := first.Entries(t.Context())
	if err != nil || len(entries) == 0 {
		t.Fatalf("read embedded cases: %v", err)
	}
	original := entries[0]
	for _, raw := range original.TestCase.Definitions {
		clear(raw)
	}
	count, err := second.Count(t.Context())
	if err != nil || count != len(entries) {
		t.Fatalf("count after client edit: %d, %v", count, err)
	}
	writeUserCase(t, root, original.Group, original.Directory, "{}")
	if _, err := first.Entries(t.Context()); err == nil {
		t.Fatal("invalid user override hidden by preload")
	}
	other, err := second.Find(t.Context(), original.TestCase.ID)
	if err != nil || other.Source != casecatalog.SourceBuiltin {
		t.Fatalf("independent selection: %v", err)
	}
	for protocol, raw := range other.TestCase.Definitions {
		if bytes.Equal(raw, original.TestCase.Definitions[protocol]) {
			t.Fatal("preloaded case shared its mutable definitions")
		}
	}
}
