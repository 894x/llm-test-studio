package workspace

import (
	"context"
	"testing"

	"github.com/894x/llm-test-studio/internal/application/catalog"
	"github.com/894x/llm-test-studio/internal/application/runs"
	"github.com/894x/llm-test-studio/internal/credentials"
	"github.com/894x/llm-test-studio/internal/domain"
)

func TestRetiredWanReferencesStayRunnableAfterReopen(t *testing.T) {
	const caseID = "72757bbc-b092-5a33-9021-1b31bc499a72"
	const suiteID = "c446ce97-6cae-52f6-8878-554cde81f818"
	const modelName = "wan2.2-t2v-plus"
	ctx := context.Background()
	root := t.TempDir()
	repository, err := OpenCatalog(root, CatalogOptions{})
	if err != nil {
		t.Fatal(err)
	}
	channel, mapping, plan := filesystemCatalogMappingFixtures(false)
	channel.CredentialID = "62000000-0000-4000-8000-000000000007"
	model := filesystemCatalogModelFixture(mapping.ModelID, domain.ProtocolWanVideo)
	model.Name = modelName
	mapping.Protocols = model.Protocols
	mapping.UpstreamModelName = modelName
	plan.Protocol = domain.ProtocolWanVideo
	plan.Entries[0].TargetID = suiteID
	direct := plan.Entries[0]
	direct.EntryID = "65000000-0000-4000-8000-000000000009"
	direct.TargetKind, direct.TargetID = domain.PlanTargetCase, caseID
	plan.Entries = append(plan.Entries, direct)
	if err := repository.Models.Create(ctx, model); err != nil {
		t.Fatal(err)
	}
	if err := repository.Channels.CreateChannel(ctx, channel); err != nil {
		t.Fatal(err)
	}
	if err := repository.Channels.CreateMapping(ctx, mapping); err != nil {
		t.Fatal(err)
	}
	if err := repository.CreatePlan(ctx, plan); err != nil {
		t.Fatal(err)
	}

	repository, err = OpenCatalog(root, CatalogOptions{})
	if err != nil {
		t.Fatal(err)
	}
	clock := &filesystemRuntimeClock{next: plan.CreatedAt}
	view, err := catalog.New(catalog.Dependencies{Repository: repository, Clock: clock})
	if err != nil {
		t.Fatal(err)
	}
	snapshot, err := view.Snapshot(ctx, catalog.ScopeAll)
	if err != nil {
		t.Fatal(err)
	}
	for _, suite := range snapshot.Suites {
		if suite.ID == suiteID {
			t.Fatal("retired Suite is still selectable")
		}
	}
	for _, testCase := range snapshot.TestCases {
		if testCase.ID == caseID {
			t.Fatal("retired Case is still selectable")
		}
	}
	found := false
	for _, saved := range snapshot.Plans {
		if saved.ID == plan.ID {
			found = true
			if saved.CaseCount != 4 || saved.Entries[1].TargetKey != "wan22.t2v.size_invalid" {
				t.Fatalf("saved Plan lost its retired Case or Suite: %+v", saved)
			}
		}
	}
	if !found {
		t.Fatal("saved Wan Plan is missing")
	}
	store := credentials.NewMemoryStore()
	storeRef, err := credentials.NewStoreRef(domain.CredentialChannelAPIKey, channel.CredentialID)
	if err != nil {
		t.Fatal(err)
	}
	if err := store.Set(ctx, storeRef, []byte("test-secret")); err != nil {
		t.Fatal(err)
	}
	runtime := Runtime{Catalog: repository}
	preparer, err := runs.NewPreparer(runs.PreparationDependencies{
		Repository: runtime, QuickTasks: repository, Credentials: store, Clock: clock,
		Environment: func() domain.EnvironmentSnapshot {
			return domain.EnvironmentSnapshot{
				OS: "windows", Arch: "amd64", Region: "local", NetworkEgress: "direct",
				AppVersion: "test", EngineVersion: "test",
			}
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(preparer.Close)
	prepared, lease, err := preparer.BuildTarget(ctx, runs.StartCommand{
		PlanID: plan.ID, ModelID: model.ID, ChannelID: channel.ID,
	})
	if err != nil {
		t.Fatal(err)
	}
	_ = lease.Close()
	entries := prepared.Snapshot.Entries
	if len(entries) != 2 {
		t.Fatalf("unexpected saved Plan entries: %+v", entries)
	}
	suiteEntry, caseEntry := entries[0], entries[1]
	validSuite := suiteEntry.Suite != nil && suiteEntry.Suite.ID == suiteID && len(suiteEntry.Cases) == 3
	validCase := len(caseEntry.CaseDefinitions) == 1 && caseEntry.CaseDefinitions[0].Key == "wan22.t2v.size_invalid"
	if !validSuite || !validCase {
		t.Fatalf("unexpected saved Plan targets: %+v", entries)
	}
	quick, lease, err := preparer.BuildQuickTask(ctx, runs.QuickTaskCommand{
		SuiteID: suiteID, Model: modelName, ChannelID: channel.ID, RequestTimeoutSeconds: 30,
	})
	if err != nil {
		t.Fatal(err)
	}
	_ = lease.Close()
	if len(quick.Snapshot.Entries) != 1 || len(quick.Snapshot.Entries[0].Cases) != 3 {
		t.Fatalf("quick task lost its retired Suite: %+v", quick.Snapshot.Entries)
	}
}

func TestWan3ConnectivitySuiteUsesSelectedModel(t *testing.T) {
	const sharedID = "5719d1a3-e85c-5a49-8301-61c273a71f15"
	const oldPrimeID = "8e597b99-ccee-5ab5-9ab3-a8d0e697822d"
	const caseID = "f13e891a-6069-56dd-b5aa-f1e92e25319c"
	ctx := context.Background()
	repository, err := OpenCatalog(t.TempDir(), CatalogOptions{})
	if err != nil {
		t.Fatal(err)
	}
	shared, err := repository.GetSuite(ctx, sharedID)
	if err != nil {
		t.Fatal(err)
	}
	preparer, err := runs.NewPreparer(runs.PreparationDependencies{
		Repository: Runtime{Catalog: repository}, QuickTasks: repository,
		Credentials: credentials.NewMemoryStore(), Clock: &filesystemRuntimeClock{next: shared.CreatedAt},
		Environment: func() domain.EnvironmentSnapshot {
			return domain.EnvironmentSnapshot{
				OS: "windows", Arch: "amd64", Region: "local", NetworkEgress: "direct",
				AppVersion: "test", EngineVersion: "test",
			}
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(preparer.Close)

	for _, target := range []struct{ suiteID, model string }{
		{suiteID: sharedID, model: "wan3.0-video"},
		{suiteID: sharedID, model: "wan3.0-video-prime"},
		{suiteID: oldPrimeID, model: "wan3.0-video-prime"},
	} {
		prepared, lease, err := preparer.BuildQuickTask(ctx, runs.QuickTaskCommand{
			SuiteID: target.suiteID, Model: target.model, RequestTimeoutSeconds: 30,
			BaseURL: "https://api.example.test", APIKey: "test-secret",
		})
		if err != nil {
			t.Fatalf("prepare %s with Suite %s: %v", target.model, target.suiteID, err)
		}
		_ = lease.Close()
		snapshot := prepared.Snapshot
		if snapshot.Channel.UpstreamModelName != target.model || len(snapshot.Entries) != 1 {
			t.Fatalf("prepared an unexpected model or entries for %s", target.model)
		}
		entry := snapshot.Entries[0]
		if entry.TargetID != target.suiteID || len(entry.Cases) != 1 || entry.Cases[0].CaseID != caseID {
			t.Fatalf("prepared unexpected Suite membership for %s: %+v", target.model, entry.Cases)
		}
	}
}
