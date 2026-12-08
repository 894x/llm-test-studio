package runs_test

import (
	"errors"
	"strings"
	"testing"

	fingerprintbundle "github.com/894x/llm-test-studio/data/fingerprints"
	"github.com/894x/llm-test-studio/internal/application/runs"
	"github.com/894x/llm-test-studio/internal/credentials"
	"github.com/894x/llm-test-studio/internal/domain"
)

func TestFingerprintRunFreezesParallelismAndTimeout(t *testing.T) {
	for _, test := range []struct {
		name      string
		load      runs.FingerprintLoad
		otherPlan bool
		wantError bool
	}{
		{name: "valid", load: runs.FingerprintLoad{Concurrency: 12, RequestTimeoutSeconds: 45, Note: " 比较基线\n第二行 "}},
		{name: "note too long", load: runs.FingerprintLoad{Concurrency: 8, RequestTimeoutSeconds: 30,
			Note: strings.Repeat("注", domain.MaxFingerprintNoteLength+1)}, wantError: true},
		{name: "concurrency too high", load: runs.FingerprintLoad{Concurrency: 49, RequestTimeoutSeconds: 30}, wantError: true},
		{name: "timeout too low", load: runs.FingerprintLoad{Concurrency: 8, RequestTimeoutSeconds: 0}, wantError: true},
		{name: "timeout too high", load: runs.FingerprintLoad{Concurrency: 8, RequestTimeoutSeconds: 601}, wantError: true},
		{name: "unrelated plan", load: runs.FingerprintLoad{Concurrency: 8, RequestTimeoutSeconds: 30}, otherPlan: true, wantError: true},
	} {
		t.Run(test.name, func(t *testing.T) {
			fixture, cases := concurrentSuiteFixture(t, fingerprintbundle.ProbeCount)
			if !test.otherPlan {
				fixture.plan.ID = fingerprintbundle.PlanID
			}
			fixture.suite.ID = fingerprintbundle.SuiteID
			fixture.plan.Entries[0].TargetID = fixture.suite.ID
			fixture.plan.Entries[0].Load = domain.LoadProfile{
				Mode: domain.LoadFixedConcurrency, Concurrency: 1,
				RequestCount: fingerprintbundle.ProbeCount * fingerprintbundle.SamplesPerProbe, RequestTimeoutMS: 30_000,
			}
			originalLoad := fixture.plan.Entries[0].Load
			repository := &fakeRepository{fixture: fixture, testCases: cases}
			store := credentials.NewMemoryStore()
			ref, err := credentials.StoreRefFromCredential(fixture.credential)
			if err != nil {
				t.Fatal(err)
			}
			if err := store.Set(t.Context(), ref, []byte("fixture-key")); err != nil {
				t.Fatal(err)
			}
			service, err := runs.New(runs.Dependencies{
				Repository: repository, Credentials: store, Executor: &recordingExecutor{},
				Clock: &stepClock{next: fixture.now},
				Environment: func() domain.EnvironmentSnapshot {
					return fixture.environment
				},
			})
			if err != nil {
				t.Fatal(err)
			}
			defer service.Close()
			_, err = service.PrepareTarget(t.Context(), runs.StartCommand{
				PlanID: fixture.plan.ID, ModelID: fixture.model.ID, ChannelID: fixture.channel.ID, FingerprintLoad: &test.load,
			})
			if test.wantError {
				if !errors.Is(err, runs.ErrInvalid) || repository.run.Meta().ID != "" {
					t.Fatalf("invalid fingerprint parameters were accepted: %v", err)
				}
				return
			}
			if err != nil {
				t.Fatal(err)
			}
			snapshot := repository.run.Snapshot()
			if snapshot.FingerprintNote != strings.TrimSpace(test.load.Note) {
				t.Fatalf("fingerprint note was not frozen: %q", snapshot.FingerprintNote)
			}
			effective := snapshot.Entries[0].Load
			if effective.RequestCount != 240 || effective.Concurrency != 12 || effective.RequestTimeoutMS != 45_000 {
				t.Fatalf("unexpected effective fingerprint load: %+v", effective)
			}
			if snapshot.PlanDocument.Entries[0].Load != effective || repository.fixture.plan.Entries[0].Load != originalLoad {
				t.Fatal("effective scheduling was not frozen independently of the catalog plan")
			}
		})
	}
}
