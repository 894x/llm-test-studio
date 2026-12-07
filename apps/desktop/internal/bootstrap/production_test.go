package bootstrap

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"testing/fstest"

	bridge "github.com/894x/llm-test-studio/apps/desktop/internal/bridge"
	native "github.com/894x/llm-test-studio/apps/desktop/internal/native"
	builtinbundle "github.com/894x/llm-test-studio/data"
	casebundle "github.com/894x/llm-test-studio/data/cases"
	"github.com/894x/llm-test-studio/data/performanceplans"
	suitebundle "github.com/894x/llm-test-studio/data/suites"
	"github.com/894x/llm-test-studio/internal/application/catalog"
	"github.com/894x/llm-test-studio/internal/application/reporting"
	"github.com/894x/llm-test-studio/internal/application/workspace"
	"github.com/894x/llm-test-studio/internal/credentials"
	"github.com/894x/llm-test-studio/internal/domain"
	persistence "github.com/894x/llm-test-studio/internal/persistence/sqlite"
)

func TestProductionStoragePathsStayWithinInjectedConfigurationRoot(t *testing.T) {
	configurationRoot := t.TempDir()
	directory, database, err := native.StoragePaths(configurationRoot)
	if err != nil {
		t.Fatalf("productionStoragePaths() error = %v", err)
	}
	wantDirectory := filepath.Join(configurationRoot, "llm-test-studio")
	wantDatabase := filepath.Join(wantDirectory, "llm-test-studio.db")
	if directory != wantDirectory || database != wantDatabase {
		t.Fatalf("storage paths = (%q, %q), want (%q, %q)", directory, database, wantDirectory, wantDatabase)
	}
	relative, err := filepath.Rel(configurationRoot, database)
	if err != nil {
		t.Fatalf("relative database path: %v", err)
	}
	if relative == ".." || filepath.IsAbs(relative) || len(relative) >= 3 && relative[:3] == ".."+string(filepath.Separator) {
		t.Fatalf("database path escaped injected configuration root: %q", relative)
	}
}

func TestCredentialCleanupRegistryPathIsNamespacedByAuthoredCatalogRoot(t *testing.T) {
	configurationDirectory := t.TempDir()
	rootA := filepath.Join(t.TempDir(), "copy-a")
	rootB := filepath.Join(t.TempDir(), "copy-b")
	for _, root := range []string{rootA, rootB} {
		if err := os.MkdirAll(root, 0o700); err != nil {
			t.Fatal(err)
		}
	}
	pathA, err := credentialCleanupRegistryPath(configurationDirectory, rootA)
	if err != nil {
		t.Fatal(err)
	}
	pathAEquivalent, err := credentialCleanupRegistryPath(configurationDirectory, filepath.Join(rootA, "."))
	if err != nil {
		t.Fatal(err)
	}
	pathB, err := credentialCleanupRegistryPath(configurationDirectory, rootB)
	if err != nil {
		t.Fatal(err)
	}
	if pathA != pathAEquivalent {
		t.Fatalf("equivalent authored roots produced different registry paths: %q != %q", pathA, pathAEquivalent)
	}
	if pathA == pathB {
		t.Fatalf("distinct authored roots shared registry path %q", pathA)
	}

	queueA, err := credentials.NewFileCleanupQueue(pathA)
	if err != nil {
		t.Fatal(err)
	}
	queueB, err := credentials.NewFileCleanupQueue(pathB)
	if err != nil {
		t.Fatal(err)
	}
	credentialID := "72000000-0000-4000-8000-000000000001"
	if err := queueA.Enqueue(context.Background(), credentialID); err != nil {
		t.Fatal(err)
	}
	ids, err := queueB.List(context.Background())
	if err != nil || len(ids) != 0 {
		t.Fatalf("second authored root registry = %#v, %v; want isolated empty registry", ids, err)
	}
}

func TestProductionStoragePathsRejectUnsafeRoots(t *testing.T) {
	for _, root := range []string{"", "   ", "relative-config"} {
		t.Run(root, func(t *testing.T) {
			if _, _, err := native.StoragePaths(root); err == nil {
				t.Fatalf("productionStoragePaths(%q) error = nil", root)
			}
		})
	}
}

