import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { I18nextProvider } from "react-i18next"
import { expect, it, vi } from "vitest"

import { createAppI18n } from "@/i18n/i18n"
import { protocolReportFixture, reportID } from "@/test/protocol-report-fixture"
import {
  emptyCaseMatrix, type CaseMatrix, type CaseMatrixExportSnapshot, type MatrixColumn,
  type ReadCaseMatrix, type ReadCaseMatrixExport, type SaveCaseMatrixJSON,
} from "./case-matrix-data"
import { CaseMatrixWorkspace } from "./case-matrix-workspace"

const visualExport = vi.hoisted(() => vi.fn(async (_report: CaseMatrixExportSnapshot, format: "html" | "png" | "pdf") => {
  const mediaType = { html: "text/html; charset=utf-8", png: "image/png", pdf: "application/pdf" }[format]
  return { filename: `matrix.${format}`, mediaType, blob: new Blob(["visual"], { type: mediaType }) }
}))
vi.mock("./case-matrix-visual-export", () => ({ exportCaseMatrixVisual: visualExport }))

it("makes room for channel columns until a result is selected and lets the user switch header orientation", async () => {
  const width = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1360)
  try {
    const user = userEvent.setup()
    const columns: MatrixColumn[] = Array.from({ length: 17 }, (_, index) => {
      const id = reportID(index + 100)
      return { id, channel_id: id, name: `Channel ${index + 1}`, tested: 0, total: 1 }
    })
    const matrix: CaseMatrix = {
      ...emptyCaseMatrix,
      channels: columns,
      columns,
      total_rows: 1,
      rows: [{
        id: reportID(6), key: "matrix-case", name: "Example Case", dimension: "",
        cells: columns.map((_, index) => ({ status: index === 10 ? "passed" : "no_record", change: "" })),
      }],
    }
    const read = vi.fn(async () => matrix)
    render(<I18nextProvider i18n={createAppI18n("zh-CN")}><CaseMatrixWorkspace
      read={read} getDetail={vi.fn()} archiveRevision={null}
      onBack={vi.fn()} renderReport={() => null}
    /></I18nextProvider>)

    const table = await screen.findByRole("table", { name: "跨渠道" })
    const filters = within(screen.getByRole("group", { name: "矩阵筛选" }))
    expect(filters.getByRole("searchbox", { name: "搜索 Case 名称或 ID" })).toBeVisible()
    expect(filters.getByRole("combobox", { name: "来源套件" })).toBeVisible()
    const toggle = screen.getByRole("button", { name: "竖排表头" })
    expect(toggle).toHaveAttribute("aria-pressed", "true")
    const verticalWidth = 220 + columns.length * 56
    expect(table).toHaveStyle({ width: `${verticalWidth}px` })
    expect(screen.queryByRole("complementary", { name: "结果详情" })).not.toBeInTheDocument()

    await user.click(toggle)
    expect(toggle).toHaveAttribute("aria-pressed", "false")
    expect(table).toHaveStyle({ width: `${220 + 10 * 108}px` })
    expect(screen.getByText("渠道 1–10 / 17")).toBeVisible()
    expect(within(table).queryByRole("button", { name: "Channel 11 · 查看渠道历史" })).not.toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: "下一组渠道" }))
    expect(screen.getByText("渠道 11–17 / 17")).toBeVisible()
    expect(within(table).getByRole("button", { name: "Example Case · Channel 11 · 通过" })).toBeVisible()
    const result = within(table).getByRole("button", { name: /Example Case · Channel 11 ·/ })
    const resultColumn = within(table).getByRole("columnheader", { name: /Channel 11/ })
    const columnSurface = table.querySelectorAll("colgroup > col")[result.closest("td")?.cellIndex ?? -1]
    await user.hover(result)
    expect(resultColumn).toHaveAttribute("data-column-hovered", "true")
    expect(columnSurface).toHaveClass("bg-surface-hover")
    await user.unhover(result)
    expect(resultColumn).not.toHaveAttribute("data-column-hovered")
    expect(columnSurface).not.toHaveClass("bg-surface-hover")
    expect(read).toHaveBeenCalledOnce()
    await user.click(toggle)
    expect(table).toHaveStyle({ width: `${verticalWidth}px` })

    const caseLabel = within(table).getByRole("button", { name: "查看 Example Case 的历史" })
    await user.hover(caseLabel)
    expect(await screen.findByRole("tooltip", { name: /Example Case/ })).toHaveTextContent("matrix-case")
    await user.unhover(caseLabel)

    const cell = within(table).getByRole("button", { name: "Example Case · Channel 1 · 缺测 · 所选时间范围内无记录" })
    await user.click(cell)
    const inspector = screen.getByRole("complementary", { name: "结果详情" })
    expect(inspector).toHaveTextContent("所选时间范围内无记录")
    await user.click(within(inspector).getByRole("button", { name: "关闭" }))
    expect(screen.queryByRole("complementary", { name: "结果详情" })).not.toBeInTheDocument()
    await waitFor(() => expect(cell).toHaveFocus())
  } finally {
    width.mockRestore()
  }
})

