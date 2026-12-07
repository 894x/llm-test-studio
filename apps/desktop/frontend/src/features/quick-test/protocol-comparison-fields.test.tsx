import { render, screen, within } from "@testing-library/react"
import { I18nextProvider } from "react-i18next"
import { expect, it } from "vitest"
import { createAppI18n } from "@/i18n/i18n"
import { parseComparisonSnapshot } from "@/features/comparisons/data"
import { reportID } from "@/test/protocol-report-fixture"
import { protocolBatchItems } from "./protocol-batch-history"
import { canStartProtocolComparison, parseProtocolComparisonPreview, runnableComparisonProtocols } from "./protocol-comparison-data"
import { ProtocolComparisonPreviewFields } from "./protocol-comparison-fields"

it("shows per-protocol skipped Cases and accepts older previews without the count", () => {
  const i18n = createAppI18n("zh-CN")
  const data = parseProtocolComparisonPreview({ targets: [
    { protocol: "openai-chat", available: true, cases: 12, requests: 15 },
    { protocol: "openai-responses", available: true, cases: 4, requests: 4, skipped_cases: 8 },
    { protocol: "anthropic-messages", available: false, cases: 0, requests: null, skipped_cases: 12 },
  ] })
  render(<I18nextProvider i18n={i18n}>
    <ProtocolComparisonPreviewFields preview={{ data, loading: false, error: false, retry: () => {} }} />
  </I18nextProvider>)
  const [chat, responses, messages] = screen.getAllByRole("listitem")
  expect(within(chat).getByText(/12 个用例/)).toBeVisible()
  expect(within(responses).getByText(/4 个用例.*跳过 8 个用例/)).toBeVisible()
  expect(within(messages).getByText(/缺少可执行定义.*跳过 12 个用例/)).toBeVisible()
})

it("starts with two runnable protocols and shows an empty protocol as skipped", () => {
  const chat = { protocol: "openai-chat", available: true, cases: 12, requests: 15 }
  const responses = { protocol: "openai-responses", available: true, cases: 4, requests: 4, skipped_cases: 8 }
  const messages = { protocol: "anthropic-messages", available: false, skipped: true, cases: 0, requests: null, skipped_cases: 12 }
  const data = parseProtocolComparisonPreview({ targets: [chat, responses, messages] })
  expect(canStartProtocolComparison(data)).toBe(true)
  expect(runnableComparisonProtocols(data)).toEqual(["openai-chat", "openai-responses"])
  const single = parseProtocolComparisonPreview({ targets: [chat, { ...messages, protocol: responses.protocol }, messages] })
  expect(canStartProtocolComparison(single)).toBe(false)
  const invalid = parseProtocolComparisonPreview({ targets: [chat, responses, { ...messages, skipped: false, missing_item: "Broken Case" }] })
  expect(canStartProtocolComparison(invalid)).toBe(false)
  render(<I18nextProvider i18n={createAppI18n("zh-CN")}>
    <ProtocolComparisonPreviewFields preview={{ data, loading: false, error: false, retry: () => {} }} />
  </I18nextProvider>)
  expect(within(screen.getAllByRole("listitem")[2]).getByText("已跳过 · 跳过 12 个用例")).toBeVisible()
})

it("restores a skipped lane in two-protocol batch history", () => {
  const { comparisons } = parseComparisonSnapshot({ schema_version: 1, comparisons: [{
    id: reportID(1), created_at: "2026-09-09T14:00:00Z", status: "completed", plan_id: reportID(2), plan_name: "Suite",
    model_id: reportID(3), model_name: "Model", channels: ["openai-chat", "openai-responses"].map((protocol, index) => ({
      protocol, suite: true, channel_id: reportID(4), channel_name: "Gateway", run_id: reportID(5 + index), run_status: "completed",
      report_ready: true, passed: true, verdict: "pass", metrics: {},
    })),
  }] })
  expect(protocolBatchItems(comparisons, "functional")[0].protocols).toEqual([
    { protocol: "openai-chat", status: "completed" },
    { protocol: "openai-responses", status: "completed" },
    { protocol: "anthropic-messages", status: "skipped" },
  ])
})
