import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { I18nextProvider } from "react-i18next"
import { expect, it, vi } from "vitest"
import { createAppI18n } from "@/i18n/i18n"
import { protocolReportFixture, protocolReportSnapshot } from "@/test/protocol-report-fixture"
import { MODEL_FINGERPRINT_SUITE_ID, parseFingerprintInspection, parseFingerprintLibrary } from "./data"
import { FingerprintWorkspace } from "./fingerprint-workspace"

function createFingerprintFixture() {
  const quotas = { preferences: 12, wording: 10, boundaries: 10, decision_strategy: 6, instructions: 4, code: 3, reasoning: 3 }
  const categories = Object.keys(quotas)
  const probeCategories = Object.entries(quotas).flatMap(([category, count]) => Array<string>(count).fill(category))
  const probes = Array.from({ length: 48 }, (_, index) => ({
    id: `01010101-0101-4101-8101-${String(index + 1).padStart(12, "0")}`,
    name: `Probe ${index + 1}`, category: probeCategories[index], prompt: "Prompt",
    counts: [0, 20, 0, 0, 0],
  }))
  const primary = {
    schema_version: 1, protocol: "openai-chat", suite_id: "cace24b9-e6d1-5659-aa37-8f062457de6a",
    model: "Example model", documented_version: "1", endpoint: "https://example.test",
    plan_name: "模型指纹采样 V2 · 48 × 5", library_version: "2",
    samples_per_probe: 5, reference_samples_per_probe: 20, reference_samples: 960, reference_batches: 4,
    reference_consistency: categories.map(category => ({ category, score: 100 })), probes,
  }
  const alternate = {
    ...primary, model: "Second model", reference_samples: 240, reference_samples_per_probe: 5, reference_batches: 1,
    probes: probes.map(probe => ({ ...probe, counts: [1, 4, 0, 0, 0] })),
  }
  const inspection = parseFingerprintInspection({
    schema_version: 1, report_id: "34343434-3434-4434-8434-343434343434",
    compatible: true, official: false, complete: false, recorded: false, can_record: false,
    valid_samples: 3, probe_counts: { [probes[0].id]: [0, 3, 0, 0, 0] },
    candidates: [{
      model: "Example model", rank: 1, similarity: 100, reference_samples: 960, sampling_mode: "thinking_disabled",
      category_similarity: [{ category: "preferences", score: 100 }],
    }, {
      model: "Second model", rank: 2, similarity: 80, reference_samples: 240, sampling_mode: "standard",
      category_similarity: [{ category: "preferences", score: 80 }],
    }],
    reference: { ...primary, references: [primary, alternate] },
  })
  const report = {
    ...protocolReportSnapshot(protocolReportFixture()).reports[0],
    id: inspection.report_id, plan_name: primary.plan_name, model_name: "Example model", channel_name: "First channel",
  }
  return { inspection, report, rawLibrary: { ...primary, references: [primary, alternate] } }
}

