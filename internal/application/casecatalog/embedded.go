package casecatalog

import (
	"context"
	"embed"
	"io/fs"

	"github.com/894x/llm-test-studio/internal/domain"
)

type embeddedCatalog struct {
	embed.FS
	ready   chan struct{}
	entries map[string]discovered
	err     error
}

// PreloadEmbedded validates the binary's immutable cases while the desktop
// window starts. It never touches a workspace. Lookups of archived files still
// go through the embedded filesystem, and validation errors reach the caller.
func PreloadEmbedded(files embed.FS) fs.FS {
	catalog := &embeddedCatalog{FS: files, ready: make(chan struct{})}
	go func() {
		defer close(catalog.ready)
		catalog.entries, catalog.err = discoverFS(context.Background(), files, SourceBuiltin)
	}()
	return catalog
}

func (service *Service) builtinEntries(ctx context.Context, metadataOnly bool) (map[string]discovered, error) {
	catalog, ok := service.builtin.(*embeddedCatalog)
	if !ok {
		return discoverCachedFS(
			ctx,
			service.builtin,
			SourceBuiltin,
			&service.cache,
			metadataOnly,
		)
	}
	select {
	case <-ctx.Done():
		return nil, ctx.Err()
	case <-catalog.ready:
	}
	if catalog.err != nil {
		return nil, catalog.err
	}
	// Each merge owns its map and definitions. Overrides cannot mutate the
	// shared catalog or leak into a later read after a user file is removed.
	result := make(map[string]discovered, len(catalog.entries))
	for path, entry := range catalog.entries {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		entry.testCase = copyCase(entry.testCase, metadataOnly)
		result[path] = entry
	}
	return result, nil
}

func copyCase(value domain.TestCase, metadataOnly bool) domain.TestCase {
	if metadataOnly {
		return domain.TestCase{EntityMeta: value.EntityMeta}
	}
	value.Definitions = value.Definitions.Clone()
	return value
}
