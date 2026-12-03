import { Fragment, useEffect, useId, useState } from "react"
import { useTranslation } from "react-i18next"
import ChevronDownIcon from "lucide-react/dist/esm/icons/chevron-down.mjs"
import ChevronRightIcon from "lucide-react/dist/esm/icons/chevron-right.mjs"
import CopyIcon from "lucide-react/dist/esm/icons/copy.mjs"
import CheckIcon from "lucide-react/dist/esm/icons/check.mjs"
import XIcon from "lucide-react/dist/esm/icons/x.mjs"
import EyeIcon from "lucide-react/dist/esm/icons/eye.mjs"
import CircleHelpIcon from "lucide-react/dist/esm/icons/circle-help.mjs"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip"
import { protocolPresentation } from "@/features/protocols/registry"
import type { HeaderEvidence, ProtocolObservation, AssertionResult, ProtocolColumn, VerificationStatus, VerificationSummary } from "@/features/protocols/types"
import { desktopLocale } from "@/i18n/runtime"
import { isCacheVerificationCheckID, type ReportCaseDetail, type ReportEntryDetail, type ReportResult } from "./data"
import { copyReportTextToClipboard } from "./report-clipboard"
import { CaseSeverityBadge } from "./case-severity-badge"
import { htmlCaseEvidenceID } from "./html-case-evidence-id"
import { CaseEvidenceLink } from "./html-request-evidence"
import { MetricValue } from "./metric-value"

const PAGE_SIZE = 50
const DETAIL_PAGE_SIZE = 20