it("compares built-in fingerprints and opens their radar without an archived report", async () => {
  const user = userEvent.setup()
  const { rawLibrary } = createFingerprintFixture()
  const pairScores: Record<string, number> = {
    preferences: 76.5, wording: 68, boundaries: 52, decision_strategy: 40, instructions: 80, code: 60, reasoning: 44.9,
  }
  const pair = {
    left_model: "Example model", right_model: "Second model", similarity: 76.5,
    category_similarity: rawLibrary.reference_consistency.map(axis => ({ ...axis, score: pairScores[axis.category] ?? 76.5 })),
  }
  const library = parseFingerprintLibrary({
    ...rawLibrary,
    references: [...rawLibrary.references, { ...rawLibrary.references[1], model: "Third model" },
      { ...rawLibrary.references[1], model: "Fourth model" }],
    builtin_pairs: [pair, { ...pair, right_model: "Third model", similarity: 76.54 },
      { ...pair, left_model: "Second model", right_model: "Third model", similarity: 70 },
      { ...pair, right_model: "Fourth model", similarity: 52 },
      { ...pair, left_model: "Second model", right_model: "Fourth model", similarity: 60 },
      { ...pair, left_model: "Third model", right_model: "Fourth model", similarity: 72 }],
  })
  const inspectFingerprintReport = vi.fn()
  render(<I18nextProvider i18n={createAppI18n("zh-CN")}>
    <FingerprintWorkspace client={{ getModelFingerprint: async () => library,
      getReports: async () => ({ schema_version: 1, reports: [] }), inspectFingerprintReport }} onOpenPlans={vi.fn()} />
  </I18nextProvider>)

  await user.click(await screen.findByRole("button", { name: "对比矩阵" }))
  await user.click(screen.getByRole("button", { name: "内置指纹对比" }))
  const headingRow = screen.getByRole("heading", { name: "模型指纹" }).parentElement!
  expect(within(headingRow).getByRole("group", { name: "对比模式" })).toBeVisible()
  expect(within(headingRow).getByText("题集 V2")).toBeVisible()
  const guideButton = screen.getByRole("button", { name: "方法说明" })
  await user.click(guideButton)
  const guideDialog = await screen.findByRole("dialog", { name: "模型指纹采集、相似度计分与极坐标图说明" })
  const guideFrame = within(guideDialog).getByTitle("模型指纹采集、相似度计分与极坐标图说明")
  expect(guideFrame.getAttribute("srcdoc")).toContain("Jensen–Shannon")
  expect(guideFrame.getAttribute("srcdoc")).toContain("45 / 60 / 75 / 100")
  await user.keyboard("{Escape}")
  await waitFor(() => expect(guideButton).toHaveFocus())
  const legend = screen.getByRole("note", { name: "扇形权重（12 点顺时针）" })
  expect(legend).toHaveTextContent("偏好选择")
  expect(legend).toHaveTextContent("25%")
  expect(legend).toHaveTextContent("短推理")
  expect(legend).toHaveTextContent("6.3%")
  expect(legend).toHaveTextContent("扇形色档")
  expect(legend).toHaveTextContent("≥ 75")
  expect(legend).toHaveTextContent("60–74.9")
  expect(legend).toHaveTextContent("45–59.9")
  expect(legend).toHaveTextContent("< 45")
  const matrix = screen.getByRole("table", { name: "内置指纹对比" })
  expect(within(matrix).getAllByRole("button")).toHaveLength(12)
  const pairChart = within(matrix).getByRole("img", { name: "Example model 与 Second model" })
  expect(pairChart).toBeVisible()
  expect([...pairChart.querySelectorAll("[data-radar-ring]")].map(el => el.getAttribute("data-radar-ring")))
    .toEqual(["45", "60", "75", "100"])
  const prefSector = pairChart.querySelector("[data-radar-sector=preferences]")
  const wordingSector = pairChart.querySelector("[data-radar-sector=wording]")
  const boundarySector = pairChart.querySelector("[data-radar-sector=boundaries]")
  const reasoningSector = pairChart.querySelector("[data-radar-sector=reasoning]")
  expect(prefSector).toHaveAttribute("data-radar-tier", "high")
  expect(prefSector).toHaveAttribute("fill", "var(--outcome-pass)")
  expect(wordingSector).toHaveAttribute("data-radar-tier", "medium")
  expect(wordingSector).toHaveAttribute("fill", "var(--primary)")
  expect(boundarySector).toHaveAttribute("data-radar-tier", "low")
  expect(boundarySector).toHaveAttribute("fill", "var(--outcome-review)")
  expect(reasoningSector).toHaveAttribute("data-radar-tier", "critical")
  expect(reasoningSector).toHaveAttribute("fill", "var(--outcome-fail)")
  const prefOpacity = Number(prefSector?.getAttribute("fill-opacity"))
  const reasoningOpacity = Number(reasoningSector?.getAttribute("fill-opacity"))
  expect(prefOpacity).toBeGreaterThan(reasoningOpacity)
  const cell = within(matrix).getByRole("button", { name: /Example model 与 Second model.*76.5/ })
  expect(within(cell).getByText("76.5 / 100")).toHaveClass("bottom-1", "left-1")
  expect(within(cell).getByText("76.5 / 100")).toHaveAttribute("data-highlighted", "true")
  expect(within(within(matrix).getByRole("button", { name: /Example model 与 Third model/ }))
    .getByText("76.5 / 100")).toHaveAttribute("data-highlighted", "true")
  expect(within(within(matrix).getByRole("button", { name: /Second model 与 Third model/ }))
    .getByText("70 / 100")).not.toHaveAttribute("data-highlighted")
  const rowWinner = within(matrix).getByRole("button", { name: /Fourth model 与 Third model/ })
  const mirror = within(matrix).getByRole("button", { name: /Third model 与 Fourth model/ })
  expect(rowWinner.closest("td")).toHaveAttribute("data-row-winner", "true")
  expect(mirror.closest("td")).not.toHaveAttribute("data-row-winner")
  expect(rowWinner.closest("td")).toHaveAttribute("data-pair-highlighted", "true")
  expect(mirror.closest("td")).toHaveAttribute("data-pair-highlighted", "true")
  expect(rowWinner).toHaveAccessibleDescription("本行最高分")
  expect(mirror).toHaveAccessibleDescription("Fourth model 所在行最高分的镜像")
  await user.click(cell)
  const detail = await screen.findByRole("dialog", { name: "Example model 与 Second model" })
  expect(detail).toHaveAttribute("data-side", "center")
  expect(within(detail).getByText("分项相似度")).toBeVisible()
  expect(within(detail).getByRole("img", { name: /偏好选择.*12 题（占总分 25%）.*76.5/ })).toBeVisible()
  expect(within(detail).getAllByText("12 题 · 25%")).toHaveLength(2)
  expect(within(detail).getAllByText("3 题 · 6.3%")).toHaveLength(4)
  expect(within(detail).getByText("多个选项都合理时，模型更常选择哪一个。")).toBeVisible()
  await user.keyboard("{Escape}")
  await waitFor(() => expect(cell).toHaveFocus())
  expect(inspectFingerprintReport).not.toHaveBeenCalled()
})

