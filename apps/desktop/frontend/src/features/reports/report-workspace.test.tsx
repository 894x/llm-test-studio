import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { Buffer } from "node:buffer"
import { I18nextProvider } from "react-i18next"
import { describe, expect, it, vi } from "vitest"

import { createAppI18n } from "@/i18n/i18n"
import { TooltipProvider } from "@/components/ui/tooltip"
import { ReportWorkspace } from "./report-workspace"
import { parseReportDetail, type ReportDetail, type ReportResult, type ReportSnapshot } from "./data"
import { exportVisualReport, type VisualReportFormat } from "./visual-report-export"
import type { QuickPerformanceSLOAssessment } from "@/features/quick-test/data"
import type { JSONValue } from "@/features/protocols/types"
import { protocolReportFixture, protocolReportSnapshot, reportID } from "@/test/protocol-report-fixture"
import { performanceOverviewFixture } from "@/test/performance-overview-fixture"
import { FINGERPRINT_RUN_VERSIONS, parseFingerprintInspection } from "@/features/fingerprint/data"

describe("ReportWorkspace", () => {
  it.each([480, 960])("exports a V4 comparison with %i actual baseline responses", async baseline => {
    const user = userEvent.setup()
    const detail = protocolReportFixture()
    const snapshot = protocolReportSnapshot(detail)
    snapshot.reports[0].plan_name = "模型指纹采样 V4 · 96 × 10"
    const probes = Array.from({ length: 96 }, (_, index) => ({
      id: reportID(index + 100), name: `Probe ${index + 1}`, prompt: "Prompt",
      category: "preferences", counts: [baseline / 96, 0, 0, 0, 0],
    }))
    const primary = {
      schema_version: 1, protocol: "openai-chat", library_version: "4", model: "kimi-k3.1-pro",
      documented_version: "Kimi", endpoint: "https://example.test", plan_name: snapshot.reports[0].plan_name,
      suite_id: FINGERPRINT_RUN_VERSIONS.find(item => item.label === "V4")!.suiteID,
      samples_per_probe: 10, reference_samples_per_probe: baseline / 96, reference_samples: baseline,
      reference_batches: 1, ...(baseline === 480 ? { reference_source_version: "3" } : {}), probes,
    }
    const inspection = parseFingerprintInspection({
      schema_version: 1, report_id: detail.report.id,
      compatible: true, official: false, complete: true, recorded: false, can_record: false,
      valid_samples: 960, probe_counts: Object.fromEntries(probes.map(probe => [probe.id, [10, 0, 0, 0, 0]])),
      candidates: [{ model: primary.model, rank: 1, similarity: 90, reference_samples: baseline,
        sampling_mode: "reasoning_low", category_similarity: [{ category: "preferences", score: 90 }] }],
      reference: { ...primary, references: [primary] },
    })
    const source = baseline === 480 ? "V3 沿用 · 480 / 960 条" : "V4 参考 · 960 / 960 条"
    const label = baseline === 480 ? "预览相似度" : "相似度"
    const renderExport = vi.fn(async (element: HTMLElement) => {
      expect(element).toHaveTextContent(source)
      expect(within(element).getByText(label, { selector: "th" })).toBeInTheDocument()
      expect(element).toHaveTextContent("有效响应 960 / 960")
      return { filename: "report.png", mediaType: "image/png", blob: new Blob(["png"], { type: "image/png" }) }
    })
    const saveReportExport = vi.fn(async () => true)
    render(<I18nextProvider i18n={createAppI18n("zh-CN")}>
      <ReportWorkspace snapshot={snapshot} getDetail={vi.fn()} inspectFingerprint={async () => inspection}
        exportReport={vi.fn()} saveReportExport={saveReportExport} copyReportPNG={vi.fn()} exportVisualReport={renderExport} />
    </I18nextProvider>)
    await user.click(screen.getByRole("button", { name: "查看报告：指纹报告" }))
    expect(await screen.findByText(source, { exact: false })).toBeVisible()
    await user.click(screen.getByRole("button", { name: "报告导出" }))
    await user.click(await screen.findByRole("button", { name: "PNG" }))
    await waitFor(() => expect(saveReportExport).toHaveBeenCalledTimes(1))
  })

  it.each([
    ["catalog", "2"],
    ["history", "1"],
  ] as const)("exports and copies a fingerprint report opened from %s with probe set V%s", async (entrypoint, version) => {
    const user = userEvent.setup()
    const detail = protocolReportFixture()
    const snapshot = protocolReportSnapshot(detail)
    snapshot.reports[0].plan_name = version === "1" ? "模型指纹采样 · 48 × 5" : "模型指纹采样 V2 · 48 × 5"
    const quotas = version === "1"
      ? { preferences: 8, wording: 8, boundaries: 8, instructions: 8, code: 8, reasoning: 8 }
      : { preferences: 12, wording: 10, boundaries: 10, decision_strategy: 6, instructions: 4, code: 3, reasoning: 3 }
    const categories = Object.keys(quotas)
    const probeCategories = Object.entries(quotas).flatMap(([category, count]) => Array<string>(count ?? 0).fill(category))
    const probes = Array.from({ length: 48 }, (_, index) => ({
      id: reportID(index + 100), name: `Probe ${index + 1}`, category: probeCategories[index],
      prompt: "Prompt", counts: [0, 20, 0, 0, 0] as const,
    }))
    const categoryScores = categories.map(category => ({ category, score: 87.5 }))
    const primary = {
      schema_version: 1, protocol: "openai-chat",
      suite_id: version === "1" ? "fc225780-2bd0-5b50-9d8e-a5e19ffa7f66" : FINGERPRINT_RUN_VERSIONS.find(item => item.label === "V2")!.suiteID,
      model: "deepseek-flash", documented_version: "1", endpoint: "https://example.test", plan_name: snapshot.reports[0].plan_name,
      library_version: version, samples_per_probe: 5, reference_samples_per_probe: 20, reference_samples: 960, reference_batches: 4,
      reference_consistency: categoryScores, probes,
    }
    const inspection = parseFingerprintInspection({
      schema_version: 1, report_id: detail.report.id,
      ...(version === "2" ? { note: "渠道回归 <基线>" } : {}),
      compatible: true, official: false, complete: true, recorded: false, can_record: false,
      valid_samples: 240, probe_counts: Object.fromEntries(probes.map(probe => [probe.id, [0, 5, 0, 0, 0] as const])),
      candidates: [
        { model: "kimi-k3.1-pro", rank: 1, similarity: 95, reference_samples: 240, sampling_mode: "reasoning_low", category_similarity: categories.map(category => ({ category, score: 95 })) },
        { model: "deepseek-flash", rank: 2, similarity: 87.5, reference_samples: 960, sampling_mode: "thinking_disabled", category_similarity: categoryScores },
      ],
      reference: {
        ...primary, references: [primary, {
          ...primary, model: "kimi-k3.1-pro", reference_samples_per_probe: 5, reference_samples: 240,
          reference_batches: 1, reference_consistency: undefined,
        }],
      },
    })
    const inspectFingerprint = vi.fn(async () => inspection)
    const getDetail = vi.fn(async () => parseReportDetail({ ...detail, summary: snapshot.reports[0] }))
    const exportReport = vi.fn()
    const saveReportExport = vi.fn(async (_name: string, _type: string, _data: string) => true)
    const copyReportPNG = vi.fn(async (_data: string) => {})
    const renderExport = vi.fn(async (element: HTMLElement, format: VisualReportFormat, id: string) => {
      if (format === "html") return exportVisualReport(element, format, id)
      expect(element.querySelectorAll("figure")).toHaveLength(2)
      expect(element).toHaveTextContent("最相似的模型kimi-k3.1-pro")
      const mediaType = format === "png" ? "image/png" : "application/pdf"
      return { filename: `report.${format}`, mediaType, blob: new Blob([format], { type: mediaType }) }
    })
    render(<I18nextProvider i18n={createAppI18n("zh-CN")}>
      <ReportWorkspace snapshot={entrypoint === "history" ? { schema_version: 1, reports: [] } : snapshot}
        preferredReportID={entrypoint === "history" ? detail.report.id : undefined}
        getDetail={getDetail} inspectFingerprint={inspectFingerprint}
        exportReport={exportReport} saveReportExport={saveReportExport} copyReportPNG={copyReportPNG} exportVisualReport={renderExport} />
    </I18nextProvider>)

    if (entrypoint === "catalog") {
      expect(inspectFingerprint).not.toHaveBeenCalled()
      await user.click(screen.getByRole("button", { name: "查看报告：指纹报告" }))
    }
    const summary = await screen.findByRole("region", { name: "模型相似度" })
    if (version === "2") expect(screen.getByText("渠道回归 <基线>")).toBeInTheDocument()
    else expect(screen.queryByText("备注", { exact: true })).not.toBeInTheDocument()
    expect(summary).toHaveTextContent("最相似的模型kimi-k3.1-pro")
    const ranking = within(summary).getByRole("table", { name: "候选模型排名" })
    const rows = within(ranking).getAllByRole("row")
    expect(rows[1]).toHaveTextContent("kimi-k3.1-pro")
    expect(within(rows[1]).getByRole("cell", { name: "最相似 95 / 100" }).querySelector("[data-variant=default]")).toBeInTheDocument()
    expect(rows[2]).toHaveTextContent("deepseek-flash")
    expect(within(rows[2]).getByRole("cell", { name: "87.5 / 100" }).querySelector("[data-slot=badge]")).toBeNull()
    expect(summary).toHaveTextContent("覆盖 48 / 48 道探针")
    expect(summary).toHaveTextContent(`题集 V${version}`)
    expect(summary).toHaveTextContent("参考基线的推理设置和样本量不同")
    const charts = screen.getByRole("region", { name: "分项相似度" })
    const figures = within(charts).getAllByRole("figure")
    expect(figures).toHaveLength(2)
    expect(figures[0]).toHaveAccessibleName("第 1 名 · kimi-k3.1-pro")
    expect(figures[1]).toHaveAccessibleName("第 2 名 · deepseek-flash")
    const expectedPreferencesWeight = version === "2" ? "12 题（占总分 25%）" : "8 题（占总分 16.7%）"
    expect(within(figures[0]).getByRole("img", { name: `偏好选择 · ${expectedPreferencesWeight} · 95 / 100` })).toBeInTheDocument()
    expect(within(figures[1]).getByRole("img", { name: `偏好选择 · ${expectedPreferencesWeight} · 87.5 / 100` })).toBeInTheDocument()
    expect(inspectFingerprint).toHaveBeenCalledWith(detail.report.id, false)
    expect(getDetail).toHaveBeenCalledTimes(entrypoint === "history" ? 1 : 0)

    await user.click(screen.getByRole("button", { name: "报告导出" }))
    await user.click(await screen.findByRole("button", { name: "JSON" }))
    await waitFor(() => expect(saveReportExport).toHaveBeenCalledTimes(1))
    const [jsonFilename, , jsonData] = saveReportExport.mock.calls[0]
    expect(jsonFilename).toBe(`llm-test-studio-fingerprint-${detail.report.id}.json`)
    expect(JSON.parse(Buffer.from(jsonData, "base64").toString("utf8"))).toMatchObject({
      kind: "fingerprint", schema_version: 1, report: { id: detail.report.id, ...(version === "2" ? { note: "渠道回归 <基线>" } : {}) },
      fingerprint: { library_version: version, valid_samples: 240, covered_probes: 48, candidates: [
        { model: "kimi-k3.1-pro", rank: 1, similarity: 95 },
        { model: "deepseek-flash", rank: 2, similarity: 87.5 },
      ] },
    })
    await user.click(screen.getByRole("button", { name: "HTML" }))
    await waitFor(() => expect(saveReportExport).toHaveBeenCalledTimes(2))
    const html = Buffer.from(saveReportExport.mock.calls[1][2], "base64").toString("utf8")
    expect(html).toContain("指纹报告")
    if (version === "2") expect(html).toContain("渠道回归 &lt;基线&gt;")
    expect(html).toContain("第 1 名 · kimi-k3.1-pro")
    expect(html).toContain("第 2 名 · deepseek-flash")
    expect(html).toContain("data-radar-area")
    expect(html).toContain("data-report-watermark")
    expect(html).not.toContain("重新对比")
    await user.click(screen.getByRole("button", { name: "PDF" }))
    await waitFor(() => expect(saveReportExport).toHaveBeenCalledTimes(3))
    expect(saveReportExport.mock.calls[2][1]).toBe("application/pdf")
    await user.click(screen.getByRole("button", { name: "PNG" }))
    await waitFor(() => expect(saveReportExport).toHaveBeenCalledTimes(4))
    expect(saveReportExport.mock.calls[3][1]).toBe("image/png")
    await user.click(screen.getByRole("button", { name: "复制 PNG" }))
    await waitFor(() => expect(copyReportPNG).toHaveBeenCalledWith(Buffer.from("png").toString("base64")))
    expect(exportReport).not.toHaveBeenCalled()
    expect(getDetail).toHaveBeenCalledTimes(entrypoint === "history" ? 1 : 0)
    await user.keyboard("{Escape}")

    inspectFingerprint.mockResolvedValueOnce({
      ...inspection, complete: false, valid_samples: 3,
      probe_counts: { [probes[0].id]: [0, 3, 0, 0, 0] },
      candidates: inspection.candidates.map(candidate => ({
        ...candidate, rank: 1, similarity: 95, category_similarity: candidate.category_similarity.slice(0, 1),
      })),
    })
    await user.click(screen.getByRole("button", { name: "重新对比" }))
    await waitFor(() => expect(inspectFingerprint).toHaveBeenCalledTimes(2))
    expect(inspectFingerprint).toHaveBeenLastCalledWith(detail.report.id, false)
    expect(await within(ranking).findAllByRole("cell", { name: "最相似 95 / 100" })).toHaveLength(2)
    const expectedReasoningMissing = version === "2" ? "已覆盖 0/3 题（占当前分 0%）" : "已覆盖 0/8 题（占当前分 0%）"
    for (const figure of within(charts).getAllByRole("figure")) {
      expect(await within(figure).findByRole("img", { name: `短推理 · ${expectedReasoningMissing} · 该类别无有效响应` })).toBeInTheDocument()
      expect(figure.querySelectorAll("[data-radar-point]")).toHaveLength(1)
    }
    expect(getDetail).toHaveBeenCalledTimes(entrypoint === "history" ? 1 : 0)

    await user.click(screen.getByRole("button", { name: "查看执行明细" }))
    await waitFor(() => expect(getDetail).toHaveBeenCalledWith(detail.report.id))
    expect(getDetail).toHaveBeenCalledTimes(1)
    await user.click(screen.getByRole("button", { name: "返回指纹对比" }))
    expect(await screen.findByRole("region", { name: "模型相似度" })).toBeInTheDocument()
  })

  it("includes complete archived payloads and ordered stream events in the standalone HTML", async () => {
    const user = userEvent.setup()
    const source = protocolReportFixture()
    const entry = source.entries[0]
    entry.cases.push({ ...entry.cases[0], case_id: reportID(20), summary_result: undefined, request_results: [] })
    source.report.execution_origin = { kind: "local", node_id: reportID(21), installation_id: reportID(22),
      engine_build_id: "a".repeat(64), runner_version: "test", os: "windows", arch: "amd64" }
    const content = "中文".repeat(9_000) + "<strong data-payload-marker>末尾</strong>"
    const events = [{ delta: "第一段" }, { delta: "第二段" }]
    const exchanges: (NonNullable<ReportResult["observation"]>["exchanges"][number] & { events?: JSONValue[] })[] = [
      { step: "initial", method: "POST", path: "/v1/chat/completions", elapsed_ms: 30, http_status: 400,
        request_body: { content }, response: { error: { message: "invalid parameter" } } },
      { step: "retry", method: "POST", path: "/v1/chat/completions", elapsed_ms: 31, http_status: 200,
        request_body: { stream: true }, response: { text: "第一段第二段" }, events },
    ]
    source.request_results[0].observation!.exchanges = exchanges
    const unassigned = { ...source.request_results[0], id: reportID(19), request_id: "unassigned-request", entry_id: undefined,
      case_id: undefined, observation: undefined }
    source.request_results.push(unassigned)
    source.unassigned_request_results.push(unassigned)
    const detail = parseReportDetail(source)
    const saveReportExport = vi.fn(async (_filename: string, _mediaType: string, _data: string) => true)
    render(<I18nextProvider i18n={createAppI18n("zh-CN")}><ReportWorkspace
      snapshot={protocolReportSnapshot(source)} preferredReportID={source.report.id} getDetail={async () => detail}
      exportReport={vi.fn()} saveReportExport={saveReportExport} copyReportPNG={vi.fn()}
    /></I18nextProvider>, { wrapper: TooltipProvider })

    await user.click(await screen.findByRole("button", { name: "HTML" }))
    await waitFor(() => expect(saveReportExport).toHaveBeenCalledOnce())
    const [filename, mediaType, data] = saveReportExport.mock.calls[0]
    expect(filename).toBe(`llm-test-studio-report-${source.report.id}.html`)
    expect(mediaType).toBe("text/html; charset=utf-8")
    const html = new DOMParser().parseFromString(Buffer.from(data, "base64").toString("utf8"), "text/html")
    const evidence = html.querySelector("[data-report-request-evidence]")
    const caseLinks = html.querySelectorAll<HTMLAnchorElement>("table[data-report-export-case-table] a[href^='#']")
    expect(caseLinks).toHaveLength(2)
    expect(caseLinks[0].textContent).toBe("Reject invalid parameter")
    const caseHref = caseLinks[0].getAttribute("href")!
    const caseEvidence = html.querySelector(caseHref)
    expect(caseEvidence?.closest("[data-report-request-evidence]")).toBe(evidence)
    expect(caseEvidence?.closest("details")?.hasAttribute("open")).toBe(false)
    expect(caseEvidence?.textContent).toContain("opaque-request-id")
    expect(html.querySelector(caseLinks[1].getAttribute("href")!)?.textContent).toBe("暂无执行记录。")
    expect(html.querySelector("nav a[href^='#']")?.getAttribute("href")).toBe(caseHref)
    expect(html.querySelector("button[aria-controls^='case-']")).toBeNull()
    expect(html.querySelector("script")).toBeNull()
    expect(caseEvidence?.closest("details")?.querySelector("summary")?.textContent).toContain("Reject invalid parameter")
    const executionIdentity = html.querySelector('section[aria-label="实际执行来源"] details')
    expect(executionIdentity?.querySelector("summary")?.textContent).toBe("执行身份")
    expect(executionIdentity?.querySelector("dl")?.textContent).toContain(source.report.execution_origin.node_id)
    expect(evidence?.textContent).toContain("initial · POST /v1/chat/completions · HTTP 400")
    expect(evidence?.textContent).toContain("retry · POST /v1/chat/completions · HTTP 200")
    expect(evidence?.textContent).toContain("未归属的请求 · unassigned-request")
    expect(evidence?.textContent).toContain("响应体 · 未记录")
    expect(evidence?.querySelectorAll("details[open]")).toHaveLength(0)
    expect(evidence?.querySelector("[data-payload-marker]")).toBeNull()
    expect(Array.from(evidence!.querySelectorAll("pre"), block => JSON.parse(block.textContent!))).toEqual([
      exchanges[0].request_body, exchanges[0].response, exchanges[1].request_body, exchanges[1].response, events,
    ])
    expect(JSON.stringify(detail)).not.toContain('"events"')
  })

  it("combines report filters with search, keeps checked reports and resets an empty result", async () => {
    const user = userEvent.setup()
    const detail = protocolReportFixture()
    const seed = protocolReportSnapshot(detail).reports[0]
    const snapshot: ReportSnapshot = { schema_version: 1, reports: [
      { ...seed, id: reportID(91), plan_name: "Suite A", model_name: "all", channel_name: "Channel A" },
      { ...seed, id: reportID(92), plan_name: "Suite A", model_name: "Model A", channel_name: "Channel B", run_status: "failed" },
      { ...seed, id: reportID(93), plan_name: "Plan B", model_name: "Model B", channel_name: "Channel B" },
    ] }
    const getDetail = vi.fn(async () => detail)
    render(<ReportWorkspace snapshot={snapshot} getDetail={getDetail} exportReport={vi.fn()} saveReportExport={vi.fn()}
      copyReportPNG={vi.fn()} compareReports={vi.fn()} />)
    const table = screen.getByRole("table", { name: "测试报告目录" })
    await user.click(within(table).getAllByRole("checkbox")[1])
    await user.click(screen.getByRole("combobox", { name: "套件或计划" }))
    expect(screen.getAllByRole("option", { name: "Suite A" })).toHaveLength(1)
    await user.click(screen.getByRole("option", { name: "Suite A" }))
    expect(within(table).getAllByRole("row")).toHaveLength(3)
    await user.click(screen.getByRole("combobox", { name: "渠道" }))
    await user.click(screen.getByRole("option", { name: "Channel B" }))
    expect(within(table).getAllByRole("row")).toHaveLength(2)
    expect(table).toHaveTextContent("Model A")
    await user.type(screen.getByRole("searchbox"), "missing")
    expect(screen.queryByRole("table", { name: "测试报告目录" })).not.toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: "清除筛选" }))
    const restored = screen.getByRole("table", { name: "测试报告目录" })
    expect(within(restored).getAllByRole("row")).toHaveLength(4)
    expect(within(restored).getAllByRole("checkbox").filter(input => input.getAttribute("aria-checked") === "true")).toHaveLength(1)
    expect(screen.getByRole("combobox", { name: "套件或计划" })).toHaveValue("全部套件 / 计划")
    await user.click(screen.getByRole("combobox", { name: "模型" }))
    await user.click(screen.getByRole("option", { name: "all" }))
    expect(within(restored).getAllByRole("row")).toHaveLength(2)
    expect(restored).toHaveTextContent("Channel A")
    expect(getDetail).not.toHaveBeenCalled()
  })
  it("uses the Core performance overview in the existing report without duplicating lower detail sections", async () => {
    const id = reportID(80)
    const detail: ReportDetail = { ...quickDetail(id) as Extract<ReportDetail, { source: "quick_performance" }>,
      performance_overviews: { [id]: performanceOverviewFixture() } }
    render(<I18nextProvider i18n={createAppI18n("zh-CN")}><ReportWorkspace
      snapshot={quickSnapshot(id, "全部请求成功")} preferredReportID={id}
      getDetail={async () => detail} exportReport={vi.fn()} saveReportExport={vi.fn()} copyReportPNG={vi.fn()}
    /></I18nextProvider>, { wrapper: TooltipProvider })
    const report = await screen.findByRole("region", { name: "归档性能报告" })
    const headline = within(report).getByRole("region", { name: "关键性能指标" })
    expect(headline).toHaveTextContent("3 / 6 项达标")
    expect(headline).toHaveTextContent("SLO 达标率94.0%")
    expect(headline).toHaveTextContent("成功吞吐0.65req/s")
    expect(within(report).getAllByRole("table", { name: "延迟分布统计" })).toHaveLength(1)
    expect(within(report).getAllByText("测试配置")).toHaveLength(1)
  })
  it("shows overall performance statistics and independently expands items in the view and visual export", async () => {
    const detail = protocolReportFixture()
    const quick = phaseFiveQuickDetail(reportID(20))
    if (quick.source !== "quick_performance") throw new Error("performance fixture expected")
    const seed = detail.entries[0]
    detail.entries = ["缓存组 A", "缓存组 B"].map((name, index) => ({
      ...seed, entry_id: reportID(30 + index), target_id: reportID(30 + index), target_kind: "performance", name,
      cases: [], performance: structuredClone(quick.performance),
    }))
    detail.request_results = []; detail.report.case_results = []
    const m = quick.performance.metrics
    detail.performance_summary = {
      item_count: 2, measured_item_count: 2, completed_item_count: 2,
      completed: m.completed * 2, succeeded: m.succeeded * 2, failed: m.failed * 2, timed_out: m.timed_out * 2,
      prompt_tokens: m.prompt_tokens * 2, completion_tokens: m.completion_tokens * 2, cached_tokens: m.cached_tokens * 2,
      success_rate_percent: m.success_rate_percent, cache_rate_percent: 81,
      total_duration_ms: 5_000, successful_request_qps: 1.2, samples_complete: true,
      ttft: { count: 6, p50_ms: 20, p95_ms: 20, p99_ms: 20, average_ms: 20 },
      e2e: { count: 6, p50_ms: 74, p95_ms: 86.6, p99_ms: 87.72, average_ms: 74 },
    }
    const user = userEvent.setup()
    const exportVisualReport = vi.fn(async (element: HTMLElement) => {
      expect(element).toHaveTextContent("性能总统计")
      expect(element).toHaveTextContent("81%")
      expect(within(element).getAllByRole("region", { name: "归档性能报告", hidden: true })).toHaveLength(1)
      expect(within(element).queryByRole("button", { name: /计划项详情/, hidden: true })).not.toBeInTheDocument()
      return { filename: "plan.html", mediaType: "text/html", blob: new Blob(["plan"]) }
    })
    render(<ReportWorkspace snapshot={protocolReportSnapshot(detail)} preferredReportID={detail.report.id}
      getDetail={async () => detail} exportReport={vi.fn()} saveReportExport={vi.fn(async () => true)}
      copyReportPNG={vi.fn()} exportVisualReport={exportVisualReport} />)
    const total = await screen.findByRole("region", { name: "性能总统计" })
    expect(total).toHaveTextContent("已观测 2 / 2 项")
    expect(total).toHaveTextContent("81%")
    expect(screen.queryByRole("region", { name: "归档性能报告" })).not.toBeInTheDocument()
    const first = screen.getByRole("button", { name: "计划项详情：缓存组 A" })
    const second = screen.getByRole("button", { name: "计划项详情：缓存组 B" })
    await user.click(first)
    expect(first).toHaveAttribute("aria-expanded", "true")
    expect(second).toHaveAttribute("aria-expanded", "false")
    expect(screen.getByRole("region", { name: "归档性能报告" })).toBeVisible()
    await user.keyboard(" ")
    expect(first).toHaveAttribute("aria-expanded", "false")
    await user.keyboard("{Enter}")
    expect(first).toHaveAttribute("aria-expanded", "true")
    await user.click(screen.getByRole("button", { name: "HTML" }))
    await waitFor(() => expect(exportVisualReport).toHaveBeenCalledTimes(1))
  })

  it("moves a viewed report's whole owning execution, clears its inspector and restores its list entry", async () => {
    const user = userEvent.setup()
    const detail = protocolReportFixture()
    const snapshot = protocolReportSnapshot(detail)
    const jobID = "11111111-1111-4111-8111-111111111111"
    const entry = { kind: "job" as const, id: jobID, title: "Saved test", removed_at: "2026-10-30T00:00:00Z", run_ids: [detail.report.run_id], report_ids: [detail.report.id], comparison_ids: [], job_ids: [jobID], remote: false }
    const recycleClient = { previewHistoryRecycle: vi.fn(async () => ({ schema_version: 1 as const, entry: { ...entry, removed_at: "" }, can_recycle: true, blocked_reason: "" as const })), recycleHistory: vi.fn(async () => entry) }
    const onHistoryChanged = vi.fn()
    const props = { snapshot, preferredReportID: detail.report.id, getDetail: vi.fn(async () => detail), exportReport: vi.fn(), saveReportExport: vi.fn(), copyReportPNG: vi.fn(), recycleClient, onHistoryChanged }
    const view = render(<ReportWorkspace {...props} />)
    await screen.findByRole("region", { name: "计划报告" })
    await user.click(screen.getByRole("button", { name: "移入回收站" }))
    const dialog = await screen.findByRole("alertdialog")
    await waitFor(() => expect(within(dialog).getByRole("button", { name: "移入回收站" })).toBeEnabled())
    await user.click(within(dialog).getByRole("button", { name: "移入回收站" }))
    await waitFor(() => expect(onHistoryChanged).toHaveBeenCalledWith(entry, "recycle"))
    expect(recycleClient.previewHistoryRecycle).toHaveBeenCalledWith({ kind: "report", id: detail.report.id })
    expect(recycleClient.recycleHistory).toHaveBeenCalledWith({ kind: "job", id: jobID })
    expect(screen.queryByRole("region", { name: "计划报告" })).not.toBeInTheDocument()
    expect(screen.getByText("还没有测试报告")).toBeVisible()
    view.rerender(<ReportWorkspace {...props} historyChanges={[{ entry, action: "recycle" }, { entry: { ...entry, removed_at: "" }, action: "restore" }]} />)
    expect(screen.getByRole("table", { name: "测试报告目录" })).toBeVisible()
  })
  it.each(["HTML", "PNG", "PDF", "复制 PNG"])("keeps the frozen time and fits the case name in %s exports", async format => {
    const user = userEvent.setup()
    const detail = protocolReportFixture()
    const snapshot = protocolReportSnapshot(detail)
    const visualExport = vi.fn(async (element: HTMLElement) => {
      const timestamp = element.querySelector("header time")!
      expect(timestamp).toHaveAttribute("datetime", detail.report.generated_at)
      expect(timestamp).toHaveTextContent("2026")
      expect(timestamp.textContent).toMatch(/GMT|UTC/)
      expect(timestamp.parentElement).toHaveTextContent("生成时间")
      expect(element).toHaveTextContent("失败用例0")
      expect(element.style.width).toBe("1260px")
      const table = element.querySelector("[data-report-export-case-table]")!
      expect(table).toHaveClass("table-auto")
      const name = table.querySelector("tbody tr button")!
      expect(name).toHaveClass("whitespace-nowrap", "w-max")
      expect(name).toHaveTextContent(detail.entries[0].cases[0].name)
      return { filename: "report.png", mediaType: "image/png", blob: new Blob(["png"]) }
    })
    render(<I18nextProvider i18n={createAppI18n("zh-CN")}><ReportWorkspace
      snapshot={snapshot} getDetail={async () => detail}
      exportReport={vi.fn()} saveReportExport={vi.fn(async () => true)} copyReportPNG={vi.fn(async () => undefined)}
      exportVisualReport={visualExport}
    /></I18nextProvider>)
    const measure = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      if (this.hasAttribute("data-report-export-document")) return new DOMRect(0, 0, 960, 0)
      if (this.hasAttribute("data-report-export-case-table")) return new DOMRect(0, 0, 1228, 0)
      if (this.querySelector(":scope > [data-report-export-case-table]")) return new DOMRect(0, 0, 928, 0)
      return new DOMRect()
    })
    try {
      await user.click(screen.getByRole("button", { name: format }))
      await waitFor(() => expect(visualExport).toHaveBeenCalledOnce())
      await waitFor(() => expect(document.querySelector("[data-report-export-document]")).toBeNull())
    } finally {
      measure.mockRestore()
    }
  })

  it("highlights authoritative failure and review counts without recalculating the archived conclusion", async () => {
    const detail = protocolReportFixture("failed")
    const snapshot = protocolReportSnapshot(detail)
    Object.assign(snapshot.reports[0], { case_count: 14, failed_case_count: 2, indeterminate_case_count: 4,
      passed_case_count: 5, verified_case_count: 7, observed_case_count: 3 })
    const original = structuredClone(detail)
    render(<I18nextProvider i18n={createAppI18n("zh-CN")}><ReportWorkspace
      snapshot={snapshot} preferredReportID={detail.report.id} getDetail={async () => detail}
      exportReport={vi.fn()} saveReportExport={vi.fn()} copyReportPNG={vi.fn()}
    /></I18nextProvider>)
    const report = await screen.findByRole("region", { name: "计划报告" })
    const headline = within(report).getByLabelText("用例关键结果")
    const failed = within(headline).getByText("失败用例").nextElementSibling
    const indeterminate = within(headline).getByText("待定").nextElementSibling
    expect(failed).toHaveTextContent("2")
    expect(failed).toHaveClass("text-outcome-fail")
    expect(indeterminate).toHaveTextContent("4")
    expect(indeterminate).toHaveClass("text-outcome-review")
    expect(within(headline).getByText("通过用例").nextElementSibling).toHaveTextContent("5")
    expect(within(headline).getByText("观测").nextElementSibling).toHaveTextContent("3")
    expect(detail).toEqual(original)
  })

  it("puts stored performance metrics before configuration and colors only backend conclusions", async () => {
    const detail = quickDetail(reportID(80))
    detail.performance.metrics.successful_request_qps = 7.8
    detail.performance.metrics.ttft_p95_ms = 4_500
    detail.performance.metrics.e2e_p95_ms = 8_000
    const original = structuredClone(detail)
    render(<I18nextProvider i18n={createAppI18n("zh-CN")}><ReportWorkspace
      snapshot={quickSnapshot(reportID(80), "全部请求成功")} preferredReportID={reportID(80)}
      getDetail={async () => detail as unknown as ReportDetail}
      exportReport={vi.fn()} saveReportExport={vi.fn()} copyReportPNG={vi.fn()}
    /></I18nextProvider>)
    const report = await screen.findByRole("region", { name: "归档性能报告" })
    const headline = within(report).getByRole("region", { name: "关键性能指标" })
    expect(headline).toHaveTextContent("成功率100%")
    expect(headline).toHaveTextContent("成功吞吐8 req/s")
    expect(headline).toHaveTextContent("TTFT P95（含推理）4,500 ms")
    expect(headline).toHaveTextContent("E2E P958,000 ms")
    expect(within(headline).getByLabelText("传输与协议通过")).toHaveTextContent("通过")
    expect(headline.querySelector(".text-outcome-fail, .text-destructive")).toBeNull()
    expect(headline.compareDocumentPosition(within(report).getByText("测试配置")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(within(report).getByRole("table", { name: "延迟分布统计" })).toBeInTheDocument()
    expect(detail).toEqual(original)
  })

  it("leaves absent throughput and latency observations empty in the performance headline", async () => {
    const detail = quickDetail(reportID(81)) as unknown as Extract<ReportDetail, { source: "quick_performance" }>
    delete detail.performance.metrics.successful_request_qps
    detail.performance.metrics.ttft_samples = 0
    detail.performance.metrics.succeeded = 0
    render(<I18nextProvider i18n={createAppI18n("en-US")}><ReportWorkspace
      snapshot={quickSnapshot(reportID(81), "全部请求成功")} preferredReportID={reportID(81)}
      getDetail={async () => detail} exportReport={vi.fn()} saveReportExport={vi.fn()} copyReportPNG={vi.fn()}
    /></I18nextProvider>)
    const headline = await screen.findByRole("region", { name: "Key performance metrics" })
    expect(within(headline).getAllByText("—")).toHaveLength(3)
    expect(headline).not.toHaveTextContent("0 ms")
  })

  it("labels the preparation environment separately from the actual remote execution platform", async () => {
    const user = userEvent.setup()
    const detail = protocolReportFixture()
    detail.report.execution_origin = { kind: "remote", node_id: reportID(20), installation_id: reportID(21),
      engine_build_id: "a".repeat(64), runner_version: "v-actual-runner", os: "linux", arch: "arm64" }
    render(<I18nextProvider i18n={createAppI18n("zh-CN")}><ReportWorkspace
      snapshot={protocolReportSnapshot(detail)} getDetail={vi.fn(async () => detail)}
      exportReport={vi.fn()} saveReportExport={vi.fn()} copyReportPNG={vi.fn()}
    /></I18nextProvider>)
    await user.click(within(screen.getByRole("table")).getByRole("button"))
    const inspector = screen.getByRole("complementary", { name: "报告详情" })
    await waitFor(() => expect(within(inspector).getByRole("region", { name: "实际执行来源" })).toBeVisible())
    const actual = within(inspector).getByRole("region", { name: "实际执行来源" })
    expect(actual).toHaveTextContent("远程 Runner")
    expect(actual).toHaveTextContent("v-actual-runner")
    expect(actual).toHaveTextContent("linux/arm64")
    expect(actual).not.toHaveTextContent("windows")
    expect(inspector).toHaveTextContent("准备环境: windows/amd64")
    await user.click(within(actual).getByRole("button", { name: "执行身份" }))
    expect(within(actual).getByText(detail.report.execution_origin.engine_build_id)).toBeVisible()
  })
  it("loads details only when opened and reuses the sealed report when returning", async () => {
    const user = userEvent.setup()
    const reportID = "77777777-7777-4777-8777-777777777771"
    const snapshot = quickSnapshot(reportID, "全部请求成功")
    snapshot.reports.push({ ...snapshot.reports[0], id: "77777777-7777-4777-8777-777777777772", model_name: "other-model" })
    const getDetail = vi.fn(async () => quickDetail(reportID) as unknown as ReportDetail)
    render(<I18nextProvider i18n={createAppI18n("zh-CN")}><ReportWorkspace
      snapshot={snapshot} getDetail={getDetail} exportReport={vi.fn()}
      saveReportExport={vi.fn()} copyReportPNG={vi.fn()}
    /></I18nextProvider>)

    expect(getDetail).not.toHaveBeenCalled()
    await user.click(screen.getByText("other-model"))
    await user.type(screen.getByRole("searchbox"), "gpt")
    expect(getDetail).not.toHaveBeenCalled()
    await user.click(within(screen.getByRole("table")).getByRole("button"))
    await screen.findByRole("region", { name: "归档性能报告" })
    await user.click(screen.getByRole("button", { name: "返回报告列表" }))
    await user.click(within(screen.getByRole("table")).getByRole("button"))
    await screen.findByRole("region", { name: "归档性能报告" })
    expect(getDetail).toHaveBeenCalledExactlyOnceWith(reportID)
  })

  it("reads details on demand for visual exports from the list", async () => {
    const user = userEvent.setup()
    const reportID = "77777777-7777-4777-8777-777777777771"
    const getDetail = vi.fn(async () => quickDetail(reportID) as unknown as ReportDetail)
    const save = vi.fn(async () => true)
    render(<I18nextProvider i18n={createAppI18n("zh-CN")}><ReportWorkspace
      snapshot={quickSnapshot(reportID, "全部请求成功")} getDetail={getDetail}
      exportReport={vi.fn()} saveReportExport={save} copyReportPNG={vi.fn()}
      exportVisualReport={async () => ({ filename: "report.html", mediaType: "text/html", blob: new Blob(["html"]) })}
    /></I18nextProvider>)
    expect(getDetail).not.toHaveBeenCalled()
    await user.click(screen.getByRole("button", { name: "HTML" }))
    await waitFor(() => expect(save).toHaveBeenCalledOnce())
    expect(getDetail).toHaveBeenCalledExactlyOnceWith(reportID)
    expect(screen.getByRole("table", { name: "测试报告目录" })).toBeInTheDocument()
  })

  it("restores cached details after another report fails or resolves late", async () => {
    const user = userEvent.setup()
    const reportID = "77777777-7777-4777-8777-777777777771"
    const otherID = "77777777-7777-4777-8777-777777777772"
    const snapshot = quickSnapshot(reportID, "全部请求成功")
    snapshot.reports.push({ ...snapshot.reports[0], id: otherID, model_name: "other-model" })
    let rejectOther!: (error: Error) => void
    const getDetail = vi.fn((id: string) => id === reportID
      ? Promise.resolve(quickDetail(id) as unknown as ReportDetail)
      : new Promise<ReportDetail>((_resolve, reject) => { rejectOther = reject }))
    render(<I18nextProvider i18n={createAppI18n("zh-CN")}><ReportWorkspace
      snapshot={snapshot} getDetail={getDetail} exportReport={vi.fn()}
      saveReportExport={vi.fn()} copyReportPNG={vi.fn()}
    /></I18nextProvider>)
    const open = async (model: string) => {
      const row = screen.getByRole("table").querySelectorAll("tbody tr")
      const target = Array.from(row).find((item) => item.textContent?.includes(model))!
      await user.click(within(target as HTMLElement).getByRole("button"))
    }
    await open("gpt")
    await screen.findByRole("region", { name: "归档性能报告" })
    await user.click(screen.getByRole("button", { name: "返回报告列表" }))
    await open("other-model")
    await waitFor(() => expect(getDetail).toHaveBeenCalledWith(otherID))
    rejectOther(new Error("unavailable"))
    await screen.findAllByRole("alert")
    await user.click(screen.getByRole("button", { name: "返回报告列表" }))
    await open("gpt")
    await screen.findByRole("region", { name: "归档性能报告" })
    expect(getDetail.mock.calls.filter(([id]) => id === reportID)).toHaveLength(1)

    await user.click(screen.getByRole("button", { name: "返回报告列表" }))
    await open("other-model")
    await waitFor(() => expect(getDetail).toHaveBeenCalledTimes(3))
    await user.click(screen.getByRole("button", { name: "返回报告列表" }))
    await open("gpt")
    rejectOther(new Error("late failure"))
    await screen.findByRole("region", { name: "归档性能报告" })
    expect(screen.queryAllByRole("alert")).toHaveLength(0)
  })

  it("shows a centered loading state while report details are being read", async () => {
    const user = userEvent.setup()
    const reportID = "77777777-7777-4777-8777-777777777771"
    const getDetail = vi.fn(() => new Promise<ReportDetail>(() => undefined))

    render(<I18nextProvider i18n={createAppI18n("zh-CN")}><ReportWorkspace
      snapshot={quickSnapshot(reportID, "全部请求成功")}
      getDetail={getDetail}
      exportReport={vi.fn()}
      saveReportExport={vi.fn()}
      copyReportPNG={vi.fn()}
    /></I18nextProvider>)

    await user.click(screen.getByRole("button", { name: "查看报告：全部请求成功" }))

    const loading = screen.getByRole("status")
    expect(loading).toHaveTextContent("正在读取报告详情…")
    expect(loading).toHaveClass("items-center", "justify-center")
    expect(loading).toHaveAttribute("aria-busy", "true")
  })

  it("filters reports by multiple fields and preserves the query when returning from details", async () => {
    const user = userEvent.setup()
    const reportID = "77777777-7777-4777-8777-777777777771"
    const snapshot = quickSnapshot(reportID, "全部请求成功")
    snapshot.reports[0].model_name = "Alpha-model"
    snapshot.reports[0].channel_name = "渠道乙"
    snapshot.reports.push({ ...snapshot.reports[0], id: "77777777-7777-4777-8777-777777777772", model_name: "Beta-model" })
    render(<I18nextProvider i18n={createAppI18n("zh-CN")}><ReportWorkspace
      snapshot={snapshot} getDetail={async () => quickDetail(reportID) as unknown as ReportDetail}
      exportReport={vi.fn()} saveReportExport={vi.fn()} copyReportPNG={vi.fn()}
    /></I18nextProvider>)
    const input = screen.getByRole("searchbox", { name: "搜索报告" })
    await user.type(input, "ALPHA 渠道乙")
    expect(screen.getByRole("table")).toHaveTextContent("Alpha-model")
    expect(screen.getByRole("table")).not.toHaveTextContent("Beta-model")
    await user.click(within(screen.getByRole("table")).getByRole("button"))
    expect(screen.queryByRole("searchbox")).not.toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: "返回报告列表" }))
    expect(screen.getByRole("searchbox")).toHaveValue("ALPHA 渠道乙")
    await user.type(screen.getByRole("searchbox"), " unmatched")
    expect(screen.getByText("未找到匹配项")).toBeInTheDocument()
    expect(screen.queryByRole("table")).not.toBeInTheDocument()
    await user.keyboard("{Escape}")
    expect(screen.getByRole("searchbox")).toHaveValue("")
    expect(screen.getByRole("table")).toHaveTextContent("Beta-model")
  })

  it("shows archived cache totals and rounds rate and latency displays without changing the report", async () => {
    const user = userEvent.setup()
    const reportID = "77777777-7777-4777-8777-777777777771"
    const detail = quickDetail(reportID)
    Object.assign(detail.performance.metrics, {
      cached_tokens: 15, cache_rate_percent: 25,
      input_tpm: 11_813_376.88, output_tpm: 50_029.88, total_tpm: 11_863_406.75,
      generation_tps: 833.83, successful_request_qps: 6.15,
      ttft_p50_ms: 1845.4, ttft_p95_ms: 4285.92, tpot_p50_ms: 13.89, tpot_p95_ms: 21.82,
      e2e_p50_ms: 3818.35, e2e_p95_ms: 6719.8,
    })
    detail.performance.samples.forEach((sample) => { sample.cached_tokens = 5 })
    const original = structuredClone(detail)
    render(<I18nextProvider i18n={createAppI18n("zh-CN")}><ReportWorkspace
      snapshot={quickSnapshot(reportID, "全部请求成功")}
      getDetail={async () => detail as unknown as ReportDetail}
      exportReport={vi.fn()}
      saveReportExport={vi.fn()}
      copyReportPNG={vi.fn()}
    /></I18nextProvider>)
    await user.click(screen.getByRole("button", { name: "查看报告：全部请求成功" }))
    const report = await screen.findByRole("region", { name: "归档性能报告" })
    expect(report).toHaveTextContent("KV 缓存命中率25%")
    expect(report).toHaveTextContent("Token 总数（输入 / 输出 / 缓存）60 / 96 / 15")
    for (const value of ["11,813,377 TPM", "50,030 TPM", "11,863,407 TPM", "834 token/s"]) {
      expect(report).toHaveTextContent(value)
    }
    const inspector = screen.getByRole("complementary", { name: "报告详情" })
    for (const value of ["6 req/s", "1,845 / 4,286 ms", "14 / 22 ms/token", "3,818 / 6,720 ms"]) {
      expect(inspector).toHaveTextContent(value)
    }
    expect(detail).toEqual(original)
  })

  it("keeps row selection in the inspector and opens report content only from the action column", async () => {
    const testI18n = createAppI18n("zh-CN")
    const user = userEvent.setup()
    const quickID = "77777777-7777-4777-8777-777777777771"
    const snapshot = {
      schema_version: 1,
      reports: [
        {
          id: "66666666-6666-4666-8666-666666666661", source: "run", run_id: "55555555-5555-4555-8555-555555555551",
          generated_at: "2026-08-31T14:00:00Z", run_status: "completed", plan_name: "正式计划", model_name: "gpt-formal", channel_name: "正式渠道",
          passed: true, verdict: "兼容性门禁通过", issue_count: 0, case_count: 1, failed_case_count: 0, passed_case_count: 1, verified_case_count: 1, observed_case_count: 0, indeterminate_case_count: 0, attachment_count: 0,
        },
        {
          id: quickID, source: "quick_performance", generated_at: "2026-08-31T14:30:00Z", run_status: "completed", plan_name: "快速性能测试",
          model_name: "gpt-fast", channel_name: "api.example.test", passed: true, verdict: "快速性能测试通过", issue_count: 0, case_count: 3, failed_case_count: 0, passed_case_count: 3, verified_case_count: 3, observed_case_count: 0, indeterminate_case_count: 0, attachment_count: 0,
        },
      ],
    } as unknown as ReportSnapshot
    const getDetail = vi.fn(async () => phaseFiveQuickDetail(quickID))
    const exportReport = vi.fn(async (_reportID: string, format: "json" | "html" | "png" | "pdf") => ({
      filename: `llm-test-studio-report-${quickID}.${format}`,
      media_type: "application/json",
      data_base64: "e30=",
    }))
    const saveReportExport = vi.fn(async (_filename: string, _mediaType: string, _dataBase64: string) => true)
    const copyReportPNG = vi.fn(async (_dataBase64: string) => undefined)
    const exportVisualReport = vi.fn(async (element: HTMLElement, format: "html" | "png" | "pdf", reportID: string) => {
      expect(reportID).toBe(quickID)
      expect(element).toHaveTextContent("team-alpha")
      expect(element.querySelectorAll("figure")).toHaveLength(9)
      expect(element.querySelector('[aria-label="缓存命中率时间线"]')).not.toBeNull()
      expect(element.querySelector('[aria-label="按请求缓存命中率"]')).not.toBeNull()
      expect(element.querySelector('[role="tablist"]')).toBeNull()
      expect(element.querySelector('[aria-label="TTFT（含推理） 分布图"]')).not.toBeNull()
      expect(element.querySelector('[aria-label="流式时序统计"]')).not.toBeNull()
      expect(element.querySelector('[aria-label="E2E 时间曲线"]')).not.toBeNull()
      const exportedSlices = element.querySelector('[aria-label="时间切片"]')
      if (format === "png") expect(exportedSlices).not.toBeNull()
      else expect(exportedSlices).toBeNull()
      const mediaType = format === "html" ? "text/html; charset=utf-8" : format === "png" ? "image/png" : "application/pdf"
      return { filename: `llm-test-studio-report-${quickID}.${format}`, mediaType, blob: new Blob([format], { type: mediaType }) }
    })

    render(<I18nextProvider i18n={testI18n}><ReportWorkspace snapshot={snapshot} getDetail={getDetail} exportReport={exportReport} saveReportExport={saveReportExport} copyReportPNG={copyReportPNG} exportVisualReport={exportVisualReport} /></I18nextProvider>)

    const table = screen.getByRole("table", { name: "测试报告目录" })
    expect(within(table).getByRole("columnheader", { name: "查看报告" })).toBeInTheDocument()
    expect(screen.queryByRole("region", { name: "归档性能报告" })).not.toBeInTheDocument()

    const quickRow = within(table).getByText("gpt-fast").closest("tr")
    expect(quickRow).not.toBeNull()
    await user.click(within(quickRow as HTMLTableRowElement).getByText("gpt-fast"))
    expect(screen.getByRole("complementary", { name: "报告详情" })).toHaveTextContent(quickID)
    expect(screen.getByRole("table", { name: "测试报告目录" })).toBeInTheDocument()
    expect(screen.queryByRole("region", { name: "归档性能报告" })).not.toBeInTheDocument()

    await user.click(within(quickRow as HTMLTableRowElement).getByRole("button", { name: "查看报告：全部请求成功" }))

    const archivedReport = await screen.findByRole("region", { name: "归档性能报告" })
    expect(archivedReport).toHaveTextContent("完成（持续时间模式）")
    expect(archivedReport).not.toHaveTextContent("3 / 10,000")
    expect(archivedReport).toHaveTextContent("测试配置")
    expect(archivedReport).toHaveTextContent("持续时间 · 1 s")
    expect(archivedReport).toHaveTextContent("正态分布")
    expect(archivedReport).toHaveTextContent("随机种子")
    expect(archivedReport).toHaveTextContent("424,242")
    expect(archivedReport).toHaveTextContent("共享前缀")
    expect(archivedReport).toHaveTextContent("8 Token")
    expect(archivedReport).toHaveTextContent("采样目标范围（输入 / 输出）")
    expect(archivedReport).toHaveTextContent("19–22 / 22–35")
    expect(archivedReport).toHaveTextContent("热身请求")
    expect(archivedReport).toHaveTextContent("爬坡配置")
    expect(archivedReport).toHaveTextContent("1 s · 上限 2")
    expect(archivedReport).toHaveTextContent("切片粒度")
    expect(archivedReport).toHaveTextContent("准备阶段与预算")
    expect(archivedReport).toHaveTextContent("10,000 / 10,000")
    expect(archivedReport).toHaveTextContent("爬坡窗口未完整执行")
    expect(archivedReport).toHaveTextContent("https://api.example.test/v1/chat/completions")
    expect(archivedReport).toHaveTextContent("峰值在途 / 配置并发")
    expect(archivedReport).toHaveTextContent("2 / 2")
    expect(archivedReport).toHaveTextContent("实际发送")
    expect(archivedReport).toHaveTextContent("成功吞吐")
    expect(archivedReport).not.toHaveTextContent("请求速率")
    expect(archivedReport).toHaveTextContent("失败")
    expect(archivedReport).toHaveTextContent("3,744 TPM")
    expect(within(archivedReport).getByRole("table", { name: "延迟分布统计" })).toHaveTextContent("客户端排队（本地调度延迟）")
    expect(within(archivedReport).getByRole("table", { name: "流式时序统计" })).toHaveTextContent("语义块间隔，非 Token ITL")
    const sliceToggle = within(archivedReport).getByRole("button", { name: "时间切片" })
    expect(sliceToggle).toHaveAttribute("aria-expanded", "false")
    expect(within(archivedReport).queryByRole("table", { name: "时间切片" })).not.toBeInTheDocument()
    await user.click(sliceToggle)
    expect(sliceToggle).toHaveAttribute("aria-expanded", "true")
    const timeSlices = within(archivedReport).getByRole("table", { name: "时间切片" })
    expect(timeSlices.closest('[data-slot="scroll-area"]')).toBeInTheDocument()
    expect(within(timeSlices).getByRole("columnheader", { name: "TTFT P95" })).toBeInTheDocument()
    expect(within(timeSlices).getByRole("columnheader", { name: "TPOT P95" })).toBeInTheDocument()
    expect(within(timeSlices).getByRole("columnheader", { name: "E2E P95" })).toBeInTheDocument()
    expect(within(timeSlices).getByRole("row", { name: /#0/ })).toHaveTextContent(/0–1 s.*3.*3.*3.*0.*0.*60 \/ 96 \/ 0.*20 ms.*2 ms.*87 ms/)
    expect(within(timeSlices).getByRole("row", { name: /#2/ })).toHaveTextContent(/2–2\.5 s · 部分.*0.*0.*0.*0.*0.*0 \/ 0 \/ 0.*—.*—.*—/)
    expect(within(timeSlices).queryByRole("row", { name: /#1/ })).not.toBeInTheDocument()
    expect(screen.queryByRole("table", { name: "测试报告目录" })).not.toBeInTheDocument()
    expect(screen.getByRole("complementary", { name: "报告详情" })).toHaveTextContent(quickID)
    const charts = screen.getByRole("region", { name: "性能图表" })
    expect(within(charts).getByRole("figure", { name: "TTFT（含推理） 分布图" })).toBeInTheDocument()
    expect(within(charts).getByRole("figure", { name: "TPOT 时间曲线" })).toBeInTheDocument()
    expect(within(charts).getByRole("figure", { name: "E2E 时间曲线" })).toBeInTheDocument()
    expect(within(charts).getByRole("figure", { name: "吞吐与并发时间线" })).toBeInTheDocument()
    expect(within(charts).getByRole("img", { name: "吞吐与并发时间线，3 个完成请求" })).toBeInTheDocument()
    expect(getDetail).toHaveBeenCalledWith(quickID)
    expect(screen.queryByRole("table", { name: "请求级结果" })).not.toBeInTheDocument()

    const watermark = screen.getByRole("textbox", { name: "导出水印" })
    expect(watermark).toHaveValue("rhzs")
    await user.click(screen.getByRole("button", { name: "JSON" }))
    expect(exportReport).toHaveBeenCalledWith(quickID, "json", "rhzs", "zh-CN")
    await waitFor(() => expect(saveReportExport).toHaveBeenCalledWith(`llm-test-studio-report-${quickID}.json`, "application/json", "e30=", "zh-CN"))
    await user.clear(watermark)
    await user.type(watermark, "team-alpha")
    sliceToggle.focus()
    await user.keyboard("{Enter}")
    expect(sliceToggle).toHaveAttribute("aria-expanded", "false")
    expect(within(archivedReport).queryByRole("table", { name: "时间切片" })).not.toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: "HTML" }))
    await waitFor(() => expect(saveReportExport).toHaveBeenCalledTimes(2))
    expect(exportReport).not.toHaveBeenCalledWith(quickID, "html", "team-alpha")
    await user.click(sliceToggle)
    await user.click(screen.getByRole("button", { name: "PNG" }))
    await waitFor(() => expect(saveReportExport).toHaveBeenCalledTimes(3))
    await user.click(sliceToggle)
    await user.click(screen.getByRole("button", { name: "PDF" }))
    await waitFor(() => expect(saveReportExport).toHaveBeenCalledTimes(4))
    await waitFor(() => expect(exportVisualReport).toHaveBeenCalledTimes(3))
    expect(exportVisualReport.mock.calls.map(([, format]) => format)).toEqual(["html", "png", "pdf"])
    expect(saveReportExport.mock.calls.map(([filename]) => filename)).toEqual([
      `llm-test-studio-report-${quickID}.json`,
      `llm-test-studio-report-${quickID}.html`,
      `llm-test-studio-report-${quickID}.png`,
      `llm-test-studio-report-${quickID}.pdf`,
    ])
    await user.click(sliceToggle)
    await user.click(screen.getByRole("button", { name: "复制 PNG" }))
    await waitFor(() => expect(copyReportPNG).toHaveBeenCalledWith("cG5n"))

    await user.click(screen.getByRole("button", { name: "返回报告列表" }))
    expect(screen.getByRole("table", { name: "测试报告目录" })).toBeInTheDocument()
    expect(screen.getByRole("complementary", { name: "报告详情" })).toHaveTextContent(quickID)
    expect(screen.queryByRole("region", { name: "归档性能报告" })).not.toBeInTheDocument()
  })

  it("filters archived request results and reveals redacted failure response evidence", async () => {
    const user = userEvent.setup()
    const quickID = "77777777-7777-4777-8777-777777777772"
    const snapshot = {
      schema_version: 1,
      reports: [{
        id: quickID, source: "quick_performance", generated_at: "2026-08-31T14:30:00Z", run_status: "completed", plan_name: "快速性能测试",
        model_name: "gpt-fast", channel_name: "api.example.test", passed: false, verdict: "快速性能测试未通过", issue_count: 1, case_count: 3, failed_case_count: 1, passed_case_count: 2, verified_case_count: 3, observed_case_count: 0, indeterminate_case_count: 0, attachment_count: 0,
      }],
    } as unknown as ReportSnapshot
    const getDetail = vi.fn(async () => failedQuickDetail(quickID) as unknown as ReportDetail)
    const exportReport = vi.fn(async () => ({ filename: `${quickID}.json`, media_type: "application/json", data_base64: "e30=" }))

    render(
      <ReportWorkspace
        snapshot={snapshot}
        getDetail={getDetail}
        exportReport={exportReport}
        saveReportExport={vi.fn(async () => true)}
        copyReportPNG={vi.fn(async () => undefined)}
      />,
    )

    await user.click(screen.getByRole("button", { name: "查看报告：性能测试未通过" }))
    const archivedReport = await screen.findByRole("region", { name: "归档性能报告" })
    expect(within(archivedReport).getByRole("figure", { name: "请求结果分布：成功 2，失败 1" })).toBeInTheDocument()
    expect(within(archivedReport).getByRole("table", { name: "逐请求结果" })).toBeInTheDocument()

    await user.click(within(archivedReport).getByRole("button", { name: "失败 1" }))
    expect(within(archivedReport).getByRole("row", { name: /请求 1/ })).toBeInTheDocument()
    expect(within(archivedReport).queryByRole("row", { name: /请求 2/ })).not.toBeInTheDocument()
    await user.click(within(archivedReport).getByRole("button", { name: "查看请求 1 详情" }))

    const requestDetail = within(archivedReport).getByRole("region", { name: "请求 1 详情" })
    expect(requestDetail).toHaveTextContent("鉴权失败")
    expect(requestDetail).toHaveTextContent("req-report-safe")
    expect(requestDetail).toHaveTextContent("quota exhausted")
    expect(requestDetail).not.toHaveTextContent("sk-report-private")
  })

  it("keeps core and capacity conclusions while omitting the lower SLO/capacity block from the view and visual exports", async () => {
    const user = userEvent.setup()
    const quickID = "77777777-7777-4777-8777-777777777774"
    const detail = phaseFourQuickDetail(quickID, "failed") as unknown as Extract<ReportDetail, { source: "quick_performance" }>
    detail.performance_overviews = { [quickID]: performanceOverviewFixture() }
    const original = structuredClone(detail)
    const exportVisualReport = vi.fn(async (element: HTMLElement, format: "html" | "png" | "pdf") => {
      expect(format).toBe("html")
      expect(within(element).queryByRole("table", { name: "容量阶梯结果", hidden: true })).not.toBeInTheDocument()
      expect(within(element).queryByRole("heading", { name: "SLO 与容量", hidden: true })).not.toBeInTheDocument()
      expect(element).toHaveTextContent("3 / 6 项达标")
      return { filename: `${quickID}.html`, mediaType: "text/html", blob: new Blob(["report"]) }
    })
    render(
      <ReportWorkspace
        snapshot={quickSnapshot(quickID, "容量评估未通过")}
        getDetail={vi.fn(async () => detail)}
        exportReport={vi.fn()}
        saveReportExport={vi.fn(async () => true)}
        copyReportPNG={vi.fn()}
        exportVisualReport={exportVisualReport}
      />,
      { wrapper: TooltipProvider },
    )
    await user.click(screen.getByRole("button", { name: "查看报告：容量评估未通过" }))

    const report = await screen.findByRole("region", { name: "归档性能报告" })
    expect(within(report).queryByRole("heading", { name: "SLO 与容量" })).not.toBeInTheDocument()
    const headline = within(report).getByRole("region", { name: "关键性能指标" })
    expect(within(headline).getByLabelText("容量评估未通过")).toHaveTextContent("失败")
    expect(headline).toHaveTextContent("3 / 6 项达标")
    expect(headline).toHaveTextContent("SLO 达标率")
    expect(report).not.toHaveTextContent("Goodput 13 req/s")
    expect(report).toHaveTextContent(/峰值在途 \/ 配置并发\s*2 \/ 2/)
    expect(within(report).queryByRole("table", { name: "容量阶梯结果" })).not.toBeInTheDocument()

    expect(document.querySelector("[data-report-export-document]")).toBeNull()
    await user.click(screen.getByRole("button", { name: "HTML" }))
    await waitFor(() => expect(exportVisualReport).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(document.querySelector("[data-report-export-document]")).toBeNull())
    expect(detail).toEqual(original)
  })

  it("uses the selected open-loop capacity rung as the archived steady-state send target", async () => {
    const user = userEvent.setup()
    const quickID = "77777777-7777-4777-8777-777777777778"
    const detail = phaseFourQuickDetail(quickID, "failed") as unknown as Extract<ReportDetail, { source: "quick_performance" }>
    detail.performance.profile = {
      ...detail.performance.profile,
      load_mode: "open_loop",
      rate_per_second: 3,
      max_in_flight: 4,
    }
    render(
      <ReportWorkspace
        snapshot={quickSnapshot(quickID, "开放到达容量评估")}
        getDetail={vi.fn(async () => detail)}
        exportReport={vi.fn()}
        saveReportExport={vi.fn()}
        copyReportPNG={vi.fn()}
      />,
    )
    await user.click(screen.getByRole("button", { name: "查看报告：开放到达容量评估" }))

    const report = await screen.findByRole("region", { name: "归档性能报告" })
    expect(report).toHaveTextContent(/目标发送\s*2 req\/s/)
  })

  it.each([
    ["passed", "SLO 通过"],
    ["failed", "SLO 未通过"],
    ["not_evaluated", "SLO 未评估"],
  ] as const)("renders the %s SLO conclusion independently from transport", async (status, label) => {
    const user = userEvent.setup()
    const quickID = `77777777-7777-4777-8777-77777777777${status === "passed" ? "5" : status === "failed" ? "6" : "7"}`
    render(
      <ReportWorkspace
        snapshot={quickSnapshot(quickID, `${label}报告`)}
        getDetail={vi.fn(async () => phaseFourQuickDetail(quickID, status, false) as unknown as ReportDetail)}
        exportReport={vi.fn()}
        saveReportExport={vi.fn()}
        copyReportPNG={vi.fn()}
      />,
    )
    await user.click(screen.getByRole("button", { name: `查看报告：${label}报告` }))
    const report = await screen.findByRole("region", { name: "归档性能报告" })
    expect(within(report).getByLabelText("传输与协议通过")).toHaveTextContent("通过")
    const assessment = within(report).getByLabelText(label)
    expect(assessment).toHaveTextContent(status === "passed" ? "通过" : status === "failed" ? "失败" : "未评")
    assessment.focus()
    expect(await screen.findByRole("tooltip")).toHaveTextContent(label)
  })

  it("renders current sparse reports using optional profile defaults", async () => {
    const user = userEvent.setup()
    const quickID = "77777777-7777-4777-8777-777777777773"
    const snapshot = {
      schema_version: 1,
      reports: [{
        id: quickID, source: "quick_performance", generated_at: "2026-08-31T14:30:00Z", run_status: "completed",
        plan_name: "旧版快速性能测试", model_name: "gpt-fast", channel_name: "api.example.test", passed: true,
        verdict: "旧版快速性能测试通过", issue_count: 0, case_count: 3, failed_case_count: 0, passed_case_count: 3, verified_case_count: 3, observed_case_count: 0, indeterminate_case_count: 0, attachment_count: 0,
      }],
    } as unknown as ReportSnapshot

    render(
      <ReportWorkspace
        snapshot={snapshot}
        getDetail={vi.fn(async () => sparseQuickDetail(quickID) as unknown as ReportDetail)}
        exportReport={vi.fn()}
        saveReportExport={vi.fn()}
        copyReportPNG={vi.fn()}
      />,
    )
    await user.click(screen.getByRole("button", { name: "查看报告：旧版快速性能测试通过" }))

    const archivedReport = await screen.findByRole("region", { name: "归档性能报告" })
    expect(archivedReport).toHaveTextContent("恒定间隔")
    expect(archivedReport).toHaveTextContent("固定 Token")
    expect(archivedReport).not.toHaveTextContent("准备阶段与预算")
    expect(archivedReport).not.toHaveTextContent("SLO 与容量")
    expect(within(archivedReport).queryByRole("table", { name: "时间切片" })).not.toBeInTheDocument()
  })
})

function quickSnapshot(reportID: string, verdict: string): ReportSnapshot {
  return {
    schema_version: 1,
    reports: [{
      id: reportID,
      source: "quick_performance",
      generated_at: "2026-08-31T14:30:00Z",
      run_status: "completed",
      plan_name: "快速性能测试",
      model_name: "gpt-fast",
      channel_name: "api.example.test",
      passed: true,
      verdict,
      issue_count: 0,
      case_count: 4,
      failed_case_count: 0, passed_case_count: 4, verified_case_count: 4, observed_case_count: 0, indeterminate_case_count: 0,
      attachment_count: 0,
    }],
  }
}

function quickDetail(reportID: string) {
  return {
    schema_version: 1,
    source: "quick_performance",
    performance: {
      schema_version: 2,
      execution_origin: null,
    protocol: "openai-chat" as const,
      report_id: reportID,
      generated_at: "2026-08-31T14:30:00Z",
      archived: true,
      archive_status: "archived",
      model_id: "gpt-fast",
      success: true,
      address_mode: "base_url",
      base_url: "https://api.example.test/v1",
      endpoint: "https://api.example.test/v1/chat/completions",
      profile: {
        load_mode: "fixed_concurrency", request_count: 0, duration_ms: 1_000, concurrency: 2,
        arrival_pattern: "constant", workload_mode: "normal", random_seed: 424242,
        input_tokens_stddev: 2, output_tokens_stddev: 4, shared_prefix_tokens: 8,
        warmup_requests: 1, ramp_duration_ms: 1_000, ramp_request_cap: 2, slice_duration_ms: 1_000,
        timeout_ms: 30_000, input_tokens: 20, output_tokens: 32,
      },
      progress: { phase: "completed", planned: 9_997, offered: 3, launched: 3, completed: 3, in_flight: 0, peak_in_flight: 2, succeeded: 3, failed: 0, rejected: 0, capped: false, send_duration_ms: 2_400, drain_duration_ms: 100, total_duration_ms: 2_500 },
      metrics: {
        completed: 3, succeeded: 3, failed: 0, timed_out: 0, success_rate_percent: 100,
        offered_qps: 50, launched_qps: 50, completed_qps: 33.3, successful_request_qps: 33.3, request_qps: 33.3, rpm: 2_000,
        input_tpm: 40_000, output_tpm: 64_000, total_tpm: 104_000, generation_tps: 1_066.7,
        ttft_p50_ms: 30, ttft_p90_ms: 40, ttft_p95_ms: 42, ttft_p99_ms: 44, ttft_average_ms: 32,
        tpot_p50_ms: 4, tpot_p90_ms: 5, tpot_p95_ms: 6, tpot_p99_ms: 7, tpot_average_ms: 4.5,
        e2e_p50_ms: 60, e2e_p90_ms: 75, e2e_p95_ms: 80, e2e_p99_ms: 84, e2e_average_ms: 65,
        schedule_lag_p50_ms: 0, schedule_lag_p90_ms: 1.8, schedule_lag_p95_ms: 2, schedule_lag_p99_ms: 2.8, schedule_lag_average_ms: 0.5,
        prompt_tokens: 60, completion_tokens: 96, cached_tokens: 0, cache_rate_percent: 0,
      },
      samples: [
        sample(0, 60, 60, 30, 4), sample(1, 75, 74, 40, 5), sample(2, 90, 88, 44, 7),
      ],
      failures: [],
      request_budget: { limit: 10_000, warmup_cap: 1, ramp_cap: 2, measured_cap: 9_997, total_cap: 10_000 },
      warmup: trafficSummary(1, 1),
      ramp: {
        shape: "linear_staircase", duration_ms: 1_000, steps: 2, target_concurrency: 2,
        completed_window: false, traffic: { ...trafficSummary(2, 2), capped: true },
      },
      time_slices: [
        { ...timeSlice(0, 0, 1_000, false, true), offered: 3, launched: 3, completed: 3, succeeded: 3, prompt_tokens: 60, completion_tokens: 96 },
        timeSlice(2, 2_000, 2_500, true, false, 0),
      ],
    },
  }
}

function phaseFiveQuickDetail(reportID: string) {
  const detail = quickDetail(reportID)
  const emptyLatency = { count: 0, p50_ms: 0, p95_ms: 0, p99_ms: 0, average_ms: 0 }
  const emptyCount = { count: 0, p50: 0, p95: 0, p99: 0, average: 0 }
  return parseReportDetail({
    ...detail,
    performance: {
      ...detail.performance,
      schema_version: 2,
      metrics: {
        ...detail.performance.metrics,
        offered_qps: 1.25, launched_qps: 1.25, completed_qps: 1.2, successful_request_qps: 1.2,
        request_qps: 1.2, rpm: 72, input_tpm: 1_440, output_tpm: 2_304, total_tpm: 3_744, generation_tps: 38.4,
        ttft_samples: 3,
        ttft_p50_ms: 20, ttft_p90_ms: 20, ttft_p95_ms: 20, ttft_p99_ms: 20, ttft_average_ms: 20,
        tpot_p50_ms: 54 / 31, tpot_p90_ms: 65.2 / 31, tpot_p95_ms: 66.6 / 31,
        tpot_p99_ms: 67.72 / 31, tpot_average_ms: 54 / 31,
        e2e_p50_ms: 74, e2e_p90_ms: 85.2, e2e_p95_ms: 86.6, e2e_p99_ms: 87.72, e2e_average_ms: 74,
        schedule_lag_p50_ms: 1, schedule_lag_p90_ms: 1.8, schedule_lag_p95_ms: 1.9,
        schedule_lag_p99_ms: 1.98, schedule_lag_average_ms: 1,
        ttfb_samples: 3, ttfb_p50_ms: 10, ttfb_p95_ms: 10, ttfb_p99_ms: 10, ttfb_average_ms: 10,
        ttft_any_samples: 3, ttft_any_p50_ms: 20, ttft_any_p95_ms: 20, ttft_any_p99_ms: 20, ttft_any_average_ms: 20,
        ttft_visible_samples: 3, ttft_visible_p50_ms: 30, ttft_visible_p95_ms: 30, ttft_visible_p99_ms: 30, ttft_visible_average_ms: 30,
        ttst_samples: 3, ttst_p50_ms: 40, ttst_p95_ms: 40, ttst_p99_ms: 40, ttst_average_ms: 40,
        observed_icl_samples: 3, observed_icl_p50_ms: 20, observed_icl_p95_ms: 20, observed_icl_p99_ms: 20, observed_icl_average_ms: 20,
        semantic_chunk_count_samples: 3, semantic_chunk_count_p50: 3, semantic_chunk_count_p95: 3,
        semantic_chunk_count_p99: 3, semantic_chunk_count_average: 3,
      },
      samples: detail.performance.samples.map((item) => ({
        ...item,
        target_input_tokens: [22, 19, 19][item.request_index],
        target_output_tokens: [35, 22, 28][item.request_index],
        ttft_ms: 20,
        ttfb_ms: 10,
        ttft_any_ms: 20,
        ttft_visible_ms: 30,
        ttst_ms: 40,
        observed_icl_ms: 20,
        semantic_chunk_count: 3,
        tpot_ms: (item.e2e_ms - 20) / (item.completion_tokens - 1),
      })),
      time_slices: [
        {
          ...detail.performance.time_slices[0],
          ttfb: { count: 3, p50_ms: 10, p95_ms: 10, p99_ms: 10, average_ms: 10 },
          ttft_any: { count: 3, p50_ms: 20, p95_ms: 20, p99_ms: 20, average_ms: 20 },
          ttft_visible: { count: 3, p50_ms: 30, p95_ms: 30, p99_ms: 30, average_ms: 30 },
          ttft: { count: 3, p50_ms: 20, p95_ms: 20, p99_ms: 20, average_ms: 20 },
          ttst: { count: 3, p50_ms: 40, p95_ms: 40, p99_ms: 40, average_ms: 40 },
          observed_icl: { count: 3, p50_ms: 20, p95_ms: 20, p99_ms: 20, average_ms: 20 },
          semantic_chunk_count: { count: 3, p50: 3, p95: 3, p99: 3, average: 3 },
          tpot: { count: 3, p50_ms: 54 / 31, p95_ms: 66.6 / 31, p99_ms: 67.72 / 31, average_ms: 54 / 31 },
          e2e: { count: 3, p50_ms: 74, p95_ms: 86.6, p99_ms: 87.72, average_ms: 74 },
        },
        {
          ...detail.performance.time_slices[1],
          ttfb: emptyLatency,
          ttft_any: emptyLatency,
          ttft_visible: emptyLatency,
          ttft: emptyLatency,
          ttst: emptyLatency,
          observed_icl: emptyLatency,
          semantic_chunk_count: emptyCount,
          tpot: emptyLatency,
          e2e: emptyLatency,
        },
      ],
    },
  })
}

function phaseFourQuickDetail(
  reportID: string,
  status: "passed" | "failed" | "not_evaluated",
  withCapacity = true,
) {
  const detail = quickDetail(reportID)
  const passed = {
    status: "passed" as const,
    thresholds: { ttft_ms: 50, tpot_ms: 0, e2e_ms: 0 },
    target_percent: 90,
    total_requests: 4,
    good_requests: 4,
    bad_requests: 0,
    good_request_percent: 100,
    goodput_qps: 12.5,
    violations: { transport: 0, ttft: 0, tpot: 0, e2e: 0 },
  }
  const assessment = status === "passed" ? passed : status === "not_evaluated" ? {
    ...passed,
    status: "not_evaluated" as const,
  } : {
    ...passed,
    status: "failed" as const,
    good_requests: 2,
    bad_requests: 2,
    good_request_percent: 50,
    goodput_qps: 6.25,
    violations: { transport: 0, ttft: 2, tpot: 0, e2e: 0 },
  }
  const failed = { ...assessment, status: "failed" as const }
  const rung = (index: number, target: number, slo: QuickPerformanceSLOAssessment = passed) => ({
    index,
    target,
    success: true,
    progress: {
      ...detail.performance.progress,
      planned: 4,
      offered: 4,
      launched: 4,
      completed: 4,
      succeeded: 4,
      capacity_rung_number: index + 1,
      capacity_rung_count: 3,
      capacity_target: target,
    },
    metrics: { ...detail.performance.metrics, completed: 4, succeeded: 4 },
    failures: [],
    slo_assessment: slo,
  })
  const selectedRung = rung(1, 2)
  return {
    ...detail,
    performance: {
      ...detail.performance,
      profile: {
        ...detail.performance.profile,
        request_count: 4,
        duration_ms: 0,
        concurrency: 3,
        slo_ttft_ms: 50,
        slo_target_percent: 90,
        ...(withCapacity ? { capacity_enabled: true, capacity_start: 1, capacity_step: 1 } : {}),
      },
      progress: withCapacity ? selectedRung.progress : detail.performance.progress,
      metrics: withCapacity ? selectedRung.metrics : detail.performance.metrics,
      slo_assessment: withCapacity ? passed : assessment,
      ...(withCapacity ? {
        request_budget: { limit: 10_000, warmup_cap: 0, ramp_cap: 0, measured_cap: 12, total_cap: 12 },
        capacity_result: {
          status: "failed" as const,
          selected_rung_index: 1,
          highest_passing_rung_index: 1,
          rungs: [rung(0, 1), selectedRung, rung(2, 3, failed)],
        },
      } : {}),
    },
  }
}

function sample(requestIndex: number, finished: number, e2e: number, ttft: number, tpot: number) {
  const targetInput = [18, 20, 22][requestIndex]
  const targetOutput = [28, 32, 36][requestIndex]
  return { request_index: requestIndex, scheduled_offset_ms: 0, started_offset_ms: requestIndex, finished_offset_ms: finished, schedule_lag_ms: requestIndex, e2e_ms: e2e, ttft_ms: ttft, tpot_ms: tpot, http_status: 200, success: true, timed_out: false, prompt_tokens: 20, completion_tokens: 32, cached_tokens: 0, target_input_tokens: targetInput, target_output_tokens: targetOutput }
}

function trafficSummary(requestCap: number, completed: number) {
  return {
    request_cap: requestCap, offered: completed, launched: completed, completed, succeeded: completed,
    failed: 0, timed_out: 0, rejected: 0, peak_in_flight: Math.min(2, completed),
    prompt_tokens: completed * 20, completion_tokens: completed * 32, cached_tokens: 0,
    send_duration_ms: 60, drain_duration_ms: 10, total_duration_ms: 70,
    failures: [], stopped: false, capped: false,
  }
}

function timeSlice(sliceIndex: number, startMS: number, endMS: number, partial: boolean, withLatency: boolean, completed = 1) {
  const empty = { count: 0, p50_ms: 0, p95_ms: 0, p99_ms: 0 }
  return {
    slice_index: sliceIndex, start_ms: startMS, end_ms: endMS, partial,
    offered: completed, launched: completed, completed, succeeded: completed, failed: 0, rejected: 0,
    prompt_tokens: completed * 20, completion_tokens: completed * 32, cached_tokens: 0,
    ttft: withLatency ? { count: completed, p50_ms: 30, p95_ms: 40, p99_ms: 45 } : empty,
    tpot: withLatency ? { count: completed, p50_ms: 4, p95_ms: 6, p99_ms: 7 } : empty,
    e2e: withLatency ? { count: completed, p50_ms: 60, p95_ms: 80, p99_ms: 90 } : empty,
  }
}

function sparseQuickDetail(reportID: string) {
  const detail = quickDetail(reportID)
  const {
    request_budget: _budget,
    warmup: _warmup,
    ramp: _ramp,
    time_slices: _slices,
    ...legacyPerformance
  } = detail.performance
  const {
    arrival_pattern: _arrival,
    workload_mode: _workload,
    random_seed: _seed,
    input_tokens_stddev: _inputDeviation,
    output_tokens_stddev: _outputDeviation,
    shared_prefix_tokens: _sharedPrefix,
    warmup_requests: _warmupRequests,
    ramp_duration_ms: _rampDuration,
    ramp_request_cap: _rampCap,
    slice_duration_ms: _sliceDuration,
    ...legacyProfile
  } = legacyPerformance.profile
  const { capped: _capped, ...legacyProgress } = legacyPerformance.progress
  return {
    ...detail,
    performance: {
      ...legacyPerformance,
      profile: {
        ...legacyProfile,
        load_mode: "open_loop",
        concurrency: 0,
        rate_per_second: 10,
        max_in_flight: 2,
      },
      progress: legacyProgress,
    },
  }
}

function failedQuickDetail(reportID: string) {
  const detail = quickDetail(reportID)
  return {
    ...detail,
    performance: {
      ...detail.performance,
      success: false,
      progress: { ...detail.performance.progress, succeeded: 2, failed: 1 },
      metrics: {
        ...detail.performance.metrics,
        succeeded: 2,
        failed: 1,
        success_rate_percent: 66.67,
        prompt_tokens: 40,
        completion_tokens: 64,
      },
      samples: detail.performance.samples.map((entry, index) => index === 0 ? {
        ...entry,
        http_status: 401,
        success: false,
        prompt_tokens: 0,
        completion_tokens: 0,
        error_code: "authentication_failed",
        response_evidence: {
          capture_status: "captured",
          content_type: "application/json",
          request_id: "req-report-safe",
          body: "{\"error\":{\"message\":\"quota exhausted\",\"api_key\":\"[REDACTED]\"}}",
          body_bytes: 96,
          truncated: false,
          redacted: true,
        },
      } : entry),
      failures: [{ error_code: "authentication_failed", count: 1 }],
    },
  }
}
