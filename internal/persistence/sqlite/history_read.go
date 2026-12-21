package sqlite

import (
	"context"
	"database/sql"
	"slices"
	"time"

	"github.com/894x/llm-test-studio/internal/parallel"
)

type historyPool struct {
	*sql.DB
	gate  chan struct{}
	width int
}

// Only desktop WAL views use extra readers. Keep the writer and runner pools
// independent, including their existing single-connection queue semantics.
func (repository *Repository) enableHistoryReaders(dsn string) error {
	readers, err := sql.Open("sqlite", dsn)
	if err != nil {
		return err
	}
	width := parallel.Limit()
	// One additional connection observes commits without holding a snapshot.
	readers.SetMaxOpenConns(width + 1)
	readers.SetMaxIdleConns(width + 1)
	readers.SetConnMaxIdleTime(time.Minute)
	repository.historyReaders = &historyPool{DB: readers, gate: make(chan struct{}, 1), width: width}
	return nil
}

type historyRead struct {
	*sql.Tx
	monitor *sql.Conn
	version int64
	readers *historyPool
	extra   []*sql.Tx
}

// data_version is connection-local. Reserve the same observer across the
// window selection and snapshot acquisition. Only one page can reserve the
// auxiliary pool at a time, so competing pages cannot deadlock on partial sets.
func (repository *Repository) beginHistoryRead(ctx context.Context) (*historyRead, error) {
	read := &historyRead{readers: repository.historyReaders}
	db := repository.db
	if read.readers != nil {
		select {
		case read.readers.gate <- struct{}{}:
		case <-ctx.Done():
			return nil, ctx.Err()
		}
		db = read.readers.DB
		monitor, err := db.Conn(ctx)
		if err != nil {
			read.close()
			return nil, err
		}
		read.monitor = monitor
		if err := monitor.QueryRowContext(ctx, "PRAGMA data_version").Scan(&read.version); err != nil {
			read.close()
			return nil, err
		}
	}
	tx, err := db.BeginTx(ctx, &sql.TxOptions{ReadOnly: true})
	if err != nil {
		read.close()
		return nil, err
	}
	read.Tx = tx
	return read, nil
}

func (read *historyRead) close() {
	for _, tx := range read.extra {
		_ = tx.Rollback()
	}
	if read.Tx != nil {
		_ = read.Tx.Rollback()
	}
	if read.monitor != nil {
		_ = read.monitor.Close()
	}
	if read.readers != nil {
		<-read.readers.gate
	}
}

func (read *historyRead) snapshots(ctx context.Context, count int) ([]*sql.Tx, error) {
	primary := []*sql.Tx{read.Tx}
	if read.monitor == nil || count < 2 {
		return primary, nil
	}
	n := min(count, read.readers.width, parallel.Limit())

	// BEGIN DEFERRED doesn't pin a snapshot until the first read. Pin every
	// lane, including the primary for refresh-by-ID calls with no prior query.
	var schema int
	if err := read.QueryRowContext(ctx, "PRAGMA schema_version").Scan(&schema); err != nil {
		return nil, err
	}
	for i := 1; i < n; i++ {
		tx, err := read.readers.BeginTx(ctx, &sql.TxOptions{ReadOnly: true})
		if err != nil {
			return nil, err
		}
		read.extra = append(read.extra, tx)
		if err := tx.QueryRowContext(ctx, "PRAGMA schema_version").Scan(&schema); err != nil {
			return nil, err
		}
	}
	var version int64
	if err := read.monitor.QueryRowContext(ctx, "PRAGMA data_version").Scan(&version); err != nil {
		return nil, err
	}
	if version != read.version {
		// A commit raced with acquisition. Keep the original page snapshot
		// and read it serially, without retrying or mixing revisions.
		for _, tx := range read.extra {
			_ = tx.Rollback()
		}
		read.extra = nil
		return primary, nil
	}
	return append(primary, read.extra...), nil
}

type historyPartition struct {
	tx  *sql.Tx
	ids []string
}

func projectHistory[T any](
	ctx context.Context,
	read *historyRead,
	ids []string,
	project func(context.Context, *sql.Tx, []string) ([]T, error),
) ([]T, error) {
	txs, err := read.snapshots(ctx, len(ids))
	if err != nil {
		return nil, err
	}
	if len(txs) == 1 {
		return project(ctx, read.Tx, ids)
	}
	parts := make([]historyPartition, len(txs))
	for i, tx := range txs {
		parts[i].tx = tx
	}
	// Keep duplicate refresh IDs in the same partition to preserve SQL IN
	// semantics. Interleave adjacent IDs to spread runs of similar sizes.
	seen := make(map[string]bool, len(ids))
	for _, id := range ids {
		if seen[id] {
			continue
		}
		part := &parts[len(seen)%len(parts)]
		part.ids = append(part.ids, id)
		seen[id] = true
	}
	groups, err := parallel.Map(ctx, parts, func(ctx context.Context, p historyPartition) ([]T, error) {
		return project(ctx, p.tx, p.ids)
	})
	if err != nil {
		return nil, err
	}
	return slices.Concat(groups...), nil
}