export function EntryCaseTable({
  entry,
  selectedCaseID = "",
  caseNavigationRequest = 0,
  paginate = true,
  exportLayout = false,
  evidenceReportID,
}: {
  entry: ReportEntryDetail
  selectedCaseID?: string
  caseNavigationRequest?: number
  paginate?: boolean
  exportLayout?: boolean
  evidenceReportID?: string
}) {
  const { t } = useTranslation("reports")
  const [pagination, setPagination] = useState({ page: 0, selectedCaseID: "", caseNavigationRequest: 0 })
  const [expanded, setExpanded] = useState<string | null>(null)
  const columns = protocolPresentation(entry.protocol).columns
  const columnWidths = columns.map(column => column.observation === "http_status" || column.metric === "completion_tokens" ? 56
    : column.metric || column.observation === "artifacts" ? 80 : 88)
  const summaryWidth = entry.cases.reduce((width, caseItem) => {
    const { passed, failed, observed, indeterminate } = caseItem.verification
    const counts = [passed, failed, observed, indeterminate].filter(count => count > 0)
    // Fit the widest count across all pages; multiple statuses wrap within the column.
    return Math.max(width, ...counts.map(count => 38 + String(count).length * 7))
  }, 56)
  const shortColumnWeights = [96, 56, 80, ...columnWidths]
  const totalWeight = shortColumnWeights.reduce((total, weight) => total + weight, 280)
  const selectedCaseIndex = entry.cases.findIndex(caseItem => caseItem.case_id === selectedCaseID)
  // A new navigation request locates its case; manual paging then takes precedence.
  if (selectedCaseIndex >= 0 && (pagination.selectedCaseID !== selectedCaseID || pagination.caseNavigationRequest !== caseNavigationRequest)) {
    setPagination({ page: Math.floor(selectedCaseIndex / PAGE_SIZE), selectedCaseID, caseNavigationRequest })
  }
  const { page } = pagination
  const visible = paginate ? entry.cases.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE) : entry.cases

  useEffect(() => {
    if (!selectedCaseID) return
    if (selectedCaseIndex < 0) return
    const frame = window.requestAnimationFrame(() => {
      const row = document.getElementById(reportCaseRowID(entry.entry_id, selectedCaseID))
      if (!row) return
      const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches
      row.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth", block: "center", inline: "nearest" })
      row.focus({ preventScroll: true })
    })
    return () => window.cancelAnimationFrame(frame)
  }, [caseNavigationRequest, entry.entry_id, selectedCaseID, selectedCaseIndex])

  return <>
    <div className="min-w-0">
      <Table aria-label={t("protocolDesign.caseTable")} data-report-export-case-table={exportLayout || undefined}
        className={exportLayout
          ? "table-auto [&>thead>tr>th]:whitespace-nowrap [&>tbody>tr>td:not(:only-child)]:whitespace-nowrap [&>thead>tr>th:not(:first-child)]:px-1.5 [&>tbody>tr>td:not(:first-child)]:px-1.5"
          : "table-fixed [&_[data-slot=badge]]:h-auto [&_[data-slot=badge]]:min-h-5 [&_[data-slot=badge]]:max-w-full [&_[data-slot=badge]]:whitespace-normal"}>
        <colgroup>
          {/* Give the short columns their minimum content width and the name column any spare width. */}
          <col />
          {shortColumnWeights.map((width, index) => <col key={index} style={{ width: exportLayout ? 1 : `${width / totalWeight * 100}%` }} />)}
          <col style={{ width: exportLayout ? 1 : summaryWidth }} />
        </colgroup>
        <TableHeader><TableRow className="hover:bg-transparent">
          <TableHead className="h-8 pl-3 text-[11px]">{t("protocolDesign.caseName")}</TableHead>
          <TableHead className="h-8 text-[11px]">{t("dimensions.dimension")}</TableHead>
          <TableHead className="h-8 text-[11px]">{t("protocolDesign.severity")}</TableHead>
          <TableHead className="h-8 text-[11px]">{t("protocolDesign.verification")}</TableHead>
          {columns.map(column => <ProtocolCaseMetricHeader key={column.id} column={column} />)}
          <TableHead className="h-8 pr-3 text-[11px]" title={t("protocolDesign.summary")}>{t("protocolDesign.summaryColumn")}</TableHead>
        </TableRow></TableHeader>
        <TableBody>{visible.length ? visible.map(caseItem => {
          const open = expanded === caseItem.case_id
          const detailID = `case-${entry.entry_id}-${caseItem.case_id}`
          return <Fragment key={caseItem.case_id}>
            <TableRow
              id={reportCaseRowID(entry.entry_id, caseItem.case_id)}
              className="h-9 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring"
              data-state={open || selectedCaseID === caseItem.case_id ? "selected" : undefined}
              aria-selected={selectedCaseID === caseItem.case_id}
              tabIndex={-1}
              onClick={() => setExpanded(open ? null : caseItem.case_id)}
              onKeyDown={(event) => {
                if (event.target !== event.currentTarget || (event.key !== "Enter" && event.key !== " ")) return
                event.preventDefault()
                setExpanded(open ? null : caseItem.case_id)
              }}
            >
              <TableCell className="py-1 pl-2">
                {evidenceReportID ? <CaseEvidenceLink href={`#${htmlCaseEvidenceID(evidenceReportID, entry.entry_id, caseItem.case_id)}`}
                  className="inline-flex min-h-7 items-center px-2.5 text-[0.8rem] font-medium">{caseItem.name}</CaseEvidenceLink> :
                  <TooltipProvider delayDuration={250}><Tooltip>
                    <TooltipTrigger asChild><Button type="button" variant="ghost" size="sm"
                      className={`h-auto min-h-7 justify-start py-1 text-left whitespace-nowrap ${exportLayout ? "w-max" : "w-full min-w-0 max-w-full"}`}
                      aria-expanded={open} aria-controls={detailID}>
                      {open ? <ChevronDownIcon /> : <ChevronRightIcon />}<span className={exportLayout ? undefined : "min-w-0 truncate"}>{caseItem.name}</span>
                    </Button></TooltipTrigger>
                    <TooltipContent className="whitespace-normal [overflow-wrap:anywhere]">{caseItem.name}</TooltipContent>
                  </Tooltip></TooltipProvider>}
              </TableCell>
              <TableCell className="py-1 text-[11px] [overflow-wrap:anywhere]">
                <span className={exportLayout ? "block w-max max-w-28 whitespace-normal" : undefined}>{caseItem.dimension ?? "—"}</span>
              </TableCell>
              <TableCell className="py-1"><CaseSeverityBadge severity={caseItem.severity} /></TableCell>
              <TableCell className="py-1"><VerificationBadges status={caseItem.verification.status} checks={caseItem.verification_checks} summaryOnly /></TableCell>
              {columns.map(column => <TableCell key={column.id} className="py-1 text-xs tabular-nums"><CaseColumn caseItem={caseItem} column={column} /></TableCell>)}
              <TableCell className="py-1 pr-3 text-[11px]"><VerificationCounts summary={caseItem.verification} compact /></TableCell>
            </TableRow>
            {open ? <TableRow id={detailID} className="hover:bg-transparent"><TableCell colSpan={columns.length + 5} className="bg-muted/20 p-3">
              <div className="mb-2 break-all font-mono text-[10px] text-muted-foreground">{caseItem.key} · {caseItem.case_id}</div>
              <ExecutionDetails results={caseItem.request_results} paginate={paginate} />
            </TableCell></TableRow> : null}
          </Fragment>
        }) : <TableRow><TableCell colSpan={columns.length + 5} className="py-6 text-center text-xs text-muted-foreground">{t("hierarchy.noRecordedCases")}</TableCell></TableRow>}</TableBody>
      </Table>
    </div>
    {paginate ? <ResultPagination page={page} count={entry.cases.length} size={PAGE_SIZE}
      onPage={page => setPagination({ page, selectedCaseID, caseNavigationRequest })} /> : null}
  </>
}

