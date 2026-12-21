import { executionClient, jobFixture, submissionFixture, controlFixture, performanceResultFixture, JOB_ID, JOB_TIME, COMMAND_ID } from "@/test/jobs-fixture"
import { protocolReportFixture, protocolReportSnapshot, reportID } from "@/test/protocol-report-fixture"
import { reportComparisonFixture } from "@/test/report-comparison-fixture"
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import App from "./App"
import { benchmarkPreviewClient } from "@/features/benchmarks/preview-client"
import { UNAVAILABLE_UPDATE_CLIENT } from "@/features/updates/data"
import {
  DesktopClientError, createOverviewSnapshot,
  type DesktopClient,
  type DesktopDiagnosticsSnapshot,
} from "./app/desktop-client"
import {
  FIXTURE_CATALOG,
  FIXTURE_REPORTS,
  FIXTURE_WORKSPACE,
} from "@/test/workspace-fixtures"
import type { WorkspaceSnapshot } from "./features/runs/data"
import { selectCatalog, type CatalogScope } from "./features/catalog/data"
import type { ReportSnapshot } from "./features/reports/data"
import { emptyCaseMatrix } from "./features/reports/case-matrix-data"
import type { ReportGenerationProgress } from "./features/reports/generation-progress"
import { EMPTY_COMPARISONS, type ComparisonSnapshot } from "./features/comparisons/data"
import { EMPTY_REMOTE_NODES } from "./features/remote-nodes/data"
import type { QuickPerformanceReport } from "./features/quick-test/data"
import { createTaskDraft, decodeTaskDraft, encodeTaskDraft, TASK_DRAFT_KEY } from "./features/quick-test/task-draft"
import indexHtml from "../index.html?raw"

const indexCss = readFileSync(resolve(process.cwd(), "src/index.css"), "utf8")

function deferred<T>() {
  let resolvePromise!: (value: T) => void
  let rejectPromise!: (reason: unknown) => void
  const promise = new Promise<T>((resolve, reject) => {
    resolvePromise = resolve
    rejectPromise = reject
  })
  return { promise, resolve: resolvePromise, reject: rejectPromise }
}

function desktopClient(): DesktopClient & {
  workspace: WorkspaceSnapshot
} {
  let observedJob = jobFixture()
  const client = {
    ...UNAVAILABLE_UPDATE_CLIENT,
    ...benchmarkPreviewClient(),
    workspace: structuredClone(FIXTURE_WORKSPACE),
    getQuickTestHistory: vi.fn(async () => ({ schema_version: 1 as const, runs: structuredClone(client.workspace.runs.filter(run => run.source === "quick_task")), reports: structuredClone(FIXTURE_REPORTS.reports.filter(report => report.source === "quick_performance")), next_cursor: "" })),
    getAvailableReports: vi.fn(async (ids: string[]) => FIXTURE_REPORTS.reports.filter(report => ids.includes(report.id)).map(report => report.id)),
    getOverview: vi.fn(async () => createOverviewSnapshot(client.workspace, FIXTURE_CATALOG, FIXTURE_REPORTS)),
    getRunHistory: vi.fn(async () => ({ schema_version: 1 as const, runs: structuredClone(client.workspace.runs.filter(run => !run.job_id)), next_cursor: "" })),
    getFingerprintRunHistory: vi.fn(async () => ({ schema_version: 1 as const, runs: [], next_cursor: "" })),
    getRunSummaries: vi.fn(async (ids: string[]) => ({ schema_version: 1 as const, runs: structuredClone(client.workspace.runs.filter(run => ids.includes(run.id))), next_cursor: "" })),
    getWorkspace: vi.fn(async () => structuredClone(client.workspace)),
    getCatalog: vi.fn(async (scope: CatalogScope) => structuredClone(selectCatalog(FIXTURE_CATALOG, scope))),
    getReports: vi.fn(async () => structuredClone(FIXTURE_REPORTS)),
    getStartupProgress: vi.fn(async () => ({ schema_version: 1 as const, status: "completed" as const, stage: "ready" as const, from_version: 0, to_version: 0, elapsed_ms: 0 })),
    backupAndCreateDatabase: vi.fn<DesktopClient["backupAndCreateDatabase"]>(),
    openDatabaseRecoveryDirectory: vi.fn(async () => undefined),
    getReportGeneration: vi.fn(async () => ({ schema_version: 1 as const, runs: [] })),
    subscribeReportGeneration: vi.fn((_receive: (progress: ReportGenerationProgress) => void) => () => {}),
    subscribeRemoteResults: vi.fn((_receive: () => void) => () => {}),
		getDiagnostics: vi.fn(async () => ({
			schema_version: 1 as const, available: true, format: "jsonl" as const,
			max_file_bytes: 10 * 1024 * 1024, backup_files: 5,
			run_correlation: true, request_correlation: true,
		})),
		openDiagnosticsDirectory: vi.fn(async () => undefined),
		getReportDetail: vi.fn(async () => { throw new Error("report detail unavailable in shell fixture") }),
    compareReports: vi.fn(),
		exportReport: vi.fn(async () => { throw new Error("report export unavailable in shell fixture") }),
		saveReportExport: vi.fn(async () => true),
		copyReportPNG: vi.fn(async () => undefined),
		getComparisons: vi.fn(async () => structuredClone(EMPTY_COMPARISONS)),
    ...executionClient(),
    launchJob: vi.fn<DesktopClient["launchJob"]>(async command => {
      if (command.kind === "performance") observedJob = jobFixture({ location: command.location })
      else if (command.kind === "comparison") observedJob = jobFixture({ kind: "comparison", location: command.location,
        run_ids: FIXTURE_WORKSPACE.runs.slice(0, 2).map(run => run.id), report_ids: [], comparison_id: COMMAND_ID })
      else observedJob = jobFixture({ kind: "run", location: command.location,
        run_ids: [FIXTURE_WORKSPACE.runs[0].id], report_ids: [] })
      return { ...observedJob, execution: null }
    }),
    getJob: vi.fn<DesktopClient["getJob"]>(async () => structuredClone(observedJob)),
    getQuickTask: vi.fn(),
    rememberQuickTaskCredential: vi.fn(async () => undefined), forgetQuickTaskCredential: vi.fn(async () => undefined),
    createLocalFileSelection: vi.fn(), releaseLocalFileSelection: vi.fn(async () => undefined),

    ...catalogMutationMocks(),
    ...historyRecycleMocks(),
    ...remoteNodeMocks(),
  }
  return client
}

function catalogMutationMocks() {
  const reply = async () => structuredClone(FIXTURE_CATALOG)
  return {
    createModel: vi.fn(reply), updateModel: vi.fn(reply), deleteModel: vi.fn(reply),
    saveQuickTestTarget: vi.fn(async () => ({ catalog: await reply(), channel_id: FIXTURE_CATALOG.channels[0].id })), createChannel: vi.fn(reply), updateChannel: vi.fn(reply), deleteChannel: vi.fn(reply),
    createChannelModel: vi.fn(reply), updateChannelModel: vi.fn(reply), deleteChannelModel: vi.fn(reply),
    createTestCase: vi.fn(reply), updateTestCase: vi.fn(reply), deleteTestCase: vi.fn(reply),
    createSuite: vi.fn(reply), updateSuite: vi.fn(reply), deleteSuite: vi.fn(reply),
    createPlan: vi.fn(reply), updatePlan: vi.fn(reply), deletePlan: vi.fn(reply),
  }
}

function historyRecycleMocks() {
  return {
    previewHistoryRecycle: vi.fn<DesktopClient["previewHistoryRecycle"]>(),
    recycleHistory: vi.fn<DesktopClient["recycleHistory"]>(),
    restoreHistory: vi.fn<DesktopClient["restoreHistory"]>(),
    getRecycledHistory: vi.fn<DesktopClient["getRecycledHistory"]>(async () => ({ schema_version: 1, entries: [], next_cursor: "", has_more: false })),
  }
}

function remoteNodeMocks() {
  return {
    getRemoteNodes: vi.fn(async () => structuredClone(EMPTY_REMOTE_NODES)),
    saveRemoteNode: vi.fn(async () => undefined), refreshRemoteNode: vi.fn(async () => undefined),
    setRemoteNodeTaskConcurrency: vi.fn(async () => undefined),
    confirmRemoteNodeHostKey: vi.fn(async () => undefined), selectDefaultExecution: vi.fn(async () => undefined),
    retryRemoteInstallation: vi.fn(async () => undefined), removeRemoteNode: vi.fn(async () => undefined),
    startRemoteNodeUpgrade: vi.fn(), getRemoteNodeUpgrade: vi.fn(async () => null),
    retryRemoteNodeUpgrade: vi.fn(), recoverRemoteNodeUpgrade: vi.fn(),
  }
}

function archivedPerformanceReport(reportID: string): QuickPerformanceReport {
  return {
    schema_version: 2,
    execution_origin: null,
    protocol: "openai-chat" as const,
    report_id: reportID,
    generated_at: "2026-08-31T14:30:00Z",
    archived: true,
    archive_status: "archived",
    model_id: "gpt-new",
    success: true,
    address_mode: "base_url",
    base_url: "https://api.example.test/v1",
    endpoint: "https://api.example.test/v1/chat/completions",
    profile: { load_mode: "fixed_concurrency", request_count: 1, duration_ms: 0, concurrency: 1, timeout_ms: 60_000, input_tokens: 100, output_tokens: 100 },
    progress: { phase: "completed", planned: 1, offered: 1, launched: 1, completed: 1, in_flight: 0, peak_in_flight: 1, succeeded: 1, failed: 0, rejected: 0, send_duration_ms: 40, drain_duration_ms: 20, total_duration_ms: 60 },
    metrics: {
      completed: 1, succeeded: 1, failed: 0, timed_out: 0, success_rate_percent: 100, request_qps: 16.7, rpm: 1_000,
      input_tpm: 100_000, output_tpm: 100_000, total_tpm: 200_000, generation_tps: 1_666.7,
      ttft_samples: 1, ttft_p50_ms: 20, ttft_p90_ms: 20, ttft_p95_ms: 20, ttft_p99_ms: 20, ttft_average_ms: 20,
      ttfb_samples: 1, ttfb_p50_ms: 10, ttfb_p95_ms: 10, ttfb_p99_ms: 10, ttfb_average_ms: 10,
      ttft_any_samples: 1, ttft_any_p50_ms: 20, ttft_any_p95_ms: 20, ttft_any_p99_ms: 20, ttft_any_average_ms: 20,
      ttft_visible_samples: 1, ttft_visible_p50_ms: 20, ttft_visible_p95_ms: 20, ttft_visible_p99_ms: 20, ttft_visible_average_ms: 20,
      ttst_samples: 0, ttst_p50_ms: 0, ttst_p95_ms: 0, ttst_p99_ms: 0, ttst_average_ms: 0,
      observed_icl_samples: 0, observed_icl_p50_ms: 0, observed_icl_p95_ms: 0, observed_icl_p99_ms: 0, observed_icl_average_ms: 0,
      semantic_chunk_count_samples: 1, semantic_chunk_count_p50: 1, semantic_chunk_count_p95: 1, semantic_chunk_count_p99: 1, semantic_chunk_count_average: 1,
      tpot_p50_ms: 2, tpot_p90_ms: 2, tpot_p95_ms: 2, tpot_p99_ms: 2, tpot_average_ms: 2,
      e2e_p50_ms: 60, e2e_p90_ms: 60, e2e_p95_ms: 60, e2e_p99_ms: 60, e2e_average_ms: 60,
      schedule_lag_p50_ms: 0, schedule_lag_p90_ms: 0, schedule_lag_p95_ms: 0, schedule_lag_p99_ms: 0, schedule_lag_average_ms: 0,
      prompt_tokens: 100, completion_tokens: 100, cached_tokens: 0, cache_rate_percent: 0,
    },
    samples: [{ request_index: 0, scheduled_offset_ms: 0, started_offset_ms: 0, finished_offset_ms: 60, schedule_lag_ms: 0, e2e_ms: 60, ttft_ms: 20, ttfb_ms: 10, ttft_any_ms: 20, ttft_visible_ms: 20, ttst_ms: 0, observed_icl_ms: 0, semantic_chunk_count: 1, tpot_ms: 2, http_status: 200, success: true, timed_out: false, prompt_tokens: 100, completion_tokens: 100, cached_tokens: 0 }],
    failures: [],
  }
}