func TestProductionInitializerMigratesAndOpensReadModelsOnlyUnderInjectedRoot(t *testing.T) {
	configurationRoot := t.TempDir()
	executableDirectory := t.TempDir()
	executable := filepath.Join(executableDirectory, "llm-test-studio.exe")
	configurationCalls := 0
	initialize := NewInitializer(Options{
		UserConfigDir: func() (string, error) {
			configurationCalls++
			return configurationRoot, nil
		},
		AppVersion:     "desktop-test",
		ExecutablePath: func() (string, error) { return executable, nil },
	})

	dependencies, err := initialize(context.Background())
	if err != nil {
		t.Fatalf("production initializer error = %v", err)
	}
	if dependencies.Close == nil {
		t.Fatal("production initializer did not return repository closer")
	}
	defer func() {
		if err := dependencies.Close(); err != nil {
			t.Errorf("close production dependencies: %v", err)
		}
	}()
	if configurationCalls != 1 {
		t.Fatalf("configuration directory calls = %d, want 1", configurationCalls)
	}
	if isNilInterface(dependencies.Query) {
		t.Fatal("production initializer did not return workspace query")
	}
	if isNilInterface(dependencies.Catalog) {
		t.Fatal("production initializer did not return catalog query")
	}
	if isNilInterface(dependencies.Reports) {
		t.Fatal("production initializer did not return reporting query")
	}
	if isNilInterface(dependencies.Commands) {
		t.Fatal("production initializer did not wire Go run commands")
	}
	if isNilInterface(dependencies.Comparisons) {
		t.Fatal("production initializer did not wire channel comparisons")
	}
	if isNilInterface(dependencies.PerformancePreparation) {
		t.Fatal("production initializer did not wire quick tests")
	}
	missingCommands := isNilInterface(dependencies.Launcher) || isNilInterface(dependencies.Controls)
	missingQueries := isNilInterface(dependencies.JobQuery) || isNilInterface(dependencies.ControlRecords)
	missingWorkers := dependencies.Confirmations == nil || dependencies.ControlDelivery == nil
	if dependencies.Jobs == nil || missingCommands || missingQueries || missingWorkers {
		t.Fatal("production initializer did not wire the current job boundary and its durable workers")
	}

	directory := filepath.Join(configurationRoot, "llm-test-studio")
	database := filepath.Join(directory, "llm-test-studio.db")
	if _, err := os.Stat(database); err != nil {
		t.Fatalf("stat production database: %v", err)
	}
	assertProductionOperationalSchemaV1(t, database)
	if runtime.GOOS != "windows" {
		info, err := os.Stat(directory)
		if err != nil {
			t.Fatalf("stat production directory: %v", err)
		}
		if permissions := info.Mode().Perm(); permissions != 0o700 {
			t.Fatalf("production directory permissions = %#o, want 0700", permissions)
		}
	}
	historyPage, err := dependencies.QuickHistory.Page(context.Background(), "")
	if err != nil || historyPage.SchemaVersion != 1 || len(historyPage.Runs)+len(historyPage.Reports) != 0 {
		t.Fatalf("initialized quick history = %+v, %v", historyPage, err)
	}
	snapshot, err := dependencies.Query.Snapshot(context.Background())
	if err != nil {
		t.Fatalf("query initialized workspace: %v", err)
	}
	wantPlans := discoveredBuiltinPlanCount(t)
	validWorkspace := snapshot.SchemaVersion == workspace.CurrentSchemaVersion
	validCounts := len(snapshot.Plans) == wantPlans && len(snapshot.Runs) == 0
	if !validWorkspace || !validCounts {
		t.Fatalf(
			"initialized workspace has %d plans and %d runs, want %d plans and no runs",
			len(snapshot.Plans),
			len(snapshot.Runs),
			wantPlans,
		)
	}
	if _, err := dependencies.Query.Snapshot(context.Background()); err != nil {
		t.Fatalf("query initialized workspace repeatedly: %v", err)
	}
	catalogSnapshot, err := dependencies.Catalog.Snapshot(context.Background(), catalog.ScopeAll)
	if err != nil {
		t.Fatalf("query initialized catalog: %v", err)
	}
	emptyBindings := len(catalogSnapshot.Channels)+len(catalogSnapshot.ChannelModels) == 0
	validDefaultCounts := len(catalogSnapshot.Models) > 0 && len(catalogSnapshot.Plans) == wantPlans
	wantSuites, err := fs.Glob(suitebundle.Bundle, "*/*/suite.json")
	if err != nil {
		t.Fatal(err)
	}
	wantPolicies := discoveredBuiltinCasePolicies(t)
	wantCases := wantPolicies.runnable + wantPolicies.disabled + wantPolicies.manual
	validCatalogCounts := len(catalogSnapshot.TestCases) == wantCases && len(catalogSnapshot.Suites) == len(wantSuites)
	validCatalog := catalogSnapshot.SchemaVersion == catalog.CurrentSnapshotSchemaVersion &&
		emptyBindings && validDefaultCounts && validCatalogCounts
	if !validCatalog {
		t.Fatalf(
			"initialized catalog cardinalities = models:%d channels:%d mappings:%d cases:%d suites:%d plans:%d, "+
				"want %d file-backed cases and %d scenario suites",
			len(catalogSnapshot.Models),
			len(catalogSnapshot.Channels),
			len(catalogSnapshot.ChannelModels),
			len(catalogSnapshot.TestCases),
			len(catalogSnapshot.Suites),
			len(catalogSnapshot.Plans),
			wantCases,
			len(wantSuites),
		)
	}
	runnable, disabled, manual := 0, 0, 0
	for _, testCase := range catalogSnapshot.TestCases {
		switch {
		case !testCase.Enabled:
			disabled++
		case testCase.ExecutionMode == "manual":
			manual++
		default:
			runnable++
		}
	}
	if runnable != wantPolicies.runnable || disabled != wantPolicies.disabled || manual != wantPolicies.manual {
		t.Fatalf(
			"built-in case policy counts = runnable:%d disabled:%d manual:%d, want %d/%d/%d",
			runnable,
			disabled,
			manual,
			wantPolicies.runnable,
			wantPolicies.disabled,
			wantPolicies.manual,
		)
	}
	reportSnapshot, err := dependencies.Reports.Snapshot(context.Background())
	if err != nil {
		t.Fatalf("query initialized reports: %v", err)
	}
	if reportSnapshot.SchemaVersion != reporting.CurrentSchemaVersion || len(reportSnapshot.Reports) != 0 {
		t.Fatalf("initialized reports = %+v, want empty schema v%d", reportSnapshot, reporting.CurrentSchemaVersion)
	}
	comparisonSnapshot, err := dependencies.Comparisons.Snapshot(context.Background())
	if err != nil || len(comparisonSnapshot.Comparisons) != 0 {
		t.Fatalf("initialized comparisons = %+v, %v, want empty", comparisonSnapshot, err)
	}
}