it("shows the real V3 reference counts alongside V4 sampling", async () => {
  const { inspection } = createFingerprintFixture()
  const oldProbes = inspection.reference.probes
  const primary = {
    schema_version: 1, protocol: "openai-chat", suite_id: MODEL_FINGERPRINT_SUITE_ID,
    model: "deepseek-flash", documented_version: "Example version", endpoint: "https://example.test",
    plan_name: "模型指纹采样 V4 · 96 × 10", library_version: "4", samples_per_probe: 10,
    reference_samples_per_probe: 5, reference_samples: 480, reference_batches: 1, reference_source_version: "3",
    probes: [...oldProbes, ...oldProbes.map(probe => ({ ...probe, id: probe.id.replace(/^0/, "1") }))]
      .map(probe => ({ ...probe, counts: [5, 0, 0, 0, 0] })),
  }
  const library = parseFingerprintLibrary({ ...primary, references: [primary] })
  const emptyReports = async () => ({ schema_version: 1 as const, reports: [] })
  render(<I18nextProvider i18n={createAppI18n("zh-CN")}>
    <FingerprintWorkspace client={{ getModelFingerprint: async () => library, getReports: emptyReports }}
      onOpenPlans={vi.fn()} />
  </I18nextProvider>)

  expect(await screen.findByText("官方响应 480 / 960")).toBeVisible()
  expect(screen.getByText("指纹库 4 · 每次 96 道探针 × 10 次")).toBeVisible()
  expect(screen.getByText("沿用 V3 官方参考，每题 5 个样本，未重新采样。")).toBeVisible()
})

it("shows preview similarity and coverage for an archived report with missing categories", async () => {
  const user = userEvent.setup()
  const { inspection, report } = createFingerprintFixture()
  const client = {
    getModelFingerprint: async () => inspection.reference,
    getReports: async () => ({ schema_version: 1 as const, reports: [report] }),
    inspectFingerprintReport: async () => inspection,
  }
  render(<I18nextProvider i18n={createAppI18n("zh-CN")}>
    <FingerprintWorkspace client={client} onOpenPlans={vi.fn()} />
  </I18nextProvider>)

  await user.click(await screen.findByRole("combobox", { name: "采样报告" }))
  await user.click(await screen.findByRole("option", { name: /Example model/ }))
  await user.click(screen.getByRole("button", { name: "查看报告样本" }))

  const status = await screen.findByRole("status")
  expect(status).toHaveTextContent("3 / 240")
  expect(status).toHaveTextContent("覆盖 1 / 48 道探针")
  const summary = screen.getByRole("region", { name: "模型相似度" })
  expect(summary).toHaveTextContent("Example model")
  expect(summary).toHaveTextContent("预览相似度")
  expect(summary).toHaveTextContent("100 / 100")
  expect(screen.getByRole("region", { name: "与 Example model 的分项相似度" })).toHaveTextContent("100 / 100")
  expect(screen.getByRole("region", { name: "与 Example model 的分项相似度" })).toHaveTextContent("1/12 题 · 100%")
  expect(screen.queryByRole("button", { name: "加入官方指纹" })).toBeNull()

  await user.click(screen.getByRole("combobox", { name: "参考模型" }))
  await user.click(await screen.findByRole("option", { name: "Second model" }))
  expect(screen.getByRole("region", { name: "与 Second model 的分项相似度" })).toHaveTextContent("80 / 100")
  const rows = within(screen.getByRole("table", { name: "" })).getAllByRole("row")
  expect(within(rows[1]).getByText("A 1")).toBeVisible()
})

