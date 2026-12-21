import { Activity, type ReactNode } from "react"
import { act, renderHook, waitFor } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { FIXTURE_WORKSPACE, FIXTURE_REPORTS } from "@/test/workspace-fixtures"
import type { QuickHistoryPage } from "./history-data"
import { useQuickHistory } from "./use-quick-history"

function page(index: number, next = "", active = false): QuickHistoryPage {
  return { schema_version: 1, reports: [], next_cursor: next, runs: [{ ...FIXTURE_WORKSPACE.runs[0],
    id: `70000000-0000-4000-8000-${String(index).padStart(12, "0")}`, source: "quick_task", status: active ? "running" : "completed" }] }
}

afterEach(() => vi.useRealTimers())

describe("quick history pages", () => {
  it("replays loaded windows when an older performance report is restored", async () => {
    const report = { ...FIXTURE_REPORTS.reports[0], source: "quick_performance" as const }
    const head = { ...page(1, "older"), runs: [] }
    const older: QuickHistoryPage = { schema_version: 1, runs: [], reports: [report], next_cursor: "last" }
    const client = { getQuickTestHistory: vi.fn(async (cursor: string) => cursor ? older : head), getRunSummaries: vi.fn(async () => ({ schema_version: 1 as const, runs: [], next_cursor: "" })), subscribeRemoteResults: () => () => {} }
    const { result } = renderHook(() => useQuickHistory(client))
    await waitFor(() => expect(result.current.loaded).toBe(true))
    await act(() => result.current.loadMore())
    expect(result.current.data.reports).toHaveLength(1)
    const entry = { kind: "report" as const, id: report.id, title: "saved", removed_at: "2026-10-30T00:00:00Z", run_ids: [], report_ids: [report.id], job_ids: [], comparison_ids: [], remote: false }
    act(() => { void result.current.applyHistoryChange(entry, "recycle") })
    expect(result.current.data.reports).toEqual([])
    await act(() => result.current.refresh())
    expect(result.current.data.reports).toEqual([])
    client.getQuickTestHistory.mockClear()
    await act(async () => { void result.current.applyHistoryChange({ ...entry, removed_at: "" }, "restore") })
    await waitFor(() => expect(result.current.data.reports.map(item => item.id)).toEqual([report.id]))
    expect(client.getQuickTestHistory.mock.calls.map(([cursor]) => cursor)).toEqual(["", "older"])
  })
  it("prunes an authoritative removed run, rejects stale reads and refreshes it after restore", async () => {
    const first = page(1, "next")
    first.runs[0].report_id = "33333333-3333-4333-8333-333333333333"
    let finish!: (page: QuickHistoryPage) => void
    const client = { getQuickTestHistory: vi.fn().mockResolvedValueOnce(first),
      getRunSummaries: vi.fn().mockResolvedValue({ schema_version: 1, runs: [first.runs[0]], next_cursor: "" }), subscribeRemoteResults: () => () => {} }
    const { result } = renderHook(() => useQuickHistory(client))
    await waitFor(() => expect(result.current.loaded).toBe(true))
    client.getQuickTestHistory.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
    act(() => { void result.current.loadMore() })
    const entry = { kind: "run" as const, id: first.runs[0].id, title: "saved", removed_at: "2026-10-30T00:00:00Z", run_ids: [first.runs[0].id], report_ids: [first.runs[0].report_id], job_ids: [], comparison_ids: [], remote: false }
    act(() => { void result.current.applyHistoryChange(entry, "recycle") })
    expect(result.current.data.runs).toEqual([])
    await act(async () => finish(first))
    expect(result.current.data.runs).toEqual([])
    client.getQuickTestHistory.mockResolvedValue(first)
    await act(async () => { void result.current.applyHistoryChange({ ...entry, removed_at: "" }, "restore") })
    await waitFor(() => expect(result.current.data.runs.map(run => run.id)).toEqual([entry.id]))
  })
  it("does not fetch active or pending runs twice when the head already refreshed them", async () => {
    const head = page(1, "older", true)
    const pending = page(2).runs[0]
    pending.report_id = undefined
    head.runs.push(pending)
    const getRunSummaries = vi.fn(async () => ({ schema_version: 1 as const, runs: [], next_cursor: "" }))
    const client = { getQuickTestHistory: vi.fn(async () => head), getRunSummaries, subscribeRemoteResults: () => () => {} }
    const { result } = renderHook(() => useQuickHistory(client))
    await waitFor(() => expect(result.current.loaded).toBe(true))
    await act(() => result.current.refresh())
    expect(getRunSummaries).not.toHaveBeenCalled()
    await act(async () => result.current.invalidate([pending.id]))
    await waitFor(() => expect(getRunSummaries).toHaveBeenCalledExactlyOnceWith([pending.id]))
  })

  it("keeps a terminal run beyond the head page fresh until its report arrives", async () => {
    const old = page(1, "next", true)
    old.runs[0].report_id = undefined
    const terminal = { ...old.runs[0], status: "completed" as const }
    const getQuickTestHistory = vi.fn().mockResolvedValueOnce(old).mockResolvedValue(page(2, "next"))
    const getRunSummaries = vi.fn().mockResolvedValue({ schema_version: 1, runs: [terminal], next_cursor: "" })
    const client = { getQuickTestHistory, getRunSummaries, subscribeRemoteResults: () => () => {} }
    vi.useFakeTimers()
    const { result } = renderHook(() => useQuickHistory(client))
    await act(async () => {})
    await act(async () => vi.advanceTimersByTimeAsync(2000))
    expect(result.current.data.runs.find(run => run.id === terminal.id)?.report_id).toBeUndefined()
    getRunSummaries.mockResolvedValue({ schema_version: 1, runs: [{ ...terminal, report_id: "ready" }], next_cursor: "" })
    await act(async () => vi.advanceTimersByTimeAsync(2000))
    expect(getRunSummaries).toHaveBeenLastCalledWith(expect.arrayContaining([terminal.id]))
    expect(result.current.data.runs.find(run => run.id === terminal.id)?.report_id).toBe("ready")
  })

  it("coalesces remote imports, discovers other clients' reports while idle and unsubscribes when hidden", async () => {
    let visible = true
    let notify = () => {}
    const detach = vi.fn()
    const initial = { schema_version: 1 as const, runs: [], reports: [], next_cursor: "" }
    const client = { getQuickTestHistory: vi.fn().mockResolvedValue(initial),
      getRunSummaries: vi.fn().mockResolvedValue(initial),
      subscribeRemoteResults: vi.fn((listener: () => void) => { notify = listener; return detach }) }
    const wrapper = ({ children }: { children: ReactNode }) => <Activity mode={visible ? "visible" : "hidden"}>{children}</Activity>
    vi.useFakeTimers()
    const { result, rerender } = renderHook(() => useQuickHistory(client), { wrapper })
    await act(async () => {})
    client.getQuickTestHistory.mockResolvedValue(page(3))
    act(() => { notify(); notify(); notify() })
    await act(async () => vi.advanceTimersByTimeAsync(100))
    expect(client.getQuickTestHistory).toHaveBeenCalledTimes(2)
    expect(result.current.data.runs).toHaveLength(1)
    visible = false
    rerender()
    expect(detach).toHaveBeenCalledTimes(1)
    act(() => notify())
    await act(async () => vi.advanceTimersByTimeAsync(20_000))
    expect(client.getQuickTestHistory).toHaveBeenCalledTimes(2)
    visible = true
    rerender()
    await act(async () => {})
    expect(client.getQuickTestHistory).toHaveBeenCalledTimes(3)
    expect(client.subscribeRemoteResults).toHaveBeenCalledTimes(2)
  })

  it("recovers a missed notification with idle polling", async () => {
    const empty = { schema_version: 1 as const, runs: [], reports: [], next_cursor: "" }
    const client = { getQuickTestHistory: vi.fn().mockResolvedValue(empty),
      getRunSummaries: vi.fn().mockResolvedValue(empty), subscribeRemoteResults: () => () => {} }
    vi.useFakeTimers()
    const { result } = renderHook(() => useQuickHistory(client))
    await act(async () => {})
    client.getQuickTestHistory.mockResolvedValue(page(7))
    await act(async () => vi.advanceTimersByTimeAsync(10_000))
    expect(result.current.data.runs).toHaveLength(1)
  })

  it("deduplicates concurrent loads, retries the failed cursor and retains all pages on refresh", async () => {
    const getQuickTestHistory = vi.fn().mockResolvedValueOnce(page(1, "next"))
    const client = { subscribeRemoteResults: () => () => {}, getQuickTestHistory, getRunSummaries: vi.fn(async () => ({ schema_version: 1 as const, runs: [], next_cursor: "" })) }
    const { result } = renderHook(() => useQuickHistory(client))
    await waitFor(() => expect(result.current.loaded).toBe(true))
    let finish!: (value: QuickHistoryPage) => void
    getQuickTestHistory.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
    await act(async () => { void result.current.loadMore(); void result.current.loadMore() })
    expect(getQuickTestHistory).toHaveBeenCalledTimes(2)
    await act(async () => finish(page(2, "last")))
    getQuickTestHistory.mockRejectedValueOnce(new Error("unavailable"))
    await act(() => result.current.loadMore())
    expect(result.current.error).toBe(true)
    expect(result.current.data.runs).toHaveLength(2)
    expect(result.current.data.next_cursor).toBe("last")
    getQuickTestHistory.mockResolvedValueOnce(page(3))
    await act(() => result.current.retry())
    expect(getQuickTestHistory).toHaveBeenLastCalledWith("last")
    expect(result.current.data.runs).toHaveLength(3)
    getQuickTestHistory.mockResolvedValueOnce(page(4, "new-next"))
    const beforeRefresh = getQuickTestHistory.mock.calls.length
    await act(() => result.current.refresh())
    expect(result.current.data.runs).toHaveLength(4)
    expect(result.current.data.next_cursor).toBe("new-next")
    expect(getQuickTestHistory).toHaveBeenCalledTimes(beforeRefresh + 1)
  })

  it("refreshes after an invalidation during an in-flight page and retries failed refreshes from the head", async () => {
    let finish!: (value: QuickHistoryPage) => void
    const getQuickTestHistory = vi.fn().mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
    const client = { subscribeRemoteResults: () => () => {}, getQuickTestHistory, getRunSummaries: vi.fn(async () => ({ schema_version: 1 as const, runs: [], next_cursor: "" })) }
    const { result } = renderHook(() => useQuickHistory(client))
    await waitFor(() => expect(getQuickTestHistory).toHaveBeenCalledTimes(1))
    act(() => result.current.invalidate())
    getQuickTestHistory.mockResolvedValueOnce(page(2, "next"))
    await act(async () => finish(page(1, "next")))
    await waitFor(() => expect(result.current.data.runs).toHaveLength(2))
    expect(getQuickTestHistory.mock.calls.map(call => call[0])).toEqual(["", ""])
    getQuickTestHistory.mockRejectedValueOnce(new Error("unavailable"))
    await act(() => result.current.refresh())
    expect(result.current.error).toBe(true)
    getQuickTestHistory.mockResolvedValueOnce(page(3, "next"))
    await act(() => result.current.retry())
    expect(getQuickTestHistory).toHaveBeenLastCalledWith("")
    expect(result.current.data.runs).toHaveLength(3)
  })

  it("pauses polling while hidden and shows retained records during the return refresh", async () => {
    let visible = true
    const getQuickTestHistory = vi.fn().mockResolvedValue(page(1, "", true))
    const wrapper = ({ children }: { children: ReactNode }) => <Activity mode={visible ? "visible" : "hidden"}>{children}</Activity>
    const client = { subscribeRemoteResults: () => () => {}, getQuickTestHistory, getRunSummaries: vi.fn(async () => ({ schema_version: 1 as const, runs: [], next_cursor: "" })) }
    const { result, rerender } = renderHook(() => useQuickHistory(client), { wrapper })
    await waitFor(() => expect(result.current.loaded).toBe(true))
    vi.useFakeTimers()
    visible = false
    rerender()
    const reads = getQuickTestHistory.mock.calls.length
    await act(async () => vi.advanceTimersByTimeAsync(10_000))
    expect(getQuickTestHistory).toHaveBeenCalledTimes(reads)
    getQuickTestHistory.mockReturnValueOnce(new Promise(() => {}))
    visible = true
    rerender()
    expect(result.current.loaded).toBe(true)
    expect(result.current.data.runs).toHaveLength(1)
  })
})
