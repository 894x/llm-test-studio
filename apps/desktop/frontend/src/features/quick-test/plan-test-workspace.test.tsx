import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { I18nextProvider } from "react-i18next"
import { describe, expect, it, vi } from "vitest"
import { createAppI18n } from "@/i18n/i18n"
import { BUILTIN_CATALOG } from "@/features/catalog/builtin-catalog.fixture"
import type { CatalogSnapshot } from "@/features/catalog/data"
import { FIXTURE_CATALOG, FIXTURE_WORKSPACE } from "@/test/workspace-fixtures"
import { controlFixture, executionClient, jobFixture } from "@/test/jobs-fixture"
import type { JobView } from "@/features/jobs/data"
import type { WorkspaceRun } from "@/features/runs/data"
import { FINGERPRINT_RUN_VERSIONS, MODEL_FINGERPRINT_PLAN_ID } from "@/features/fingerprint/data"
import { PlanTestWorkspace } from "./plan-test-workspace"

const ladder = BUILTIN_CATALOG.plans.find(plan => plan.protocol === "openai-chat" && plan.name.includes("输入 Token 阶梯"))!
const custom = { ...ladder, id: "12121212-1212-4212-8212-121212121212", builtin: false, name: "自建完整计划",
  entries: ladder.entries.slice(0, 2).map(entry => ({ ...entry, on_failure: "stop" as const })), entry_count: 2 }
const catalog: CatalogSnapshot = { ...FIXTURE_CATALOG, plans: [ladder, custom] }
const model = catalog.models[0]
const channel = catalog.channels[0]
const upstreamModel = catalog.channel_models.find(item => item.channel_id === channel.id && item.model_id === model.id)!.upstream_model_name
const savedRun: WorkspaceRun = { ...FIXTURE_WORKSPACE.runs[0], source: undefined,
  plan_id: ladder.id, plan_name: "历史阶梯计划", model_id: model.id, model_name: model.name,
  channel_id: channel.id, channel_name: channel.name, status: "completed", conclusion: "passed",
  report_id: "34343434-3434-4434-8434-343434343434" }

function setup(runs: WorkspaceRun[] = [], options: Partial<React.ComponentProps<typeof PlanTestWorkspace>> = {}) {
  const job = jobFixture({ kind: "run", report_ids: [], run_ids: [] })
  const actions = {
    ...executionClient(),
    getRunHistory: vi.fn(async (_after: string) => ({ schema_version: 1 as const, runs, next_cursor: "" })),
    getFingerprintRunHistory: vi.fn(async (_after: string) => ({ schema_version: 1 as const, runs, next_cursor: "" })),
    getRunSummaries: vi.fn(async (ids: string[]) => ({ schema_version: 1 as const, runs: runs.filter(run => ids.includes(run.id)), next_cursor: "" })),
    getAvailableReports: vi.fn(async () => []),
    getReportGeneration: vi.fn(async () => ({ schema_version: 1 as const, runs: [] })),
    subscribeRemoteResults: vi.fn(() => () => {}),
  }
  actions.launchJob.mockResolvedValue(job)
  actions.getJob.mockResolvedValue(job)
  const onOpenReport = vi.fn()
  const onOpenExecution = vi.fn()
  const loadPlans = vi.fn(async () => {})
  const view = render(<I18nextProvider i18n={createAppI18n("zh-CN")}>
    <PlanTestWorkspace catalog={catalog} modeControl={<span>模式选择</span>} actions={actions}
      loadPlans={loadPlans} onOpenReport={onOpenReport} onOpenExecution={onOpenExecution} {...options} />
  </I18nextProvider>)
  return { ...actions, onOpenReport, onOpenExecution, loadPlans, ...view }
}

async function select(user: ReturnType<typeof userEvent.setup>, label: string, name: string | RegExp) {
  await user.click(screen.getByRole("combobox", { name: label }))
  await user.click(screen.getByRole("option", { name }))
}
async function configure(user: ReturnType<typeof userEvent.setup>, name = ladder.name) {
  await select(user, "测试计划", new RegExp(name))
  await select(user, "从渠道填充", channel.name)
  await user.clear(screen.getByRole("combobox", { name: "模型 ID" }))
  await user.type(screen.getByRole("combobox", { name: "模型 ID" }), upstreamModel)
  await user.keyboard("{Escape}")
}

