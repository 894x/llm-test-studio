package fileconfig

import (
	"crypto/sha256"
	"sync"
)

// ParsedCache reuses validated authored documents by content, never by mtime.
// Reading the bytes still detects external edits, replacements and corruption.
// Callers own their returned copy; failed decodes are never cached.
type ParsedCache[T any] struct {
	mu      sync.Mutex
	entries map[string]parsedEntry[T]
}

type parsedEntry[T any] struct {
	digest [32]byte
	value  T
}

func (cache *ParsedCache[T]) Read(key string, raw []byte, decode func() (T, error), clone func(T) T) (T, error) {
	digest := sha256.Sum256(raw)
	cache.mu.Lock()
	entry, found := cache.entries[key]
	cache.mu.Unlock()
	if found && entry.digest == digest {
		return clone(entry.value), nil
	}
	// Parsing and cloning are independent for each captured document.
	// Keep the lock on the index only, never on caller-supplied code.
	value, err := decode()
	if err != nil {
		return value, err
	}
	cache.mu.Lock()
	if cache.entries == nil {
		cache.entries = map[string]parsedEntry[T]{}
	}
	// Do not flush a large catalog when the next new path arrives. Refresh
	// changed paths in place and evict just one entry for a new path.
	if _, exists := cache.entries[key]; !exists && len(cache.entries) >= 2048 {
		for old := range cache.entries {
			delete(cache.entries, old)
			break
		}
	}
	cache.entries[key] = parsedEntry[T]{digest: digest, value: value}
	cache.mu.Unlock()
	return clone(value), nil
}
