package parallel

import (
	"context"
	"errors"
	"slices"
	"sync/atomic"
	"testing"
)

func TestMapOrderBoundAndErrors(t *testing.T) {
	items := make([]int, 100)
	for i := range items {
		items[i] = i
	}
	var running atomic.Int64
	results, err := Map(t.Context(), items, func(_ context.Context, i int) (int, error) {
		active := running.Add(1)
		defer running.Add(-1)
		if active > int64(Limit()) {
			return 0, errors.New("unbounded workers")
		}
		return i, nil
	})
	if err != nil || !slices.Equal(results, items) || running.Load() != 0 {
		t.Fatalf("ordered projection: %v", err)
	}
	rejected := errors.New("invalid document")
	results, err = Map(t.Context(), items, func(_ context.Context, i int) (int, error) {
		if i == 7 {
			return 0, rejected
		}
		return i, nil
	})
	if !errors.Is(err, rejected) || results != nil {
		t.Fatalf("partial document batch: %v", err)
	}
}

func TestMapCancellationWaitsForWorkers(t *testing.T) {
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	var active atomic.Int64
	results, err := Map(ctx, make([]int, 64), func(context.Context, int) (int, error) {
		active.Add(1)
		defer active.Add(-1)
		cancel()
		return 1, nil
	})
	if !errors.Is(err, context.Canceled) || results != nil || active.Load() != 0 {
		t.Fatal("cancelled map returned partial work")
	}
}