function reportCaseRowID(entryID: string, caseID: string): string {
  return `report-case-${entryID}-${caseID}`
}

export function VerificationBadge({ status, label }: { status: VerificationStatus; label?: string }) {
  const { t } = useTranslation("reports")
  const style = status === "failed" ? "border-destructive/25 bg-destructive/5 text-destructive"
    : status === "passed" ? "border-outcome-pass/25 bg-outcome-pass/10 text-outcome-pass"
    : status === "indeterminate" ? "border-warning/25 bg-warning-soft text-warning-strong" : "text-muted-foreground"
  return <Badge variant="outline" className={style}>{label ?? t(`protocolDesign.verdict.${status}`)}</Badge>
}

export function VerificationBadges({ status, checks, assertions, summaryOnly = false }: {
  status: VerificationStatus
  checks?: ReportCaseDetail["verification_checks"]
  assertions?: AssertionResult[]
  summaryOnly?: boolean
}) {
  const { t } = useTranslation("reports")
  const recorded = checks?.map(check => ({ id: check.id, status: check.verification.status, presenceOnly: check.presence_only === true })) ??
    assertions?.filter(item => isCacheVerificationCheckID(item.id)).map(item => ({
      id: item.id, status: item.status, presenceOnly: item.id === "cache_msh_headers" && Boolean(item.children?.length) &&
        item.children?.every(child => child.id.startsWith("msh_") && child.id.endsWith("_exists")) === true,
    })) ?? []
  if (!recorded.some(item => item.id === "cache_io") || !recorded.some(item => item.id === "cache_ttl")) {
    return <VerificationBadge status={status} />
  }
  if (summaryOnly) return <VerificationBadge status={status}
    label={status === "indeterminate" && recorded.some(item => item.status === "passed")
      ? t("protocolDesign.partialPassed") : undefined} />
  const label = (item: typeof recorded[number]) => item.presenceOnly && item.status === "passed"
    ? t("protocolDesign.mshPresenceOnly") : t(`protocolDesign.cacheChecks.${item.id}.${item.status}`)
  return <span className="inline-flex min-w-0 max-w-full flex-wrap gap-1" aria-label={recorded.map(label).join("，")}>
    {recorded.map(item => <Badge key={item.id} variant="outline"
      className={`h-auto min-h-5 max-w-full whitespace-normal text-left [overflow-wrap:anywhere] ${item.presenceOnly && item.status === "passed" ? "text-muted-foreground" : item.status === "passed"
        ? "border-outcome-pass/25 bg-outcome-pass/10 text-outcome-pass"
        : item.status === "failed" ? "border-destructive/25 bg-destructive/5 text-destructive"
          : "border-warning/25 bg-warning-soft text-warning-strong"}`}>
      {label(item)}
    </Badge>)}
  </span>
}

