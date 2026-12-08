import { render, screen, within } from "@testing-library/react"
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
  return { inspection, report }
}

it("shows the V3 reference target before official samples are collected", async () => {
  const { inspection } = createFingerprintFixture()
  const oldProbes = inspection.reference.probes
  const primary = {
    schema_version: 1, protocol: "openai-chat", suite_id: MODEL_FINGERPRINT_SUITE_ID,
    model: "deepseek-flash", documented_version: "Example version", endpoint: "https://example.test",
    plan_name: "模型指纹采样 V3 · 96 × 5", library_version: "3", samples_per_probe: 5,
    reference_samples_per_probe: 5, reference_samples: 0, reference_batches: 0,
    probes: [...oldProbes, ...oldProbes.map(probe => ({ ...probe, id: probe.id.replace(/^0/, "1") }))]
      .map(probe => ({ ...probe, counts: [0, 0, 0, 0, 0] })),
  }
  const library = parseFingerprintLibrary({ ...primary, references: [primary] })
  const emptyReports = async () => ({ schema_version: 1 as const, reports: [] })
  render(<I18nextProvider i18n={createAppI18n("zh-CN")}>
    <FingerprintWorkspace client={{ getModelFingerprint: async () => library, getReports: emptyReports }}
      onOpenPlans={vi.fn()} />
  </I18nextProvider>)

  expect(await screen.findByText("官方响应 0 / 480")).toBeVisible()
  expect(screen.getByText("指纹库 3 · 每次 96 道探针 × 5 次")).toBeVisible()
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
  expect(screen.queryByRole("button", { name: "加入官方指纹" })).toBeNull()

  await user.click(screen.getByRole("combobox", { name: "参考模型" }))
  await user.click(await screen.findByRole("option", { name: "Second model" }))
  expect(screen.getByRole("region", { name: "与 Second model 的分项相似度" })).toHaveTextContent("80 / 100")
  const rows = within(screen.getByRole("table", { name: "" })).getAllByRole("row")
  expect(within(rows[1]).getByText("A 1")).toBeVisible()
})
