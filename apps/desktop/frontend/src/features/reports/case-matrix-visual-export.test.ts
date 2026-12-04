import { expect, it } from "vitest"
import { createAppI18n } from "@/i18n/i18n"
import type { CaseMatrixExportSnapshot } from "./case-matrix-data"
import { caseMatrixExportPages, exportCaseMatrixVisual } from "./case-matrix-visual-export"

it("includes each cell once when the report is split across both axes", () => {
  const rows = 45
  const columns = 15
  const pages = caseMatrixExportPages(rows, columns)
  const occurrences = new Uint8Array(rows * columns)
  for (const page of pages) {
    for (let row = page.rows.start; row < page.rows.end; row++) {
      for (let column = page.columns.start; column < page.columns.end; column++) {
        occurrences[row * columns + column]++
      }
    }
  }
  expect(pages).toHaveLength(9)
  expect(occurrences.every(count => count === 1)).toBe(true)
})

it("keeps one report page for an empty filtered matrix", () => {
  expect(caseMatrixExportPages(0, 0)).toEqual([
    { rows: { start: 0, end: 0 }, columns: { start: 0, end: 0 } },
  ])
})

it("exports the whole HTML matrix using the desktop theme and shared report watermark", async () => {
  const root = document.documentElement
  const original = { theme: root.getAttribute("data-theme"), color: root.getAttribute("data-color-theme") }
  root.dataset.theme = "dark"
  root.dataset.colorTheme = "high-contrast"
  try {
    const columns = Array.from({ length: 7 }, (_, index) => ({
      id: String(index), channel_id: String(index), name: `Channel ${index + 1}`, tested: 17, total: 17,
    }))
    const report: CaseMatrixExportSnapshot = {
      schema_version: 1, exported_at: "2026-12-04T03:00:00Z", watermark: "<Matrix QA>",
      filters: { mode: "channels", protocol: "openai-chat", period_days: 0, search: "Case", differences: false },
      columns,
      rows: Array.from({ length: 17 }, (_, index) => ({
        id: String(index), key: `case-${index}`, name: `Case ${index + 1}`, dimension: "",
        cells: columns.map(() => ({ status: "passed", change: "" })),
      })),
    }
    const i18n = createAppI18n("en-US")
    const exported = await exportCaseMatrixVisual(report, "html", i18n.getFixedT("en-US", "reports"), "en-US")
    const html = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result))
      reader.onerror = () => reject(reader.error)
      reader.readAsText(exported.blob)
    })
    const document = new DOMParser().parseFromString(html, "text/html")
    expect(document.title).toBe("Case matrix report")
    expect(document.documentElement.dataset.theme).toBe("dark")
    expect(document.documentElement.dataset.colorTheme).toBe("high-contrast")
    expect(document.querySelectorAll("[data-report-watermark] span")).toHaveLength(8)
    expect(document.querySelector("[data-report-watermark] span")?.textContent).toBe("<Matrix QA>")
    expect(document.querySelectorAll("tbody td")).toHaveLength(17 * 7)
    expect(document.querySelector("thead th:last-child")?.textContent).toContain("Channel 7")
    expect(document.querySelector("tbody tr:last-child th")?.textContent).toContain("Case 17")
  } finally {
    if (original.theme === null) delete root.dataset.theme
    else root.dataset.theme = original.theme
    if (original.color === null) delete root.dataset.colorTheme
    else root.dataset.colorTheme = original.color
  }
})