describe("desktop run workspace", () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })
  beforeEach(() => {
    const media = window.matchMedia("(min-width: 1180px)")
    vi.spyOn(window, "matchMedia").mockImplementation(query => ({ ...media, matches: query === "(min-width: 1180px)" }))
    window.localStorage.clear()
    document.documentElement.className = ""
    Object.defineProperty(window.navigator, "languages", {
      configurable: true,
      value: ["zh-CN"],
    })
    window.history.replaceState(null, "", "#runs")
    delete (window as Window & { runtime?: unknown }).runtime
  })

  it("opens a catalog dataset in data testing without starting an evaluation", async () => {
    window.history.replaceState(null, "", "#datasets")
    const user = userEvent.setup(), client = desktopClient()
    render(<App client={client} />)
    await user.click(await screen.findByRole("button", { name: "HellaSwag" }))
    await user.click(screen.getByRole("button", { name: "用于数据测试" }))
    expect(await screen.findByRole("radio", { name: "数据测试" })).toBeChecked()
    expect(await screen.findByRole("checkbox", { name: "HellaSwag" })).toBeChecked()
    expect(client.launchJob).not.toHaveBeenCalled()
  })

  it("retains run filters, loaded pages, selection and content during a slow background return read", async () => {
    const user = userEvent.setup()
    const client = desktopClient()
    const first = jobFixture({ kind: "run", report_ids: [] })
    const second = jobFixture({ kind: "run", job_id: COMMAND_ID, report_ids: [] })
    vi.mocked(client.getRunHistory).mockResolvedValue({ schema_version: 1, runs: [], next_cursor: "" })
    vi.mocked(client.getRunSummaries).mockResolvedValue({ schema_version: 1, runs: [], next_cursor: "" })
    vi.mocked(client.getJobs).mockImplementation(async cursor => ({ schema_version: 1,
      jobs: [cursor ? second : first], next_cursor: cursor ? "" : JOB_ID, has_more: !cursor }))
    vi.mocked(client.getJob).mockImplementation(async id => id === JOB_ID ? first : second)
    render(<App client={client} />)
    await screen.findByRole("table", { name: "运行记录" })
    await user.click(screen.getByRole("button", { name: "加载更多" }))
    const table = screen.getByRole("table", { name: "运行记录" })
    await waitFor(() => expect(within(table).getAllByRole("row")).toHaveLength(3))
    const viewport = table.closest('[data-slot="scroll-area-viewport"]') as HTMLElement
    viewport.scrollTop = 260
    const selected = within(table).getAllByRole("row")[2]
    await user.click(selected)
    const filter = screen.getByRole("searchbox", { name: "搜索名称、模型、渠道或编号" })
    fireEvent.change(filter, { target: { value: "1111" } })
    await user.click(screen.getByRole("button", { name: "计划" }))
    await screen.findByRole("heading", { name: "测试计划" })
    const read = deferred<Awaited<ReturnType<DesktopClient["getJobs"]>>>()
    vi.mocked(client.getJobs).mockReturnValue(read.promise)
    vi.mocked(client.getJobs).mockClear()
    await user.click(screen.getByRole("button", { name: "运行" }))
    expect(screen.getByRole("table", { name: "运行记录" })).toBe(table)
    expect(viewport.scrollTop).toBe(260)
    expect(within(table).getAllByRole("row")).toHaveLength(3)
    expect(filter).toHaveValue("1111")
    expect(selected).toHaveAttribute("aria-selected", "true")
    expect(screen.getByRole("button", { name: "刷新" })).toBeEnabled()
    expect(client.getJobs).not.toHaveBeenCalled()
    expect(client.launchJob).not.toHaveBeenCalled()
    // Returning to a retained list reuses its pages; only explicit refresh rereads them.
    await user.click(screen.getByRole("button", { name: "刷新" }))
    await act(async () => { read.reject(new DesktopClientError("job_query_unavailable")) })
    expect(within(table).getAllByRole("row")).toHaveLength(3)
    expect(selected).toHaveAttribute("aria-selected", "true")
    expect(filter).toHaveValue("1111")
    expect(screen.getByRole("button", { name: "刷新" })).toBeEnabled()
  })

  it("stops list, detail and workspace polling while the run page is hidden", async () => {
    const user = userEvent.setup()
    const client = desktopClient()
    const job = jobFixture({ kind: "run", report_ids: [] })
    vi.mocked(client.getJobs).mockResolvedValue({ schema_version: 1, jobs: [job], next_cursor: "", has_more: false })
    vi.mocked(client.getJob).mockResolvedValue(job)
    render(<App client={client} />)
    await screen.findByRole("region", { name: "执行详情" })
    await user.click(screen.getByRole("button", { name: "计划" }))
    await screen.findByRole("heading", { name: "测试计划" })
    const reads = [client.getJobs, client.getJob, client.getJobControls, client.getRunHistory, client.getRunSummaries]
    reads.forEach(read => vi.mocked(read).mockClear())
    vi.useFakeTimers()
    await act(async () => { await vi.advanceTimersByTimeAsync(6000) })
    reads.forEach(read => expect(read).not.toHaveBeenCalled())
    vi.useRealTimers()
    await user.click(screen.getByRole("button", { name: "运行" }))
    await waitFor(() => expect(client.getRunHistory).toHaveBeenCalled())
    expect(client.getJobs).not.toHaveBeenCalled()
    expect(screen.getByRole("button", { name: "刷新" })).toBeEnabled()
  })

  it("retains report detail and filters across primary navigation without rereading the sealed detail", async () => {
    const user = userEvent.setup()
    const client = desktopClient()
    const detail = protocolReportFixture()
    vi.mocked(client.getReports).mockResolvedValue(protocolReportSnapshot(detail))
    vi.mocked(client.getReportDetail).mockResolvedValue(detail)
    window.history.replaceState(null, "", "#reports")
    render(<App client={client} />)
    const table = await screen.findByRole("table", { name: "测试报告目录" })
    const filter = screen.getByRole("searchbox")
    const query = protocolReportSnapshot(detail).reports[0].id
    fireEvent.change(filter, { target: { value: query } })
    await user.click(within(table).getByRole("button"))
    await waitFor(() => expect(client.getReportDetail).toHaveBeenCalledTimes(1))
    await user.click(screen.getByRole("button", { name: "计划" }))
    await screen.findByRole("heading", { name: "测试计划" })
    await user.click(screen.getByRole("button", { name: "报告" }))
    expect(screen.getByRole("button", { name: "返回报告列表" })).toBeVisible()
    expect(client.getReportDetail).toHaveBeenCalledTimes(1)
    await user.click(screen.getByRole("button", { name: "返回报告列表" }))
    expect(screen.getByRole("searchbox")).toHaveValue(query)
  })

  it("opens the Case matrix while the report list is still loading", async () => {
    const user = userEvent.setup()
    const client = { ...desktopClient(), getCaseMatrix: vi.fn(async () => emptyCaseMatrix) }
    const reportList = deferred<ReportSnapshot>()
    vi.mocked(client.getReports).mockImplementation(() => reportList.promise)
    window.history.replaceState(null, "", "#reports")
    render(<App client={client} />)

    await user.click(await screen.findByRole("button", { name: "Case 矩阵" }))
    expect(await screen.findByText("暂无已归档的功能测试结果。")).toBeVisible()
    expect(client.getCaseMatrix).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole("table", { name: "测试报告目录" })).not.toBeInTheDocument()
    act(() => reportList.resolve(FIXTURE_REPORTS))
    expect(await screen.findByRole("heading", { name: "Case 矩阵" })).toBeVisible()
  })

  it.each(["menu", "hash"])("closes report hints on %s navigation and retains the report detail", async navigation => {
    const user = userEvent.setup()
    const client = desktopClient()
    const detail = protocolReportFixture()
    vi.mocked(client.getReports).mockResolvedValue(protocolReportSnapshot(detail))
    vi.mocked(client.getReportDetail).mockResolvedValue(detail)
    window.history.replaceState(null, "", "#reports")
    render(<App client={client} />)
    const table = await screen.findByRole("table", { name: "测试报告目录" })
    await user.click(within(table).getByRole("button"))
    const triggers = await screen.findAllByRole("button", { name: /Reject invalid parameter/ })
    fireEvent.focus(triggers[0])
    expect(await screen.findByRole("tooltip")).toHaveTextContent("Reject invalid parameter")
    if (navigation === "menu") fireEvent.click(screen.getByRole("button", { name: "计划" }))
    else act(() => { window.location.hash = "plans" })
    await screen.findByRole("heading", { name: "测试计划" })
    expect(screen.queryByRole("tooltip", { hidden: true })).not.toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: "报告" }))
    expect(await screen.findByRole("button", { name: "返回报告列表" })).toBeVisible()
    expect(client.getReportDetail).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument()
  })

  it("retains catalog filters and tabs on the correct data scope across navigation", async () => {
    const user = userEvent.setup()
    const client = desktopClient()
    window.history.replaceState(null, "", "#catalog")
    render(<App client={client} />)
    await screen.findByRole("heading", { name: "模型与渠道" })
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "gpt" } })
    await user.click(screen.getByRole("tab", { name: /^渠道/ }))
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "OpenAI" } })
    await user.click(screen.getByRole("button", { name: "用例" }))
    await screen.findByRole("heading", { name: "测试用例" })
    await user.click(screen.getByRole("button", { name: "模型与渠道" }))
    expect(screen.getByRole("tab", { name: /^渠道/ })).toHaveAttribute("aria-selected", "true")
    expect(screen.getByRole("searchbox")).toHaveValue("OpenAI")
    await user.click(screen.getByRole("tab", { name: /^模型/ }))
    expect(screen.getByRole("searchbox")).toHaveValue("gpt")
    expect(screen.getByRole("table")).toHaveTextContent("gpt-5.2")
    expect(client.getCatalog).toHaveBeenCalledTimes(2)
  })

  it("recovers the submitted Job from persisted queries after remount without relaunching", async () => {
    const client = desktopClient()
    const pending = jobFixture({ submission: submissionFixture({ delivery: "pending", observation: "unreachable", confirmation: null }), execution: null })
    vi.mocked(client.getJobs).mockResolvedValue({ schema_version: 1, jobs: [pending], next_cursor: "", has_more: false })
    vi.mocked(client.getJob).mockResolvedValue(pending)
    const first = render(<App client={client} />)
    await userEvent.setup().click(await screen.findByRole("tab", { name: "执行" }))
    expect(await screen.findByRole("region", { name: "执行详情" })).toHaveTextContent(JOB_ID)
    first.unmount()
    render(<App client={client} />)
    await userEvent.setup().click(await screen.findByRole("tab", { name: "执行" }))
    const details = await screen.findByRole("region", { name: "执行详情" })
    expect(details).toHaveTextContent(JOB_ID)
    expect(details).toHaveTextContent("test-current")
    expect(details).toHaveTextContent("已投递，等待确认")
    expect(client.getJobs).toHaveBeenCalledWith("", 25)
    expect(client.getJob).toHaveBeenCalledWith(JOB_ID)
    expect(client.launchJob).not.toHaveBeenCalled()
    expect(client.controlJob).not.toHaveBeenCalled()
  })

  it("keeps remote execution controls available when the Run history read fails", async () => {
    const user = userEvent.setup()
    const client = desktopClient()
    const job = jobFixture({ kind: "run", submission: null, location: { kind: "remote", configuration_id: JOB_ID } })
    vi.mocked(client.getRunHistory).mockRejectedValue(new DesktopClientError("workspace_unavailable"))
    vi.mocked(client.getJobs).mockResolvedValue({ schema_version: 1, jobs: [job], next_cursor: "", has_more: false })
    vi.mocked(client.getJob).mockResolvedValue(job)
    render(<App client={client} />)
    await screen.findByRole("region", { name: "执行详情" })
    expect(screen.getByRole("alert")).toBeInTheDocument()
    await user.click(within(screen.getByRole("region", { name: "执行控制" })).getByRole("button", { name: "取消运行" }))
    expect(client.controlJob).toHaveBeenCalledWith({ job_id: JOB_ID, kind: "cancel", expected_revision: 1 })
    expect(client.launchJob).not.toHaveBeenCalled()
  })

  it("loads execution details and report links from the runs page", async () => {
    window.history.replaceState(null, "", "#catalog")
    const user = userEvent.setup()
    const client = desktopClient()
    const summary = FIXTURE_REPORTS.reports[0]
    client.workspace.runs = client.workspace.runs.map(run => run.id === summary.run_id ? { ...run, report_id: summary.id } : run)
    const job = jobFixture({ kind: "run", run_ids: [summary.run_id!], report_ids: [summary.id] })
    const detail = protocolReportFixture()
    detail.report.id = summary.id
    detail.report.run_id = summary.run_id!
    vi.mocked(client.getReportDetail).mockResolvedValue(detail)
    vi.mocked(client.getJobs).mockResolvedValue({ schema_version: 1, jobs: [job], next_cursor: "", has_more: false })
    vi.mocked(client.getJob).mockResolvedValue(job)

    render(<App client={client} />)
    await screen.findByRole("heading", { name: "模型与渠道" })
    expect(client.getReports).not.toHaveBeenCalled()
    await user.click(screen.getByRole("button", { name: "运行" }))
    await user.click(await screen.findByRole("tab", { name: "执行" }))
    expect(await screen.findByRole("region", { name: "执行详情" })).toHaveTextContent(JOB_ID)
    expect(client.getRunHistory).toHaveBeenCalled()
    expect(client.getWorkspace).not.toHaveBeenCalled()
    expect(client.getReports).not.toHaveBeenCalled()
    expect(client.getComparisons).not.toHaveBeenCalled()
    expect(client.getCatalog).toHaveBeenCalledExactlyOnceWith("connections")
    expect(screen.queryByRole("button", { name: "打开已同步报告" })).not.toBeInTheDocument()
    const reportAction = screen.getByRole("button", { name: "查看报告" })
    expect(reportAction).toHaveAttribute("data-size", "icon-sm")
    await user.click(reportAction)
    await screen.findByRole("table", { name: "执行项用例结果" })
    expect(window.location.hash).toBe("#reports")
    expect(client.getReportDetail).toHaveBeenCalledExactlyOnceWith(summary.id)
  })

  it("polls a shared comparison missing from the first reads and opens its synchronized reports", async () => {
    vi.useFakeTimers()
    window.history.replaceState(null, "", "#runs")
    const client = desktopClient()
    client.workspace = { ...client.workspace, active_run_id: undefined, runs: [] }
    const left = protocolReportFixture()
    left.report.channel.name = "共享渠道 A"
    const right = protocolReportFixture("failed")
    right.report.id = reportID(20)
    right.report.run_id = reportID(21)
    right.report.channel = { id: reportID(22), name: "共享渠道 B" }
    const reports = { schema_version: 1 as const, reports: [
      ...protocolReportSnapshot(left).reports, ...protocolReportSnapshot(right).reports,
    ] }
    const comparison: ComparisonSnapshot = { schema_version: 1, comparisons: [{
      id: COMMAND_ID, created_at: JOB_TIME, status: "completed", plan_id: reportID(31),
      plan_name: "共享节点渠道一致性", model_id: left.report.model.id, model_name: left.report.model.name,
      channels: [left, right].map(detail => ({ channel_id: detail.report.channel.id, channel_name: detail.report.channel.name,
        run_id: detail.report.run_id, run_status: detail.report.run_status, report_ready: true,
        passed: detail.report.conclusion.passed, verdict: detail.report.conclusion.verdict, metrics: {} })),
    }] }
    const shared = jobFixture({ kind: "comparison", submission: null,
      location: { kind: "remote", configuration_id: reportID(32) }, comparison_id: COMMAND_ID,
      run_ids: [left.report.run_id, right.report.run_id], report_ids: [left.report.id, right.report.id],
      execution: { ...jobFixture().execution!, status: "completed" } })
    vi.mocked(client.getJobs).mockResolvedValue({ schema_version: 1, jobs: [shared], next_cursor: "", has_more: false })
    vi.mocked(client.getJob).mockResolvedValue(shared)
    vi.mocked(client.getComparisons).mockResolvedValueOnce(EMPTY_COMPARISONS)
      .mockResolvedValueOnce(EMPTY_COMPARISONS).mockResolvedValue(comparison)
    vi.mocked(client.getReports).mockResolvedValue(reports)
    vi.mocked(client.getReportDetail).mockImplementation(async id => id === left.report.id ? left : right)
    vi.mocked(client.compareReports).mockResolvedValue(reportComparisonFixture(left, right))

    render(<App client={client} />)
    await act(async () => { await vi.dynamicImportSettled() })
    expect(client.getComparisons).not.toHaveBeenCalled()
    expect(screen.getByRole("region", { name: "执行详情" })).toHaveTextContent("共享节点任务")
    fireEvent.click(screen.getByRole("button", { name: "报告" }))
    await act(async () => window.dispatchEvent(new HashChangeEvent("hashchange")))
    await act(async () => { await vi.dynamicImportSettled() })
    await act(async () => {})
    expect(client.getComparisons).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole("button", { name: "查看渠道对比报告：test-model" })).not.toBeInTheDocument()
    await act(async () => { await vi.advanceTimersByTimeAsync(1_000) })
    expect(client.getComparisons).toHaveBeenCalledTimes(2)
    await act(async () => { await vi.advanceTimersByTimeAsync(1_000) })
    expect(client.getComparisons).toHaveBeenCalledTimes(3)
    const open = screen.getByRole("button", { name: "查看渠道对比报告：test-model" })
    expect(open).toBeEnabled()
    fireEvent.click(open)
    await act(async () => {})
    const table = screen.getByRole("table", { name: "报告对比结果" })
    expect(table).toHaveTextContent("Reject invalid parameter")
    expect(table).toHaveTextContent("共享渠道 A")
    expect(table).toHaveTextContent("共享渠道 B")
    expect(client.compareReports).toHaveBeenCalledWith([left.report.id, right.report.id], left.report.id)
    expect(client.launchJob).not.toHaveBeenCalled()
    expect(client.controlJob).not.toHaveBeenCalled()
    await act(async () => { await vi.advanceTimersByTimeAsync(3_000) })
    expect(client.getComparisons).toHaveBeenCalledTimes(3)
  })

  it("does not poll hidden comparison history after inspecting a completed shared Job", async () => {
    vi.useFakeTimers()
    const client = desktopClient()
    client.workspace = { ...client.workspace, active_run_id: undefined, runs: [] }
    const shared = jobFixture({ kind: "comparison", submission: null,
      location: { kind: "remote", configuration_id: reportID(32) },
      comparison_id: COMMAND_ID, run_ids: FIXTURE_WORKSPACE.runs.slice(0, 2).map(run => run.id), report_ids: [],
      execution: { ...jobFixture().execution!, status: "completed" } })
    vi.mocked(client.getJobs).mockResolvedValue({ schema_version: 1, jobs: [shared], next_cursor: "", has_more: false })
    vi.mocked(client.getJob).mockResolvedValue(shared)

    render(<App client={client} />)
    await act(async () => {})
    await act(async () => {})
    expect(screen.getByRole("region", { name: "执行详情" })).toHaveTextContent("已完成")
    fireEvent.click(screen.getByRole("button", { name: "模型与渠道" }))
    await act(async () => window.dispatchEvent(new HashChangeEvent("hashchange")))
    await act(async () => {})
    const readsAfterClose = vi.mocked(client.getWorkspace).mock.calls.length
    await act(async () => { await vi.advanceTimersByTimeAsync(5_000) })
    expect(client.getWorkspace).toHaveBeenCalledTimes(readsAfterClose)
    expect(client.getComparisons).not.toHaveBeenCalled()
  })

  it("opens on the compact run workspace instead of a dashboard", async () => {
    render(<App client={desktopClient()} />)

    expect(
      await screen.findByRole("heading", { name: "运行工作区" }),
    ).toBeInTheDocument()
    expect(screen.getByRole("navigation", { name: "主导航" })).toHaveTextContent(
      "运行",
    )
    expect(
      screen.getByRole("combobox", { name: "套件或计划" }),
    ).toBeInTheDocument()
    await screen.findByRole("button", { name: "查看 营销文案基准" })
    expect(screen.getByRole("table", { name: "运行记录" })).toBeInTheDocument()
    expect(
      screen.getByRole("complementary", { name: "运行详情" }),
    ).toHaveTextContent("营销文案基准")
    expect(screen.queryByRole("button", { name: /更多操作/ })).not.toBeInTheDocument()

    const table = screen.getByRole("table", { name: "运行记录" })
    expect(table.closest('[data-slot="scroll-area-viewport"]')).not.toBeNull()
    expect(table.closest('[data-slot="table-container"]')).toBeNull()
    expect(
      document.querySelectorAll('[data-slot="scroll-area-scrollbar"]'),
    ).toHaveLength(4)
    const verticalRail = document.querySelector(
      '[data-slot="scroll-area-scrollbar"][data-orientation="vertical"]',
    )
    const horizontalRail = document.querySelector(
      '[data-slot="scroll-area-scrollbar"][data-orientation="horizontal"]',
    )
    expect(verticalRail).toHaveClass("w-[5px]")
    expect(horizontalRail).toHaveClass("h-[5px]")
    expect(verticalRail).toHaveStyle({ top: "4px", right: "4px", bottom: "4px" })
    expect(horizontalRail).toHaveStyle({ left: "4px", right: "4px", bottom: "4px" })

    const definitionRows = document.querySelectorAll(
      '[data-slot="inspector-definition-row"]',
    )
    expect(definitionRows).toHaveLength(6)
    definitionRows.forEach((row) => {
      expect(row.children).toHaveLength(2)
      expect(row.querySelector("dd")?.children).toHaveLength(0)
    })
  })

	it("starts a same-model comparison across selected channels", async () => {
		const user = userEvent.setup()
		const client = desktopClient()
		const catalog = structuredClone(FIXTURE_CATALOG)
		const plan = catalog.plans[0]
		const model = catalog.models[0]
		const secondChannel = catalog.channels[1]

		secondChannel.model_count += 1
		catalog.channel_models.push({
			id: "77777777-7777-4777-8777-777777777799", revision: 1,
			channel_id: secondChannel.id, model_id: model.id, upstream_model_name: model.name, protocols: ["openai-chat"],
		})
		vi.mocked(client.getCatalog).mockResolvedValue(catalog)

		render(<App client={client} />)
		await user.click(await screen.findByRole("button", { name: "渠道批量测试" }))
		await user.click(screen.getByRole("checkbox", { name: /OpenAI 主渠道/ }))
		await user.click(screen.getByRole("checkbox", { name: /阿里云备用渠道/ }))
		await user.click(screen.getByRole("button", { name: "测试 2 个渠道" }))

		await waitFor(() => expect(client.launchJob).toHaveBeenCalledWith(launchEnvelope("comparison", {
			plan_id: plan.id, model_id: model.id, channel_ids: [catalog.channels[0].id, secondChannel.id],
		})))
	})

	it("identifies the comparison selection when starting it fails", async () => {
		const user = userEvent.setup()
		const client = desktopClient()
		const catalog = structuredClone(FIXTURE_CATALOG)
		const model = catalog.models[0]
		const secondChannel = catalog.channels[1]

		secondChannel.model_count += 1
		catalog.channel_models.push({
			id: "77777777-7777-4777-8777-777777777798", revision: 1,
			channel_id: secondChannel.id, model_id: model.id, upstream_model_name: model.name, protocols: ["openai-chat"],
		})
		vi.mocked(client.getCatalog).mockResolvedValue(catalog)
		vi.mocked(client.launchJob).mockRejectedValueOnce(
			new DesktopClientError("comparison_not_ready"),
		)

		render(<App client={client} />)
		await user.click(await screen.findByRole("button", { name: "渠道批量测试" }))
		const dialog = screen.getByRole("dialog", { name: "同模型渠道批量测试" })
		await user.click(within(dialog).getByRole("checkbox", { name: /OpenAI 主渠道/ }))
		await user.click(within(dialog).getByRole("checkbox", { name: /阿里云备用渠道/ }))
		await user.click(within(dialog).getByRole("button", { name: "测试 2 个渠道" }))

		expect(await within(dialog).findByRole("alert")).toHaveTextContent(
			"启动渠道对比（计划：营销文案基准，模型：gpt-5.2，渠道：2 个）失败：所选渠道无法用同一个模型版本公平对比，请检查模型映射后重试",
		)
	})

  it("opens every primary workspace from the main navigation", async () => {
    const user = userEvent.setup()
    const client = desktopClient()
    // Navigation reads are independent of the active-run polling interval.
    client.workspace = { ...FIXTURE_WORKSPACE, active_run_id: undefined,
      runs: FIXTURE_WORKSPACE.runs.map(run => ({ ...run, status: "completed" })) }
    render(<App client={client} />)

    await screen.findByRole("heading", { name: "运行工作区" })
    for (const [label, heading, evidence] of [
      ["总览", "工作台总览", "6 个模型"],
      ["快速测试", "功能测试", "测试记录"],
      ["模型与渠道", "模型与渠道", "gpt-5.2"],
      ["用例", "测试用例", "基础对话"],
      ["计划", "测试计划", "营销文案基准"],
      ["报告", "测试报告", "兼容性门禁通过"],
      ["运行", "运行工作区", "JSON 模式回归"],
    ] as const) {
      await user.click(screen.getByRole("button", { name: label }))
      expect(
        await screen.findByRole("heading", { name: heading }),
      ).toBeInTheDocument()
      expect(screen.getAllByText(evidence).length).toBeGreaterThan(0)
    }
    expect(client.getWorkspace).not.toHaveBeenCalled()
    expect(client.getOverview).toHaveBeenCalledTimes(1)
    expect(vi.mocked(client.getCatalog).mock.calls.map(([scope]) => scope)).toEqual(["connections", "quick_options", "definitions", "all"])
    expect(client.getReports).toHaveBeenCalledTimes(1)
  })

  it("drills into the requested catalog tab and returns to the retained overview", async () => {
    const user = userEvent.setup()
    const client = desktopClient()
    window.history.replaceState(null, "", "#overview")
    render(<App client={client} />)
    const summary = await screen.findByRole("region", { name: "本地对象摘要" })
    const overviewViewport = summary.closest('[data-slot="scroll-area-viewport"]') as HTMLElement
    overviewViewport.scrollTop = 180
    await user.click(within(summary).getByRole("button", { name: /个套件/ }))
    expect(await screen.findByRole("tab", { name: /套件/ })).toHaveAttribute("aria-selected", "true")
    await user.click(screen.getByRole("button", { name: "返回总览" }))
    expect(await screen.findByRole("region", { name: "本地对象摘要" })).toBe(summary)
    expect(overviewViewport.scrollTop).toBe(180)
    await user.click(screen.getByRole("button", { name: /^模型映射/ }))
    expect(await screen.findByRole("tab", { name: /^映射/ })).toHaveAttribute("aria-selected", "true")
  })

  it("keeps fresh overview counts when an older run-summary poll finishes later", async () => {
    vi.useFakeTimers()
    const client = desktopClient()
    const summary = deferred<Awaited<ReturnType<DesktopClient["getRunSummaries"]>>>()
    const refreshed = deferred<Awaited<ReturnType<DesktopClient["getOverview"]>>>()
    vi.mocked(client.getRunSummaries).mockReturnValue(summary.promise)
    vi.mocked(client.getOverview).mockResolvedValueOnce(createOverviewSnapshot(client.workspace, FIXTURE_CATALOG, FIXTURE_REPORTS)).mockReturnValue(refreshed.promise)
    let receive!: (progress: ReportGenerationProgress) => void
    vi.mocked(client.subscribeReportGeneration).mockImplementation(callback => { receive = callback; return () => {} })
    window.history.replaceState(null, "", "#overview")
    render(<App client={client} />)
    await act(async () => {})
    await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
    expect(client.getRunSummaries).toHaveBeenCalledTimes(1)
    act(() => receive({ sequence: 1, run_id: client.workspace.active_run_id!, phase: "ready", processed: 0, total: 0, elapsed_ms: 10, report_id: FIXTURE_REPORTS.reports[0].id }))
    await act(async () => {})
    expect(client.getOverview).toHaveBeenCalledTimes(2)
    await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
    expect(client.getRunSummaries).toHaveBeenCalledTimes(1)
    await act(async () => refreshed.resolve(createOverviewSnapshot(client.workspace, FIXTURE_CATALOG, { schema_version: 1, reports: [] })))
    await act(async () => summary.resolve({ schema_version: 1, runs: client.workspace.runs, next_cursor: "" }))
    expect(screen.getByRole("button", { name: /0 份报告/ })).toBeInTheDocument()
  })

  it("removes a report group across retained pages and restores it from the recycle bin", async () => {
    const user = userEvent.setup()
    const client = desktopClient()
    const report = FIXTURE_REPORTS.reports[0]
    const entry = { kind: "run" as const, id: report.run_id!, title: report.plan_name, removed_at: JOB_TIME,
      job_ids: [], run_ids: [report.run_id!], report_ids: [report.id], comparison_ids: [], remote: false }
    let removed = false
    let receiveProgress!: (progress: ReportGenerationProgress) => void
    vi.mocked(client.subscribeReportGeneration).mockImplementation(receive => { receiveProgress = receive; return () => {} })
    const visibleReports = () => ({ schema_version: 1 as const, reports: removed ? [] : [report] })
    vi.mocked(client.getReports).mockImplementation(async () => visibleReports())
    vi.mocked(client.getOverview).mockImplementation(async () => createOverviewSnapshot(client.workspace, FIXTURE_CATALOG, visibleReports()))
    vi.mocked(client.previewHistoryRecycle).mockResolvedValue({ schema_version: 1, entry: { ...entry, removed_at: "" }, can_recycle: true, blocked_reason: "" })
    vi.mocked(client.recycleHistory).mockImplementation(async () => { removed = true; return entry })
    vi.mocked(client.getRecycledHistory).mockImplementation(async () => ({ schema_version: 1, entries: removed ? [entry] : [], next_cursor: "", has_more: false }))
    vi.mocked(client.restoreHistory).mockImplementation(async () => { removed = false; return { ...entry, removed_at: "" } })
    window.history.replaceState(null, "", "#overview")
    render(<App client={client} />)
    await screen.findByRole("heading", { name: "工作台总览" })
    await user.click(screen.getByRole("button", { name: "报告" }))
    await user.click(await screen.findByRole("button", { name: "移入回收站" }))
    const dialog = await screen.findByRole("alertdialog", { name: "移入结果回收站" })
    await user.click(await within(dialog).findByRole("button", { name: "移入回收站" }))
    await waitFor(() => expect(client.recycleHistory).toHaveBeenCalledWith({ kind: "run", id: report.run_id }))
    await waitFor(() => expect(screen.queryByRole("button", { name: "移入回收站" })).not.toBeInTheDocument())
    act(() => {
      receiveProgress({ sequence: 1, run_id: entry.id, phase: "building", processed: 1, total: 2, elapsed_ms: 10 })
      receiveProgress({ sequence: 2, run_id: entry.id, phase: "ready", processed: 0, total: 0, elapsed_ms: 20, report_id: report.id })
    })
    expect(screen.queryByText("正在汇总报告结果…")).not.toBeInTheDocument()
    expect(screen.queryByText("报告已生成，正在更新报告列表…")).not.toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: "总览" }))
    expect(await screen.findByRole("button", { name: /0 份报告/ })).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: "报告" }))
    await user.click(screen.getByRole("button", { name: "结果回收站" }))
    await user.click(await screen.findByRole("button", { name: `恢复 ${entry.title}` }))
    await screen.findByText(`已恢复：${entry.title}`)
    await user.click(screen.getByRole("button", { name: "返回" }))
    await screen.findByRole("button", { name: "移入回收站" })
    expect(client.getReports).toHaveBeenCalledTimes(3)
  })

  it("loads a newly generated report when navigating from runs to reports", async () => {
    const user = userEvent.setup()
    const client = desktopClient()
    let reportReady = false
    vi.mocked(client.getReports).mockImplementation(async () =>
      reportReady ? structuredClone(FIXTURE_REPORTS) : { schema_version: 1, reports: [] },
    )
    render(<App client={client} />)

    await screen.findByRole("heading", { name: "运行工作区" })
    reportReady = true
    await user.click(screen.getByRole("button", { name: "报告" }))

    expect((await screen.findAllByText("兼容性门禁通过")).length).toBeGreaterThan(0)
    expect(client.getReports).toHaveBeenCalledTimes(1)
  })

  it("refreshes a terminal quick task after remote report import without navigating away", async () => {
    window.history.replaceState(null, "", "#quick-test")
    const client = desktopClient()
    const run = { ...client.workspace.runs[0], source: "quick_task" as const,
      status: "completed" as const, report_id: undefined, plan_name: "Delayed remote report" }
    client.workspace = { ...client.workspace, runs: [run] }
    let notify = () => {}
    vi.mocked(client.subscribeRemoteResults).mockImplementation(listener => { notify = listener; return () => {} })
    render(<App client={client} />)
    const list = await screen.findByRole("list", { name: "测试记录" })
    await waitFor(() => expect(list).toHaveTextContent("等待报告同步"))
    expect(within(list).queryByRole("button", { name: "打开报告 Delayed remote report" })).not.toBeInTheDocument()
    client.workspace = { ...client.workspace, runs: [{ ...run, report_id: FIXTURE_REPORTS.reports[0].id }] }
    act(() => notify())
    expect(await within(list).findByRole("button", { name: "打开报告 Delayed remote report" })).toBeVisible()
    expect(list).not.toHaveTextContent("等待报告同步")
  })

  it("shows generation phases and refreshes reports on completion without polling the list", async () => {
    window.history.replaceState(null, "", "#reports")
    const client = desktopClient()
    const runID = "c69e26b6-bcd6-4a8b-9053-5132e39a87e7"
    const report = { ...FIXTURE_REPORTS.reports[0], run_id: runID }
    client.workspace = {
      ...client.workspace,
      active_run_id: undefined,
      runs: [{ ...client.workspace.runs[0], id: runID, status: "completed", updated_at: new Date().toISOString() }],
    }
    let reportReady = false
    let receive!: (progress: ReportGenerationProgress) => void
    vi.mocked(client.subscribeReportGeneration).mockImplementation((callback) => { receive = callback; return () => {} })
    vi.mocked(client.getReports).mockImplementation(async () => ({
      schema_version: 1,
      reports: reportReady ? [report] : [],
    }))
    render(<App client={client} />)

    await screen.findByRole("heading", { name: "测试报告" })
    expect(client.getReports).toHaveBeenCalledTimes(1)
    act(() => receive({ sequence: 1, run_id: runID, phase: "building", processed: 64, total: 169, elapsed_ms: 100 }))
    expect(screen.getByText("正在汇总报告结果…")).toBeInTheDocument()
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", String(64 / 169 * 100))
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 2_100)) })
    expect(client.getReports).toHaveBeenCalledTimes(1)
    reportReady = true
    act(() => receive({ sequence: 2, run_id: runID, phase: "ready", processed: 0, total: 0, elapsed_ms: 500, report_id: report.id }))
    expect((await screen.findAllByText("兼容性门禁通过", {}, { timeout: 8_000 })).length).toBeGreaterThan(0)
    expect(client.getReports).toHaveBeenCalledTimes(2)
    expect(screen.queryByText("报告已生成，正在更新报告列表…")).not.toBeInTheDocument()
  }, 10_000)

  it("opens diagnostics from compact header chrome without exposing a filesystem path", async () => {
		const user = userEvent.setup()
		const client = desktopClient()
		render(<App client={client} />)
		await screen.findByRole("heading", { name: "运行工作区" })

		await user.click(screen.getByRole("button", { name: "诊断信息" }))
		const dialog = await screen.findByRole("dialog", { name: "诊断信息" })
		expect(dialog).toHaveTextContent("结构化日志已启用")
		expect(dialog).toHaveTextContent("10 MB")
		expect(dialog).toHaveTextContent("5 个历史文件")
		expect(dialog).toHaveTextContent("Run 与 Request")
		expect(dialog).not.toHaveTextContent("secret-log-path")
		expect(dialog.querySelectorAll("dl")).toHaveLength(1)
		expect(dialog.querySelectorAll("dt")).toHaveLength(6)
		expect(dialog.querySelectorAll("dd")).toHaveLength(6)

		await user.click(within(dialog).getByRole("button", { name: "打开日志目录" }))
		expect(client.openDiagnosticsDirectory).toHaveBeenCalledOnce()
	})

	it("ignores a stale diagnostics load after the sheet is reopened", async () => {
		const user = userEvent.setup()
		const client = desktopClient()
		const first = deferred<DesktopDiagnosticsSnapshot>()
		const second = deferred<DesktopDiagnosticsSnapshot>()
		vi.mocked(client.getDiagnostics)
			.mockReturnValueOnce(first.promise)
			.mockReturnValueOnce(second.promise)

		render(<App client={client} />)
		await screen.findByRole("heading", { name: "运行工作区" })
		await user.click(screen.getByRole("button", { name: "诊断信息" }))
		expect(await screen.findByRole("dialog", { name: "诊断信息" })).toHaveTextContent("正在读取诊断状态")
		await user.keyboard("{Escape}")
		await waitFor(() => expect(screen.queryByRole("dialog", { name: "诊断信息" })).not.toBeInTheDocument())
		await user.click(screen.getByRole("button", { name: "诊断信息" }))

		second.resolve({
			schema_version: 1, available: false, format: "jsonl",
			max_file_bytes: 2 * 1024 * 1024, backup_files: 2,
			run_correlation: true, request_correlation: false,
		})
		const dialog = await screen.findByRole("dialog", { name: "诊断信息" })
		expect(dialog).toHaveTextContent("诊断日志暂不可用")

		first.resolve({
			schema_version: 1, available: true, format: "jsonl",
			max_file_bytes: 99 * 1024 * 1024, backup_files: 99,
			run_correlation: true, request_correlation: true,
		})
		await waitFor(() => {
			expect(dialog).toHaveTextContent("诊断日志暂不可用")
			expect(dialog).not.toHaveTextContent("99 MB")
		})
	})

  it("loads quick history on intersection and retains all loaded records and scrolling across navigation", async () => {
    window.history.replaceState(null, "", "#quick-test")
    let intersect: IntersectionObserverCallback | undefined
    const disconnect = vi.fn()
    vi.stubGlobal("IntersectionObserver", class {
      constructor(callback: IntersectionObserverCallback) { intersect = callback }
      observe() {}
      disconnect = disconnect
    })
    try {
      const client = desktopClient()
      const all = Array.from({ length: 62 }, (_, index) => ({ ...FIXTURE_WORKSPACE.runs[0],
        id: `70000000-0000-4000-8000-${String(index).padStart(12, "0")}`, plan_name: `History ${index}`,
        source: "quick_task" as const, status: "completed" as const }))
      vi.mocked(client.getQuickTestHistory).mockImplementation(async after => {
        const offset = Number(after || 0)
        return { schema_version: 1, runs: all.slice(offset, offset + 25), reports: [], next_cursor: offset + 25 < all.length ? String(offset + 25) : "" }
      })
      render(<App client={client} />)
      const list = await screen.findByRole("list", { name: "测试记录" })
      expect(within(list).getAllByRole("listitem")).toHaveLength(25)
      expect(client.getWorkspace).not.toHaveBeenCalled()
      expect(client.getReports).not.toHaveBeenCalled()
      const trigger = () => intersect?.([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver)
      act(trigger)
      await waitFor(() => expect(within(list).getAllByRole("listitem")).toHaveLength(50))
      act(trigger)
      await waitFor(() => expect(within(list).getAllByRole("listitem")).toHaveLength(62))
      expect(client.getQuickTestHistory).toHaveBeenNthCalledWith(2, "25")
      expect(client.getQuickTestHistory).toHaveBeenNthCalledWith(3, "50")
      const viewport = list.closest('[data-slot="scroll-area-viewport"]') as HTMLElement
      viewport.scrollTop = 1450
      await userEvent.click(screen.getByRole("button", { name: "模型与渠道" }))
      await waitFor(() => expect(window.location.hash).toBe("#catalog"))
      expect(disconnect).toHaveBeenCalled()
      vi.mocked(client.getQuickTestHistory).mockReturnValueOnce(new Promise(() => {}))
      await userEvent.click(screen.getByRole("button", { name: "快速测试" }))
      expect(screen.getByRole("list", { name: "测试记录" })).toBe(list)
      expect(within(list).getAllByRole("listitem")).toHaveLength(62)
      expect(viewport.scrollTop).toBe(1450)
    } finally { vi.unstubAllGlobals() }
  })

  it("offers only current OpenAI catalog models to quick test while keeping the field editable", async () => {
    window.history.replaceState(null, "", "#quick-test")
    const user = userEvent.setup()
    const client = desktopClient()
    const catalog = structuredClone(FIXTURE_CATALOG)
    catalog.models.push({
      id: "22222222-2222-4222-8222-222222222299",
      revision: 1,
      name: "seedance-video-model",
      protocols: ["seedance"], capabilities: ["video"],
    })
    vi.mocked(client.getCatalog).mockResolvedValue(catalog)

    render(<App client={client} />)

    const modelID = await screen.findByLabelText("模型 ID")
    expect(modelID).toHaveAttribute("aria-autocomplete", "list")
    await user.click(modelID)
    const options = await screen.findByRole("listbox")
    expect(within(options).getByRole("option", { name: "gpt-5.2" })).toBeInTheDocument()
    expect(within(options).queryByRole("option", { name: "seedance-video-model" })).not.toBeInTheDocument()
  })

  it("opens the matching report detail directly from recent quick tests", async () => {
    window.history.replaceState(null, "", "#quick-test")
    const user = userEvent.setup()
    const client = desktopClient()
    const summary = FIXTURE_REPORTS.reports[1]
    client.workspace.active_run_id = undefined
    client.workspace.runs = [{
      ...client.workspace.runs[0], id: summary.run_id!, source: "quick_task", status: "completed", report_id: summary.id, plan_name: "Past quick test",
    }]
    const detail = protocolReportFixture()
    detail.report.id = summary.id
    detail.report.run_id = summary.run_id!
    detail.report.conclusion.verdict = summary.verdict
    vi.mocked(client.getReportDetail).mockResolvedValue(detail)

    render(<App client={client} />)
    await user.click(await screen.findByRole("button", { name: "打开报告 Past quick test" }))

    await waitFor(() => expect(window.location.hash).toBe("#reports"))
    expect(await screen.findByRole("table", { name: "执行项用例结果" })).toHaveTextContent("Reject invalid parameter")
    expect(client.getReportDetail).toHaveBeenCalledExactlyOnceWith(summary.id)
    expect(client.getQuickTask).not.toHaveBeenCalled()
    expect(client.launchJob).not.toHaveBeenCalled()
  })

	it("shows request-level report detail and all Go export actions", async () => {
		window.history.replaceState(null, "", "#reports")
		const client = desktopClient()
		const summary = FIXTURE_REPORTS.reports[0]
    const detail = protocolReportFixture()
    detail.report.id = summary.id
    detail.report.run_id = summary.run_id!
    detail.report.conclusion.verdict = summary.verdict
    detail.report.metrics = { e2e_p95_ms: { value: 32, unit: "ms", samples: 1 } }
    vi.mocked(client.getReportDetail).mockResolvedValue(detail)

		render(<App client={client} />)
		await userEvent.click(await screen.findByRole("button", { name: `查看报告：${summary.verdict}` }))
		expect(await screen.findByRole("table", { name: "执行项用例结果" })).toHaveTextContent("Reject invalid parameter")
		for (const label of ["JSON", "HTML", "PNG", "PDF", "复制 PNG"]) {
			expect(screen.getByRole("button", { name: label })).toBeInTheDocument()
		}
		expect(screen.getByText(/e2e_p95_ms/)).toBeInTheDocument()
	})

	it("refreshes archived quick-performance reports and opens the selected report charts", async () => {
		window.history.replaceState(null, "", "#quick-test")
		const user = userEvent.setup()
		const client = desktopClient()
		client.workspace.active_run_id = undefined
		client.workspace.runs = client.workspace.runs.map((run) => ["queued", "starting", "running", "draining"].includes(run.status) ? { ...run, status: "completed" as const } : run)
		const reportID = "77777777-7777-4777-8777-777777777771"
		const performance = archivedPerformanceReport(reportID)
		const updatedReports = structuredClone(FIXTURE_REPORTS)
		updatedReports.reports.push({
			id: reportID,
			source: "quick_performance",
			generated_at: performance.generated_at!,
			run_status: "completed",
			plan_name: "性能测试",
			model_name: "gpt-new",
			channel_name: "api.example.test",
			passed: true,
			verdict: "性能测试通过",
			issue_count: 0,
			case_count: 1, failed_case_count: 0, passed_case_count: 1, verified_case_count: 1, observed_case_count: 0, indeterminate_case_count: 0,
			attachment_count: 0,
		})
		vi.mocked(client.getReports).mockResolvedValue(structuredClone(updatedReports))
		vi.mocked(client.getAvailableReports).mockImplementation(async ids => ids.filter(id => updatedReports.reports.some(report => report.id === id)))
		vi.mocked(client.launchJob).mockResolvedValue(jobFixture({ execution: null, report_ids: [reportID] }))
    vi.mocked(client.getJob).mockResolvedValue({ ...completedJob(), report_ids: [reportID] })
    vi.mocked(client.getJobPerformanceResult).mockResolvedValue(performanceResultFixture(performance))
		vi.mocked(client.getReportDetail).mockResolvedValue({ schema_version: 1, source: "quick_performance", performance })

		render(<App client={client} />)
		await user.type(await screen.findByLabelText("接口地址"), "https://api.example.test/v1")
		await user.type(screen.getByLabelText("API Key"), "sk-private-value")
		await user.type(screen.getByLabelText("模型 ID"), "gpt-new")
		await user.keyboard("{Escape}")
		await toggleQuickTestMode(user)
		const panel = await screen.findByRole("region", { name: "性能测试" })
		await user.click(within(panel).getByRole("button", { name: "开始性能测试" }))

		await waitFor(() => expect(vi.mocked(client.getQuickTestHistory).mock.calls.length).toBeGreaterThanOrEqual(2))
    expect(client.getReports).not.toHaveBeenCalled()
		const history = screen.getByRole("list", { name: "测试记录" })
		await user.click(await within(history).findByRole("button", { name: "打开报告 性能测试" }))
		expect(window.location.hash).toBe("#reports")
		expect(await screen.findByRole("region", { name: "归档性能报告" })).toHaveTextContent("1 / 1")
		expect(client.getReportDetail).toHaveBeenCalledWith(reportID)
	})

  it("creates, updates, and confirms deletion for catalog models", async () => {
    window.history.replaceState(null, "", "#catalog")
    const user = userEvent.setup()
    const client = desktopClient()
    render(<App client={client} />)

    await screen.findByRole("heading", { name: "模型与渠道" })
    await user.click(screen.getByRole("button", { name: "新增模型" }))
    expect(screen.getByRole("heading", { name: "新增模型" })).toBeInTheDocument()
    await user.type(screen.getByLabelText("模型名称"), "gpt-next")
    await user.type(screen.getByRole("combobox", { name: "模型能力（选填）" }), "chat")
    await user.click(screen.getByRole("option", { name: "对话 (chat)" }))
    await user.type(screen.getByRole("combobox", { name: "模型能力（选填）" }), "tools")
    await user.click(screen.getByRole("option", { name: "工具调用 (tools)" }))
    await user.click(screen.getByRole("button", { name: "保存模型" }))

    expect(client.createModel).toHaveBeenCalledWith({
      name: "gpt-next",
      protocols: ["openai-chat"], capabilities: ["chat", "tools"],
    })

    await user.click(screen.getByRole("button", { name: "编辑模型" }))
    const nameInput = screen.getByLabelText("模型名称")
    await user.clear(nameInput)
    await user.type(nameInput, "gpt-5.2 edited")
    await user.click(screen.getByRole("button", { name: "保存模型" }))
    expect(client.updateModel).toHaveBeenCalledWith(
      expect.objectContaining({
        id: FIXTURE_CATALOG.models[0].id,
        expected_revision: FIXTURE_CATALOG.models[0].revision,
        name: "gpt-5.2 edited",
      }),
    )

    await user.click(screen.getByRole("button", { name: "删除模型" }))
    expect(screen.getByRole("alertdialog")).toHaveTextContent("历史版本与已停用的 ID 会保留")
    await user.click(screen.getByRole("button", { name: "确认删除模型" }))
    expect(client.deleteModel).toHaveBeenCalledWith({
      id: FIXTURE_CATALOG.models[0].id,
      expected_revision: FIXTURE_CATALOG.models[0].revision,
    })
    expect(client.getWorkspace).not.toHaveBeenCalled()
  })

  it("identifies the catalog form and field when local validation blocks saving", async () => {
    window.history.replaceState(null, "", "#catalog")
    const user = userEvent.setup()
    render(<App client={desktopClient()} />)

    await screen.findByRole("heading", { name: "模型与渠道" })
    await user.click(screen.getByRole("button", { name: "新增模型" }))
    await user.click(screen.getByRole("button", { name: "保存模型" }))

    const dialog = screen.getByRole("dialog", { name: "新增模型" })
    const name = within(dialog).getByLabelText("模型名称")
    expect(await within(dialog).findByText("请输入模型名称。")).toHaveAttribute("data-slot", "field-error")
    expect(name).toHaveAttribute("aria-invalid", "true")
    expect(name.closest('[data-slot="field"]')).toHaveAttribute("data-invalid", "true")
    expect(within(dialog).getByText("模型名称", { selector: "label" })).toHaveAttribute("for", name.id)
    expect(name).toHaveFocus()

    await user.type(name, "gpt-friendly-errors")
    expect(name).not.toHaveAttribute("aria-invalid")
    expect(within(dialog).queryByText("请输入模型名称。")).not.toBeInTheDocument()
  })

  it("identifies the catalog form when its backend save is rejected", async () => {
    window.history.replaceState(null, "", "#catalog")
    const user = userEvent.setup()
    const client = desktopClient()
    vi.mocked(client.createModel).mockRejectedValueOnce(
      new DesktopClientError("catalog_revision_conflict"),
    )
    render(<App client={client} />)

    await screen.findByRole("heading", { name: "模型与渠道" })
    await user.click(screen.getByRole("button", { name: "新增模型" }))
    await user.type(screen.getByLabelText("模型名称"), "gpt-conflict")
    await user.click(screen.getByRole("button", { name: "保存模型" }))

    const dialog = screen.getByRole("dialog", { name: "新增模型" })
    expect(within(dialog).getByRole("alert")).toHaveTextContent(
      "新增模型保存失败：对象版本已变化或仍被引用，请刷新并解除引用后重试",
    )
    expect(dialog.querySelector('[data-slot="field-group"]')).not.toHaveAttribute("aria-invalid")
  })

  it("identifies an invalid channel service address before saving", async () => {
    window.history.replaceState(null, "", "#catalog")
    const user = userEvent.setup()
    const client = desktopClient()
    render(<App client={client} />)

    await screen.findByRole("heading", { name: "模型与渠道" })
    await user.click(screen.getByRole("tab", { name: /渠道/ }))
    await user.click(screen.getByRole("button", { name: "新增渠道" }))
    const dialog = screen.getByRole("dialog", { name: "新增渠道" })
    await user.type(within(dialog).getByLabelText("渠道名称"), "缺少主机名的渠道")
    await user.type(within(dialog).getByLabelText("API Key"), "sk-private")
    await user.click(within(dialog).getByRole("button", { name: "保存渠道" }))

    const address = within(dialog).getByLabelText("服务地址")
    expect(await within(dialog).findByText("请输入包含主机名的 http:// 或 https:// 服务地址。")).toHaveAttribute("data-slot", "field-error")
    expect(address).toHaveAttribute("aria-invalid", "true")
    expect(address).toHaveFocus()
    expect(client.createChannel).not.toHaveBeenCalled()
  })

  it("shows migration progress while workspace reads wait and keeps the failed stage", async () => {
    window.history.replaceState(null, "", "#runs")
    const client = desktopClient()
    let rejectWorkspace!: (reason: unknown) => void
    client.getRunHistory = vi.fn(() => new Promise<Awaited<ReturnType<DesktopClient["getRunHistory"]>>>((_, reject) => { rejectWorkspace = reject }))
    let failed = false
    client.getStartupProgress = vi.fn(async () => ({ schema_version: 1 as const, status: failed ? "failed" as const : "running" as const, stage: "database_migrating" as const, from_version: 1, to_version: 2, elapsed_ms: 2300, ...(failed ? { failure_code: "migration_failed" as const } : {}) }))
    render(<App client={client} />)
    expect(await screen.findByText("正在迁移历史数据")).toBeVisible()
    expect(screen.getByText(/已用时 2 秒/)).toBeVisible()
    expect(screen.queryByText("还没有运行记录")).not.toBeInTheDocument()
    failed = true
    await act(async () => { rejectWorkspace?.(new DesktopClientError("desktop_startup_failed")) })
    expect(await screen.findByText(/停止于：正在迁移历史数据/)).toBeVisible()
    expect(screen.getAllByText("历史数据升级未完成")).toHaveLength(1)
    expect(screen.queryByRole("button", { name: "重试打开" })).not.toBeInTheDocument()
  })

  it("shows actionable startup guidance and keeps the log action usable", async () => {
    const user = userEvent.setup()
    const client = desktopClient()
    client.getStartupProgress = vi.fn<DesktopClient["getStartupProgress"]>(async () => ({ schema_version: 1, status: "failed", stage: "opening", from_version: 0, to_version: 0, elapsed_ms: 10, failure_code: "workspace_busy" }))
    vi.mocked(client.openDiagnosticsDirectory).mockRejectedValueOnce(new Error("private path sk-secret"))
    render(<App client={client} />)
    const alert = await screen.findByRole("alert")
    expect(alert).toHaveTextContent("本地工作区正在被占用")
    expect(alert).toHaveTextContent("退出当前窗口并重新启动应用")
    expect(screen.queryByRole("button", { name: "重试打开" })).not.toBeInTheDocument()
    await user.click(within(alert).getByRole("button", { name: "打开日志文件夹" }))
    expect(await within(alert).findByRole("status")).toBeVisible()
    expect(alert).not.toHaveTextContent("private path")
    expect(alert).not.toHaveTextContent("sk-secret")
    await user.click(within(alert).getByRole("button", { name: "打开日志文件夹" }))
    expect(client.openDiagnosticsDirectory).toHaveBeenCalledTimes(2)
    expect(within(alert).queryByRole("status")).not.toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: "模型与渠道" }))
    expect(screen.getAllByRole("alert")).toHaveLength(1)
  })

  it.each(["#runs", "#recycle-bin"])("recreates workspace reads only after a confirmed database recovery from %s", async (hash) => {
    window.history.replaceState(null, "", hash)
    const user = userEvent.setup()
    const client = desktopClient()
    let recovered = false
    client.getStartupProgress = vi.fn<DesktopClient["getStartupProgress"]>(async () => recovered
      ? { schema_version: 1, status: "completed", stage: "ready", from_version: 0, to_version: 0, elapsed_ms: 0 }
      : { schema_version: 1, status: "failed", stage: "database_checking", failure_code: "database_unsupported", recovery_available: true, from_version: 0, to_version: 0, elapsed_ms: 0 })
    client.backupAndCreateDatabase = vi.fn(async () => {
      recovered = true
      return { schema_version: 1 as const, status: "completed" as const, workspace_ready: true }
    })
    render(<App client={client} />)
    await user.click(await screen.findByRole("button", { name: "备份并创建新数据库" }))
    expect(client.backupAndCreateDatabase).not.toHaveBeenCalled()
    await user.click(screen.getByRole("button", { name: "确认备份并创建" }))
    await screen.findByRole("button", { name: "进入新工作区" })
    await user.click(screen.getByRole("button", { name: "模型与渠道" }))
    await user.click(screen.getByRole("button", { name: "进入新工作区" }))
    await waitFor(() => expect(screen.queryByRole("heading", { name: "本地数据版本或结构无法通过校验" })).not.toBeInTheDocument())
    expect(client.getStartupProgress).toHaveBeenCalledTimes(2)
  })

  it("authors a protocol plan and leaves runtime bindings out of the command", async () => {
    window.history.replaceState(null, "", "#plans")
    const user = userEvent.setup(); const client = desktopClient(); render(<App client={client} />)
    await screen.findByRole("heading", { name: "测试计划" })
    await user.click(screen.getByRole("button", { name: "新增计划" }))
    const dialog = screen.getByRole("dialog", { name: "新增计划" })
    await user.type(within(dialog).getByLabelText("计划"), "Protocol plan")
    await user.click(within(dialog).getByRole("button", { name: "添加计划项" }))
    await user.click(within(dialog).getByRole("combobox", { name: "用例或套件" }))
    await user.click(screen.getByRole("option", { name: "用例 · 基础对话" }))
    await user.click(within(dialog).getByRole("button", { name: "保存计划" }))
    await waitFor(() => expect(client.createPlan).toHaveBeenCalled())
    const command = vi.mocked(client.createPlan).mock.calls[0][0]
    expect(command).toMatchObject({ name: "Protocol plan", protocol: "openai-chat", seed: 1 })
    expect(command.entries[0]).toMatchObject({ target_kind: "case", target_id: FIXTURE_CATALOG.test_cases[0].id })
    expect(command).not.toHaveProperty("channel_ids")
  })

  it("treats a committed catalog refresh failure as saved and closes the editor", async () => {
    window.history.replaceState(null, "", "#catalog")
    const user = userEvent.setup()
    const client = desktopClient()
    render(<App client={client} />)

    await screen.findByRole("heading", { name: "模型与渠道" })
    await user.click(screen.getByRole("button", { name: "新增模型" }))
    await user.type(screen.getByLabelText("模型名称"), "gpt-committed")
    vi.mocked(client.createModel).mockRejectedValueOnce(
      new DesktopClientError("catalog_saved_refresh_failed"),
    )
    vi.mocked(client.getCatalog).mockRejectedValueOnce(new Error("refresh still unavailable"))

    await user.click(screen.getByRole("button", { name: "保存模型" }))

    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "新增模型" })).not.toBeInTheDocument()
    })
    expect(client.createModel).toHaveBeenCalledTimes(1)
    expect(client.getCatalog).toHaveBeenCalledTimes(2)
    expect(screen.getByRole("alert")).toHaveTextContent(
      "已保存，但目录刷新失败，请刷新或重新打开应用",
    )
    expect(screen.getAllByText(FIXTURE_CATALOG.models[0].name).length).toBeGreaterThan(0)
    expect(screen.queryByText(/保存未完成/)).not.toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: "用例" }))
    await screen.findByRole("heading", { name: "测试用例" })
    await user.click(screen.getByRole("button", { name: "模型与渠道" }))
    await screen.findByRole("heading", { name: "模型与渠道" })
    expect(client.getCatalog).toHaveBeenLastCalledWith("connections")
    expect(client.getCatalog).toHaveBeenCalledTimes(4)
  })

  it("does not read an unvisited run workspace after saving a catalog", async () => {
    window.history.replaceState(null, "", "#catalog")
    const user = userEvent.setup()
    const client = desktopClient()
    const backgroundRefresh = deferred<WorkspaceSnapshot>()
    vi.mocked(client.getWorkspace).mockResolvedValueOnce(client.workspace).mockReturnValueOnce(backgroundRefresh.promise)
    render(<App client={client} />)
    await screen.findByRole("heading", { name: "模型与渠道" })
    await user.click(screen.getByRole("button", { name: "新增模型" }))
    await user.type(screen.getByLabelText("模型名称"), "gpt-saved")
    await user.click(screen.getByRole("button", { name: "保存模型" }))
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "新增模型" })).not.toBeInTheDocument())
    expect(client.createModel).toHaveBeenCalledTimes(1)
    expect(client.getWorkspace).not.toHaveBeenCalled()
    expect(screen.getByRole("button", { name: "新增模型" })).toBeEnabled()
    await act(async () => { backgroundRefresh.resolve(client.workspace) })
  })

  it("exposes CRUD entry points for mappings, cases, suites, and plans", async () => {
    const user = userEvent.setup()
    const client = desktopClient()
    render(<App client={client} />)

    await screen.findByRole("heading", { name: "运行工作区" })
    await user.click(screen.getByRole("button", { name: "模型与渠道" }))
    await user.click(screen.getByRole("tab", { name: /映射/ }))
    expect(screen.getByRole("button", { name: "新增映射" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "编辑映射" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "删除映射" })).toBeInTheDocument()

    await user.click(screen.getByRole("button", { name: "用例" }))
    expect(screen.getByRole("button", { name: "新增用例" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "编辑用例" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "删除用例" })).toBeInTheDocument()
    await user.click(screen.getByRole("tab", { name: /套件/ }))
    expect(screen.getByRole("button", { name: "新增套件" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "编辑套件" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "删除套件" })).toBeInTheDocument()

    await user.click(screen.getByRole("button", { name: "计划" }))
    expect(screen.getByRole("button", { name: "新增计划" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "编辑计划" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "删除计划" })).toBeInTheDocument()
  })

  it("keeps a rejected catalog deletion visible as a workspace error", async () => {
    window.history.replaceState(null, "", "#catalog")
    const user = userEvent.setup()
    const client = desktopClient()
    vi.mocked(client.deleteModel).mockRejectedValueOnce(new Error("foreign key constraint"))
    render(<App client={client} />)

    await screen.findByRole("heading", { name: "模型与渠道" })
    await user.click(screen.getByRole("button", { name: "删除模型" }))
    await user.click(screen.getByRole("button", { name: "确认删除模型" }))
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "删除模型失败：目录操作失败，请检查对象是否仍被引用",
    )
  })

  it("keeps only member references during a suite name edit", async () => {
    window.history.replaceState(null, "", "#cases")
    const user = userEvent.setup()
    const client = desktopClient()
    const catalog = structuredClone(FIXTURE_CATALOG)
    catalog.test_cases[0].revision = 10
    vi.mocked(client.getCatalog).mockResolvedValue(catalog)
    render(<App client={client} />)

    await screen.findByRole("heading", { name: "测试用例" })
    await user.click(screen.getByRole("tab", { name: /套件/ }))
    await user.click(screen.getByRole("button", { name: "编辑套件" }))
    const name = screen.getByLabelText("套件名称")
    await user.clear(name)
    await user.type(name, "仅重命名套件")
    await user.click(screen.getByRole("button", { name: "保存套件" }))
    expect(client.updateSuite).toHaveBeenCalledWith(expect.objectContaining({
      name: "仅重命名套件",
      cases: catalog.suites[0].cases,
    }))
  })

  it("renders a suite's fixed cases as a scannable list", async () => {
    window.history.replaceState(null, "", "#cases")
    const user = userEvent.setup()
    render(<App client={desktopClient()} />)

    await screen.findByRole("heading", { name: "测试用例" })
    await user.click(screen.getByRole("tab", { name: /套件/ }))

    const inspector = screen.getByRole("complementary", { name: "套件详情" })
    const fixedCases = within(inspector).getByRole("list", { name: "固定用例" })
    expect(within(fixedCases).getAllByRole("listitem")).toHaveLength(4)
    expect(fixedCases).toHaveTextContent("基础对话")
    expect(fixedCases).toHaveTextContent("JSON 模式")
    expect(fixedCases).toHaveTextContent("工具调用")
    expect(fixedCases).toHaveTextContent("流式结束")
  })

  it("keeps internal case revisions out of the suite's fixed-case list", async () => {
    window.history.replaceState(null, "", "#cases")
    const user = userEvent.setup()
    render(<App client={desktopClient()} />)

    await screen.findByRole("heading", { name: "测试用例" })
    await user.click(screen.getByRole("tab", { name: /套件/ }))

    const fixedCases = screen.getByRole("list", { name: "固定用例" })
    expect(fixedCases).not.toHaveTextContent(/r\d+/)
  })

  it("keeps the suite's fixed-case list inside a bounded scroll region", async () => {
    window.history.replaceState(null, "", "#cases")
    const user = userEvent.setup()
    render(<App client={desktopClient()} />)

    await screen.findByRole("heading", { name: "测试用例" })
    await user.click(screen.getByRole("tab", { name: /套件/ }))

    const fixedCases = screen.getByRole("list", { name: "固定用例" })
    expect(fixedCases.closest('[data-slot="scroll-area-viewport"]')).not.toBeNull()
  })

  it("shows a clear empty state when a suite has no fixed cases", async () => {
    window.history.replaceState(null, "", "#cases")
    const user = userEvent.setup()
    const client = desktopClient()
    const catalog = structuredClone(FIXTURE_CATALOG)
    catalog.suites[0].cases = []
    catalog.suites[0].case_count = 0
    vi.mocked(client.getCatalog).mockResolvedValue(catalog)
    render(<App client={client} />)

    await screen.findByRole("heading", { name: "测试用例" })
    await user.click(screen.getByRole("tab", { name: /套件/ }))

    const inspector = screen.getByRole("complementary", { name: "套件详情" })
    expect(within(inspector).getByText("暂无固定用例")).toBeInTheDocument()
    expect(within(inspector).queryByRole("list", { name: "固定用例" })).not.toBeInTheDocument()
  })

  it("distinguishes imported automatic, disabled, and manual cases", async () => {
    window.history.replaceState(null, "", "#cases")
    const client = desktopClient()
    const catalog = structuredClone(FIXTURE_CATALOG)
    Object.assign(catalog.test_cases[0], {
      key: "T001",
      dimension: "must",
      enabled: true,
      default: true,
      severity: "critical",
      execution_mode: "automatic",
    })
    Object.assign(catalog.test_cases[1], {
      key: "disabled.case",
      dimension: "compatibility",
      enabled: false,
      default: false,
      severity: "critical",
      execution_mode: "automatic",
    })
    Object.assign(catalog.test_cases[2], {
      key: "T010",
      dimension: "manual",
      enabled: true,
      default: false,
      severity: "normal",
      execution_mode: "manual",
    })
    vi.mocked(client.getCatalog).mockResolvedValue(catalog)

    render(<App client={client} />)

    const table = await screen.findByRole("table", { name: "测试用例目录" })
    expect(within(table).getByText("默认启用")).toBeInTheDocument()
    expect(within(table).getByText("已停用")).toBeInTheDocument()
    expect(within(table).getByText("人工判定")).toBeInTheDocument()
    expect(within(table).queryByRole("columnheader", { name: "适用模型" })).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole("button", { name: "查看用例 工具调用" }))
    const inspector = screen.getByRole("complementary", { name: "用例详情" })
    expect(inspector).toHaveTextContent("T010")
    expect(inspector).toHaveTextContent("人工判定")
  })

  it("keeps internal case revisions out of the test case workspace", async () => {
    window.history.replaceState(null, "", "#cases")
    const client = desktopClient()
    const catalog = structuredClone(FIXTURE_CATALOG)
    catalog.test_cases[0].revision = 137
    vi.mocked(client.getCatalog).mockResolvedValue(catalog)

    render(<App client={client} />)

    expect(await screen.findByText("维护请求、期望与断言")).toBeInTheDocument()
    const table = screen.getByRole("table", { name: "测试用例目录" })
    expect(within(table).queryByRole("columnheader", { name: "版本" })).not.toBeInTheDocument()
    expect(within(table).queryByText("r137")).not.toBeInTheDocument()

    const inspector = screen.getByRole("complementary", { name: "用例详情" })
    expect(within(inspector).getByText("支持的协议")).toBeInTheDocument()
    expect(inspector).not.toHaveTextContent("r137")
  })

  it.each(["/", "/#unknown"])("opens Quick Test by default at %s", async url => {
    window.history.replaceState(null, "", url)
    render(<App client={desktopClient()} />)

    expect(await screen.findByRole("heading", { name: "功能测试" })).toBeVisible()
    expect(screen.getByRole("button", { name: "快速测试" })).toHaveAttribute("aria-current", "page")
  })

  it("restores the selected workspace from hash navigation", async () => {
    window.history.replaceState(null, "", "#reports")
    render(<App client={desktopClient()} />)

    expect(
      await screen.findByRole("heading", { name: "测试报告" }),
    ).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "报告" })).toHaveAttribute(
      "aria-current",
      "page",
    )
  })

  it("keeps table selection and the inspector on the same run", async () => {
    const user = userEvent.setup()
    render(<App client={desktopClient()} />)

    await user.click(await screen.findByRole("button", { name: "查看 JSON 模式回归" }))

    const inspector = screen.getByRole("complementary", { name: "运行详情" })
    expect(inspector).toHaveTextContent("JSON 模式回归")
    expect(inspector).toHaveTextContent("55555555-5555-4555-8555-555555555552")
  })

  it("opens an explicitly titled new-run sheet", async () => {
    const user = userEvent.setup()
    const client = desktopClient()
    render(<App client={client} />)

    await user.click(await screen.findByRole("button", { name: "新建运行" }))

    const dialog = screen.getByRole("dialog", { name: "新建运行" })
    expect(dialog).toBeInTheDocument()
    expect(within(dialog).getByText("选择测试计划")).toBeInTheDocument()
    expect(
      within(dialog).getByRole("button", { name: "开始运行" }),
    ).toBeEnabled()

    const radios = within(dialog).getAllByRole("radio")
    await waitFor(() => expect(radios.filter((radio) => radio.tabIndex === 0)).toHaveLength(1))
    expect(radios[0]).toBeChecked()
    radios[0].focus()
    fireEvent.keyDown(radios[0], { key: "ArrowDown" })
    await waitFor(() => expect(radios[1]).toBeChecked())
    fireEvent.keyUp(radios[1], { key: "ArrowDown" })

    await user.click(within(dialog).getByRole("button", { name: "开始运行" }))
		expect(client.launchJob).toHaveBeenCalledWith(launchEnvelope("plan", {
			plan_id: FIXTURE_WORKSPACE.plans[1].id,
			model_id: FIXTURE_CATALOG.models[0].id,
			channel_id: FIXTURE_CATALOG.channels[0].id,
    case_concurrency: 4,
		}))
  })

  it("identifies the selected plan when creating a run fails", async () => {
    const user = userEvent.setup()
    const client = desktopClient()
		vi.mocked(client.launchJob).mockRejectedValueOnce(
      new DesktopClientError("run_commands_unavailable"),
    )
    render(<App client={client} />)

    await user.click(await screen.findByRole("button", { name: "新建运行" }))
    const dialog = screen.getByRole("dialog", { name: "新建运行" })
    await user.click(within(dialog).getByRole("button", { name: "开始运行" }))

    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "创建运行（计划：营销文案基准）失败：运行命令暂不可用",
    )
  })

  it("identifies the report and format when an export fails", async () => {
    window.history.replaceState(null, "", "#reports")
    const user = userEvent.setup()
    const client = desktopClient()
    vi.mocked(client.exportReport).mockRejectedValueOnce(
      new DesktopClientError("reports_unavailable"),
    )
    render(<App client={client} />)

    await screen.findByRole("heading", { name: "测试报告" })
    expect(within(screen.getByRole("table", { name: "测试报告目录" })).getAllByRole("row")).toHaveLength(FIXTURE_REPORTS.reports.length + 1)
    await user.click(within(screen.getByRole("table", { name: "测试报告目录" })).getByText("兼容性门禁通过"))
    await user.click(screen.getByRole("button", { name: "JSON" }))

    expect(await screen.findByText(
      "导出 JSON 报告（兼容性门禁通过）失败：无法读取测试报告，请重试；日志操作名：load_reports",
    )).toBeInTheDocument()
  })

  it.each(["stop_sending", "cancel"] as const)("persists a %s command without predicting execution confirmation", async (kind) => {
    const user = userEvent.setup()
    const client = desktopClient()
    const job = jobFixture({ kind: "run", run_ids: [FIXTURE_WORKSPACE.active_run_id!], report_ids: [] })
    vi.mocked(client.getJobs).mockResolvedValue({ schema_version: 1, jobs: [job], next_cursor: "", has_more: false })
    vi.mocked(client.getJob).mockResolvedValue(job)
    vi.mocked(client.controlJob).mockImplementation(async command => {
      const pending = controlFixture({ kind: command.kind })
      vi.mocked(client.getJobControls).mockResolvedValue({ schema_version: 1, job_id: JOB_ID, commands: [pending], next_cursor: "", has_more: false })
      return pending
    })
    render(<App client={client} />)
    await user.click(await screen.findByRole("tab", { name: "执行" }))
    await user.click(await screen.findByRole("button", { name: kind === "stop_sending" ? "停止发送" : "取消运行" }))
    await waitFor(() => expect(client.controlJob).toHaveBeenCalledExactlyOnceWith({ job_id: JOB_ID, kind, expected_revision: 1 }))
    expect(client.workspace.runs[0].status).toBe("running")
    expect(client.workspace.active_run_id).toBe(FIXTURE_WORKSPACE.active_run_id)
    expect(await screen.findByText(COMMAND_ID)).toBeInTheDocument()
    expect(client.launchJob).not.toHaveBeenCalled()
  })

  it("persists only the versioned theme preference", async () => {
    const user = userEvent.setup()
    render(<App client={desktopClient()} />)

    const systemTheme = await screen.findByRole("button", {
      name: "界面设置，主题：跟随系统",
    })
    await user.click(systemTheme)
    await user.click(screen.getByRole("menuitemradio", { name: "深色" }))

    expect(document.documentElement).toHaveClass("dark")
    expect(document.documentElement).toHaveAttribute("data-theme", "dark")
    expect(document.documentElement.style.colorScheme).toBe("dark")
    expect(
      JSON.parse(
        window.localStorage.getItem("llm-test-studio:ui-preferences:v1") ?? "null",
      ),
    ).toEqual({ version: 1, theme: "dark" })
    expect(window.localStorage).toHaveLength(1)
  })

  it("switches the complete shell language and persists the preference", async () => {
    const user = userEvent.setup()
    render(<App client={desktopClient()} />)

    const settings = await screen.findByRole("button", {
      name: "界面设置，主题：跟随系统",
    })
    await user.click(settings)
    await user.click(screen.getByRole("menuitemradio", { name: "English" }))

    expect(
      await screen.findByRole("navigation", { name: "Main navigation" }),
    ).toHaveTextContent("Overview")
    expect(screen.getByRole("heading", { name: "Run workspace" })).toBeInTheDocument()
    expect(screen.getByRole("table", { name: "Run records" })).toBeInTheDocument()
    expect(document.documentElement).toHaveAttribute("lang", "en-US")
    expect(
      JSON.parse(
        window.localStorage.getItem("llm-studio:language-preference:v1") ??
          "null",
      ),
    ).toEqual({ version: 1, language: "en-US" })
    expect(
      screen.getByRole("button", {
        name: "Interface settings, theme: System",
      }),
    ).toBeInTheDocument()
  })

  it("switches overview and diagnostics content with the selected language", async () => {
    const user = userEvent.setup()
    render(<App client={desktopClient()} />)

    await user.click(
      await screen.findByRole("button", {
        name: "界面设置，主题：跟随系统",
      }),
    )
    await user.click(screen.getByRole("menuitemradio", { name: "English" }))
    await user.click(screen.getByRole("button", { name: "Overview" }))

    expect(
      await screen.findByRole("heading", { name: "Workspace overview" }),
    ).toBeInTheDocument()
    expect(screen.getByRole("region", { name: "Local object summary" })).toHaveTextContent(
      "6 models",
    )

    await user.click(screen.getByRole("button", { name: "Diagnostics" }))
    const dialog = await screen.findByRole("dialog", { name: "Diagnostics" })
    expect(dialog).toHaveTextContent("Structured logging enabled")
    expect(dialog).toHaveTextContent("5 retained files")
    expect(within(dialog).getByRole("button", { name: "Open log folder" })).toBeInTheDocument()

    await user.keyboard("{Escape}")
    await user.click(screen.getByRole("button", { name: "Models & Channels" }))
    expect(await screen.findByRole("heading", { name: "Models & Channels" })).toBeInTheDocument()
    expect(screen.getByRole("table", { name: "Model catalog" })).toBeInTheDocument()

    for (const [navigation, heading, table] of [
      ["Quick Test", "Functional test", null],
      ["Cases", "Test Cases", "Test case catalog"],
      ["Plans", "Test Plans", "Test plan catalog"],
      ["Reports", "Test Reports", "Test report catalog"],
      ["Runs", "Run workspace", "Run records"],
    ] as const) {
      await user.click(screen.getByRole("button", { name: navigation }))
      expect(await screen.findByRole("heading", { name: heading }, { timeout: 5000 })).toBeInTheDocument()
      if (table) expect(screen.getByRole("table", { name: table })).toBeInTheDocument()
      if (navigation === "Reports") expect(screen.getByRole("main")).toHaveClass("min-w-0")
    }
  }, 20_000)

  it("keeps the native window chrome aligned with the theme preference", async () => {
    const user = userEvent.setup()
    const runtime = {
      WindowSetSystemDefaultTheme: vi.fn(),
      WindowSetLightTheme: vi.fn(),
      WindowSetDarkTheme: vi.fn(),
    }
    Object.defineProperty(window, "runtime", {
      configurable: true,
      value: runtime,
    })

    render(<App client={desktopClient()} />)

    const themeTrigger = await screen.findByRole("button", {
      name: "界面设置，主题：跟随系统",
    })
    expect(runtime.WindowSetSystemDefaultTheme).toHaveBeenCalledTimes(1)

    await user.click(themeTrigger)
    await user.click(screen.getByRole("menuitemradio", { name: "深色" }))
    expect(runtime.WindowSetDarkTheme).toHaveBeenCalledTimes(1)

    await user.click(
      screen.getByRole("button", { name: "界面设置，主题：深色" }),
    )
    await user.click(screen.getByRole("menuitemradio", { name: "浅色" }))
    expect(runtime.WindowSetSystemDefaultTheme).toHaveBeenCalledTimes(1)
    expect(runtime.WindowSetDarkTheme).toHaveBeenCalledTimes(1)
    expect(runtime.WindowSetLightTheme).toHaveBeenCalledTimes(1)
  })

  it("surfaces a missing production bridge instead of substituting fixtures", async () => {
    const client: DesktopClient = {
      ...UNAVAILABLE_UPDATE_CLIENT,
      ...benchmarkPreviewClient(),
      getAvailableReports: desktopClient().getAvailableReports,
      getOverview: desktopClient().getOverview,
      getRunHistory: vi.fn(async () => { throw new DesktopClientError("workspace_unavailable") }), getRunSummaries: desktopClient().getRunSummaries,
      getDiagnostics: vi.fn(),
      openDiagnosticsDirectory: vi.fn(),
      getQuickTestHistory: vi.fn(),
      getFingerprintRunHistory: desktopClient().getFingerprintRunHistory,
      getWorkspace: vi.fn(async () => {
        throw new Error("sk-secret from https://provider.example/v1")
      }),
      getCatalog: vi.fn(),
      getReports: vi.fn(),
      getStartupProgress: vi.fn(async () => ({ schema_version: 1 as const, status: "completed" as const, stage: "ready" as const, from_version: 0, to_version: 0, elapsed_ms: 0 })),
      backupAndCreateDatabase: vi.fn<DesktopClient["backupAndCreateDatabase"]>(),
      openDatabaseRecoveryDirectory: vi.fn(async () => undefined),
      getReportGeneration: vi.fn(async () => ({ schema_version: 1 as const, runs: [] })),
      subscribeReportGeneration: vi.fn(() => () => {}),
      subscribeRemoteResults: vi.fn(() => () => {}),
			getReportDetail: vi.fn(),
      compareReports: vi.fn(),
			exportReport: vi.fn(),
			saveReportExport: vi.fn(),
			copyReportPNG: vi.fn(),
			getComparisons: vi.fn(),
			getQuickTask: vi.fn(),
    rememberQuickTaskCredential: vi.fn(async () => undefined), forgetQuickTaskCredential: vi.fn(async () => undefined),
    createLocalFileSelection: vi.fn(), releaseLocalFileSelection: vi.fn(async () => undefined),

      ...executionClient(),
      ...catalogMutationMocks(),
      ...historyRecycleMocks(),
      ...remoteNodeMocks(),
    }

    render(<App client={client} />)

    const alert = await screen.findByRole("alert")
    expect(alert).toHaveTextContent("无法读取运行工作区")
    expect(alert).not.toHaveTextContent("sk-secret")
    expect(alert).not.toHaveTextContent("provider.example")
    expect(screen.queryByText("营销文案基准")).not.toBeInTheDocument()
  })

	it("identifies the failed workspace load and lets the user retry it", async () => {
		const user = userEvent.setup()
		const client = desktopClient()
		vi.mocked(client.getRunHistory)
			.mockRejectedValueOnce(new DesktopClientError("workspace_unavailable"))
			.mockResolvedValue({ schema_version: 1, runs: structuredClone(client.workspace.runs), next_cursor: "" })

		render(<App client={client} />)

		const alert = await screen.findByRole("alert")
		expect(alert).toHaveTextContent(
			"无法读取运行工作区",
		)
		await user.click(screen.getByRole("button", { name: "刷新" }))

		expect(
			await screen.findByRole("heading", { name: "运行工作区" }),
		).toBeInTheDocument()
		expect(client.getRunHistory).toHaveBeenCalledTimes(2)
	})

  it.each([
    ["zh-CN", "打开日志文件夹", "正在打开…"],
    ["en-US", "Open log folder", "Opening…"],
  ])("opens logs from the startup error in %s without retrying data loads", async (language, label, pendingLabel) => {
    window.localStorage.setItem("llm-studio:language-preference:v1", JSON.stringify({ version: 1, language }))
    const user = userEvent.setup()
    const client = desktopClient()
    const opened = deferred<void>()
    vi.mocked(client.getReports).mockRejectedValue(new DesktopClientError("reports_unavailable"))
    vi.mocked(client.openDiagnosticsDirectory).mockReturnValue(opened.promise)
    window.history.replaceState(null, "", "#reports")
    render(<App client={client} />)

    const alert = await screen.findByRole("alert")
    await user.click(within(alert).getByRole("button", { name: label }))
    expect(within(alert).getByRole("button", { name: pendingLabel })).toBeDisabled()
    expect(client.openDiagnosticsDirectory).toHaveBeenCalledTimes(1)
    expect(client.getReports).toHaveBeenCalledTimes(1)
    expect(client.getDiagnostics).not.toHaveBeenCalled()

    opened.resolve()
    await waitFor(() => expect(within(alert).getByRole("button", { name: label })).toBeEnabled())
    expect(alert).toHaveTextContent("load_reports")
  })

  it("preserves the startup error and safely reports a log-folder failure", async () => {
    const user = userEvent.setup()
    const client = desktopClient()
    vi.mocked(client.getReports).mockRejectedValueOnce(new DesktopClientError("reports_unavailable"))
    vi.mocked(client.openDiagnosticsDirectory).mockRejectedValueOnce(new Error("C:/private/path sk-private-key"))
    window.history.replaceState(null, "", "#reports")
    render(<App client={client} />)

    const alert = await screen.findByRole("alert")
    await user.click(within(alert).getByRole("button", { name: "打开日志文件夹" }))
    expect(await within(alert).findByRole("status")).toHaveTextContent("无法打开日志目录")
    expect(alert).toHaveTextContent("load_reports")
    expect(alert).not.toHaveTextContent("private")
    expect(within(alert).getByRole("button", { name: "打开日志文件夹" })).toBeEnabled()
    await user.click(within(alert).getByRole("button", { name: "重试打开" }))
    expect(await screen.findByRole("heading", { name: "测试报告" })).toBeInTheDocument()
  })

  it("retries a failed report query after the last running task reaches its terminal state", async () => {
    const client = desktopClient()
		let receive!: (progress: ReportGenerationProgress) => void
		vi.mocked(client.subscribeReportGeneration).mockImplementation((callback) => { receive = callback; return () => {} })
    const terminal = { ...client.workspace, active_run_id: undefined, runs: client.workspace.runs.map((run) => ({ ...run, status: "completed" as const })) }
    vi.mocked(client.getWorkspace).mockResolvedValueOnce(client.workspace).mockResolvedValue(terminal)
    vi.mocked(client.getReports).mockResolvedValueOnce(FIXTURE_REPORTS).mockRejectedValueOnce(new Error("temporary report error")).mockResolvedValue(FIXTURE_REPORTS)
    window.history.replaceState(null, "", "#reports")
    render(<App client={client} />)
    await waitFor(() => expect(client.getReports).toHaveBeenCalledTimes(1))
    act(() => receive({ sequence: 1, run_id: client.workspace.runs[0].id, phase: "ready", processed: 0, total: 0, elapsed_ms: 500, report_id: FIXTURE_REPORTS.reports[0].id }))
    await waitFor(() => expect(vi.mocked(client.getReports).mock.calls.length).toBeGreaterThanOrEqual(3), { timeout: 3500 })
  })

  it("polls only loaded active run IDs without rereading history", async () => {
    vi.useFakeTimers()
    const client = desktopClient()
    render(<App client={client} />)
    await act(async () => {})
    const first = vi.mocked(client.getRunSummaries).mock.calls.length
    await act(async () => { await vi.advanceTimersByTimeAsync(6000) })
    expect(client.getRunHistory).toHaveBeenCalledTimes(1)
    expect(client.getRunSummaries).toHaveBeenCalledTimes(first + 3)
    expect(client.getWorkspace).not.toHaveBeenCalled()
    expect(client.getCatalog).not.toHaveBeenCalled()
    expect(client.getReports).not.toHaveBeenCalled()
    expect(client.getComparisons).not.toHaveBeenCalled()
  })

  it("waits for a slow bounded progress read before scheduling another poll", async () => {
    vi.useFakeTimers()
    const client = desktopClient()
    const progress = deferred<Awaited<ReturnType<DesktopClient["getRunSummaries"]>>>()
    vi.mocked(client.getRunSummaries).mockReturnValueOnce(progress.promise)
    render(<App client={client} />)
    await act(async () => {})
    await act(async () => { await vi.advanceTimersByTimeAsync(5000) })
    expect(client.getRunSummaries).toHaveBeenCalledTimes(1)
    await act(async () => { progress.resolve({ schema_version: 1, runs: client.workspace.runs, next_cursor: "" }) })
    await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
    expect(client.getRunSummaries).toHaveBeenCalledTimes(2)
    expect(client.getRunHistory).toHaveBeenCalledTimes(1)
  })

  it("stops reading active-run progress when its page is no longer visible", async () => {
    vi.useFakeTimers()
    const client = desktopClient()
    render(<App client={client} />)
    await act(async () => {})
    await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
    const calls = vi.mocked(client.getRunSummaries).mock.calls.length
    await act(async () => {
      window.location.hash = "catalog"
      window.dispatchEvent(new HashChangeEvent("hashchange"))
    })
    await act(async () => { await vi.advanceTimersByTimeAsync(5000) })
    expect(client.getRunSummaries).toHaveBeenCalledTimes(calls)
    expect(client.getRunHistory).toHaveBeenCalledTimes(1)
    expect(client.getCatalog).toHaveBeenCalledExactlyOnceWith("connections")
  })

  it("refreshes a pending report-list read after a report-ready event", async () => {
    window.history.replaceState(null, "", "#reports")
    const client = desktopClient()
    const initial = deferred<ReportSnapshot>()
    vi.mocked(client.getReports).mockReturnValueOnce(initial.promise).mockResolvedValue(FIXTURE_REPORTS)
    let receive!: (progress: ReportGenerationProgress) => void
    vi.mocked(client.subscribeReportGeneration).mockImplementation(callback => { receive = callback; return () => {} })
    render(<App client={client} />)
    await waitFor(() => expect(client.getReports).toHaveBeenCalledTimes(1))
    act(() => receive({ sequence: 1, run_id: client.workspace.runs[0].id, phase: "ready", processed: 0, total: 0, elapsed_ms: 500, report_id: FIXTURE_REPORTS.reports[0].id }))
    expect(client.getReports).toHaveBeenCalledTimes(1)
    await act(async () => initial.resolve({ schema_version: 1, reports: [] }))
    await waitFor(() => expect(client.getReports).toHaveBeenCalledTimes(2))
    await screen.findByRole("heading", { name: "测试报告" })
    expect(client.getWorkspace).not.toHaveBeenCalled()
    expect(client.getComparisons).toHaveBeenCalledTimes(1)
  })

  it("defers report-ready refreshes until an unvisited report page is opened", async () => {
    vi.useFakeTimers()
    window.history.replaceState(null, "", "#catalog")
    const client = desktopClient()
    const runID = client.workspace.runs[0].id
    let receive!: (progress: ReportGenerationProgress) => void
    vi.mocked(client.subscribeReportGeneration).mockImplementation((callback) => { receive = callback; return () => {} })
    const terminal = { ...client.workspace, active_run_id: undefined, runs: client.workspace.runs.map((run) => ({ ...run, status: "completed" as const })) }
    const waitingReports = { ...FIXTURE_REPORTS, reports: FIXTURE_REPORTS.reports.filter((report) => report.run_id !== runID) }
    const readyReports = { ...waitingReports, reports: [...waitingReports.reports, ...client.workspace.runs.map((run, index) => ({ ...FIXTURE_REPORTS.reports[0], id: reportID(100 + index), run_id: run.id }))] }
    vi.mocked(client.getWorkspace).mockResolvedValueOnce(client.workspace).mockResolvedValue(terminal)
    vi.mocked(client.getReports).mockResolvedValue(readyReports)
    render(<App client={client} />)
    await act(async () => {})
    await act(async () => { await vi.advanceTimersByTimeAsync(1_000) })
    expect(client.getReports).toHaveBeenCalledTimes(0)
    await act(async () => receive({ sequence: 1, run_id: runID, phase: "ready", processed: 0, total: 0, elapsed_ms: 500, report_id: readyReports.reports[0].id }))
    expect(client.getReports).toHaveBeenCalledTimes(0)
    await act(async () => { await vi.advanceTimersByTimeAsync(2_000) })
    expect(client.getReports).toHaveBeenCalledTimes(0)
    await act(async () => { await vi.advanceTimersByTimeAsync(10_000) })
    expect(client.getReports).toHaveBeenCalledTimes(0)
    expect(client.getComparisons).toHaveBeenCalledTimes(0)
    await act(async () => { window.location.hash = "reports"; window.dispatchEvent(new HashChangeEvent("hashchange")) })
    expect(client.getReports).toHaveBeenCalledTimes(1)
  })

  it("keeps pending cancellation separate from a slow workspace observation", async () => {
    vi.useFakeTimers()
    const client = desktopClient()
    const oldWorkspace = structuredClone(client.workspace)
    const progress = deferred<Awaited<ReturnType<DesktopClient["getRunSummaries"]>>>()
    const job = jobFixture({ kind: "run", run_ids: [FIXTURE_WORKSPACE.active_run_id!], report_ids: [] })
    vi.mocked(client.getJobs).mockResolvedValue({ schema_version: 1, jobs: [job], next_cursor: "", has_more: false })
    vi.mocked(client.getJob).mockResolvedValue(job)
    vi.mocked(client.controlJob).mockResolvedValue(controlFixture({ kind: "cancel" }))
    vi.mocked(client.getRunSummaries).mockReturnValueOnce(progress.promise)
    render(<App client={client} />)
    await act(async () => {})
    await act(async () => { await vi.advanceTimersByTimeAsync(1_000) })
    fireEvent.mouseDown(screen.getByRole("tab", { name: "执行" }), { button: 0, ctrlKey: false })
    fireEvent.click(screen.getByRole("button", { name: "取消运行" }))
    await act(async () => {})
    expect(client.controlJob).toHaveBeenCalledExactlyOnceWith({ job_id: JOB_ID, kind: "cancel", expected_revision: 1 })
    expect(client.workspace.active_run_id).toBe(oldWorkspace.active_run_id)
    await act(async () => { progress.resolve({ schema_version: 1, runs: oldWorkspace.runs, next_cursor: "" }) })
    expect(client.workspace.active_run_id).toBe(oldWorkspace.active_run_id)
    expect(client.getWorkspace).not.toHaveBeenCalled()
    expect(client.getRunHistory).toHaveBeenCalledTimes(1)
  })

  it("keeps long generation visible and exposes failure without repeatedly reading reports", async () => {
    vi.useFakeTimers()
    const client = desktopClient()
    let receive!: (progress: ReportGenerationProgress) => void
    vi.mocked(client.subscribeReportGeneration).mockImplementation((callback) => { receive = callback; return () => {} })
    client.workspace = {
      ...client.workspace, active_run_id: undefined,
      runs: [{ ...client.workspace.runs[0], status: "completed", updated_at: new Date().toISOString() }],
    }
    vi.mocked(client.getReports).mockResolvedValue({ schema_version: 1, reports: [] })
    render(<App client={client} />)
    await act(async () => {})
    act(() => receive({ sequence: 1, run_id: client.workspace.runs[0].id, phase: "persisting", processed: 0, total: 0, elapsed_ms: 200 }))
    await act(async () => { await vi.advanceTimersByTimeAsync(62_000) })
    const reportReads = vi.mocked(client.getReports).mock.calls.length
    expect(reportReads).toBe(0)
    expect(screen.getByText("正在校验并保存报告…")).toBeInTheDocument()
    expect(within(screen.getByText("正在校验并保存报告…").closest('[role="status"]') as HTMLElement).queryByRole("progressbar")).not.toBeInTheDocument()
    act(() => receive({ sequence: 2, run_id: client.workspace.runs[0].id, phase: "failed", processed: 0, total: 0, elapsed_ms: 62_000 }))
    expect(screen.getByRole("alert")).toHaveTextContent("报告生成失败")
    fireEvent.click(screen.getByRole("button", { name: "打开日志目录" }))
    await act(async () => {})
    expect(client.openDiagnosticsDirectory).toHaveBeenCalledOnce()
    await act(async () => { await vi.advanceTimersByTimeAsync(10_000) })
    expect(client.getReports).toHaveBeenCalledTimes(reportReads)
    expect(client.getRunHistory).toHaveBeenCalledTimes(1)
    expect(client.getWorkspace).not.toHaveBeenCalled()
    expect(client.getComparisons).toHaveBeenCalledTimes(0)
  })

  it("debounces draft writes and flushes the current safe draft on pagehide and unmount", async () => {
    vi.useFakeTimers()
    window.history.replaceState(null, "", "#quick-test")
    const draft = createTaskDraft(FIXTURE_CATALOG.suites[1])
    localStorage.setItem(TASK_DRAFT_KEY, encodeTaskDraft(draft))
    const write = vi.spyOn(Storage.prototype, "setItem")
    const rendered = render(<App client={desktopClient()} />)
    await act(async () => {})
    write.mockClear()
    fireEvent.change(screen.getByLabelText("模型 ID"), { target: { value: "first" } })
    await act(async () => { await vi.advanceTimersByTimeAsync(200) })
    fireEvent.change(screen.getByLabelText("模型 ID"), { target: { value: "latest" } })
    fireEvent.change(screen.getByLabelText("API Key"), { target: { value: "private-draft-key" } })
    await act(async () => { await vi.advanceTimersByTimeAsync(249) })
    expect(write.mock.calls.filter(([key]) => key === TASK_DRAFT_KEY)).toHaveLength(0)
    await act(async () => { await vi.advanceTimersByTimeAsync(1) })
    expect(write.mock.calls.filter(([key]) => key === TASK_DRAFT_KEY)).toHaveLength(1)
    expect(decodeTaskDraft(localStorage.getItem(TASK_DRAFT_KEY))?.model).toBe("latest")
    expect(localStorage.getItem(TASK_DRAFT_KEY)).not.toContain("private-draft-key")
    fireEvent.change(screen.getByLabelText("模型 ID"), { target: { value: "pagehide" } })
    fireEvent(window, new Event("pagehide"))
    expect(decodeTaskDraft(localStorage.getItem(TASK_DRAFT_KEY))?.model).toBe("pagehide")
    fireEvent.change(screen.getByLabelText("模型 ID"), { target: { value: "unmount" } })
    rendered.unmount()
    expect(decodeTaskDraft(localStorage.getItem(TASK_DRAFT_KEY))?.model).toBe("unmount")
  })

  it("renders quick test and its history before catalogs arrive and preserves early inputs", async () => {
    window.history.replaceState(null, "", "#quick-test")
    const client = desktopClient()
    const connections = deferred<typeof FIXTURE_CATALOG>()
    const definitions = deferred<typeof FIXTURE_CATALOG>()
    const history = deferred<Awaited<ReturnType<DesktopClient["getQuickTestHistory"]>>>()
    vi.mocked(client.getCatalog).mockImplementation(scope => scope === "connections" ? connections.promise : definitions.promise)
    vi.mocked(client.getQuickTestHistory).mockReturnValue(history.promise)
    render(<App client={client} />)

    const model = await screen.findByLabelText("模型 ID")
    expect(screen.getByRole("status", { name: "正在加载测试任务…" })).toBeVisible()
    expect(screen.getByRole("status", { name: "正在加载渠道和模型…" })).toBeVisible()
    expect(screen.queryByText("测试后会在这里保留成功与失败记录。")).not.toBeInTheDocument()
    expect(screen.getByRole("combobox", { name: "测试任务" })).toBeDisabled()
    expect(screen.getByRole("combobox", { name: "从渠道填充" })).toBeDisabled()
    const start = screen.getByRole("button", { name: "开启功能测试" })
    expect(start).toBeDisabled()
    fireEvent.change(screen.getByLabelText("接口地址"), { target: { value: "https://early.test/v1" } })
    fireEvent.change(model, { target: { value: "early-model" } })
    fireEvent.change(screen.getByLabelText("API Key"), { target: { value: "early-key" } })
    fireEvent.submit(start.closest("form")!)
    expect(client.launchJob).not.toHaveBeenCalled()
    expect(client.getCatalog).toHaveBeenCalledWith("connections")
    expect(client.getCatalog).toHaveBeenCalledWith("quick_options")
    expect(client.getCatalog).not.toHaveBeenCalledWith("quick_test")
    expect(screen.queryByLabelText("请求数", { exact: true })).not.toBeInTheDocument()

    const run = { ...client.workspace.runs[0], source: "quick_task" as const, plan_name: "Independent quick history" }
    await act(async () => history.resolve({ schema_version: 1, runs: [run], reports: [], next_cursor: "" }))
    expect(screen.getByRole("button", { name: "Independent quick history" })).toBeVisible()
    await act(async () => connections.resolve(selectCatalog(FIXTURE_CATALOG, "connections")))
    expect(screen.getByRole("combobox", { name: "从渠道填充" })).toBeEnabled()
    expect(start).toBeDisabled()
    await act(async () => definitions.resolve(selectCatalog(FIXTURE_CATALOG, "quick_options")))
    expect(screen.getByRole("combobox", { name: "测试任务" })).toBeEnabled()
    expect(screen.getByRole("button", { name: "开启功能测试" })).toBeEnabled()
    expect(screen.getByLabelText("接口地址")).toHaveValue("https://early.test/v1")
    expect(screen.getByLabelText("模型 ID")).toHaveValue("early-model")
    expect(screen.getByLabelText("API Key")).toHaveValue("early-key")
    expect(client.getWorkspace).not.toHaveBeenCalled()
    expect(client.getReports).not.toHaveBeenCalled()
  })

  it("retries only the failed quick task catalog while keeping inputs and history", async () => {
    window.history.replaceState(null, "", "#quick-test")
    const user = userEvent.setup()
    const client = desktopClient()
    const definitions = deferred<typeof FIXTURE_CATALOG>()
    vi.mocked(client.getCatalog).mockImplementation(scope => scope === "quick_options" ? definitions.promise : Promise.resolve(selectCatalog(FIXTURE_CATALOG, scope)))
    render(<App client={client} />)
    fireEvent.change(await screen.findByLabelText("模型 ID"), { target: { value: "keep-after-retry" } })
    await act(async () => definitions.reject(new Error("private directory error")))
    const retry = screen.getByRole("button", { name: "重试加载测试任务" })
    expect(retry).toBeEnabled()
    expect(retry.parentElement).toBe(screen.getByRole("combobox", { name: "测试任务" }).parentElement)
    await user.hover(retry)
    expect(await screen.findByRole("tooltip")).toHaveTextContent("测试任务加载失败，已填写内容已保留。")
    expect(screen.queryByText("private directory error")).not.toBeInTheDocument()
    expect(screen.getByRole("button", { name: "开启功能测试" })).toBeDisabled()
    vi.mocked(client.getCatalog).mockImplementation(async scope => selectCatalog(FIXTURE_CATALOG, scope))
    await user.click(screen.getByRole("button", { name: "重试加载测试任务" }))
    await waitFor(() => expect(screen.queryByText("测试任务加载失败，已填写内容已保留。")).not.toBeInTheDocument())
    expect(vi.mocked(client.getCatalog).mock.calls.filter(([scope]) => scope === "connections")).toHaveLength(1)
    expect(vi.mocked(client.getCatalog).mock.calls.filter(([scope]) => scope === "quick_options")).toHaveLength(2)
    expect(screen.getByLabelText("模型 ID")).toHaveValue("keep-after-retry")
    expect(screen.getByRole("button", { name: "开启功能测试" })).toBeEnabled()
  })

  it("loads performance plans on mode selection without blocking manual parameters or resetting them", async () => {
    window.history.replaceState(null, "", "#quick-test")
    const user = userEvent.setup()
    const client = desktopClient()
    const plans = deferred<typeof FIXTURE_CATALOG>()
    vi.mocked(client.getCatalog).mockImplementation(scope => scope === "quick_test" ? plans.promise : Promise.resolve(selectCatalog(FIXTURE_CATALOG, scope)))
    render(<App client={client} />)
    await screen.findByLabelText("模型 ID")
    expect(client.getCatalog).not.toHaveBeenCalledWith("quick_test")
    await toggleQuickTestMode(user)
    const count = await screen.findByLabelText("请求数", { exact: true })
    expect(client.getCatalog).toHaveBeenCalledWith("quick_test")
    expect(screen.getByRole("status", { name: "正在加载性能计划…" })).toBeVisible()
    expect(screen.getByRole("combobox", { name: "测试任务" })).toBeDisabled()
    expect(screen.getByRole("button", { name: "开始性能测试" })).toBeEnabled()
    fireEvent.change(count, { target: { value: "37" } })
    await act(async () => plans.resolve(selectCatalog(FIXTURE_CATALOG, "quick_test")))
    expect(screen.getByRole("combobox", { name: "测试任务" })).toBeEnabled()
    expect(count).toHaveValue(37)
    await toggleQuickTestMode(user)
    await toggleQuickTestMode(user)
    expect(screen.getByLabelText("请求数", { exact: true })).toHaveValue(37)
    expect(vi.mocked(client.getCatalog).mock.calls.filter(([scope]) => scope === "quick_test")).toHaveLength(1)
  })

  it("preserves quick task drafts across navigation and reload while keeping credentials in memory only", async () => {
    window.history.replaceState(null, "", "#quick-test")
    const user = userEvent.setup()
    const client = desktopClient()
    const rendered = render(<App client={client} />)
    await user.click(await screen.findByRole("combobox", { name: "测试任务" }))
    await user.click(screen.getByRole("option", { name: "OpenAI Chat 连通性测试 · 1 个用例" }))
    fireEvent.change(await screen.findByLabelText("接口地址"), { target: { value: "https://example.test" } })
    fireEvent.change(screen.getByLabelText("API Key"), { target: { value: "test-private-key" } })
    fireEvent.change(screen.getByLabelText("模型 ID"), { target: { value: "draft-model" } })
    fireEvent.change(screen.getByLabelText("测试消息"), { target: { value: "draft prompt" } })
    await user.click(screen.getByRole("button", { name: "模型与渠道" }))
    await screen.findByRole("heading", { name: "模型与渠道" })
    await user.click(screen.getByRole("button", { name: "快速测试" }))
    expect(await screen.findByLabelText("测试消息")).toHaveValue("draft prompt")
    expect(screen.getByLabelText("API Key")).toHaveValue("test-private-key")
    expect(JSON.stringify(localStorage)).not.toContain("test-private-key")
    rendered.unmount()
    render(<App client={client} />)
    expect(await screen.findByLabelText("测试消息")).toHaveValue("draft prompt")
    expect(screen.getByLabelText("API Key")).toHaveValue("")
    expect(client.launchJob).not.toHaveBeenCalled()
  })

  it("uses the Core conclusion and never infers pass from request counts", async () => {
    const client = desktopClient()
    Object.assign(client.workspace.runs[2], { conclusion: "none" })

    render(<App client={client} />)

    const runLink = await screen.findByRole("button", {
      name: "查看 多轮工具调用",
    })
    const row = runLink.closest("tr")
    expect(row).not.toBeNull()
    expect(within(row as HTMLTableRowElement).getByText("已完成")).toBeInTheDocument()
    expect(within(row as HTMLTableRowElement).queryByText("通过")).not.toBeInTheDocument()
  })

  it("clears the inspector and renders an explicit filtered empty state", async () => {
    const client = desktopClient()
    render(<App client={client} />)

    fireEvent.change(await screen.findByRole("searchbox", { name: "搜索名称、模型、渠道或编号" }), { target: { value: "no-matching-execution" } })

    expect(screen.getByText("没有匹配的运行记录")).toBeInTheDocument()
    const inspector = screen.getByRole("complementary", { name: "运行详情" })
    expect(inspector).toHaveTextContent("尚未选择运行")
    expect(inspector).not.toHaveTextContent("营销文案基准")
  })

  it("presents duration-only load without a zero-request target", async () => {
    const client = desktopClient()
    Object.assign(client.workspace.runs[0], {
      load_mode: "open_loop",
      rate_per_second: 12,
      planned: 0,
      duration_ms: 60_000,
      conclusion: "none",
    })
    render(<App client={client} />)

    const runLink = await screen.findByRole("button", {
      name: "查看 营销文案基准",
    })
    const row = runLink.closest("tr")
    expect(row).not.toBeNull()
    expect(within(row as HTMLTableRowElement).getByText(/目标 01:00/)).toBeInTheDocument()
    expect(within(row as HTMLTableRowElement).queryByText("82/0")).not.toBeInTheDocument()

    const inspector = screen.getByRole("complementary", { name: "运行详情" })
    expect(inspector).toHaveTextContent("目标时长 01:00")
    expect(inspector).toHaveTextContent("82 个请求已完成")
    expect(inspector).not.toHaveTextContent("0 个请求已固定")
    expect(inspector).not.toHaveTextContent("82/0 已完成")
  })

  it("stops indeterminate animation when a duration-only run is terminal", async () => {
    const client = desktopClient()
    Object.assign(client.workspace.runs[0], {
      load_mode: "open_loop",
      rate_per_second: 12,
      planned: 0,
      duration_ms: 60_000,
      completed: 712,
      passed: 712,
      failed: 0,
      status: "completed",
      conclusion: "passed",
    })
    client.workspace.active_run_id = undefined
    render(<App client={client} />)

    const runLink = await screen.findByRole("button", {
      name: "查看 营销文案基准",
    })
    const row = runLink.closest("tr")
    expect(row).not.toBeNull()
    expect(within(row as HTMLTableRowElement).getByText("712 个已完成")).toBeInTheDocument()
    expect(row?.querySelector('[data-slot="spinner"]')).toBeNull()
  })

  it("ships a blocking theme bootstrap before the React entrypoint", () => {
    const bootstrap = indexHtml.indexOf("llm-test-studio:ui-preferences:v1")
    const entrypoint = indexHtml.indexOf('/src/main.tsx')

    expect(bootstrap).toBeGreaterThan(-1)
    expect(bootstrap).toBeLessThan(entrypoint)
    expect(indexHtml).toContain("data-theme")
    expect(indexHtml).toContain("colorScheme")
  })

  it("ships a blocking language bootstrap before the React entrypoint", () => {
    const bootstrap = indexHtml.indexOf("llm-studio:language-preference:v1")
    const entrypoint = indexHtml.indexOf('/src/main.tsx')

    expect(bootstrap).toBeGreaterThan(-1)
    expect(bootstrap).toBeLessThan(entrypoint)
    expect(indexHtml).toContain("navigator.languages")
    expect(indexHtml).toContain('root.setAttribute("lang", locale)')
  })

  it("uses the exact town semantic tokens and the Contrast system icon", () => {
    for (const token of [
      "--foreground: rgba(17,24,39,.92)",
      "--card: rgba(255,255,255,.94)",
      "--muted-foreground: rgba(17,24,39,.56)",
      "--border: rgba(15,23,42,.12)",
      "--foreground: rgba(255,255,255,.88)",
      "--card: rgba(31,31,31,.92)",
      "--muted-foreground: rgba(255,255,255,.55)",
      "--border: rgba(255,255,255,.10)",
    ]) {
      expect(indexCss).toContain(token)
    }

    expect(indexCss).not.toContain("--foreground: #252a31")
    expect(indexCss).not.toContain("--foreground: #e8eaed")
  })
  it("opens the shell while runs are pending and can navigate to a different data scope", async () => {
    const user = userEvent.setup()
    const client = desktopClient()
    vi.mocked(client.getRunHistory).mockReturnValue(new Promise(() => {}))
    render(<App client={client} />)
    expect(screen.getByRole("navigation")).toBeInTheDocument()
    expect(client.getReports).not.toHaveBeenCalled()
    expect(client.getComparisons).not.toHaveBeenCalled()
    await user.click(screen.getByRole("button", { name: "模型与渠道" }))
    await screen.findByRole("heading", { name: "模型与渠道" })
    expect(client.getCatalog).toHaveBeenCalledExactlyOnceWith("connections")
    expect(client.getReports).not.toHaveBeenCalled()
    await user.click(screen.getByRole("button", { name: "用例" }))
    await waitFor(() => expect(client.getCatalog).toHaveBeenCalledWith("definitions"))
    await user.click(screen.getByRole("button", { name: "模型与渠道" }))
    await screen.findByRole("heading", { name: "模型与渠道" })
    expect(client.getCatalog).toHaveBeenCalledTimes(2)
  })

  it("loads comparison summaries automatically on the reports page and keeps details on demand", async () => {
    const user = userEvent.setup()
    const client = desktopClient()
    render(<App client={client} />)
    await screen.findByRole("heading", { name: "运行工作区" })
    expect(client.getJobs).toHaveBeenCalledWith("", 25)
    expect(screen.queryByRole("button", { name: "任务" })).not.toBeInTheDocument()
    expect(client.getCatalog).not.toHaveBeenCalled()
    expect(client.getReports).not.toHaveBeenCalled()
    expect(client.getComparisons).not.toHaveBeenCalled()
    await user.click(screen.getByRole("button", { name: "报告" }))
    await screen.findByRole("table", { name: "测试报告目录" })
    await waitFor(() => expect(client.getComparisons).toHaveBeenCalledTimes(1))
    expect(screen.queryByRole("button", { name: "查看渠道对比记录" })).not.toBeInTheDocument()
    expect(client.getReportDetail).not.toHaveBeenCalled()
    await user.click(screen.getByRole("button", { name: "计划" }))
    await screen.findByRole("heading", { name: "测试计划" })
    await user.click(screen.getByRole("button", { name: "报告" }))
    await screen.findByRole("table", { name: "测试报告目录" })
    expect(client.getComparisons).toHaveBeenCalledTimes(1)
  })

  it.each(["already ready", "finishes while open", "archives after completion"])("loads archived comparison reports without a generation event when the comparison %s", async phase => {
    vi.useFakeTimers()
    window.history.replaceState(null, "", "#reports")
    const client = desktopClient()
    const left = protocolReportFixture()
    const right = protocolReportFixture("failed")
    right.report.id = reportID(20)
    right.report.run_id = reportID(21)
    right.report.channel = { id: reportID(22), name: "渠道 B" }
    const reports: ReportSnapshot = { schema_version: 1, reports: [
      ...protocolReportSnapshot(left).reports, ...protocolReportSnapshot(right).reports,
    ] }
    const ready: ComparisonSnapshot = { schema_version: 1, comparisons: [{
      id: COMMAND_ID, created_at: JOB_TIME, status: "completed", plan_id: reportID(31),
      plan_name: "渠道一致性", model_id: left.report.model.id, model_name: left.report.model.name,
      channels: [left, right].map(detail => ({ channel_id: detail.report.channel.id, channel_name: detail.report.channel.name,
        run_id: detail.report.run_id, run_status: detail.report.run_status, report_ready: true,
        passed: detail.report.conclusion.passed, verdict: detail.report.conclusion.verdict, metrics: {} })),
    }] }
    const running: ComparisonSnapshot = { ...ready, comparisons: ready.comparisons.map(comparison => ({ ...comparison,
      status: "running", channels: comparison.channels.map(channel => ({ ...channel, run_status: "running", report_ready: false })),
    })) }
    const archiving: ComparisonSnapshot = { ...ready, comparisons: ready.comparisons.map(comparison => ({ ...comparison,
      channels: comparison.channels.map(channel => ({ ...channel, report_ready: false })),
    })) }
    vi.mocked(client.getReports).mockResolvedValueOnce({ schema_version: 1, reports: [] }).mockResolvedValue(reports)
    vi.mocked(client.getComparisons).mockResolvedValueOnce(phase === "already ready" ? ready : phase === "finishes while open" ? running : archiving).mockResolvedValue(ready)
    vi.mocked(client.compareReports).mockResolvedValue(reportComparisonFixture(left, right))
    render(<App client={client} />)
    await act(async () => { await vi.dynamicImportSettled() })
    fireEvent.click(screen.getByRole("button", { name: "查看渠道对比报告：test-model" }))
    await act(async () => { await vi.advanceTimersByTimeAsync(1_000) })
    expect(screen.getByRole("table", { name: "报告对比结果" })).toHaveTextContent("Reject invalid parameter")
    expect(screen.queryByText("等待报告生成")).not.toBeInTheDocument()
    expect(client.getReports).toHaveBeenCalledTimes(2)
    expect(client.getReportDetail).not.toHaveBeenCalled()
    expect(client.launchJob).not.toHaveBeenCalled()
    expect(client.controlJob).not.toHaveBeenCalled()
    await act(async () => { await vi.advanceTimersByTimeAsync(5_000) })
    expect(client.getReports).toHaveBeenCalledTimes(2)
  })

  it("keeps ordinary reports available while comparisons load or fail and retries independently", async () => {
    const user = userEvent.setup()
    const client = desktopClient()
    const pending = deferred<ComparisonSnapshot>()
    vi.mocked(client.getComparisons).mockReturnValueOnce(pending.promise)
    window.history.replaceState(null, "", "#reports")
    render(<App client={client} />)
    const table = await screen.findByRole("table", { name: "测试报告目录" })
    expect(table).toHaveTextContent(FIXTURE_REPORTS.reports[0].model_name)
    expect(screen.getByText("正在读取对比记录…")).toBeVisible()
    await act(async () => pending.reject(new Error("private comparison failure")))
    expect(table).toBeVisible()
    expect(screen.queryByText("private comparison failure")).not.toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: "重试" }))
    await waitFor(() => expect(client.getComparisons).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(screen.queryByRole("button", { name: "重试" })).not.toBeInTheDocument())
    expect(client.getReports).toHaveBeenCalledTimes(1)
    expect(client.getReportDetail).not.toHaveBeenCalled()
  })

  it("keeps navigation available after a page read fails and retries only that page", async () => {
    const user = userEvent.setup()
    const client = desktopClient()
    vi.mocked(client.getReports).mockRejectedValueOnce(new DesktopClientError("reports_unavailable"))
    window.history.replaceState(null, "", "#reports")
    render(<App client={client} />)
    const alert = await screen.findByRole("alert")
    expect(client.getWorkspace).not.toHaveBeenCalled()
    await user.click(within(alert).getByRole("button", { name: "重试打开" }))
    await waitFor(() => expect(client.getReports).toHaveBeenCalledTimes(2))
    await user.click(screen.getByRole("button", { name: "模型与渠道" }))
    await screen.findByRole("heading", { name: "模型与渠道" })
    expect(client.getWorkspace).not.toHaveBeenCalled()
    expect(client.getComparisons).toHaveBeenCalledTimes(1)
  })

})

function launchEnvelope(kind: string, payload: unknown) {
  return { location: { kind: "local", configuration_id: "" }, kind, plan: null, quick_task: null,
    performance: null, comparison: null, [kind]: payload }
}
function completedJob() {
  const job = jobFixture()
  return jobFixture({ submission: submissionFixture({ confirmation: { status: "completed", revision: 2, accepted_at: JOB_TIME } }),
    execution: { ...job.execution!, status: "completed", revision: 2, latest_sequence: 3 }, performance_result_ready: true })
}

async function toggleQuickTestMode(user: ReturnType<typeof userEvent.setup>) {
  const performance = await screen.findByRole("radio", { name: "性能测试" })
  await user.click(performance.getAttribute("aria-checked") === "true"
    ? screen.getByRole("radio", { name: "功能测试" }) : performance)
}