function exhibit() {
  const channel = { id: reportID(101), channel_id: reportID(101), name: "Channel A", tested: 1, total: 1 }
  const detail = protocolReportFixture()
  const row = {
    id: detail.entries[0].cases[0].case_id, key: "case-key", name: "Searchable Case", dimension: "",
    cells: [{
      status: "passed" as const, change: "" as const, at: "2026-11-26T03:00:00Z",
      report_id: detail.report.id, run_id: detail.report.run_id, entry_id: detail.entries[0].entry_id,
      entry_name: detail.entries[0].name, upstream_model: "test-model", revision: 1,
    }],
  }
  const model = { id: reportID(102), name: "test-model" }
  const data: CaseMatrix = {
    ...emptyCaseMatrix, scopes: [{ model, protocol: "openai-chat" }], model_id: model.id, protocol: "openai-chat",
    rows: [row], total_rows: 1, columns: [channel], channels: [channel],
  }
  return { data, detail }
}

it("exports and copies the current filters and resolved history baseline without either page offset", async () => {
  const { data } = exhibit()
  const user = userEvent.setup()
  const earlier = reportID(135)
  const runColumns = [earlier, reportID(136)].map(id => ({
    ...data.columns[0], id, at: "2026-11-26T03:00:00Z",
  }))
  const read = vi.fn<ReadCaseMatrix>(async request => {
    if (request.mode === "channels") return { ...data, more_rows: request.page === 0 }
    return {
      ...data, channel_id: data.channels[0].id, baseline_id: runColumns[0].id, columns: runColumns,
      more_runs: request.run_page === 0, rows: request.run_page > 0 ? [] : [
        { ...data.rows[0], cells: [...data.rows[0].cells, ...data.rows[0].cells] },
      ],
    }
  })
  const saveJSON = vi.fn<SaveCaseMatrixJSON>().mockResolvedValue(true)
  const readExport = vi.fn<ReadCaseMatrixExport>(async (request, watermark) => ({
    schema_version: 1, exported_at: "2026-11-26T03:00:00Z", watermark,
    filters: {
      mode: request.mode, protocol: request.protocol, period_days: request.period_days,
      search: request.search, differences: request.differences, baseline_id: request.baseline_id || undefined,
    },
    columns: data.columns, rows: data.rows,
  }))
  const saveReportExport = vi.fn(async () => true)
  const copyReportPNG = vi.fn(async () => undefined)
  render(<I18nextProvider i18n={createAppI18n("en-US")}><CaseMatrixWorkspace
    read={read} readExport={readExport} saveJSON={saveJSON} saveReportExport={saveReportExport} copyReportPNG={copyReportPNG}
    getDetail={vi.fn()} archiveRevision={0}
    onBack={vi.fn()} renderReport={() => null}
  /></I18nextProvider>)

  const trigger = screen.getByRole("button", { name: "Report export" })
  expect(trigger).toBeDisabled()
  await user.type(screen.getByRole("searchbox"), "Searchable")
  await waitFor(() => expect(trigger).toBeEnabled())
  await user.click(screen.getByRole("button", { name: "Next page" }))
  await waitFor(() => expect(read).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1 })))
  await waitFor(() => expect(trigger).toBeEnabled())
  await user.click(trigger)
  const exportPanel = within(await screen.findByRole("dialog", { name: "Report export" }))
  const watermark = exportPanel.getByPlaceholderText("rhzs")
  expect(watermark).toHaveValue("rhzs")
  await user.clear(watermark)
  await user.type(watermark, "Matrix QA")
  await user.click(exportPanel.getByRole("button", { name: "HTML" }))
  await waitFor(() => expect(saveReportExport).toHaveBeenCalledWith("matrix.html", "text/html; charset=utf-8", "dmlzdWFs", "en-US"))
  expect(readExport).toHaveBeenLastCalledWith(expect.objectContaining({
    mode: "channels", model_id: data.model_id, protocol: data.protocol, period_days: 30,
    page: 0, run_page: 0, search: "Searchable", case_id: "",
  }), "Matrix QA")
  await user.click(exportPanel.getByRole("button", { name: "PNG" }))
  await waitFor(() => expect(saveReportExport).toHaveBeenCalledWith("matrix.png", "image/png", "dmlzdWFs", "en-US"))
  expect(readExport).toHaveBeenLastCalledWith(expect.objectContaining({
    mode: "channels", page: 0, run_page: 0, search: "Searchable",
  }), "Matrix QA")
  await user.click(exportPanel.getByRole("button", { name: "Copy PNG" }))
  expect(await screen.findByText("Case matrix copied to the clipboard")).toBeInTheDocument()
  expect(copyReportPNG).toHaveBeenCalledExactlyOnceWith("dmlzdWFs")
  expect(saveReportExport).toHaveBeenCalledTimes(2)
  expect(readExport).toHaveBeenLastCalledWith(expect.objectContaining({
    mode: "channels", model_id: data.model_id, protocol: data.protocol, page: 0, run_page: 0, search: "Searchable",
  }), "Matrix QA")
  await user.keyboard("{Escape}")
  expect(trigger).toHaveFocus()

  await user.click(screen.getByRole("button", { name: "Channel history" }))
  await waitFor(() => expect(trigger).toBeEnabled())
  await user.click(screen.getByRole("checkbox", { name: "Changes only" }))
  await waitFor(() => expect(trigger).toBeEnabled())
  await user.click(screen.getByRole("button", { name: "Older runs" }))
  await waitFor(() => expect(read).toHaveBeenLastCalledWith(expect.objectContaining({ run_page: 1 })))
  await waitFor(() => expect(trigger).toBeEnabled())
  await user.click(trigger)
  const historyExport = within(await screen.findByRole("dialog", { name: "Report export" }))
  await user.click(historyExport.getByRole("button", { name: "JSON" }))
  await waitFor(() => expect(saveJSON).toHaveBeenLastCalledWith(expect.objectContaining({
    mode: "history", channel_id: data.channels[0].id, baseline_id: earlier, differences: true,
    page: 0, run_page: 0, search: "Searchable", case_id: "",
  }), "Matrix QA", "en-US"))
  await user.click(historyExport.getByRole("button", { name: "PDF" }))
  await waitFor(() => expect(saveReportExport).toHaveBeenLastCalledWith("matrix.pdf", "application/pdf", "dmlzdWFs", "en-US"))
  expect(readExport).toHaveBeenLastCalledWith(expect.objectContaining({
    mode: "history", channel_id: data.channels[0].id, baseline_id: earlier, differences: true,
    page: 0, run_page: 0, search: "Searchable",
  }), "Matrix QA")
  await user.click(historyExport.getByRole("button", { name: "Copy PNG" }))
  expect(await screen.findByText("Case matrix copied to the clipboard")).toBeInTheDocument()
  expect(copyReportPNG).toHaveBeenCalledTimes(2)
  expect(copyReportPNG).toHaveBeenLastCalledWith("dmlzdWFs")
  expect(saveReportExport).toHaveBeenCalledTimes(3)
  expect(readExport).toHaveBeenLastCalledWith(expect.objectContaining({
    mode: "history", channel_id: data.channels[0].id, baseline_id: earlier, differences: true,
    page: 0, run_page: 0, search: "Searchable",
  }), "Matrix QA")
})

