// Package firsttoken limits the wait for the first semantic event of a request.
package firsttoken

import (
	"context"
	"errors"
	"sync"
	"time"
)

var errTimeout = errors.New("first token deadline exceeded")

type timeoutKey struct{}

type timeout struct {
	budget   time.Duration
	cancel   context.CancelCauseFunc
	deadline time.Time
	timer    *time.Timer
	resolved sync.Once
}

// WithTimeout prepares a request-scoped timer. The HTTP client starts it just
// before sending the request and the stream decoder stops it at its first token.
// Start, Observe, and the returned cleanup run inline with request execution.
// Cleanup releases the context and reports whether the deadline was exceeded.
func WithTimeout(ctx context.Context, budget time.Duration) (context.Context, func() bool) {
	ctx, cancel := context.WithCancelCause(ctx)
	limit := &timeout{budget: budget, cancel: cancel}
	return context.WithValue(ctx, timeoutKey{}, limit), func() bool {
		limit.stop()
		timedOut := context.Cause(ctx) == errTimeout
		cancel(nil)
		return timedOut
	}
}

func Enabled(ctx context.Context) bool {
	return fromContext(ctx) != nil
}

func Start(ctx context.Context, started time.Time) {
	limit := fromContext(ctx)
	if limit == nil || limit.timer != nil {
		return
	}
	limit.deadline = started.Add(limit.budget)
	limit.timer = time.AfterFunc(time.Until(limit.deadline), func() {
		limit.resolved.Do(func() { limit.cancel(errTimeout) })
	})
}

func Observe(ctx context.Context) {
	if limit := fromContext(ctx); limit != nil {
		limit.stop()
	}
}

func fromContext(ctx context.Context) *timeout {
	limit, _ := ctx.Value(timeoutKey{}).(*timeout)
	return limit
}

func (limit *timeout) stop() {
	if limit.timer == nil {
		return
	}
	limit.resolved.Do(func() {
		limit.timer.Stop()
		if !time.Now().Before(limit.deadline) {
			limit.cancel(errTimeout)
		}
	})
}