func TestProductionInitializationFailureRemainsVisibleThroughBinding(t *testing.T) {
	configurationFailure := errors.New("configuration directory unavailable")
	app := bridge.New(NewInitializer(Options{
		UserConfigDir: func() (string, error) { return "", configurationFailure },
		AppVersion:    "desktop-test",
	}))
	var reported error
	bridge.SetErrorReporter(app, func(err error) { reported = err })

	bridge.Startup(app, context.Background())
	_, err := app.GetWorkspace()

	assertBindingErrorCode(t, err, "desktop_startup_failed")
	if !errors.Is(reported, configurationFailure) {
		t.Fatalf("locally reported error = %v, want configuration failure", reported)
	}
}

func TestProductionInitializerLoadsBuiltInCasesFromFilesWithoutDatabaseImport(t *testing.T) {
	configurationRoot := t.TempDir()
	initialize := NewInitializer(Options{
		UserConfigDir: func() (string, error) { return configurationRoot, nil },
		AppVersion:    "desktop-test",
	})

	first, err := initialize(context.Background())
	if err != nil {
		t.Fatalf("first production initialization: %v", err)
	}
	firstSnapshot, err := first.Catalog.Snapshot(context.Background(), catalog.ScopeAll)
	if err != nil {
		_ = first.Close()
		t.Fatalf("first catalog snapshot: %v", err)
	}
	if err := first.Close(); err != nil {
		t.Fatalf("close first production initialization: %v", err)
	}
	database := filepath.Join(configurationRoot, "llm-test-studio", "llm-test-studio.db")
	assertProductionOperationalSchemaV1(t, database)
	bundledSuites, err := fs.Glob(suitebundle.Bundle, "*/*/suite.json")
	if err != nil {
		t.Fatal(err)
	}
	wantCases, err := fs.Glob(casebundle.Bundle, "*/*/case.json")
	if err != nil {
		t.Fatal(err)
	}

	second, err := initialize(context.Background())
	if err != nil {
		t.Fatalf("second production initialization: %v", err)
	}
	defer func() {
		if err := second.Close(); err != nil {
			t.Errorf("close second production initialization: %v", err)
		}
	}()
	secondSnapshot, err := second.Catalog.Snapshot(context.Background(), catalog.ScopeAll)
	if err != nil {
		t.Fatalf("second catalog snapshot: %v", err)
	}

	if len(firstSnapshot.TestCases) != len(wantCases) || len(secondSnapshot.TestCases) != len(wantCases) {
		t.Fatalf(
			"case counts across restart = %d/%d, want %d each",
			len(firstSnapshot.TestCases),
			len(secondSnapshot.TestCases),
			len(wantCases),
		)
	}
	validSuiteCounts := len(firstSnapshot.Suites) == len(bundledSuites) && len(secondSnapshot.Suites) == len(bundledSuites)
	wantPlans := discoveredBuiltinPlanCount(t)
	builtinPlans := len(firstSnapshot.Plans) == wantPlans && len(secondSnapshot.Plans) == wantPlans
	if !validSuiteCounts || !builtinPlans {
		t.Fatalf(
			"suite/plan counts across restart = %d/%d suites, %d/%d plans, "+
				"want %d scenario suites and %d plans each",
			len(firstSnapshot.Suites),
			len(secondSnapshot.Suites),
			len(firstSnapshot.Plans),
			len(secondSnapshot.Plans),
			len(bundledSuites),
			wantPlans,
		)
	}
	wantSuites := map[string]struct {
		target string
		count  int
	}{
		"Kimi K3 官方基础套件":                  {target: "kimi-k3", count: 85},
		"Kimi K3 Responses 连通性":           {target: "kimi-k3", count: 3},
		"Kimi K3 Responses 官方基础套件":        {target: "kimi-k3", count: 229},
		"Kimi K3 Responses 参数拒绝":          {target: "kimi-k3", count: 169},
		"Kimi K2.7 Code 官方基础套件":           {target: "kimi-k2.7-code", count: 10},
		"Kimi K2.7 Code Highspeed 官方基础套件": {target: "kimi-k2.7-code-highspeed", count: 10},
		"Kimi K2.6 官方基础套件":                {target: "kimi-k2.6", count: 11},
		"Wan 3.0 · 连通性测试":                 {count: 1},
		"Wan 3.0 · 基本功能测试":                {count: 6},
		"Wan 3.0 · 参数拒绝测试":                {count: 35},
		"Wan 3.0 · 完整测试（自动可执行）":           {count: 70},
		"Wan 3.0 · 完整矩阵（含禁用模板）":           {count: 187},
		"MiniMax H3 连通性测试套件":              {target: "MiniMax-H3", count: 1},
		"MiniMax H3 基本功能测试套件":             {target: "MiniMax-H3", count: 21},
		"MiniMax H3 参数拒绝测试套件":             {target: "MiniMax-H3", count: 42},
		"MiniMax H3 自动化核心回归套件":            {target: "MiniMax-H3", count: 43},
		"MiniMax H3 视频生成完整边界套件":           {target: "MiniMax-H3", count: 144},
		"GLM 5.3 连通性套件":                   {target: "glm-5.3", count: 1},
		"GLM 5.3 基本功能套件":                  {target: "glm-5.3", count: 14},
		"GLM 5.3 参数拒绝套件":                  {target: "glm-5.3", count: 96},
		"GLM 5.3 自动回归套件":                  {target: "glm-5.3", count: 161},
		"GLM 5.3 完整设计（含禁用模板）套件":           {target: "glm-5.3", count: 208},
	}
	firstByName := make(map[string]catalog.SuiteSummary, len(firstSnapshot.Suites))
	secondByName := make(map[string]catalog.SuiteSummary, len(secondSnapshot.Suites))
	caseByID := make(map[string]catalog.TestCaseSummary, len(firstSnapshot.TestCases))
	for _, testCase := range firstSnapshot.TestCases {
		caseByID[testCase.ID] = testCase
	}
	for _, suite := range firstSnapshot.Suites {
		firstByName[suite.Name] = suite
	}
	for _, suite := range secondSnapshot.Suites {
		secondByName[suite.Name] = suite
	}
	for name, want := range wantSuites {
		firstSuite, firstFound := firstByName[name]
		secondSuite, secondFound := secondByName[name]
		if !firstFound || !secondFound || firstSuite.ID != secondSuite.ID || firstSuite.Revision != secondSuite.Revision || firstSuite.CaseCount != want.count || firstSuite.CaseCount != len(firstSuite.Cases) {
			t.Fatalf("scenario suite %q across restart = %+v / %+v, want %d cases", name, firstSuite, secondSuite, want.count)
		}
		for _, ref := range firstSuite.Cases {
			testCase, found := caseByID[ref.CaseID]
			if _, supports := testCase.Definitions[firstSuite.Protocol]; !found || !supports {
				t.Fatalf("suite %q includes case %+v without protocol %s", name, ref, firstSuite.Protocol)
			}
		}
	}
	for index, firstCase := range firstSnapshot.TestCases {
		secondCase := secondSnapshot.TestCases[index]
		if firstCase.ID != secondCase.ID || firstCase.Key != secondCase.Key || firstCase.Revision == 0 || firstCase.Revision != secondCase.Revision {
			t.Fatalf("case %d changed across idempotent restart: first=%+v second=%+v", index, firstCase, secondCase)
		}
	}
}