it("retains the table and marks it busy while replacing a search result", async () => {
  const { data } = exhibit()
  const user = userEvent.setup()
  let finish!: (data: CaseMatrix) => void
  const read = vi.fn<ReadCaseMatrix>().mockResolvedValueOnce(data).mockImplementationOnce(() =>
    new Promise(resolve => { finish = resolve }))
  render(<I18nextProvider i18n={createAppI18n("zh-CN")}><CaseMatrixWorkspace
    read={read} getDetail={vi.fn()} archiveRevision={0} onBack={vi.fn()} renderReport={() => null}
  /></I18nextProvider>)
  const table = await screen.findByRole("table", { name: "跨渠道" })
  const search = screen.getByRole("searchbox")
  await user.type(search, "missing")
  await waitFor(() => expect(read).toHaveBeenCalledTimes(2))
  expect(screen.getByRole("table", { name: "跨渠道" })).toBe(table)
  expect(table).toHaveAttribute("aria-busy", "true")
  expect(search).toHaveFocus()
  act(() => finish({ ...data, total_rows: 0, rows: [] }))
  expect(await screen.findByText("当前筛选条件下没有 Case 结果。")).toBeVisible()
  expect(search).toHaveFocus()
})

it("opens the result summary without fetching the report and reuses a user-requested detail", async () => {
  const { data, detail } = exhibit()
  const user = userEvent.setup()
  const getDetail = vi.fn(async () => detail)
  render(<I18nextProvider i18n={createAppI18n("zh-CN")}><CaseMatrixWorkspace
    read={async () => data} getDetail={getDetail} archiveRevision={0} onBack={vi.fn()}
    renderReport={() => <div>Original document</div>}
  /></I18nextProvider>)
  await user.click(await screen.findByRole("button", { name: "Searchable Case · Channel A · 通过" }))
  expect(screen.getByRole("complementary", { name: "结果详情" })).toHaveTextContent("通过")
  expect(getDetail).not.toHaveBeenCalled()
  await user.click(screen.getByRole("button", { name: "查看请求详情" }))
  await waitFor(() => expect(getDetail).toHaveBeenCalledExactlyOnceWith(detail.report.id))
  await user.click(screen.getByRole("button", { name: "打开原报告" }))
  expect(await screen.findByText("Original document")).toBeVisible()
  expect(getDetail).toHaveBeenCalledTimes(1)
  await user.click(screen.getByRole("button", { name: "Case 矩阵" }))
  expect(await screen.findByRole("table", { name: "跨渠道" })).toBeVisible()
})