it("uses saved comparisons for the matrix and keeps probe versions separate", async () => {
  const user = userEvent.setup()
  const { inspection, report } = createFingerprintFixture()
  const unreadable = { ...report, id: "44444444-4444-4444-8444-444444444444", channel_name: "Second channel" }
  const tied = { ...report, id: "66666666-6666-4666-8666-666666666666", channel_name: "Tied channel" }
  const archived = {
    ...report, id: "55555555-5555-4555-8555-555555555555", channel_name: "Archived channel",
    plan_name: "模型指纹采样 · 48 × 5",
  }
  const archivedPrimary = {
    ...inspection.reference.references[0], model: "Archived baseline", library_version: "1", plan_name: archived.plan_name,
    probes: inspection.reference.probes.map(probe => probe.category === "decision_strategy" ? { ...probe, category: "preferences" } : probe),
  }
  const inspectFingerprintReport = vi.fn(async (id: string, _record: boolean) => {
    if (id === unreadable.id) throw new Error("report unavailable")
    if (id === tied.id) return {
      ...inspection, report_id: tied.id,
      candidates: inspection.candidates.map(candidate => ({ ...candidate, rank: 1, similarity: 100 })),
    }
    if (id === archived.id) return {
      ...inspection, report_id: archived.id, reference: { ...archivedPrimary, references: [archivedPrimary] },
      candidates: [{ ...inspection.candidates[0], model: archivedPrimary.model, similarity: 77.5 }],
    }
    return inspection
  })
  const client = {
    getModelFingerprint: async () => inspection.reference,
    getReports: async () => ({ schema_version: 1 as const, reports: [report, unreadable, tied, archived] }),
    inspectFingerprintReport,
  }
  render(<I18nextProvider i18n={createAppI18n("zh-CN")}>
    <FingerprintWorkspace client={client} onOpenPlans={vi.fn()} />
  </I18nextProvider>)

  const toggle = screen.getByRole("button", { name: "对比矩阵" })
  expect(toggle).toHaveAttribute("aria-pressed", "false")
  expect(inspectFingerprintReport).not.toHaveBeenCalled()
  await user.click(toggle)
  const matrix = await screen.findByRole("table", { name: "对比矩阵" })
  expect(toggle).toHaveAttribute("aria-pressed", "true")
  expect(within(matrix).getByRole("columnheader", { name: /Example model/ })).toBeVisible()
  expect(within(matrix).getByRole("columnheader", { name: /Second model/ })).toBeVisible()
  const rows = within(matrix).getAllByRole("row")
  const score = await within(rows[1]).findByRole("button", { name: /First channel 与 Second model，80 \/ 100/ })
  expect(within(rows[1]).getByRole("img", { name: "与 Second model 的分项相似度" })).toBeVisible()
  expect(rows[1]).toHaveTextContent("部分样本")
  expect(rows[2]).toHaveTextContent("无法读取对比结果")
  expect(inspectFingerprintReport.mock.calls).toEqual([[report.id, false], [unreadable.id, false], [tied.id, false]])
  expect(within(rows[1]).getByText("100 / 100")).toHaveClass("text-outcome-pass")
  expect(within(score).getByText("80 / 100")).not.toHaveClass("text-outcome-pass")
  for (const tiedCell of within(rows[3]).getAllByRole("button")) {
    expect(within(tiedCell).getByText(/\/ 100$/)).toHaveClass("text-outcome-pass")
  }

  const secondColumn = within(matrix).getByRole("columnheader", { name: /Second model/ })
  const firstRowHeader = within(rows[1]).getByRole("rowheader")
  const secondRowCells = within(rows[2]).getAllByRole("cell")
  await user.hover(score)
  expect(score.closest("td")).toHaveAttribute("data-intersection", "true")
  expect(firstRowHeader).toHaveAttribute("data-crosshair", "true")
  expect(secondColumn).toHaveAttribute("data-crosshair", "true")
  expect(secondRowCells[1]).toHaveAttribute("data-crosshair", "true")
  expect(secondRowCells[0]).not.toHaveAttribute("data-crosshair")
  await user.hover(toggle)
  expect(score.closest("td")).not.toHaveAttribute("data-intersection")
  expect(secondColumn).not.toHaveAttribute("data-crosshair")

  await user.click(score)
  const dialog = await screen.findByRole("dialog", { name: "First channel 与 Second model" })
  expect(dialog).toHaveAttribute("data-side", "center")
  expect(within(dialog).getByRole("region", { name: "雷达图维度说明" })).toBeVisible()
  expect(within(dialog).getAllByText("1/12 题 · 100%")).toHaveLength(2)
  expect(within(dialog).getAllByText("0/10 题 · 0%")).toHaveLength(4)
  expect(within(dialog).getByText("模型如何处理空值、重复值、日期截止和精度等边界情况。")).toBeVisible()
  await user.keyboard("{Escape}")
  await waitFor(() => expect(score).toHaveFocus())
  expect(toggle).toHaveAttribute("aria-pressed", "true")
  await user.keyboard("{Enter}")
  await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "查看探针明细" }))
  await waitFor(() => expect(toggle).toHaveFocus())
  expect(toggle).toHaveAttribute("aria-pressed", "false")
  expect(screen.getByRole("region", { name: "与 Second model 的分项相似度" })).toBeVisible()
  expect(inspectFingerprintReport).toHaveBeenCalledTimes(3)

  await user.click(toggle)
  await user.click(screen.getByRole("combobox", { name: "探针题集版本" }))
  await user.click(await screen.findByRole("option", { name: "题集 V1" }))
  expect(await within(matrix).findByRole("button", { name: /Archived channel 与 Archived baseline，77.5 \/ 100/ })).toBeVisible()
  expect(within(matrix).queryByRole("columnheader", { name: /Second model/ })).toBeNull()
  expect(inspectFingerprintReport.mock.calls.at(-1)).toEqual([archived.id, false])
})