export function VerificationCounts({ summary, compact = false }: { summary: VerificationSummary; compact?: boolean }) {
  const { t } = useTranslation("reports")
  const description = t("protocolDesign.counts", { ...summary })
  if (!compact) return <span className="tabular-nums">{description}</span>

  const counts = [
    { status: "passed", count: summary.passed, style: "text-outcome-pass", icon: CheckIcon },
    { status: "failed", count: summary.failed, style: "text-outcome-fail", icon: XIcon },
    { status: "not_applicable", count: summary.observed, style: "text-muted-foreground", icon: EyeIcon },
    { status: "indeterminate", count: summary.indeterminate, style: "text-outcome-review", icon: CircleHelpIcon },
  ] as const
  const visible = counts.filter(item => item.count > 0)

  return <TooltipProvider><Tooltip>
    <TooltipTrigger asChild>
      <span tabIndex={0} role="group" aria-label={description}
        className="inline-flex max-w-full flex-wrap items-center gap-x-2 gap-y-1 rounded-sm py-1 outline-none focus-visible:ring-2 focus-visible:ring-ring">
        {visible.length ? visible.map(item => <span key={item.status} aria-hidden="true"
          className={`inline-flex shrink-0 items-center gap-1 ${item.style}`}>
          <item.icon className="size-3.5 shrink-0" />
          <span className="tabular-nums">{item.count}</span>
        </span>) : <span aria-hidden="true" className="text-muted-foreground">—</span>}
      </span>
    </TooltipTrigger>
    <TooltipContent side="left" className="block">
      <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1">
        {counts.map(item => <Fragment key={item.status}>
          <dt>{t(`protocolDesign.verdict.${item.status}`)}</dt><dd className="text-right tabular-nums">{item.count}</dd>
        </Fragment>)}
      </dl>
    </TooltipContent>
  </Tooltip></TooltipProvider>
}

export function ExecutionDetails({ results, paginate = true, summaryOnly = false }: { results: ReportResult[]; paginate?: boolean; summaryOnly?: boolean }) {
  const { t } = useTranslation("reports")
  const [page, setPage] = useState(0)
  const visible = paginate ? results.slice(page * DETAIL_PAGE_SIZE, (page + 1) * DETAIL_PAGE_SIZE) : results
  return <div className="min-w-0 space-y-2">
    {visible.map((result, index) => <details key={result.id} className="min-w-0 border-b pb-2" open={results.length === 1}>
      <summary className="flex cursor-pointer flex-wrap items-center gap-2 rounded-sm py-1 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <span>{t("protocolDesign.executionNumber", { count: page * DETAIL_PAGE_SIZE + index + 1 })}</span>
        <span className="text-muted-foreground">{t(`protocolDesign.execution.${result.execution_status}`)}</span>
        <VerificationBadges status={result.verification.status} assertions={result.verification.assertions} summaryOnly={summaryOnly} />
        {result.dimensions?.phase === "warmup" ? <span className="text-muted-foreground">{t("protocolDesign.warmupExecution")}</span> : null}
        {result.observation?.http_status !== undefined ? <span>HTTP {result.observation.http_status}</span> : null}
        {result.error_code ? <span className="break-all text-destructive">{t(`common:errorCode.${result.error_code}`, { defaultValue: result.error_code })}</span> : null}
      </summary>
      <div className="min-w-0 space-y-3 pt-2">
        <div className="break-all font-mono text-[10px] text-muted-foreground">{result.request_id ?? result.id}</div>
        <ExecutionMetrics result={result} />
        {result.verification.assertions.length ? <AssertionTable assertions={result.verification.assertions} /> : <p className="text-xs text-muted-foreground">{t("protocolDesign.observedHint")}</p>}
        {result.observation ? <>
          <ObservationDetails observation={result.observation} />
          {result.observation.exchanges.map((exchange, i) => <details key={i} className="min-w-0"><summary className="cursor-pointer rounded-sm py-1 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring">{exchange.step} · {exchange.method} · {exchange.http_status ?? "—"} · {number(exchange.elapsed_ms)} ms</summary>
            <div className="mt-2 grid min-w-0 gap-3 lg:grid-cols-2">
              <HeaderDetails label={t("protocolDesign.requestHeaders")} evidence={exchange.request_headers} />
              <HeaderDetails label={t("protocolDesign.responseHeaders")} evidence={exchange.response_headers} />
            </div>
            <div className="mt-2 grid min-w-0 gap-3 lg:grid-cols-2"><JSONEvidence label={t("protocolDesign.request")} value={exchange.request_body} copyable /><JSONEvidence label={t("protocolDesign.response")} value={exchange.response} copyable /></div>
          </details>)}
          <JSONEvidence label={t("protocolDesign.observation")} value={{ ...result.observation, exchanges: undefined }} />
        </> : null}
      </div>
    </details>)}
    {!results.length ? <p className="py-2 text-xs text-muted-foreground">{t("protocolDesign.noExecutions")}</p> : null}
    {paginate ? <ResultPagination page={page} count={results.length} size={DETAIL_PAGE_SIZE} onPage={setPage} /> : null}
  </div>
}

