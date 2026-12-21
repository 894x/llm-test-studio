import { act, renderHook } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { DesktopDataError } from "./data-error"
import { parseStartupProgress, READY_STARTUP, STARTUP_FAILURE_CODES, useStartupProgress, type StartupProgress } from "./startup-progress"

describe("startup progress observation", () => {
  const opening: StartupProgress = { ...READY_STARTUP, status: "running", stage: "opening" }

  it("notices a fast startup before a full progress interval and stops at completion", async () => {
    vi.useFakeTimers()
    try {
      const client = { getStartupProgress: vi.fn().mockResolvedValueOnce(opening).mockResolvedValue(READY_STARTUP) }
      const { result } = renderHook(() => useStartupProgress(client))
      await act(() => vi.advanceTimersByTimeAsync(150))
      expect(result.current?.status).toBe("completed")
      await act(() => vi.advanceTimersByTimeAsync(1000))
      expect(client.getStartupProgress).toHaveBeenCalledTimes(2)
    } finally { vi.useRealTimers() }
  })

  it("backs off for a long startup and cancels pending checks on unmount", async () => {
    vi.useFakeTimers()
    try {
      const client = { getStartupProgress: vi.fn().mockResolvedValue(opening) }
      const { unmount } = renderHook(() => useStartupProgress(client))
      await act(() => vi.advanceTimersByTimeAsync(1000))
      const count = client.getStartupProgress.mock.calls.length
      await act(() => vi.advanceTimersByTimeAsync(1200))
      expect(client.getStartupProgress).toHaveBeenCalledTimes(count + 3)
      unmount()
      await act(() => vi.advanceTimersByTimeAsync(1200))
      expect(client.getStartupProgress).toHaveBeenCalledTimes(count + 3)
    } finally { vi.useRealTimers() }
  })
})

describe("startup progress boundary", () => {
  it("accepts existing progress and bounded recovery codes", () => {
    expect(parseStartupProgress(READY_STARTUP)).toEqual(READY_STARTUP)
    const failed = { ...READY_STARTUP, status: "failed" as const, stage: "opening" as const }
    expect(parseStartupProgress(failed).failure_code).toBeUndefined()
    for (const code of STARTUP_FAILURE_CODES) {
      expect(parseStartupProgress({ ...failed, failure_code: code }).failure_code).toBe(code)
    }
    expect(parseStartupProgress({ ...failed, failure_code: "database_unsupported", recovery_available: true }).recovery_available).toBe(true)
  })

  it("rejects private details and invalid recovery data", () => {
    for (const value of [
      { ...READY_STARTUP, failure_code: "workspace_busy" },
      { ...READY_STARTUP, status: "failed", failure_code: "private provider error" },
      { ...READY_STARTUP, status: "failed", failure_code: null },
      { ...READY_STARTUP, status: "failed", detail: "sk-secret" },
      { ...READY_STARTUP, elapsed_ms: -1 },
      { ...READY_STARTUP, schema_version: 2 },
      { ...READY_STARTUP, recovery_available: true },
      { ...READY_STARTUP, status: "failed", failure_code: "disk_full", recovery_available: true },
    ]) expect(() => parseStartupProgress(value)).toThrow(DesktopDataError)
  })
})