it("exports every report from the selected matrix, including rows on other pages", async () => {
  const user = userEvent.setup()
  const { inspection, report } = createFingerprintFixture()
  const reports = Array.from({ length: 9 }, (_, index) => ({
    ...report, id: `01010101-0101-4101-8101-${String(index + 1).padStart(12, "0")}`, channel_name: `Export channel ${index + 1}`,
  }))
  const archived = { ...report, plan_name: "模型指纹采样 · 48 × 5", channel_name: "Different probe set" }
  const inspectFingerprintReport = vi.fn(async (reportID: string, _record: boolean) => ({ ...inspection, report_id: reportID }))
  const saveReportExport = vi.fn(async (_filename: string, _mediaType: string, _data: string, _locale: string) => true)
  const client = {
    getModelFingerprint: async () => inspection.reference,
    getReports: async () => ({ schema_version: 1 as const, reports: [...reports, archived] }),
    inspectFingerprintReport, saveReportExport, copyReportPNG: vi.fn(),
  }
  render(<I18nextProvider i18n={createAppI18n("zh-CN")}>
    <FingerprintWorkspace client={client} onOpenPlans={vi.fn()} />
  </I18nextProvider>)

  await user.click(screen.getByRole("button", { name: "对比矩阵" }))
  const exportButton = await screen.findByRole("button", { name: "报告导出" })
  await waitFor(() => expect(exportButton).toBeEnabled())
  await user.click(exportButton)
  const watermark = await screen.findByRole("textbox", { name: "导出水印" })
  await user.clear(watermark)
  await user.type(watermark, "Matrix export")
  await user.click(screen.getByRole("button", { name: "JSON" }))
  await waitFor(() => expect(saveReportExport).toHaveBeenCalledTimes(1))
  const [filename, mediaType, content, locale] = saveReportExport.mock.calls[0]
  expect(filename).toMatch(/^llm-test-studio-fingerprint-matrix-v2-.*\.json$/)
  expect(mediaType).toBe("application/json")
  expect(locale).toBe("zh-CN")
  const payload = JSON.parse(Buffer.from(content, "base64").toString("utf8"))
  expect(payload.kind).toBe("fingerprint_matrix")
  expect(payload.watermark).toBe("Matrix export")
  expect(payload).not.toHaveProperty("scoring_rule")
  expect(payload.references.map((reference: { model: string }) => reference.model)).toEqual(["Example model", "Second model"])
  expect(payload.rows.map((row: { id: string }) => row.id)).toEqual(reports.map(item => item.id))
  expect(payload.rows[8].comparison).toMatchObject({ complete: false, valid_samples: 3, target_samples: 240 })
  expect(inspectFingerprintReport.mock.calls).toEqual(reports.map(item => [item.id, false]))

  await user.click(screen.getByRole("button", { name: "HTML" }))
  await waitFor(() => expect(saveReportExport).toHaveBeenCalledTimes(2))
  const html = new DOMParser().parseFromString(Buffer.from(saveReportExport.mock.calls[1][2], "base64").toString("utf8"), "text/html")
  expect(html.title).toBe("指纹对比矩阵报告")
  expect(html.querySelectorAll("tbody tr")).toHaveLength(reports.length)
  expect(html.querySelectorAll("td svg[role=img]")).toHaveLength(reports.length * 2)
  expect(html.querySelector("tbody tr:last-child")?.textContent).toContain("Export channel 9")
  expect(html.querySelector("tbody tr td button")).toBeNull()
})