function HeaderDetails({ label, evidence }: { label: string; evidence?: HeaderEvidence }) {
  const { t } = useTranslation("reports")
  if (!evidence) return <details className="min-w-0">
    <summary className="cursor-pointer rounded-sm text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring">{label}</summary>
    <p className="mt-2 text-xs text-muted-foreground">{t("protocolDesign.headersNotRecorded")}</p>
  </details>
  return <div className="min-w-0">
    <JSONEvidence label={label} value={evidence.values} copyable />
    {evidence.truncated ? <p className="mt-1 text-xs text-warning-strong">{t("protocolDesign.headersTruncated")}</p> : null}
  </div>
}

function ExecutionMetrics({ result }: { result: ReportResult }) {
  const { t } = useTranslation("reports")
  const metrics = [
    ["e2e_ms", "E2E", "ms"], ["ttft_ms", "TTFT", "ms"],
    ["tpot_ms", "TPOT", "ms/token"], ["schedule_lag_ms", t("protocolDesign.queue"), "ms"],
    ["prompt_tokens", t("protocolDesign.inputTokens"), ""],
    ["completion_tokens", t("protocolDesign.outputTokens"), ""],
    ["cached_tokens", t("protocolDesign.cachedTokens"), ""],
  ]
  return <dl aria-label={t("protocolDesign.executionMetrics")} className="grid min-w-0 grid-cols-2 gap-3 sm:grid-cols-4">
    {metrics.map(([key, label, unit]) => <div key={key} className="min-w-0">
      <dt className="text-[10px] text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 text-xs tabular-nums"><MetricValue value={result.metrics[key] === undefined ? "—" : number(result.metrics[key])} unit={unit} /></dd>
    </div>)}
  </dl>
}

function ObservationDetails({ observation }: { observation: ProtocolObservation }) {
  const Component = protocolPresentation(observation.protocol).ObservationDetails
  return <Component observation={observation} />
}

function AssertionTable({ assertions }: { assertions: AssertionResult[] }) {
  const { t } = useTranslation("reports")
  return <ScrollArea><Table aria-label={t("protocolDesign.assertions")}>
    <TableHeader><TableRow><TableHead>{t("protocolDesign.rule")}</TableHead><TableHead>{t("protocolDesign.expected")}</TableHead><TableHead>{t("protocolDesign.actual")}</TableHead><TableHead>{t("protocolDesign.verification")}</TableHead></TableRow></TableHeader>
    <TableBody>{assertions.map(assertion => <AssertionRow key={assertion.id} assertion={assertion} />)}</TableBody>
  </Table></ScrollArea>
}

