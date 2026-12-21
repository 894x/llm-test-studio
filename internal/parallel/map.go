// Package parallel runs bounded CPU work on independently owned values.
package parallel

import (
	"context"
	"runtime"
	"sync"
	"sync/atomic"
)

// Limit leaves small machines at their runtime limit and caps the number of
// concurrent decoders and their temporary allocations on larger hosts.
func Limit() int { return min(12, runtime.GOMAXPROCS(0)) }

// Map preserves input order and returns no partial output on failure. The
// function must be safe for concurrent calls on distinct items.
func Map[T, U any](ctx context.Context, items []T, decode func(context.Context, T) (U, error)) ([]U, error) {
	results := make([]U, len(items))
	errs := make([]error, len(items))
	var next atomic.Int64
	var failed atomic.Bool
	worker := func() {
		for !failed.Load() && ctx.Err() == nil {
			i := int(next.Add(1) - 1)
			if i >= len(items) {
				return
			}
			results[i], errs[i] = decode(ctx, items[i])
			if errs[i] != nil {
				failed.Store(true)
				return
			}
		}
	}
	var group sync.WaitGroup
	workers := min(Limit(), len(items))
	for i := 1; i < workers; i++ {
		group.Go(worker)
	}
	worker()
	group.Wait()
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	for _, err := range errs {
		if err != nil {
			return nil, err
		}
	}
	return results, nil
}