it("copies the full fingerprint matrix as one PNG with one header and no folded columns", async () => {
  const user = userEvent.setup()
  const { inspection, report } = createFingerprintFixture()
  const references = Array.from({ length: 7 }, (_, index) => ({
    ...inspection.reference.references[0], model: `Reference ${index + 1}`,
  }))
  const library = { ...inspection.reference, references }
  const reports = Array.from({ length: 9 }, (_, index) => ({
    ...report, id: `01010101-0101-4101-8101-${String(index + 1).padStart(12, "0")}`, channel_name: `Channel ${index + 1}`,
  }))
  const copyReportPNG = vi.fn(async (_data: string) => {})
  const client = {
    getModelFingerprint: async () => library,
    getReports: async () => ({ schema_version: 1 as const, reports }),
    inspectFingerprintReport: async (reportID: string) => ({ ...inspection, report_id: reportID, reference: library }),
    saveReportExport: vi.fn(), copyReportPNG,
  }
  const captures: HTMLElement[] = []
  const fontEmbedding = vi.spyOn(await import("html-to-image"), "getFontEmbedCSS").mockResolvedValue("")
  const capture = vi.spyOn(await import("@/features/reports/visual-report-export"), "captureReportCanvas")
    .mockImplementation(async element => {
      captures.push(element)
      const canvas = document.createElement("canvas")
      canvas.width = Number.parseInt(element.style.width, 10) * 2
      canvas.height = element.scrollHeight * 2
      return canvas
    })
  const assemble = vi.spyOn(await import("@/features/reports/report-png-stack"), "reportCanvasesToPNG")
    .mockImplementation(async pages => {
      for await (const page of pages) expect(page.width).toBeGreaterThan(0)
      return new Blob(["matrix"], { type: "image/png" })
    })
  try {
    render(<I18nextProvider i18n={createAppI18n("zh-CN")}>
      <FingerprintWorkspace client={client} onOpenPlans={vi.fn()} />
    </I18nextProvider>)
    await user.click(screen.getByRole("button", { name: "对比矩阵" }))
    const exportButton = await screen.findByRole("button", { name: "报告导出" })
    await waitFor(() => expect(exportButton).toBeEnabled())
    const matrix = screen.getByRole("table", { name: "对比矩阵" })
    const headers = within(matrix).getAllByRole("columnheader").map(header => header.textContent)
    await user.click(exportButton)
    await user.click(await screen.findByRole("button", { name: "复制 PNG" }))
    await waitFor(() => expect(copyReportPNG).toHaveBeenCalledWith("bWF0cml4"))

    const exportedHeaders = captures.flatMap(element => [...element.querySelectorAll("thead th")])
    expect(exportedHeaders.map(header => header.textContent)).toEqual(headers)
    const exportedRows = captures.flatMap(element => [...element.querySelectorAll("tbody tr")])
    expect(exportedRows.map(row => row.querySelector("th span")?.textContent)).toEqual(reports.map(item => item.channel_name))
    expect(exportedRows.map(row => row.querySelectorAll("td").length)).toEqual(reports.map(() => references.length))
    expect(captures.flatMap(element => [...element.querySelectorAll("h1")])).toHaveLength(1)
    expect(captures.map(element => element.querySelector("header")?.textContent).join("")).not.toMatch(/第 \d+ \/ \d+ 页/)
  } finally {
    fontEmbedding.mockRestore()
    capture.mockRestore()
    assemble.mockRestore()
  }
})