function AssertionRow({ assertion }: { assertion: AssertionResult }) {
  const [expanded, setExpanded] = useState(false)
  const detailID = useId()
  const children = assertion.children
  return <><TableRow>
      <TableCell className="max-w-60 whitespace-normal text-xs">
        {children?.length ? <Button type="button" variant="ghost" size="sm"
          className="h-auto min-h-7 max-w-full justify-start px-1 text-left text-xs whitespace-normal"
          aria-expanded={expanded} aria-controls={detailID} onClick={() => setExpanded(open => !open)}>
          {expanded ? <ChevronDownIcon aria-hidden="true" /> : <ChevronRightIcon aria-hidden="true" />}
          <span className="min-w-0 [overflow-wrap:anywhere]">{assertion.id}</span>
        </Button> : <div>{assertion.id}</div>}
        <div className="break-all font-mono text-[10px] text-muted-foreground">{assertion.source}{assertion.pointer} {assertion.operator}</div>
      </TableCell>
      <TableCell className="max-w-60 whitespace-pre-wrap break-all font-mono text-[11px]">{boundedJSON(assertion.expected, 512)}</TableCell>
      <TableCell className="max-w-60 whitespace-pre-wrap break-all font-mono text-[11px]">{boundedJSON(assertion.actual, 512)}{assertion.reason ? <div className="text-muted-foreground">{assertion.reason}</div> : null}</TableCell>
      <TableCell><VerificationBadge status={assertion.status} /></TableCell>
    </TableRow>{expanded && children?.length ? <TableRow id={detailID}><TableCell colSpan={4} className="pl-4"><AssertionTable assertions={children} /></TableCell></TableRow> : null}</>
}
function JSONEvidence({ label, value, copyable = false }: { label: string; value: unknown; copyable?: boolean }) {
  const { t } = useTranslation("reports")
  const [copyState, setCopyState] = useState<"idle" | "copying" | "copied" | "error">("idle")
  if (value === undefined) return null

  async function copyBody() {
    setCopyState("copying")
    try {
      await copyReportTextToClipboard(JSON.stringify(value, null, 2))
      setCopyState("copied")
    } catch {
      setCopyState("error")
    }
  }

  const copyLabel = t("protocolDesign.copyBody", { label })
  return <details className="min-w-0">
    <summary className="cursor-pointer rounded-sm text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring">{label}</summary>
    <div className="mt-2 rounded bg-muted/40">
      {copyable ? <div className="flex min-h-8 items-center justify-end gap-2 px-1 pt-1">
        <span role="status" className={`text-[11px] ${copyState === "error" ? "text-destructive" : "text-muted-foreground"}`}>
          {copyState === "idle" ? "" : t(`protocolDesign.copyState.${copyState}`)}
        </span>
        <TooltipProvider delayDuration={250}><Tooltip>
          <TooltipTrigger asChild><Button type="button" variant="ghost" size="icon-sm" aria-label={copyLabel}
            disabled={copyState === "copying"} onClick={() => void copyBody()}>
            {copyState === "copying" ? <Spinner /> : <CopyIcon />}
          </Button></TooltipTrigger>
          <TooltipContent>{copyLabel}</TooltipContent>
        </Tooltip></TooltipProvider>
      </div> : null}
      <ScrollArea contentWidth="viewport" className="max-h-64"><pre className="whitespace-pre-wrap break-all p-2 font-mono text-[11px]">{boundedJSON(value, 16000)}</pre></ScrollArea>
    </div>
  </details>
}
function ResultPagination({ page, count, size, onPage }: { page: number; count: number; size: number; onPage: (page: number) => void }) {
  const { t } = useTranslation("reports")
  if (count <= size) return null
  return <div className="flex items-center justify-end gap-2 border-t px-3 py-2 text-xs"><span className="tabular-nums">{page + 1} / {Math.ceil(count / size)}</span><Button variant="outline" size="xs" disabled={!page} onClick={() => onPage(page - 1)}>{t("protocolDesign.previous")}</Button><Button variant="outline" size="xs" disabled={(page + 1) * size >= count} onClick={() => onPage(page + 1)}>{t("protocolDesign.next")}</Button></div>
}
function CaseColumn({ caseItem, column }: { caseItem: ReportCaseDetail; column: ProtocolColumn }) {
  if (column.metric) {
    const metric = caseItem.metrics[column.metric]
    const unit = column.metric === "completion_tokens" ? "" : metric?.unit
    return metric ? <MetricValue value={number(metric.value)} unit={unit} /> : "—"
  }
  const observations = caseItem.request_results
    .filter(result => result.dimensions?.phase !== "warmup")
    .flatMap(result => result.observation ? [result.observation] : [])
  const values = observations.flatMap(observation => {
    if (column.observation === "http_status") return observation.http_status === undefined ? [] : [String(observation.http_status)]
    if (column.observation === "task_status") return observation.task?.status ? [observation.task.status] : []
    if (column.observation === "artifacts") return [String(observation.artifacts.length)]
    return []
  })
  if (values.length) return [...new Set(values)].join(" / ")
  return "—"
}
function ProtocolCaseMetricHeader({ column }: { column: ProtocolColumn }) {
  const { t } = useTranslation("reports")
  return <TableHead scope="col" className="h-8 text-[11px]" title={column.metric === "completion_tokens" ? t("protocolDesign.outputTokens") : undefined}>
    {columnLabel(column, t)}
  </TableHead>
}
function columnLabel(column: ProtocolColumn, t: ReturnType<typeof useTranslation<"reports">>["t"]) {
  if (column.observation === "task_status") return t("protocolDesign.taskStatus")
  if (column.observation === "artifacts") return t("protocolDesign.artifacts")
  if (column.metric === "completion_tokens") return t("protocolDesign.outputTokensColumn")
  return column.label
}
function number(value: number) { return value.toLocaleString(desktopLocale(), { maximumFractionDigits: 2 }) }
function boundedJSON(value: unknown, limit: number) { const text = value === undefined ? "—" : JSON.stringify(value, null, 2); return text.length > limit ? `${text.slice(0, limit)}…` : text }
