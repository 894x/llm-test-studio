import { useTranslation } from "react-i18next"
import type { CatalogPlan, CatalogPlanEntry, CatalogSuite, CatalogTestCase } from "@/features/catalog/data"
import { PROTOCOL_LABELS } from "@/features/catalog/protocols"
import { PerformanceProfileSummary } from "./performance-profile-summary"

export function SuiteOptionPreview({ suite, cases }: { suite: CatalogSuite; cases: ReadonlyMap<string, CatalogTestCase> }) {
  const { t } = useTranslation("quickTest")
  return <div className="grid gap-2">
    <h3 className="font-medium">{t("preview.suiteCases")}</h3>
    {suite.cases.length ? <ul className="grid gap-2">
      {suite.cases.map(({ case_id }) => {
        const testCase = cases.get(case_id)
        return <li key={case_id}>
          <div>{testCase?.name ?? t("preview.caseUnavailable")}</div>
          {testCase && testCase.key !== testCase.name && <div className="font-mono text-[11px] text-muted-foreground">{testCase.key}</div>}
        </li>
      })}
    </ul> : <p className="text-muted-foreground">{t("preview.noCases")}</p>}
  </div>
}

export function PlanOptionPreview({ plan }: { plan: CatalogPlan }) {
  const { t } = useTranslation(["quickTest", "catalog"])
  return <div className="grid gap-2.5">
    <div className="grid gap-1">
      <h3 className="font-medium">{t("preview.planSummary")}</h3>
      <p className="text-[11px] text-muted-foreground">{PROTOCOL_LABELS[plan.protocol]}
        {plan.entries.length > 0 && ` · ${t("catalog:protocolDesign.entryCount", { entries: plan.entry_count, cases: plan.case_count })}`}
      </p>
    </div>
    {plan.performance && <PerformanceProfileSummary profile={plan.performance} />}
    {plan.entries.length > 0 && <>
      <dl className="grid gap-0.5">
        <dt className="text-[11px] text-muted-foreground">{t("catalog:protocolDesign.seed")}</dt>
        <dd className="tabular-nums">{plan.seed}</dd>
      </dl>
      <ol className="grid list-decimal gap-2.5 pl-4 marker:tabular-nums marker:text-muted-foreground">
        {plan.entries.map(entry => <PlanEntryOptionPreview key={entry.entry_id} entry={entry} />)}
      </ol>
    </>}
  </div>
}

const loadModeLabels = {
  single: "catalog:plans.loadSingle",
  fixed_concurrency: "catalog:plans.loadFixed",
  open_loop: "catalog:plans.loadOpen",
} as const

function PlanEntryOptionPreview({ entry }: { entry: CatalogPlanEntry }) {
  const { t } = useTranslation(["quickTest", "catalog"])
  const target = entry.target_kind === "performance" ? entry.target_name : t(
    entry.target_kind === "suite" ? "catalog:plans.suiteTarget" : "catalog:plans.caseTarget", { name: entry.target_name },
  )
  const customName = entry.name && entry.name !== entry.target_name ? entry.name : undefined
  const failure = t(entry.on_failure === "stop" ? "catalog:plans.failureStop" : "catalog:plans.failureContinue")
  const loadTarget = { single: "", fixed_concurrency: ` ${entry.concurrency}`, open_loop: ` ${entry.rate_per_second} RPS` }
  const load = [
    `${t(loadModeLabels[entry.load_mode])}${loadTarget[entry.load_mode]}`,
    entry.load_mode !== "single" && entry.request_count > 0 && t("performance.requestsSummary", { count: entry.request_count }),
    entry.duration_ms > 0 && `${entry.duration_ms / 1_000} s`,
    entry.request_timeout_ms > 0 && t("preview.entryTimeout", { seconds: entry.request_timeout_ms / 1_000 }),
  ].filter(Boolean).join(" · ")
  return <li className="space-y-0.5">
    <div className="font-medium">{customName ?? target}</div>
    {customName && <p className="text-[11px] text-muted-foreground">{target}</p>}
    <p className="text-[11px] text-muted-foreground">
      {entry.performance ? <PerformanceProfileSummary profile={entry.performance} compact /> : load} · {failure}
    </p>
    {entry.performance && <p className="text-[11px] text-muted-foreground">
      {t("performance.tokenTargets")} {entry.performance.input_tokens} / {entry.performance.output_tokens}
    </p>}
  </li>
}