func TestProductionInitializerMergesExecutableUserCaseOverBuiltInCase(t *testing.T) {
	configurationRoot := t.TempDir()
	executableDirectory := t.TempDir()
	executable := filepath.Join(executableDirectory, "llm-test-studio.exe")
	casePath := "openai-chat/T001/case.json"
	firstBundle := fstest.MapFS{casePath: &fstest.MapFile{Data: []byte(productionCaseDocument("first bundle"))}}
	initialize := NewInitializer(Options{
		UserConfigDir:  func() (string, error) { return configurationRoot, nil },
		AppVersion:     "desktop-test",
		CaseBundle:     firstBundle,
		SuiteBundle:    fstest.MapFS{},
		ExecutablePath: func() (string, error) { return executable, nil },
	})
	first, err := initialize(context.Background())
	if err != nil {
		t.Fatalf("first production initialization: %v", err)
	}
	if err := first.Close(); err != nil {
		t.Fatalf("close first production initialization: %v", err)
	}

	userDirectory := filepath.Join(executableDirectory, "data", "cases", "openai-chat", "T001")
	if err := os.MkdirAll(userDirectory, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(userDirectory, "case.json"), []byte(productionCaseDocument("user customization")), 0o600); err != nil {
		t.Fatal(err)
	}

	secondBundle := fstest.MapFS{casePath: &fstest.MapFile{Data: []byte(productionCaseDocument("second bundle"))}}
	second, err := NewInitializer(Options{
		UserConfigDir:  func() (string, error) { return configurationRoot, nil },
		AppVersion:     "desktop-test",
		CaseBundle:     secondBundle,
		SuiteBundle:    fstest.MapFS{},
		ExecutablePath: func() (string, error) { return executable, nil },
	})(context.Background())
	if err != nil {
		t.Fatalf("production initialization with user conflict: %v", err)
	}
	defer second.Close()
	snapshot, err := second.Catalog.Snapshot(context.Background(), catalog.ScopeAll)
	if err != nil || len(snapshot.TestCases) != 1 || snapshot.TestCases[0].Name != "user customization" {
		t.Fatalf("catalog after conflict = %+v, err=%v", snapshot.TestCases, err)
	}
}

