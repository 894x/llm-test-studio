package sqlite

import (
	"context"
	"errors"
	"fmt"
	"reflect"
	"testing"
	"time"

	"github.com/894x/llm-test-studio/internal/domain"
)

func desktopHistoryFixture(t *testing.T) (*Repository, *Repository) {
	t.Helper()
	writer, _ := openReadViewFixture(t)
	desktop, err := writer.OpenDesktopReadOnlyView(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = desktop.Close() })
	return writer, desktop
}

func TestDesktopHistoryPinsSnapshotsAcrossCommits(t *testing.T) {
	for _, race := range []bool{false, true} {
		t.Run(fmt.Sprintf("commit_during_acquisition_%t", race), func(t *testing.T) {
			writer, desktop := desktopHistoryFixture(t)
			read, err := desktop.beginHistoryRead(t.Context())
			if err != nil {
				t.Fatal(err)
			}
			defer read.close()
			var n int
			const query = "SELECT count(*) FROM execution_runs"
			if err := read.QueryRowContext(t.Context(), query).Scan(&n); err != nil || n != 0 {
				t.Fatalf("initial window = %d: %v", n, err)
			}
			run := readViewRunFixture(t)
			write := func() {
				if err := writer.CreateRun(t.Context(), run); err != nil {
					t.Fatal(err)
				}
			}
			if race {
				write()
			}
			txs, err := read.snapshots(t.Context(), 3)
			if err != nil {
				t.Fatal(err)
			}
			if race && len(txs) != 1 {
				t.Fatal("mixed snapshots survived a concurrent commit")
			}
			if !race {
				if len(txs) != min(3, desktop.historyReaders.width) {
					t.Fatal("independent snapshots not acquired")
				}
				write()
			}
			for _, tx := range txs {
				if err := tx.QueryRowContext(t.Context(), query).Scan(&n); err != nil || n != 0 {
					t.Fatalf("page combined different snapshots: %d, %v", n, err)
				}
				if err := tx.QueryRowContext(t.Context(), "PRAGMA query_only").Scan(&n); err != nil || n != 1 {
					t.Fatalf("reader is writable: %d, %v", n, err)
				}
			}
			// A detail read must not queue behind an unrelated history page.
			ctx, cancel := context.WithTimeout(t.Context(), time.Second)
			defer cancel()
			if _, err := desktop.GetRun(ctx, run.Meta().ID); err != nil {
				t.Fatal(err)
			}
		})
	}
}

func TestDesktopHistoryCancellationReleasesReaders(t *testing.T) {
	_, desktop := desktopHistoryFixture(t)
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	read, err := desktop.beginHistoryRead(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = read.snapshots(ctx, 4); err != nil {
		read.close()
		t.Fatal(err)
	}
	cancel()
	if _, err = desktop.beginHistoryRead(ctx); !errors.Is(err, context.Canceled) {
		read.close()
		t.Fatalf("queued read: %v", err)
	}
	read.close()
	next, stop := context.WithTimeout(t.Context(), 5*time.Second)
	defer stop()
	if _, _, err := desktop.ListRunHistory(next, ""); err != nil {
		t.Fatal(err)
	}
	if stats := desktop.historyReaders.Stats(); stats.InUse != 0 {
		t.Fatalf("readers still reserved: %+v", stats)
	}
}

func TestDesktopHistoryMatchesSerialProjectionAndCursor(t *testing.T) {
	writer, desktop := desktopHistoryFixture(t)
	run := readViewRunFixture(t)
	ids := []string{}
	for i := range 29 {
		meta := run.Meta()
		meta.ID = fmt.Sprintf("40100000-0000-4000-8000-%012d", i)
		meta.CreatedAt = meta.CreatedAt.Add(time.Duration(i%3) * time.Nanosecond)
		meta.UpdatedAt = meta.CreatedAt
		current, err := domain.NewRun(meta, run.PlanID(), run.Snapshot())
		if err != nil {
			t.Fatal(err)
		}
		if err := writer.CreateRun(t.Context(), current); err != nil {
			t.Fatal(err)
		}
		ids = append(ids, meta.ID)
	}
	var after string
	for range 2 {
		want, cursor, err := writer.ListRunHistory(t.Context(), after)
		if err != nil {
			t.Fatal(err)
		}
		got, next, err := desktop.ListRunHistory(t.Context(), after)
		if err != nil || next != cursor || !reflect.DeepEqual(got, want) {
			t.Fatalf("different page order or cursor: %v", err)
		}
		after = next
	}
	ids = append(ids, ids[0], ids[0], ids[5])
	want, err := writer.ReadRunSummaries(t.Context(), ids)
	if err != nil {
		t.Fatal(err)
	}
	got, err := desktop.ReadRunSummaries(t.Context(), ids)
	if err != nil || !reflect.DeepEqual(got, want) {
		t.Fatalf("duplicate IDs changed refresh: %v", err)
	}
}