it("waits for the current matrix read and sends only the latest queued search", async () => {
  const { data } = exhibit()
  let finish!: (data: CaseMatrix) => void
  const read = vi.fn<ReadCaseMatrix>().mockResolvedValue(data).mockImplementationOnce(() =>
    new Promise(resolve => { finish = resolve }))
  render(<I18nextProvider i18n={createAppI18n("zh-CN")}><CaseMatrixWorkspace
    read={read} getDetail={vi.fn()} archiveRevision={0} onBack={vi.fn()} renderReport={() => null}
  /></I18nextProvider>)
  await waitFor(() => expect(read).toHaveBeenCalledTimes(1))
  const search = screen.getByRole("searchbox")
  for (const value of ["older term", "latest term"]) {
    fireEvent.change(search, { target: { value } })
    fireEvent.keyDown(search, { key: "Enter" })
  }
  expect(read).toHaveBeenCalledTimes(1)
  act(() => finish(data))
  await screen.findByRole("table", { name: "跨渠道" })
  expect(read.mock.calls.map(([request]) => request.search)).toEqual(["", "latest term"])
})

it("starts Case history on a channel with a record and exposes channel selection", async () => {
  const { data } = exhibit()
  const emptyColumn = { id: reportID(103), channel_id: reportID(103), name: "Empty Channel", tested: 0, total: 1 }
  const row = { ...data.rows[0], cells: [{ status: "no_record" as const, change: "" as const }, ...data.rows[0].cells] }
  const read = vi.fn<ReadCaseMatrix>(async request => request.case_id ?
    { ...emptyCaseMatrix, history: request.channel_id === data.columns[0].id ? data.rows[0].cells : [] } :
    { ...data, channels: [emptyColumn, ...data.channels], columns: [emptyColumn, ...data.columns], rows: [row] })
  const user = userEvent.setup()
  render(<I18nextProvider i18n={createAppI18n("zh-CN")}><CaseMatrixWorkspace
    read={read} getDetail={vi.fn()} archiveRevision={0} onBack={vi.fn()} renderReport={() => null}
  /></I18nextProvider>)
  await user.click(await screen.findByRole("button", { name: "查看 Searchable Case 的历史" }))
  const inspector = screen.getByRole("complementary", { name: "结果详情" })
  const channels = within(inspector).getByRole("combobox", { name: "渠道" })
  expect(channels).toHaveValue("Channel A")
  await waitFor(() => expect(read).toHaveBeenLastCalledWith(expect.objectContaining({ mode: "history", case_id: row.id, channel_id: data.columns[0].id })))
  await user.click(channels)
  await user.click(await screen.findByRole("option", { name: "Empty Channel" }))
  await waitFor(() => expect(read).toHaveBeenLastCalledWith(expect.objectContaining({ case_id: row.id, channel_id: emptyColumn.id })))
})