func TestProductionCaseCreateWritesShareableFileBesideExecutable(t *testing.T) {
	executableDirectory := t.TempDir()
	executable := filepath.Join(executableDirectory, "llm-test-studio.exe")
	dependencies, err := NewInitializer(Options{
		UserConfigDir:  func() (string, error) { return t.TempDir(), nil },
		AppVersion:     "desktop-test",
		CaseBundle:     fstest.MapFS{},
		SuiteBundle:    fstest.MapFS{},
		ExecutablePath: func() (string, error) { return executable, nil },
	})(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	defer dependencies.Close()
	_, err = dependencies.CatalogCommands.CreateTestCase(context.Background(), catalog.CreateTestCaseCommand{
		Key: "T900", Name: "shareable", Dimension: "compatibility",
		Enabled: true, Default: false, Severity: domain.CaseSeverityNormal, ExecutionMode: domain.CaseExecutionAutomatic, Definitions: domain.ProtocolDefinitions{domain.ProtocolOpenAIChat: json.RawMessage(`{"inputs":{},"request":{"body":{"messages":[{"role":"user","content":"hello"}]}},"assertions":[{"id":"http","source":"http.status","operator":"equals","value":200}]}`)},
	})
	if err != nil {
		t.Fatalf("CreateTestCase() error = %v", err)
	}
	path := filepath.Join(executableDirectory, "data", "cases", "custom", "T900", "case.json")
	if raw, err := os.ReadFile(path); err != nil || !json.Valid(raw) || strings.Contains(string(raw), `"model_targets"`) || !strings.Contains(string(raw), `"openai-chat"`) {
		t.Fatalf("shareable case file = %q, %v", raw, err)
	}
	_, err = dependencies.CatalogCommands.CreateTestCase(context.Background(), catalog.CreateTestCaseCommand{
		Key: "T900", Name: "must not replace", Dimension: "compatibility",
		Enabled: true, Default: false, Severity: domain.CaseSeverityNormal, ExecutionMode: domain.CaseExecutionAutomatic, Definitions: domain.ProtocolDefinitions{domain.ProtocolOpenAIChat: json.RawMessage(`{"inputs":{},"request":{"body":{"messages":[{"role":"user","content":"replacement"}]}},"assertions":[{"id":"http","source":"http.status","operator":"equals","value":200}]}`)},
	})
	if !errors.Is(err, catalog.ErrConflict) {
		t.Fatalf("duplicate CreateTestCase() error = %v, want ErrConflict", err)
	}
	_, err = dependencies.CatalogCommands.CreateTestCase(context.Background(), catalog.CreateTestCaseCommand{
		Key: "T901", Name: "reserved", Dimension: "compatibility",
		Enabled: true, Default: false, Severity: domain.CaseSeverityNormal, ExecutionMode: domain.CaseExecutionAutomatic, Definitions: domain.ProtocolDefinitions{domain.ProtocolOpenAIChat: json.RawMessage(`{"kind":"chat_sync","request":{"method":"POST","path":"/v1/chat/completions","headers":{},"body":{"messages":[{"role":"user","content":"hello"}]}},"options":{}}`)},
	})
	if !errors.Is(err, catalog.ErrInvalid) {
		t.Fatalf("reserved CreateTestCase() error = %v, want ErrInvalid", err)
	}
	snapshot, err := dependencies.Catalog.Snapshot(context.Background(), catalog.ScopeAll)
	if err != nil || len(snapshot.TestCases) != 1 || snapshot.TestCases[0].Key != "T900" || snapshot.TestCases[0].Name != "shareable" {
		t.Fatalf("filesystem catalog after create = %#v, %v", snapshot.TestCases, err)
	}
}

func TestProductionModelWithoutCapabilitiesReturnsJSONArray(t *testing.T) {
	root := t.TempDir()
	configurationRoot := t.TempDir()
	app := bridge.New(NewInitializer(Options{
		UserConfigDir:  func() (string, error) { return configurationRoot, nil },
		ExecutablePath: func() (string, error) { return filepath.Join(root, "app.exe"), nil },
		AppVersion:     "test",
	}))
	bridge.Startup(app, context.Background())
	defer bridge.Shutdown(app)
	snapshot, err := app.CreateModel(catalog.CreateModelCommand{
		Name: "Optional capabilities", Protocols: []domain.Protocol{domain.ProtocolOpenAIChat}, Capabilities: []string{},
	})
	if err != nil {
		t.Fatal(err)
	}
	assertEmptyModelCapabilities := func(snapshot catalog.Snapshot) {
		t.Helper()
		raw, err := json.Marshal(snapshot.Models)
		if err != nil || !strings.Contains(string(raw), `"capabilities":[]`) {
			t.Fatalf("model snapshot must encode an empty array: %s, %v", raw, err)
		}
	}
	assertEmptyModelCapabilities(snapshot)
	// Reload the persisted model, whose optional capabilities field is omitted.
	reloaded, err := app.GetCatalog(catalog.ScopeAll)
	if err != nil {
		t.Fatal(err)
	}
	assertEmptyModelCapabilities(reloaded)
}

func TestProductionModelAndPlanCreateWriteFilesWithoutDatabaseCatalogRows(t *testing.T) {
	executableDirectory := t.TempDir()
	executable := filepath.Join(executableDirectory, "llm-test-studio.exe")
	configurationRoot := t.TempDir()
	dependencies, err := NewInitializer(Options{
		UserConfigDir:  func() (string, error) { return configurationRoot, nil },
		AppVersion:     "desktop-test",
		CaseBundle:     fstest.MapFS{},
		SuiteBundle:    fstest.MapFS{},
		ExecutablePath: func() (string, error) { return executable, nil },
	})(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	defer dependencies.Close()

	createdModel, err := dependencies.CatalogCommands.CreateModel(context.Background(), catalog.CreateModelCommand{
		Name: "file-backed model", Protocols: []domain.Protocol{domain.ProtocolOpenAIChat}, Capabilities: []string{"chat"},
	})
	if err != nil {
		t.Fatalf("CreateModel() error = %v", err)
	}
	createdCase, err := dependencies.CatalogCommands.CreateTestCase(context.Background(), catalog.CreateTestCaseCommand{
		Key: "T950", Name: "file-backed case", Dimension: "compatibility",
		Enabled: true, Default: false, Severity: domain.CaseSeverityNormal, ExecutionMode: domain.CaseExecutionAutomatic, Definitions: domain.ProtocolDefinitions{domain.ProtocolOpenAIChat: json.RawMessage(`{"inputs":{},"request":{"body":{"messages":[{"role":"user","content":"hello"}]}},"assertions":[{"id":"http","source":"http.status","operator":"equals","value":200}]}`)},
	})
	if err != nil {
		t.Fatalf("CreateTestCase() error = %v", err)
	}
	createdSuite, err := dependencies.CatalogCommands.CreateSuite(context.Background(), catalog.CreateSuiteCommand{
		Key: "file-backed-suite", Name: "file-backed suite", Protocol: domain.ProtocolOpenAIChat,
		Cases: []catalog.CaseInput{{CaseID: createdCase.ID}},
	})
	if err != nil {
		t.Fatalf("CreateSuite() error = %v", err)
	}
	createdPlan, err := dependencies.CatalogCommands.CreatePlan(context.Background(), catalog.CreatePlanCommand{
		Name: "file-backed plan", Protocol: domain.ProtocolOpenAIChat, Seed: 1,
		Entries: []catalog.PlanEntryInput{{
			TargetKind: domain.PlanTargetSuite, TargetID: createdSuite.ID,
			LoadMode: domain.LoadSingle, Concurrency: 1, RequestCount: 1, RequestTimeoutMS: 30_000,
			SLAThresholds: map[string]float64{"e2e_p95_ms": 3_000}, Parameters: map[string]json.RawMessage{},
		}},
	})
	if err != nil {
		t.Fatalf("CreatePlan() error = %v", err)
	}

	modelsPath := filepath.Join(executableDirectory, "data", "models.json")
	modelsRaw, err := os.ReadFile(modelsPath)
	if err != nil || !json.Valid(modelsRaw) || !strings.Contains(string(modelsRaw), createdModel.ID) || !strings.Contains(string(modelsRaw), "file-backed model") {
		t.Fatalf("model catalog file = %q, %v", modelsRaw, err)
	}
	planPath := filepath.Join(executableDirectory, "data", "plans", createdPlan.ID+".json")
	planRaw, err := os.ReadFile(planPath)
	if err != nil || !json.Valid(planRaw) || !strings.Contains(string(planRaw), createdPlan.ID) || strings.Contains(string(planRaw), createdCase.ID) {
		t.Fatalf("plan file = %q, %v", planRaw, err)
	}
	entries, err := os.ReadDir(executableDirectory)
	if err != nil || len(entries) != 1 || entries[0].Name() != "data" || !entries[0].IsDir() {
		t.Fatalf("authored files and locks must stay under data: entries = %v, err = %v", entries, err)
	}

	database := filepath.Join(configurationRoot, "llm-test-studio", "llm-test-studio.db")
	assertProductionOperationalSchemaV1(t, database)
}

func TestProductionChannelCreateWritesOnlyMetadataToFileAndSecretToKeyring(t *testing.T) {
	executableDirectory := t.TempDir()
	executable := filepath.Join(executableDirectory, "llm-test-studio.exe")
	configurationRoot := t.TempDir()
	credentialStore := credentials.NewMemoryStore()
	dependencies, err := NewInitializer(Options{
		UserConfigDir:   func() (string, error) { return configurationRoot, nil },
		AppVersion:      "desktop-test",
		CaseBundle:      fstest.MapFS{},
		SuiteBundle:     fstest.MapFS{},
		ExecutablePath:  func() (string, error) { return executable, nil },
		CredentialStore: credentialStore,
	})(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	defer dependencies.Close()

	model, err := dependencies.CatalogCommands.CreateModel(context.Background(), catalog.CreateModelCommand{
		Name: "channel model", Protocols: []domain.Protocol{domain.ProtocolOpenAIChat}, Capabilities: []string{"chat"},
	})
	if err != nil {
		t.Fatalf("CreateModel() error = %v", err)
	}
	const apiKey = "secret-must-not-enter-json-or-sqlite"
	channel, err := dependencies.CatalogCommands.CreateChannel(context.Background(), catalog.CreateChannelCommand{
		Name: "file-backed channel", BaseURL: "https://api.example.test/v1", APIKey: apiKey,
		Enabled: true,
	})
	if err != nil {
		t.Fatalf("CreateChannel() error = %v", err)
	}
	mapping, err := dependencies.CatalogCommands.CreateChannelModel(context.Background(), catalog.CreateChannelModelCommand{Protocols: []domain.Protocol{domain.ProtocolOpenAIChat},
		ChannelID: channel.ID, ModelID: model.ID, UpstreamModelName: "upstream-file-model",
	})
	if err != nil {
		t.Fatalf("CreateChannelModel() error = %v", err)
	}

	channelsPath := filepath.Join(executableDirectory, "data", "channels.json")
	channelsRaw, err := os.ReadFile(channelsPath)
	if err != nil || !json.Valid(channelsRaw) {
		t.Fatalf("channel catalog file = %q, %v", channelsRaw, err)
	}
	if strings.Contains(string(channelsRaw), apiKey) || !strings.Contains(string(channelsRaw), channel.ID) ||
		!strings.Contains(string(channelsRaw), mapping.ID) || !strings.Contains(string(channelsRaw), "upstream-file-model") {
		t.Fatalf("channel catalog did not contain safe metadata only: %s", channelsRaw)
	}
	var channelDocuments []struct {
		ID            string `json:"id"`
		CredentialID  string `json:"credential_id"`
		ModelMappings []struct {
			ID string `json:"id"`
		} `json:"model_mappings"`
	}
	if err := json.Unmarshal(channelsRaw, &channelDocuments); err != nil || len(channelDocuments) != 1 ||
		channelDocuments[0].ID != channel.ID || len(channelDocuments[0].ModelMappings) != 1 {
		t.Fatalf("channel documents = %#v, %v", channelDocuments, err)
	}
	storeRef, err := credentials.NewStoreRef(domain.CredentialChannelAPIKey, channelDocuments[0].CredentialID)
	if err != nil {
		t.Fatal(err)
	}
	credentialScope, err := CredentialScopeForRoot(executableDirectory)
	if err != nil {
		t.Fatal(err)
	}
	scopedStore, err := credentials.NewScopedStore(credentialStore, credentialScope)
	if err != nil {
		t.Fatal(err)
	}
	if err := scopedStore.Test(context.Background(), storeRef); err != nil {
		t.Fatalf("keyring credential test error = %v", err)
	}
	if err := credentialStore.Test(context.Background(), storeRef); !errors.Is(err, credentials.ErrNotFound) {
		t.Fatalf("unscoped legacy keyring entry = %v, want ErrNotFound", err)
	}

	database := filepath.Join(configurationRoot, "llm-test-studio", "llm-test-studio.db")
	assertProductionOperationalSchemaV1(t, database)
}

func TestProductionCopiedChannelMetadataCannotDeleteAnotherAuthoredRootSecret(t *testing.T) {
	ctx := context.Background()
	configurationRoot := t.TempDir()
	rootA := t.TempDir()
	rootB := t.TempDir()
	baseStore := credentials.NewMemoryStore()
	configurationRoots := map[string]string{rootA: filepath.Join(configurationRoot, "a"),
		rootB: filepath.Join(configurationRoot, "b")}
	optionsForRoot := func(root string) Options {
		return Options{
			UserConfigDir:   func() (string, error) { return configurationRoots[root], nil },
			AppVersion:      "desktop-test",
			CaseBundle:      fstest.MapFS{},
			SuiteBundle:     fstest.MapFS{},
			ExecutablePath:  func() (string, error) { return filepath.Join(root, "llm-test-studio.exe"), nil },
			CredentialStore: baseStore,
		}
	}
	dependenciesA, err := NewInitializer(optionsForRoot(rootA))(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer dependenciesA.Close()
	channel, err := dependenciesA.CatalogCommands.CreateChannel(ctx, catalog.CreateChannelCommand{
		Name: "root A channel", BaseURL: "https://api.example.test/v1", APIKey: "root-a-secret",
		Enabled: true,
	})
	if err != nil {
		t.Fatal(err)
	}

	channelsRaw, err := os.ReadFile(filepath.Join(rootA, "data", "channels.json"))
	if err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Join(rootB, "data"), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(rootB, "data", "channels.json"), channelsRaw, 0o600); err != nil {
		t.Fatal(err)
	}
	dependenciesB, err := NewInitializer(optionsForRoot(rootB))(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if err := dependenciesB.CatalogCommands.DeleteChannel(ctx, catalog.DeleteCommand{
		ID: channel.ID, ExpectedRevision: channel.Revision,
	}); err != nil {
		_ = dependenciesB.Close()
		t.Fatal(err)
	}
	if err := dependenciesB.Close(); err != nil {
		t.Fatal(err)
	}

	var documents []struct {
		CredentialID string `json:"credential_id"`
	}
	if err := json.Unmarshal(channelsRaw, &documents); err != nil || len(documents) != 1 {
		t.Fatalf("channel documents = %#v, %v", documents, err)
	}
	ref, err := credentials.NewStoreRef(domain.CredentialChannelAPIKey, documents[0].CredentialID)
	if err != nil {
		t.Fatal(err)
	}
	scopeA, err := CredentialScopeForRoot(rootA)
	if err != nil {
		t.Fatal(err)
	}
	storeA, err := credentials.NewScopedStore(baseStore, scopeA)
	if err != nil {
		t.Fatal(err)
	}
	if err := storeA.Test(ctx, ref); err != nil {
		t.Fatalf("root A key was deleted through copied root B metadata: %v", err)
	}
}

func TestProductionSuiteCreateWritesShareableFileBesideExecutableWithoutDatabaseWrites(t *testing.T) {
	executableDirectory := t.TempDir()
	executable := filepath.Join(executableDirectory, "llm-test-studio.exe")
	configurationRoot := t.TempDir()
	dependencies, err := NewInitializer(Options{
		UserConfigDir:  func() (string, error) { return configurationRoot, nil },
		AppVersion:     "desktop-test",
		CaseBundle:     fstest.MapFS{},
		SuiteBundle:    fstest.MapFS{},
		ExecutablePath: func() (string, error) { return executable, nil },
	})(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	defer dependencies.Close()

	createdCase, err := dependencies.CatalogCommands.CreateTestCase(context.Background(), catalog.CreateTestCaseCommand{
		Key: "T900", Name: "shareable", Dimension: "compatibility", Enabled: true, Default: false,
		Severity: domain.CaseSeverityNormal, ExecutionMode: domain.CaseExecutionAutomatic, Definitions: domain.ProtocolDefinitions{domain.ProtocolOpenAIChat: json.RawMessage(`{"inputs":{},"request":{"body":{"messages":[{"role":"user","content":"hello"}]}},"assertions":[{"id":"http","source":"http.status","operator":"equals","value":200}]}`)},
	})
	if err != nil {
		t.Fatalf("CreateTestCase() error = %v", err)
	}
	createdSuite, err := dependencies.CatalogCommands.CreateSuite(context.Background(), catalog.CreateSuiteCommand{
		Key: "gpt-5.2-smoke", Name: "GPT-5.2 smoke", Protocol: domain.ProtocolOpenAIChat,
		Cases: []catalog.CaseInput{{CaseID: createdCase.ID}},
	})
	if err != nil {
		t.Fatalf("CreateSuite() error = %v", err)
	}

	path := filepath.Join(executableDirectory, "data", "suites", "openai-chat", "gpt-5.2-smoke", "suite.json")
	raw, err := os.ReadFile(path)
	if err != nil || !json.Valid(raw) || strings.Contains(string(raw), `"case_keys"`) || !strings.Contains(string(raw), `"case_id"`) {
		t.Fatalf("shareable suite file = %q, %v", raw, err)
	}
	snapshot, err := dependencies.Catalog.Snapshot(context.Background(), catalog.ScopeAll)
	if err != nil || len(snapshot.Suites) != 1 || snapshot.Suites[0].ID != createdSuite.ID || snapshot.Suites[0].Protocol != domain.ProtocolOpenAIChat {
		t.Fatalf("filesystem suite catalog = %#v, %v", snapshot.Suites, err)
	}

	database := filepath.Join(configurationRoot, "llm-test-studio", "llm-test-studio.db")
	assertProductionOperationalSchemaV1(t, database)
}

func TestProductionPlanCanReferenceFilesystemSuiteWithoutDatabaseSuiteRow(t *testing.T) {
	configurationRoot := t.TempDir()
	executable := filepath.Join(t.TempDir(), "llm-test-studio.exe")
	dependencies, err := NewInitializer(Options{
		UserConfigDir:  func() (string, error) { return configurationRoot, nil },
		AppVersion:     "desktop-test",
		ExecutablePath: func() (string, error) { return executable, nil },
	})(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	defer dependencies.Close()
	snapshot, err := dependencies.Catalog.Snapshot(context.Background(), catalog.ScopeQuickTest)
	if err != nil || len(snapshot.Suites) == 0 {
		t.Fatalf("filesystem suites = %#v, %v", snapshot.Suites, err)
	}
	builtinPerformancePlans := 0
	for _, plan := range snapshot.Plans {
		if plan.Builtin && plan.Performance != nil {
			builtinPerformancePlans++
		}
	}
	if builtinPerformancePlans == 0 {
		t.Fatal("quick-test catalog is missing built-in performance plans")
	}
	suite := snapshot.Suites[0]
	_, err = dependencies.CatalogCommands.CreatePlan(context.Background(), catalog.CreatePlanCommand{
		Name: "filesystem suite plan", Protocol: suite.Protocol, Seed: 1,
		Entries: []catalog.PlanEntryInput{{
			TargetKind: domain.PlanTargetSuite, TargetID: suite.ID,
			LoadMode: domain.LoadSingle, Concurrency: 1, RequestCount: 1, RequestTimeoutMS: 30_000,
			SLAThresholds: map[string]float64{"e2e_p95_ms": 3_000}, Parameters: map[string]json.RawMessage{},
		}},
	})
	if err != nil {
		t.Fatalf("CreatePlan() with filesystem suite error = %v", err)
	}
	updated, err := dependencies.Catalog.Snapshot(context.Background(), catalog.ScopeQuickTest)
	if err != nil {
		t.Fatal(err)
	}
	customPlans := []catalog.PlanSummary{}
	for _, plan := range updated.Plans {
		if !plan.Builtin {
			customPlans = append(customPlans, plan)
		}
	}
	if len(customPlans) != 1 {
		t.Fatalf("custom plans = %#v", customPlans)
	}
	if len(customPlans[0].Entries) != 1 || customPlans[0].Entries[0].TargetID != suite.ID {
		t.Fatalf("plan referencing filesystem suite = %#v", customPlans[0])
	}
}

func assertProductionOperationalSchemaV1(t *testing.T, database string) {
	t.Helper()
	version, err := persistence.SchemaVersion(context.Background(), database)
	if err != nil || version != persistence.CurrentSchemaVersion {
		t.Fatalf("production schema version = %d, %v; want operational v%d", version, err, persistence.CurrentSchemaVersion)
	}
	db, err := sql.Open("sqlite", database)
	if err != nil {
		t.Fatalf("open production database for schema inspection: %v", err)
	}
	defer db.Close()
	for _, table := range []string{
		"integrations", "plan_channel_models", "plan_cases", "plan_channels", "plan_models", "test_plans",
		"suite_cases", "test_case_import_sources", "channel_models", "channels", "credential_refs",
		"test_suites", "test_cases", "models", "catalog_tombstones", "case_catalog_cutover",
		"pending_test_case_snapshots", "builtin_catalog_seeds",
	} {
		var count int
		if err := db.QueryRowContext(context.Background(), `
			SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = ?
		`, table).Scan(&count); err != nil {
			t.Fatalf("inspect retired table %q: %v", table, err)
		}
		if count != 0 {
			t.Fatalf("authored table %q still exists in operational schema v1", table)
		}
	}
}

func productionCaseDocument(name string) string {
	return `{"schema_version":2,"id":"062b66ef-8d2e-59a1-95cb-dadf03dfe264","key":"T001","name":"` + name + `","dimension":"boundary","enabled":true,"default":false,"severity":"normal","execution_mode":"automatic","definitions":{"openai-chat":{"inputs":{},"request":{"body":{"messages":[{"role":"user","content":"hello"}]}},"assertions":[]}}}`
}

type builtinCasePolicies struct {
	runnable, disabled, manual int
}

func discoveredBuiltinCasePolicies(t *testing.T) builtinCasePolicies {
	t.Helper()
	paths, err := fs.Glob(casebundle.Bundle, "*/*/case.json")
	if err != nil || len(paths) == 0 {
		t.Fatalf("discover built-in cases: %v", err)
	}
	var counts builtinCasePolicies
	for _, path := range paths {
		raw, err := fs.ReadFile(casebundle.Bundle, path)
		if err != nil {
			t.Fatal(err)
		}
		var policy struct {
			Enabled       bool   `json:"enabled"`
			ExecutionMode string `json:"execution_mode"`
		}
		if err := json.Unmarshal(raw, &policy); err != nil {
			t.Fatalf("decode built-in case policy %s: %v", path, err)
		}
		switch {
		case !policy.Enabled:
			counts.disabled++
		case policy.ExecutionMode == "manual":
			counts.manual++
		default:
			counts.runnable++
		}
	}
	return counts
}

func discoveredBuiltinPlanCount(t *testing.T) int {
	t.Helper()
	performance, err := fs.Glob(performanceplans.Bundle, "*.json")
	if err != nil {
		t.Fatal(err)
	}
	functional, err := fs.Glob(builtinbundle.Bundle, "plans/*.json")
	if err != nil {
		t.Fatal(err)
	}
	return len(performance) + len(functional)
}