describe("plan test workspace", () => {
  it("launches the fixed fingerprint plan only when requested and opens its archived result", async () => {
    const user = userEvent.setup()
    const plan = BUILTIN_CATALOG.plans.find(item => item.id === MODEL_FINGERPRINT_PLAN_ID)!
    const run = { ...savedRun, plan_id: plan.id, plan_name: plan.name, fingerprint_note: "归档备注" }
    const archivedRun = {
      ...savedRun, id: "12121212-3434-4434-8434-343434343434", report_id: "12345678-3434-4434-8434-343434343434",
      plan_id: "7f626c44-a953-5ba6-9a92-cdb84099d573", plan_name: "模型指纹采样 · 48 × 5",
    }
    const actions = setup([run, archivedRun, { ...savedRun, id: "45343434-3434-4434-8434-343434343434" }], {
      fingerprint: true,
      catalog: { ...catalog, plans: [ladder, plan] },
      connection: { protocol: "openai-chat", model: upstreamModel, channel_id: channel.id },
    })

    expect(screen.getByText("96 道探针 · 每道 10 次 · 共 960 次请求")).toBeInTheDocument()
    expect(screen.queryByRole("combobox", { name: "测试计划" })).not.toBeInTheDocument()
    expect(screen.getByRole("combobox", { name: "协议" })).toBeDisabled()
    await user.click(await screen.findByRole("button", { name: `打开报告 ${archivedRun.plan_name}` }))
    expect(actions.onOpenReport).toHaveBeenCalledWith(archivedRun.report_id)
    expect(actions.getFingerprintRunHistory).toHaveBeenCalledWith("")
    expect(actions.getRunHistory).not.toHaveBeenCalled()
    expect(actions.launchJob).not.toHaveBeenCalled()
    const concurrency = screen.getByRole("spinbutton", { name: "并发数" })
    const timeout = screen.getByRole("spinbutton", { name: "单请求超时（秒）" })
    expect(concurrency).toHaveValue(8)
    expect(timeout).toHaveValue(30)
    const note = screen.getByRole("textbox", { name: "备注" })
    const start = screen.getByRole("button", { name: "开始指纹测试" })
    expect(note.compareDocumentPosition(start) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    await user.type(note, "对照官方基线")
    fireEvent.change(concurrency, { target: { value: "97" } })
    expect(start).toBeDisabled()
    fireEvent.change(concurrency, { target: { value: "12" } })
    fireEvent.change(timeout, { target: { value: "45" } })
    await user.click(start)
    expect(actions.launchJob).toHaveBeenCalledWith(expect.objectContaining({
      kind: "plan",
      plan: expect.objectContaining({
        plan_id: MODEL_FINGERPRINT_PLAN_ID,
        fingerprint_load: { concurrency: 12, request_timeout_seconds: 45, note: "对照官方基线" },
        connection: expect.objectContaining({ protocol: "openai-chat", channel_id: channel.id, model: upstreamModel }),
      }),
    }))
    expect(screen.queryByText("历史阶梯计划")).not.toBeInTheDocument()
    const reportButton = await screen.findByRole("button", { name: `打开报告 ${run.plan_name}` })
    await user.click(reportButton)
    expect(actions.onOpenReport).toHaveBeenCalledWith(run.report_id)
    await user.clear(note)
    await user.click(screen.getByRole("button", { name: plan.name, current: true }))
    expect(note).toHaveValue("对照官方基线")
    await user.click(screen.getByRole("button", { name: run.plan_name, current: false }))
    expect(note).toHaveValue("归档备注")
  })

  it("opens all fingerprint model candidates from the dropdown before filtering typed text", async () => {
    const user = userEvent.setup()
    const plan = BUILTIN_CATALOG.plans.find(item => item.id === MODEL_FINGERPRINT_PLAN_ID)!
    setup([], {
      fingerprint: true,
      catalog: { ...catalog, plans: [plan], models: [
        { ...model, name: "deepseek-flash", protocols: ["openai-chat"] },
        { ...model, name: "deepseek-v4-pro", protocols: ["openai-chat"] },
      ] },
    })
    const input = screen.getByRole("combobox", { name: "模型 ID" })
    const group = input.closest<HTMLElement>('[data-slot="autocomplete-input-group"]')!
    expect(input).toHaveValue("deepseek-flash")
    await user.click(within(group).getByRole("button", { name: "显示候选" }))
    expect(await screen.findByRole("option", { name: "deepseek-flash" })).toBeVisible()
    await user.clear(input)
    await user.type(input, "v4")
    expect(screen.queryByRole("option", { name: "deepseek-flash" })).not.toBeInTheDocument()
    await user.click(await screen.findByRole("option", { name: "deepseek-v4-pro" }))
    expect(input).toHaveValue("deepseek-v4-pro")
  })

  it("switches from V4 to V3 and V2 without changing the fingerprint test connection", async () => {
    const user = userEvent.setup()
    const plans = FINGERPRINT_RUN_VERSIONS.map(version => BUILTIN_CATALOG.plans.find(plan => plan.id === version.planID)!)
    const actions = setup([], {
      fingerprint: true,
      catalog: { ...catalog, plans },
      connection: { protocol: "openai-chat", model: upstreamModel, channel_id: channel.id },
    })

    await user.click(screen.getByRole("combobox", { name: "题集版本" }))
    expect(screen.getByRole("option", { name: "V3" })).toBeVisible()
    expect(screen.queryByRole("option", { name: "V1" })).not.toBeInTheDocument()
    await user.click(screen.getByRole("option", { name: "V3" }))
    expect(screen.getByText("96 道探针 · 每道 5 次 · 共 480 次请求")).toBeInTheDocument()
    await user.click(screen.getByRole("combobox", { name: "题集版本" }))
    await user.click(screen.getByRole("option", { name: "V2" }))
    expect(screen.getByText("48 道探针 · 每道 5 次 · 共 240 次请求")).toBeInTheDocument()
    const concurrency = screen.getByRole("spinbutton", { name: "并发数" })
    expect(concurrency).toHaveAttribute("max", "48")
    await user.click(screen.getByRole("button", { name: "开始指纹测试" }))
    expect(actions.launchJob).toHaveBeenCalledWith(expect.objectContaining({
      kind: "plan",
      plan: expect.objectContaining({
        plan_id: plans[2].id,
        fingerprint_load: { concurrency: 8, request_timeout_seconds: 30 },
        connection: expect.objectContaining({ channel_id: channel.id, model: upstreamModel }),
      }),
    }))
  })

  it("disables fingerprint sampling when the built-in budget does not match", () => {
    const plan = BUILTIN_CATALOG.plans.find(item => item.id === MODEL_FINGERPRINT_PLAN_ID)!
    setup([], {
      fingerprint: true,
      catalog: { ...catalog, plans: [{ ...plan, entries: plan.entries.map(entry => ({ ...entry, request_count: 480 })) }] },
    })
    expect(screen.getByRole("button", { name: "开始指纹测试" })).toBeDisabled()
    expect(screen.getByRole("alert")).toHaveTextContent("与标准采样不符")
  })

  it("previews the highlighted Plan's suite and run settings before selection", async () => {
    const user = userEvent.setup()
    const plan = FIXTURE_CATALOG.plans[0]
    setup([], { catalog: { ...catalog, plans: [plan] } })

    const input = screen.getByRole("combobox", { name: "测试计划" })
    await user.click(input)
    await user.keyboard("{ArrowDown}")
    const summary = screen.getByRole("region", { name: "选项预览" })
    expect(summary).toHaveTextContent("套件：OpenAI 回归套件")
    expect(summary).toHaveTextContent("固定并发 4 · 120 次请求 · 超时 30 s · 失败后继续")
    expect(input).toHaveValue("")
    await user.keyboard("{Escape}")
    expect(screen.getByRole("button", { name: "开始计划测试" })).toBeDisabled()
  })

  it("filters plan suggestions by protocol and clears the old plan when the protocol changes", async () => {
    const user = userEvent.setup()
    const responsePlan = BUILTIN_CATALOG.plans.find(plan => plan.protocol === "openai-responses" && plan.name.includes("输入 Token 阶梯"))!
    setup([], { catalog: { ...catalog, plans: [ladder, responsePlan] } })
    await user.click(screen.getByRole("combobox", { name: "测试计划" }))
    expect(screen.getAllByRole("option")).toHaveLength(1)
    expect(screen.getByRole("option")).toHaveTextContent("OpenAI Chat")
    await user.click(screen.getByRole("option"))
    await select(user, "协议", "OpenAI Responses")
    expect(screen.getByRole("button", { name: "开始计划测试" })).toBeDisabled()
    expect(screen.queryByRole("region", { name: "执行顺序" })).not.toBeInTheDocument()
    await user.click(screen.getByRole("combobox", { name: "测试计划" }))
    expect(screen.getAllByRole("option")).toHaveLength(1)
    expect(screen.getByRole("option")).toHaveTextContent("OpenAI Responses")
  })

  it("keeps dropdown arrows on ready plan and channel selectors", () => {
    setup([], { catalogResources: {
      connections: { ready: true, failed: false, retry: vi.fn() },
      plans: { ready: true, failed: false, retry: vi.fn() },
    } })
    for (const name of ["测试计划", "从渠道填充"]) {
      const field = screen.getByRole("combobox", { name }).closest('[data-slot="field"]')!
      expect(within(field as HTMLElement).getByRole("button", { name: "显示候选" })).toBeInTheDocument()
    }
  })

  it("accepts a temporary address, free-form model and API key without saving a catalog target", async () => {
    const user = userEvent.setup()
    const actions = setup([], { catalog: { ...catalog, models: [], channels: [], channel_models: [] } })
    await select(user, "测试计划", new RegExp(ladder.name))
    await user.type(screen.getByRole("textbox", { name: "接口地址" }), "https://temporary.test/v1/chat/completions")
    await user.type(screen.getByRole("combobox", { name: "模型 ID" }), "temporary-upstream")
    await user.keyboard("{Escape}")
    await user.type(screen.getByLabelText("API Key"), "session-only-secret")
    await user.click(screen.getByRole("button", { name: "开始计划测试" }))
    expect(actions.launchJob).toHaveBeenCalledWith(expect.objectContaining({ kind: "plan", plan: {
      plan_id: ladder.id, model_id: "", channel_id: "", connection: {
        protocol: "openai-chat", model: "temporary-upstream", base_url: "https://temporary.test/v1/chat/completions", api_key: "session-only-secret",
      },
    } }))
    // Changing connections and restoring a receipt must not restore its API key.
    await user.clear(screen.getByRole("textbox", { name: "接口地址" }))
    await user.type(screen.getByRole("textbox", { name: "接口地址" }), "https://other.test/v1")
    await user.type(screen.getByLabelText("API Key"), "different-key")
    await user.click(screen.getByRole("button", { name: ladder.name }))
    expect(screen.getByRole("textbox", { name: "接口地址" })).toHaveValue("https://temporary.test/v1/chat/completions")
    expect(screen.getByLabelText("API Key")).toHaveValue("")
  })

  it("focuses invalid manual connection fields before attempting to launch", async () => {
    const user = userEvent.setup()
    const actions = setup()
    await select(user, "测试计划", new RegExp(ladder.name))
    await user.click(screen.getByRole("button", { name: "开始计划测试" }))
    expect(screen.getByRole("textbox", { name: "接口地址" })).toHaveAttribute("aria-invalid", "true")
    expect(screen.getByRole("textbox", { name: "接口地址" })).toHaveFocus()
    expect(actions.launchJob).not.toHaveBeenCalled()
  })

  it("previews all ten built-in token steps and launches the entire plan at the configured executor", async () => {
    const user = userEvent.setup()
    const actions = setup()
    actions.getRemoteNodes.mockResolvedValue({ schema_version: 1, nodes: [], default_revision: 1, default: { kind: "remote", configuration_id: channel.id } })
    const before = structuredClone(ladder)
    await configure(user)
    const preview = screen.getByRole("region", { name: "执行顺序" })
    expect(within(preview).getAllByRole("listitem")).toHaveLength(10)
    expect(within(preview).getByText("512000 / 300")).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: "开始计划测试" }))
    await waitFor(() => expect(actions.launchJob).toHaveBeenCalledExactlyOnceWith({
      kind: "plan", plan: { plan_id: ladder.id, model_id: "", channel_id: "", connection: {
        protocol: ladder.protocol, model: upstreamModel, channel_id: channel.id,
      } },
      location: { kind: "remote", configuration_id: channel.id }, quick_task: null, performance: null, comparison: null,
    }))
    expect(ladder).toEqual(before)
    expect(screen.getByRole("button", { name: "开始计划测试" })).toBeEnabled()
    expect(within(screen.getByRole("list", { name: "测试记录" })).getByRole("button", { name: ladder.name })).toBeInTheDocument()
  })

  it("runs a custom multi-entry plan and preserves its per-entry failure policies", async () => {
    const user = userEvent.setup()
    const actions = setup()
    await configure(user, custom.name)
    const preview = screen.getByRole("region", { name: "执行顺序" })
    expect(within(preview).getAllByRole("listitem")).toHaveLength(2)
    expect(within(preview).getAllByText(/失败后停止/)).toHaveLength(2)
    await user.click(screen.getByRole("button", { name: "开始计划测试" }))
    expect(actions.launchJob).toHaveBeenCalledWith(expect.objectContaining({ kind: "plan", plan: {
      plan_id: custom.id, model_id: "", channel_id: "", connection: {
        protocol: custom.protocol, model: upstreamModel, channel_id: channel.id,
      },
    } }))
  })

  it("blocks duplicate submissions only until the receipt and retains independent accepted jobs", async () => {
    const user = userEvent.setup()
    const actions = setup()
    let resolve!: (job: JobView) => void
    actions.launchJob.mockImplementationOnce(() => new Promise(done => { resolve = done }))
    await configure(user)
    const button = screen.getByRole("button", { name: "开始计划测试" })
    fireEvent.submit(button.closest("form")!)
    fireEvent.submit(button.closest("form")!)
    await waitFor(() => expect(actions.launchJob).toHaveBeenCalledTimes(1))
    expect(screen.getByRole("button", { name: "正在启动…" })).toBeDisabled()
    await act(async () => resolve(jobFixture({ kind: "run", report_ids: [], run_ids: [] })))
    expect(button).toBeEnabled()
    const second = jobFixture({ kind: "run", job_id: "45454545-4545-4545-8545-454545454545", report_ids: [], run_ids: [] })
    actions.launchJob.mockResolvedValueOnce(second)
    await user.click(button)
    await waitFor(() => expect(within(screen.getByRole("list", { name: "测试记录" })).getAllByRole("button", { name: ladder.name })).toHaveLength(2))
  })

  it("restores existing plan selections and opens their original report and execution", async () => {
    const user = userEvent.setup()
    const actions = setup([savedRun])
    await user.click(await screen.findByRole("button", { name: savedRun.plan_name }))
    expect((screen.getByRole("combobox", { name: "测试计划" }) as HTMLInputElement).value).toContain(ladder.name)
    expect(screen.getByRole("button", { name: "开始计划测试" })).toBeEnabled()
    await user.click(screen.getByRole("button", { name: `打开报告 ${savedRun.plan_name}` }))
    expect(actions.onOpenReport).toHaveBeenCalledWith(savedRun.report_id)
    await user.click(screen.getByRole("button", { name: `执行详情 ${savedRun.plan_name}` }))
    await waitFor(() => expect(actions.onOpenExecution).toHaveBeenCalled())
    expect(actions.launchJob).not.toHaveBeenCalled()
  })

  it("requires replacement of deleted plans without substituting a different plan for a historical run", async () => {
    const user = userEvent.setup()
    const actions = setup([{ ...savedRun, plan_id: "56565656-5656-4656-8656-565656565656" }])
    await user.click(await screen.findByRole("button", { name: savedRun.plan_name }))
    expect(screen.getByText("原计划已不可用，请选择其他计划。")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "开始计划测试" })).toBeDisabled()
    expect(actions.launchJob).not.toHaveBeenCalled()
  })

  it("keeps loading distinct from an empty catalog and offers a failed-load retry", async () => {
    const retry = vi.fn(async () => {})
    setup([], { catalog: { ...catalog, plans: [] }, catalogResources: {
      plans: { ready: false, failed: true, retry }, connections: { ready: true, failed: false, retry },
    } })
    expect(screen.queryByText("暂无可用计划")).not.toBeInTheDocument()
    expect(screen.getByRole("button", { name: "开始计划测试" })).toBeDisabled()
    await userEvent.click(screen.getByRole("button", { name: "重试加载测试计划" }))
    expect(retry).toHaveBeenCalledOnce()
  })

  it("cancels an accepted plan using its confirmed revision and preserves pending-control feedback", async () => {
    const user = userEvent.setup()
    const actions = setup()
    actions.controlJob.mockResolvedValue(controlFixture({ kind: "cancel", observation: "unreachable" }))
    await configure(user)
    await user.click(screen.getByRole("button", { name: "开始计划测试" }))
    const cancel = await screen.findByRole("button", { name: `取消测试 ${ladder.name}` })
    await waitFor(() => expect(cancel).toBeEnabled())
    await user.click(cancel)
    expect(actions.controlJob).toHaveBeenCalledWith({ job_id: jobFixture().job_id, kind: "cancel", expected_revision: 1 })
    expect(cancel).toBeDisabled()
  })
})