it("renders and exports V4 matrix provenance and identifies the recorded reference model", async () => {
  const user = userEvent.setup()
  const { report } = createFingerprintFixture()
  const planName = "模型指纹采样 V4 · 96 × 10"
  const probes = Array.from({ length: 96 }, (_, index) => ({
    id: `01010101-0101-4101-8101-${String(index + 1).padStart(12, "0")}`,
    name: `Probe ${index + 1}`, category: "preferences", prompt: "Prompt", counts: [10, 0, 0, 0, 0],
  }))
  const collected = {
    schema_version: 1, protocol: "openai-chat", suite_id: MODEL_FINGERPRINT_SUITE_ID,
    plan_name: planName, library_version: "4", endpoint: "https://example.test",
    samples_per_probe: 10, reference_samples_per_probe: 10, reference_samples: 960, reference_batches: 1, probes,
  }
  const deepseek = { ...collected, model: "deepseek-flash", documented_version: "DeepSeek Flash" }
  const inherited = {
    ...deepseek, reference_samples_per_probe: 5, reference_samples: 480, reference_source_version: "3",
    probes: probes.map(probe => ({ ...probe, counts: [5, 0, 0, 0, 0] })),
  }
  const kimi = { ...collected, model: "kimi-k3", documented_version: "Kimi K3" }
  const glm = { ...collected, model: "glm-5.4", documented_version: "GLM-5.4" }
  const library = parseFingerprintLibrary({
    ...deepseek, references: [deepseek, kimi, glm],
    builtin_references: [deepseek, kimi, glm].map(({ model }) => ({ model, source_version: "3", reference_samples: 480 })),
    builtin_pairs: [
      { left_model: deepseek.model, right_model: kimi.model, similarity: 80, category_similarity: [{ category: "preferences", score: 80 }] },
    ],
  })
  const rows = [kimi.model, glm.model, "Relay"].map((model, index) => ({
    ...report, plan_name: planName, channel_name: model, model_name: model,
    id: `01010101-0101-4101-8101-${String(index + 101).padStart(12, "0")}`,
  }))
  const inspect = vi.fn(async (id: string) => {
    const row = rows.find(item => item.id === id)!
    const recordedModel = row.channel_name === "Relay" ? undefined : row.channel_name
    const primary = recordedModel ? inherited : deepseek
    const references = [primary, kimi, glm]
    const highestScore = recordedModel === kimi.model ? 90 : recordedModel === glm.model ? 74.9 : 74.96
    const candidates = references.filter(reference => reference.model !== recordedModel).map((reference, index) => ({
      model: reference.model, reference_samples: reference.reference_samples, rank: index + 1, similarity: highestScore - index,
      sampling_mode: "standard", category_similarity: [{ category: "preferences", score: highestScore - index }],
    }))
    return parseFingerprintInspection({
      schema_version: 1, report_id: id, compatible: true, complete: true, official: Boolean(recordedModel),
      recorded: Boolean(recordedModel), recorded_model: recordedModel, can_record: false, valid_samples: 960,
      probe_counts: Object.fromEntries(probes.map(probe => [probe.id, probe.counts])),
      reference: { ...primary, references }, candidates,
    })
  })
  const saveReportExport = vi.fn(async (_filename: string, _mediaType: string, _data: string, _locale: string) => true)
  render(<I18nextProvider i18n={createAppI18n("zh-CN")}>
    <FingerprintWorkspace client={{ getModelFingerprint: async () => library, inspectFingerprintReport: inspect,
      getReports: async () => ({ schema_version: 1, reports: rows }), saveReportExport }} onOpenPlans={vi.fn()} />
  </I18nextProvider>)

  await user.click(screen.getByRole("button", { name: "对比矩阵" }))
  const matrix = await screen.findByRole("table", { name: "对比矩阵" })
  const [, kimiRow, glmRow, relayRow] = within(matrix).getAllByRole("row")
  const inheritedLabel = "V3 沿用 · 480 / 960 条"
  const collectedLabel = "V4 参考 · 960 / 960 条"
  const recordedLabel = "已加入官方指纹"
  const kimiScore = await within(kimiRow).findByRole("button", { name: /kimi-k3 与 deepseek-flash/ })
  expect(kimiRow).toHaveTextContent("有效响应 960 / 960")
  expect(kimiRow).toHaveTextContent("预览相似度")
  expect(within(kimiRow).getAllByRole("cell")[1]).toHaveTextContent(recordedLabel)
  expect(within(glmRow).getAllByRole("cell")[2]).toHaveTextContent(recordedLabel)
  expect(kimiRow).not.toHaveTextContent("官方参考样本尚未采齐")
  expect(glmRow).not.toHaveTextContent("官方参考样本尚未采齐")
  expect(kimiScore).toHaveAccessibleDescription(new RegExp(inheritedLabel))
  expect(within(kimiRow).getAllByRole("cell")[1]).toHaveTextContent(collectedLabel)
  expect(relayRow).not.toHaveTextContent("预览相似度")
  expect(relayRow).not.toHaveTextContent(inheritedLabel)
  expect(relayRow).not.toHaveTextContent(collectedLabel)
  expect(screen.queryByText(/逐题比较答案分布/)).toBeNull()
  const scoringRule = "逐题比较答案分布，得分为 100 ×（1 − 平均 Jensen–Shannon 距离）。每行最高分以显示值为准，低于 75 分用警告色，达到 75 分用绿色。预览分仅供参考。"
  const warning = within(glmRow).getByText("74.9 / 100")
  expect(warning).toHaveClass("text-warning-strong")
  expect(warning.closest("button")).toHaveAccessibleDescription(/最高分低于 75 分/)
  expect(within(glmRow).getByText("73.9 / 100")).not.toHaveClass("text-warning-strong")
  expect(within(relayRow).getByText("75 / 100")).toHaveClass("text-outcome-pass")
  await user.click(kimiScore)
  const detail = await screen.findByRole("dialog")
  expect(detail).toHaveTextContent("预览相似度 · 90 / 100")
  expect(detail).toHaveTextContent(inheritedLabel)
  await user.keyboard("{Escape}")

  await user.click(screen.getByRole("button", { name: "报告导出" }))
  await user.click(await screen.findByRole("button", { name: "JSON" }))
  await waitFor(() => expect(saveReportExport).toHaveBeenCalledTimes(1))
  const exported = JSON.parse(Buffer.from(saveReportExport.mock.calls[0][2], "base64").toString("utf8"))
  expect(exported.scoring_rule).toBe(scoringRule)
  expect(exported.rows[0].comparison).toMatchObject({
    preview: true, recorded_model: kimi.model, valid_samples: 960, target_samples: 960,
    references: [
      { model: deepseek.model, reference_samples: 480, reference_source_version: "3" },
      { model: kimi.model, reference_samples: 960, reference_source_version: "4" },
      { model: glm.model, reference_samples: 960, reference_source_version: "4" },
    ],
  })
  expect(exported.rows[1].comparison).toMatchObject({ preview: true, recorded_model: glm.model })
  expect(exported.rows[2].comparison.preview).toBe(false)

  await user.click(screen.getByRole("button", { name: "HTML" }))
  await waitFor(() => expect(saveReportExport).toHaveBeenCalledTimes(2))
  const html = new DOMParser().parseFromString(Buffer.from(saveReportExport.mock.calls[1][2], "base64").toString("utf8"), "text/html")
  const [exportedKimi, exportedGLM, exportedRelay] = html.querySelectorAll<HTMLTableRowElement>("tbody tr")
  expect(html.querySelector("article header")?.textContent).toContain(scoringRule)
  expect(within(exportedGLM).getByText("74.9 / 100").classList.contains("text-warning-strong")).toBe(true)
  expect(within(exportedRelay).getByText("75 / 100").classList.contains("text-outcome-pass")).toBe(true)
  expect(exportedKimi.textContent).toContain("预览相似度")
  expect(exportedKimi.querySelectorAll("td")[1].textContent).toContain(recordedLabel)
  expect(exportedKimi.querySelectorAll("td")[1].textContent).toContain(collectedLabel)
  expect(exportedGLM.querySelectorAll("td")[2].textContent).toContain(recordedLabel)
  expect(exportedRelay.textContent).not.toContain("预览相似度")
  expect(exportedRelay.textContent).not.toContain(collectedLabel)

  const fontEmbedding = vi.spyOn(await import("html-to-image"), "getFontEmbedCSS").mockResolvedValue("")
  const capture = vi.spyOn(await import("@/features/reports/visual-report-export"), "captureReportCanvas")
    .mockImplementation(async element => {
      expect(element).toHaveTextContent(scoringRule)
      expect(element).toHaveTextContent("预览相似度")
      expect(within(element).getAllByText(recordedLabel)).toHaveLength(2)
      const canvas = document.createElement("canvas")
      canvas.width = Number.parseInt(element.style.width, 10) * 2
      canvas.height = element.scrollHeight * 2
      return canvas
    })
  const assemble = vi.spyOn(await import("@/features/reports/report-png-stack"), "reportCanvasesToPNG")
    .mockImplementation(async pages => {
      for await (const page of pages) expect(page.width).toBeGreaterThan(0)
      return new Blob(["matrix"], { type: "image/png" })
    })
  try {
    await user.click(screen.getByRole("button", { name: "PNG" }))
    await waitFor(() => expect(saveReportExport).toHaveBeenCalledTimes(3))
    expect(capture).toHaveBeenCalledTimes(1)
    expect(saveReportExport.mock.calls[2][1]).toBe("image/png")
  } finally {
    fontEmbedding.mockRestore()
    capture.mockRestore()
    assemble.mockRestore()
  }

  await user.keyboard("{Escape}")
  await user.click(screen.getByRole("button", { name: "内置指纹对比" }))
  const builtin = await screen.findByRole("table", { name: "内置指纹对比" })
  expect(screen.queryByText(/逐题比较答案分布/)).toBeNull()
  expect(screen.getByText("题集 V3")).toBeVisible()
  expect(within(builtin).getByRole("columnheader", { name: /kimi-k3.*V3 内置 · 480 条/ })).toBeVisible()
  expect(within(builtin).queryByText(collectedLabel)).toBeNull()
})
