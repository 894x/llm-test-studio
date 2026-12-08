import { formatPerformanceInteger } from "@/features/reports/performance-format"
import { desktopLocale, translateDesktop as tx } from "@/i18n/runtime"
import { createContext, lazy, memo, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import ArrowLeftIcon from "lucide-react/dist/esm/icons/arrow-left.mjs"
import ChevronRightIcon from "lucide-react/dist/esm/icons/chevron-right.mjs"
import { Collapsible } from "radix-ui"
import { useTranslation } from "react-i18next"

import { publicDesktopOperationErrorMessage } from "@/app/desktop-client"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import GitCompareArrowsIcon from "lucide-react/dist/esm/icons/git-compare-arrows.mjs"
import ListXIcon from "lucide-react/dist/esm/icons/list-x.mjs"
import { Empty, EmptyDescription, EmptyTitle } from "@/components/ui/empty"
import { Spinner } from "@/components/ui/spinner"
import { CatalogSearch, CatalogSearchEmpty } from "@/features/catalog/catalog-search"
import { useCatalogSearch } from "@/features/catalog/use-catalog-search"
import { ScrollArea } from "@/components/ui/scroll-area"
import { SearchableSelect } from "@/components/ui/searchable-select"
import { Separator } from "@/components/ui/separator"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip"
import { EmptyInspector, InspectorHeader, InspectorRow, PageFrame } from "@/features/shell/page-frame"
import {
  performanceCompletion,
  performanceSLOStatusLabel,
} from "@/features/quick-test/performance-summary"
import { QuickPerformanceRequestAnalysis } from "@/features/quick-test/quick-performance-request-analysis"
import { PerformanceCharts } from "./performance-charts"
import { PlanPerformanceSummary } from "./plan-performance-summary"
import { PerformanceLatencyTable } from "./performance-latency-table"
import { PerformanceStreamingTimingTable } from "./performance-streaming-timing-table"
import { EntryCaseTable, ExecutionDetails, VerificationCounts, VerificationBadge } from "./entry-case-table"
import { DimensionStatistics } from "./dimension-statistics"
import { CaseOutcomeNavigator, type ReportCaseTarget } from "./case-outcome-navigator"
import { exportVisualReport as createVisualReportExport } from "./visual-report-export"
import type { RunShortcutRenderer } from "@/features/runs/use-run-shortcuts"
import { EMPTY_COMPARISONS, type ComparisonSnapshot } from "@/features/comparisons/data"
import { useComparisonReport } from "./use-comparison-report"
import { MAX_COMPARISON_REPORTS, type CompareReports } from "./report-comparison-data"
import { ReportComparisonView } from "./report-comparison-view"
import type { ReadCaseMatrix, ReadCaseMatrixExport, SaveCaseMatrixJSON } from "./case-matrix-data"
import { ComparisonReportInspector } from "./comparison-report-inspector"
import { ReportExportControls, ReportExportPopover } from "./report-export-controls"
import { ReportExportHeader, ReportExportWatermark } from "./report-export-decoration"
import { HTMLRequestEvidence } from "./html-request-evidence"
import { channelVerdict, comparisonTargetLabel, reportFilterValues, reportListItems } from "./report-list-items"
import { blobToBase64 } from "./report-export-encoding"
import { copyReportPNGToClipboard } from "./report-clipboard"
import { ExecutionOriginDetails } from "./execution-origin-details"
import { formatReportTimestamp } from "./report-timestamp"
import { PerformanceOverviewPanel } from "./performance-overview-panel"
import type { PerformanceOverview } from "./performance-overview"
import type { HistoryChanged, HistoryVisibilityChange } from "@/features/history-recycle/data"
import { RecycleHistoryButton, type HistoryRecycleClient } from "@/features/history-recycle/recycle-history-button"
import { historyVisibility } from "@/features/history-recycle/visibility"
import type { BenchmarkClient } from "@/features/benchmarks/data"
import { useBenchmarks } from "@/features/benchmarks/use-benchmarks"
import { BenchmarkReportBody, BenchmarkReportInspector } from "@/features/benchmarks/benchmark-details"
import { BenchmarkStatus } from "@/features/benchmarks/benchmark-workspace"
import { isFingerprintReport, type FingerprintInspection } from "@/features/fingerprint/data"
import { FingerprintReportBody, FingerprintReportContent } from "@/features/fingerprint/fingerprint-report-body"
import { fingerprintReportJSON } from "@/features/fingerprint/fingerprint-report-export"
import { useFingerprintInspection } from "@/features/fingerprint/use-fingerprint-inspection"

import { reportPlanTranslationKey, reportVerdictTranslationKey, type ExportedReport, type ReportDetail, type ReportExportFormat, type ReportMetric, type ReportSnapshot, type ReportSummary, type ReportEntryDetail, type ReportEntryStatus } from "./data"

const ReportSectionVisibility = createContext<{
  expanded: ReadonlySet<string>
  setExpanded: (id: string, open: boolean) => void
}>({ expanded: new Set(), setExpanded: () => {} })
const ReportExportMode = createContext<"html" | "image" | null>(null)
const CaseMatrixWorkspace = lazy(() => import("./case-matrix-workspace").then(module => ({ default: module.CaseMatrixWorkspace })))
const EMPTY_BENCHMARK_CLIENT = {}
const EMPTY_FILTERS = { kind: "all", status: "all", model: "all", channel: "all", definition: "all" }

type ReportExportDocument = { report: ReportSummary; watermark: string } & (
  | { kind: "execution"; detail: ReportDetail }
  | { kind: "fingerprint"; inspection: FingerprintInspection }
)

export function ReportWorkspace({ snapshot, reportListStatus, comparisons = EMPTY_COMPARISONS, comparisonControl, preferredReportID, reportOpenSequence = 0, getDetail, exportReport, saveReportExport, copyReportPNG, renderRunShortcuts, exportVisualReport = createVisualReportExport,
  recycleClient, onHistoryChanged, historyChanges = [], benchmarkClient = EMPTY_BENCHMARK_CLIENT, compareReports,
  getCaseMatrix, getCaseMatrixExport, saveCaseMatrixJSON, archiveRevision, onRerunComparison, commandPending = false, inspectFingerprint }: {
  onRerunComparison?: (command: import("@/features/comparisons/data").StartComparisonCommand) => Promise<void>
  commandPending?: boolean
  compareReports?: CompareReports
  getCaseMatrix?: ReadCaseMatrix
  getCaseMatrixExport?: ReadCaseMatrixExport
  saveCaseMatrixJSON?: SaveCaseMatrixJSON
  archiveRevision?: unknown
  benchmarkClient?: Partial<BenchmarkClient>
  comparisonControl?: ReactNode
  snapshot: ReportSnapshot
  reportListStatus?: ReactNode
  comparisons?: ComparisonSnapshot
  preferredReportID?: string
  reportOpenSequence?: number
  getDetail: (reportId: string) => Promise<ReportDetail>
  inspectFingerprint?: (reportID: string, record: boolean) => Promise<FingerprintInspection>
  exportReport: (reportId: string, format: ReportExportFormat, watermark: string, locale: string) => Promise<ExportedReport>
  saveReportExport: (filename: string, mediaType: string, dataBase64: string, locale: string) => Promise<boolean>
  copyReportPNG: (dataBase64: string) => Promise<void>
  renderRunShortcuts?: RunShortcutRenderer
  exportVisualReport?: typeof createVisualReportExport
  recycleClient?: HistoryRecycleClient
  onHistoryChanged?: HistoryChanged
  historyChanges?: HistoryVisibilityChange[]
}) {
  const { t, i18n } = useTranslation("reports")
  const [matrixOpen, setMatrixOpen] = useState(false)
  const benchmarks = useBenchmarks(benchmarkClient, !matrixOpen && !reportListStatus)
  const receiveBenchmarks = benchmarks.receive
  const [localHistoryChanges, setLocalHistoryChanges] = useState<HistoryVisibilityChange[]>([])
  const hidden = useMemo(() => historyVisibility([...localHistoryChanges, ...historyChanges]), [localHistoryChanges, historyChanges])
  const visibleReports = useMemo(() => snapshot.reports.filter(report => !hidden.reports.has(report.id) && !hidden.runs.has(report.run_id ?? "")), [snapshot.reports, hidden])
  const visibleComparisons = useMemo(() => comparisons.comparisons.filter(comparison => !hidden.comparisons.has(comparison.id)), [comparisons.comparisons, hidden])
  const [selectedID, setSelectedID] = useState(preferredReportID ?? "")
  const [viewingReportID, setViewingReportID] = useState(preferredReportID ?? "")
  const [executionDetailsID, setExecutionDetailsID] = useState("")
  const matrixTrigger = useRef<HTMLButtonElement>(null)
  const [checkedReportIDs, setCheckedReportIDs] = useState<string[]>([])
  const [comparingReportIDs, setComparingReportIDs] = useState<string[]>([])
  const compareTrigger = useRef<HTMLButtonElement>(null)
  const availableCheckedIDs = checkedReportIDs.filter(id => visibleReports.some(report => report.id === id))
  if (comparingReportIDs.some(id => hidden.reports.has(id) || hidden.runs.has(snapshot.reports.find(report => report.id === id)?.run_id ?? ""))) {
    setComparingReportIDs([])
  }
  const reportRequest = `${reportOpenSequence}:${preferredReportID ?? ""}`
  const [lastReportRequest, setLastReportRequest] = useState(reportRequest)
  if (lastReportRequest !== reportRequest) {
    setLastReportRequest(reportRequest)
    if (preferredReportID) {
      setMatrixOpen(false)
      setSelectedID(preferredReportID)
      setViewingReportID(preferredReportID)
      setExecutionDetailsID("")
      setComparingReportIDs([])
    }
  }
  const [detailState, setDetailState] = useState<{ reportID: string; detail?: ReportDetail; error?: boolean }>({ reportID: "" })
  const [exporting, setExporting] = useState<ReportExportFormat | "copy" | "">("")
  const [expandedSections, setExpandedSections] = useState<ReadonlySet<string>>(() => new Set())
  const setSectionExpanded = useCallback((id: string, open: boolean) => {
    setExpandedSections(previous => {
      const next = new Set(previous)
      if (open) next.add(id)
      else next.delete(id)
      return next
    })
  }, [])
  const sectionVisibility = useMemo(() => ({ expanded: expandedSections, setExpanded: setSectionExpanded }), [expandedSections, setSectionExpanded])
  const [exportError, setExportError] = useState("")
  const [watermark, setWatermark] = useState("rhzs")
  const [exportDocument, setExportDocument] = useState<ReportExportDocument | null>(null)
  const exportDocumentReadyRef = useRef<((element: HTMLElement) => void) | null>(null)
  const detailCache = useRef<{ reportID: string; reader: typeof getDetail; detail: ReportDetail } | null>(null)
  const detailRequest = useRef<{ reportID: string; reader: typeof getDetail; promise: Promise<ReportDetail> } | null>(null)
  const items = useMemo(() => reportListItems(visibleReports, visibleComparisons, benchmarks.runs), [visibleReports, visibleComparisons, benchmarks.runs])
  const [filters, setFilters] = useState(EMPTY_FILTERS)
  const filterValues = useMemo(() => new Map(items.map(item => [item.id, reportFilterValues(item)])), [items])
  const filterChoices = useMemo(() => {
    const values = [...filterValues.values()]
    const choices = (entries: string[]) => [...new Set(entries.filter(Boolean))].sort((a, b) => a.localeCompare(b, i18n.resolvedLanguage ?? i18n.language))
      .map(value => ({ value: `name:${value}`, label: value }))
    return { model: choices(values.map(value => value.model)), channel: choices(values.flatMap(value => value.channels)),
      definition: choices(values.map(value => value.definition)) }
  }, [filterValues, i18n.resolvedLanguage, i18n.language])
  const hasFilters = Object.values(filters).some(value => value !== "all")
  const reportsByRun = useMemo(() => new Map(visibleReports.flatMap(report => report.run_id ? [[report.run_id, report] as const] : [])), [visibleReports])
  const textSearch = useCatalogSearch(items, (item) => item.kind === "benchmark" ? [item.id, item.result.dataset.name, item.run.target.model, item.run.target.channel_name, t("benchmarks:kind")] : item.kind === "comparison" ? [
    item.id, t("comparison.title"), item.comparison.plan_name, item.comparison.model_name,
    ...item.comparison.channels.flatMap(channel => [comparisonTargetLabel(channel), channel.channel_name, channelVerdict(channel, t, reportsByRun.get(channel.run_id))]),
  ] : [item.report.id, item.report.run_id ?? "", displayReportVerdict(item.report, t), displayReportPlan(item.report, t),
    item.report.model_name, item.report.channel_name])
  const filteredRows = textSearch.rows.filter(item => {
    const value = filterValues.get(item.id)!
    return (filters.kind === "all" || value.kind === filters.kind) &&
      (filters.status === "all" || value.status === filters.status) &&
      (filters.model === "all" || `name:${value.model}` === filters.model) &&
      (filters.channel === "all" || value.channels.some(channel => `name:${channel}` === filters.channel)) &&
      (filters.definition === "all" || `name:${value.definition}` === filters.definition)
  })
  const search = { ...textSearch, rows: filteredRows, matches: filteredRows.length, empty: items.length > 0 && filteredRows.length === 0 }
  const clearFilters = () => { setFilters(EMPTY_FILTERS); textSearch.clear() }
  const selectableReportIDs = search.rows.flatMap(item => item.kind === "report" ? [item.id] : [])
  const allVisibleChecked = selectableReportIDs.length > 0 && selectableReportIDs.every(id => availableCheckedIDs.includes(id))
  const toggleReport = (id: string, checked: boolean) => setCheckedReportIDs(current => checked ? [...current.filter(item => item !== id), id].slice(0, MAX_COMPARISON_REPORTS) : current.filter(item => item !== id))
  // A run shortcut can still open its individual report after the list groups it.
  const selectableItems = viewingReportID ? [...items, ...visibleReports.map(report => ({ id: report.id, kind: "report" as const, report }))] : search.rows
  const isViewingReport = viewingReportID !== ""
  const archivedSummary = detailState.reportID === viewingReportID ? detailState.detail?.summary : undefined
  const archivedReport = archivedSummary?.id === viewingReportID &&
    !hidden.reports.has(archivedSummary.id) && !hidden.runs.has(archivedSummary.run_id ?? "")
    ? { id: archivedSummary.id, kind: "report" as const, report: archivedSummary } : undefined
  const selectedItem = isViewingReport
    ? selectableItems.find(item => item.id === viewingReportID) ?? archivedReport
    : selectableItems.find(item => item.id === selectedID) ?? selectableItems[0]
  const selected = selectedItem?.kind === "report" ? selectedItem.report : undefined
  const selectedComparison = selectedItem?.kind === "comparison" ? selectedItem.comparison : undefined
  const protocolBatchSelected = Boolean(selectedComparison?.channels[0]?.protocol)
  const selectedBenchmark = selectedItem?.kind === "benchmark" ? selectedItem : undefined
  const selectedReportID = selected?.id ?? ""
  const detail = detailState.reportID === selectedReportID ? detailState.detail ?? null : null
  const missingReport = isViewingReport && !selectedItem
  const hiddenReport = hidden.reports.has(viewingReportID)
  const failedDirectLookup = missingReport && detailState.reportID === viewingReportID &&
    (detailState.error || detailState.detail)
  const detailError = failedDirectLookup || (missingReport && hiddenReport) ||
    (detailState.reportID === selectedReportID && detailState.error) ? t("detailError") : ""
  const fingerprintSelected = Boolean(inspectFingerprint && selected && isFingerprintReport(selected))
  const showFingerprint = fingerprintSelected && executionDetailsID !== selectedReportID
  const reportTitle = (report: ReportSummary) => inspectFingerprint && isFingerprintReport(report)
    ? t("shell:fingerprint.reportTitle") : displayReportVerdict(report, t)
  const batchReportIDs = selectedComparison?.channels.flatMap(channel => {
    const report = reportsByRun.get(channel.run_id)
    return report ? [report.id] : []
  }) ?? []
  const directComparisonIDs = isViewingReport && compareReports && batchReportIDs.length === selectedComparison?.channels.length &&
    batchReportIDs.length >= 2 && batchReportIDs.length <= MAX_COMPARISON_REPORTS ? batchReportIDs : []
  const activeComparisonIDs = comparingReportIDs.length >= 2 ? comparingReportIDs : directComparisonIDs
  const isComparing = activeComparisonIDs.length >= 2
  const fingerprintView = isViewingReport && showFingerprint && !isComparing
  const fingerprint = useFingerprintInspection(fingerprintView ? selectedReportID : "", inspectFingerprint)
  const fingerprintForExport = !fingerprint.pending && fingerprint.result !== "error" ? fingerprint.result : undefined
  const selectedVerdict = selectedBenchmark ? selectedBenchmark.result.dataset.name : selectedComparison ? t(protocolBatchSelected ? "protocolComparison.title" : "comparison.title") : selected ? reportTitle(selected) : t("generic")
  const comparisonReport = useComparisonReport({ comparison: selectedComparison, snapshot: { schema_version: 1, reports: visibleReports }, getDetail,
    saveReportExport, copyReportPNG, exportVisualReport, active: isViewingReport && !isComparing })
  const openBatchReports = (comparison: ComparisonSnapshot["comparisons"][number]) => {
    setSelectedID(comparison.id)
    const ids = comparison.channels.flatMap(channel => { const report = reportsByRun.get(channel.run_id); return report ? [report.id] : [] })
    if (compareReports && ids.length === comparison.channels.length && ids.length >= 2 && ids.length <= MAX_COMPARISON_REPORTS) {
      setComparingReportIDs(ids)
    } else setViewingReportID(comparison.id)
  }
  const recycleAction = selectedItem && selectedItem.kind !== "benchmark" && recycleClient ? <RecycleHistoryButton compact key={selectedItem.id} client={recycleClient}
    target={{ kind: selectedItem.kind === "comparison" ? "comparison" : "report", id: selectedItem.id }}
    disabled={!!exporting} onHistoryChanged={onHistoryChanged}
    onRecycled={(entry, action) => {
      setLocalHistoryChanges(current => [...current, { entry, action }])
      setViewingReportID(""); setSelectedID(""); setDetailState({ reportID: "" })
      detailCache.current = null; detailRequest.current = null
    }} /> : null

  const loadDetail = useCallback((reportID: string): Promise<ReportDetail> => {
    const cached = detailCache.current
    if (cached?.reportID === reportID && cached.reader === getDetail) {
      detailRequest.current = null
      setDetailState({ reportID, detail: cached.detail })
      return Promise.resolve(cached.detail)
    }
    const pending = detailRequest.current
    if (pending?.reportID === reportID && pending.reader === getDetail) return pending.promise

    setDetailState({ reportID })

    const request = {
      reportID,
      reader: getDetail,
      promise: Promise.resolve().then(() => getDetail(reportID)),
    }
    request.promise = request.promise.then(
      (value) => {
        if (detailRequest.current === request) {
          detailCache.current = { reportID, reader: getDetail, detail: value }
          setDetailState({ reportID, detail: value })
        }
        return value
      },
      (error: unknown) => {
        if (detailRequest.current === request) setDetailState({ reportID, error: true })
        throw error
      },
    ).finally(() => {
      if (detailRequest.current === request) detailRequest.current = null
    })
    detailRequest.current = request
    return request.promise
  }, [getDetail])

  const reportToLoad = isViewingReport && !showFingerprint && !reportListStatus
    ? selectedReportID || (missingReport && !hiddenReport ? viewingReportID : "") : ""
  useEffect(() => {
    if (reportToLoad) void loadDetail(reportToLoad).catch(() => undefined)
  }, [loadDetail, reportToLoad])
  useEffect(() => {
    if (!preferredReportID || items.some(item => item.id === preferredReportID) || !benchmarkClient.getBenchmarkReportOwner) return
    let active = true
    void benchmarkClient.getBenchmarkReportOwner(preferredReportID).then(run => { if (active) receiveBenchmarks([run]) }).catch(() => {})
    return () => { active = false }
  }, [preferredReportID, items, benchmarkClient, receiveBenchmarks])

  const attachExportDocument = useCallback((element: HTMLElement | null) => {
    if (!element || !exportDocumentReadyRef.current) return
    exportDocumentReadyRef.current(element)
    exportDocumentReadyRef.current = null
  }, [])

  const mountExportDocument = (document: ReportExportDocument): Promise<HTMLElement> => new Promise(resolve => {
    exportDocumentReadyRef.current = resolve
    setExportDocument(document)
  })

  const unmountExportDocument = () => {
    exportDocumentReadyRef.current = null
    setExportDocument(null)
  }

  const handleExport = async (operation: ReportExportFormat | "copy") => {
    if (!selected || exporting || (fingerprintView && !fingerprintForExport)) return
    const inspection = fingerprintView ? fingerprintForExport : undefined
    const locale = i18n.resolvedLanguage ?? i18n.language
    const copying = operation === "copy"
    setExporting(operation)
    setExportError("")
    try {
      if (operation === "json" && inspection) {
        const blob = fingerprintReportJSON(selected, inspection, watermark)
        await saveReportExport(`llm-test-studio-fingerprint-${selected.id}.json`, blob.type, await blobToBase64(blob), locale)
      } else if (operation === "json") {
        const exported = await exportReport(selected.id, operation, watermark, locale)
        await saveReportExport(exported.filename, exported.media_type, exported.data_base64, locale)
      } else {
        const document: ReportExportDocument = inspection
          ? { kind: "fingerprint", report: selected, inspection, watermark }
          : { kind: "execution", report: selected, detail: detail ?? await loadDetail(selected.id), watermark }
        const element = await mountExportDocument(document)
        if (document.kind === "execution") await fitExportCaseTables(element)
        const exported = await exportVisualReport(element, copying ? "png" : operation, selected.id)
        if (copying) {
          await copyReportPNGToClipboard(exported.blob, copyReportPNG)
        } else {
          await saveReportExport(exported.filename, exported.mediaType, await blobToBase64(exported.blob), locale)
        }
      }
    } catch (error) {
      setExportError(publicDesktopOperationErrorMessage(
        error,
        copying ? t("export.copyOperation", { name: selectedVerdict }) :
          t("export.operation", { format: operation.toUpperCase(), name: selectedVerdict }),
        t(copying ? "export.copyError" : "export.error"),
      ))
    } finally {
      if (operation !== "json") unmountExportDocument()
      setExporting("")
    }
  }

  if (matrixOpen && getCaseMatrix) return <ReportSectionVisibility value={sectionVisibility}>
    <CaseMatrixWorkspace read={getCaseMatrix} readExport={getCaseMatrixExport} saveJSON={saveCaseMatrixJSON}
      saveReportExport={saveReportExport} copyReportPNG={copyReportPNG} getDetail={getDetail} archiveRevision={archiveRevision}
      onBack={() => { setMatrixOpen(false); requestAnimationFrame(() => matrixTrigger.current?.focus()) }}
      renderReport={detail => <ReportContent detail={detail} error="" />} />
  </ReportSectionVisibility>

  const matrixAction = getCaseMatrix ? <Button size="sm" variant="secondary" ref={matrixTrigger} onClick={() => setMatrixOpen(true)}>{t("matrix.title")}</Button> : null
  if (reportListStatus) return <ReportSectionVisibility value={sectionVisibility}>
    <PageFrame title={t("title")} description={t("description")}
      actions={<div className="flex items-center gap-2">{matrixAction}</div>}>
      {reportListStatus}
    </PageFrame>
  </ReportSectionVisibility>

  return <ReportSectionVisibility value={sectionVisibility}>
    <PageFrame
      title={t(isComparing ? protocolBatchSelected ? "protocolComparison.title" : "compare.title" : isViewingReport ? showFingerprint ? "shell:fingerprint.reportTitle" : "detailTitle" : "title")}
      description={isComparing ? t(protocolBatchSelected ? "protocolComparison.description" : "compare.description") : isViewingReport
        ? showFingerprint && selected ? `${selected.model_name} · ${selected.channel_name}` : t("detailDescription", { name: selectedVerdict })
        : t("description")}
      actions={isComparing || isViewingReport ? <div className="flex items-center gap-2">
        {isViewingReport && !isComparing && fingerprintSelected ? <Button variant="secondary" size="sm"
          onClick={() => setExecutionDetailsID(showFingerprint ? selectedReportID : "")}>
          {t(showFingerprint ? "shell:fingerprint.executionDetails" : "shell:fingerprint.backToComparison")}
        </Button> : null}
        {isViewingReport && !isComparing && !showFingerprint && selected && compareReports && visibleReports.some(report => report.id === selected.id) ? <Button variant="secondary" size="sm" onClick={() => { setCheckedReportIDs(current => [...new Set([selected.id, ...current])].slice(0, MAX_COMPARISON_REPORTS)); setViewingReportID("") }}><GitCompareArrowsIcon />{t("compare.add")}</Button> : null}
        {fingerprintView ? <ReportExportPopover watermark={watermark} onWatermarkChange={setWatermark}
          exporting={exporting} error={exportError} disabled={!fingerprintForExport}
          onExport={handleExport} onCopyPNG={() => handleExport("copy")} /> : null}
        <TooltipProvider><Tooltip><TooltipTrigger asChild><Button variant="outline" size="icon-sm" aria-label={t("back")} onClick={() => { setViewingReportID(""); setExecutionDetailsID(""); setComparingReportIDs([]); requestAnimationFrame(() => compareTrigger.current?.focus()) }}><ArrowLeftIcon aria-hidden="true" /></Button></TooltipTrigger><TooltipContent>{t("back")}</TooltipContent></Tooltip></TooltipProvider></div> : (
        <div className="flex items-center gap-2">
          {matrixAction}
          {comparisonControl}{benchmarks.next ? <Button size="sm" variant="ghost" disabled={benchmarks.pending} onClick={() => void benchmarks.loadMore()}>{t("benchmarks:more")}</Button> : null}
          <CatalogSearch search={search} label={t("search.label")} placeholder={t("search.placeholder")} totalLabel={hasFilters ? t("filters.shown", { count: search.matches, total: items.length }) : t("count", { count: items.length })} />
          {compareReports ? <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild><span className="inline-flex" tabIndex={availableCheckedIDs.length < 2 ? 0 : undefined}>
                <Button ref={compareTrigger} variant="ghost" size="icon-sm" className="relative" aria-label={t("compare.action", { count: availableCheckedIDs.length })}
                  disabled={availableCheckedIDs.length < 2} onClick={() => setComparingReportIDs(availableCheckedIDs)}>
                  <GitCompareArrowsIcon aria-hidden="true" />
                  <span aria-hidden="true" className="absolute -top-1 -right-1 flex size-3.5 items-center justify-center rounded-full bg-secondary text-[9px] tabular-nums text-secondary-foreground">{availableCheckedIDs.length}</span>
                </Button>
              </span></TooltipTrigger>
              <TooltipContent className="flex-col items-start"><span>{t("compare.action", { count: availableCheckedIDs.length })}</span><span>{t("compare.selectionHint", { max: MAX_COMPARISON_REPORTS })}</span></TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild><span className="inline-flex" tabIndex={!availableCheckedIDs.length ? 0 : undefined}>
                <Button variant="ghost" size="icon-sm" aria-label={t("compare.clear")} disabled={!availableCheckedIDs.length} onClick={() => setCheckedReportIDs([])}><ListXIcon aria-hidden="true" /></Button>
              </span></TooltipTrigger>
              <TooltipContent>{t("compare.clear")}</TooltipContent>
            </Tooltip>
          </TooltipProvider> : null}
        </div>
      )}
      inspector={isComparing ? undefined : selectedBenchmark ? <BenchmarkReportInspector run={selectedBenchmark.run} result={selectedBenchmark.result} onOpen={!isViewingReport ? () => setViewingReportID(selectedBenchmark.id) : undefined} /> : selectedComparison ? <ComparisonReportInspector comparison={selectedComparison} snapshot={{ schema_version: 1, reports: visibleReports }}
        key={selectedComparison.id} disabled={commandPending}
        onRerun={onRerunComparison && !protocolBatchSelected ? () => onRerunComparison({ plan_id: selectedComparison.plan_id, model_id: selectedComparison.model_id, channel_ids: selectedComparison.channels.map(channel => channel.channel_id) }) : undefined}
        onOpen={!isViewingReport ? () => openBatchReports(selectedComparison) : undefined} exportControls={comparisonReport.controls} recycleAction={recycleAction} /> : selected ? (
        showFingerprint ? <FingerprintReportInspector report={selected} recycleAction={recycleAction}
          onOpen={isViewingReport ? undefined : () => setViewingReportID(selected.id)} /> :
        <ReportInspector report={selected} detail={detail} detailError={detailError} exporting={exporting} exportError={exportError} watermark={watermark} onWatermarkChange={setWatermark} onExport={handleExport} onCopyPNG={() => handleExport("copy")}
          shortcuts={selected.source === "run" && selected.run_id ? renderRunShortcuts?.(selected.run_id, !isViewingReport, { extraAction: recycleAction }) : null} recycleAction={recycleAction} />
      ) : <EmptyInspector label={t("noneSelected")} />}
      inspectorLabel={t("detailTitle")}
    >
      {benchmarks.error ? <p role="alert" className="px-4 py-2 text-xs text-destructive">{t("benchmarks:loadError")}<Button size="sm" variant="ghost" onClick={() => void benchmarks.refresh()}>{t("benchmarks:retry")}</Button></p> : null}
      {!isViewingReport && !isComparing ? <div className="shrink-0 px-4 pb-3" role="group" aria-label={t("filters.label")}>
        <div className="grid grid-cols-[112px_112px_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.4fr)] gap-2">
          <SearchableSelect aria-label={t("filters.kind")} value={filters.kind} onValueChange={kind => setFilters(current => ({ ...current, kind }))}
            options={[{ value: "all", label: t("filters.allKinds") }, ...["run", "quick_performance", "comparison", "benchmark"].map(value => ({ value, label: t(`filters.kinds.${value}`) }))]} />
          <SearchableSelect aria-label={t("filters.status")} value={filters.status} onValueChange={status => setFilters(current => ({ ...current, status }))}
            options={[{ value: "all", label: t("filters.allStatuses") }, ...["running", "completed", "failed", "cancelled"].map(value => ({ value, label: t(`status.${value}`) })),
              { value: "interrupted", label: t("benchmarks:statuses.interrupted") }]} />
          {(["model", "channel", "definition"] as const).map(field => <SearchableSelect key={field} aria-label={t(`filters.${field}`)} value={filters[field]}
            onValueChange={value => setFilters(current => ({ ...current, [field]: value }))}
            options={[{ value: "all", label: t(`filters.all.${field}`) }, ...filterChoices[field]]} />)}
        </div>
        <div className="mt-2 flex min-h-7 items-center justify-between gap-2 text-[11px] text-muted-foreground">
          <span>{t("filters.hint")}</span>
          {hasFilters || textSearch.query.trim() ? <Button size="sm" variant="ghost" onClick={clearFilters}>{t("filters.clear")}</Button> : null}
        </div>
      </div> : null}
      {isComparing && compareReports ? <ReportComparisonView key={activeComparisonIDs.join(",")} reportIDs={activeComparisonIDs} compareReports={compareReports}
        saveReportExport={saveReportExport} copyReportPNG={copyReportPNG} exportVisualReport={exportVisualReport}
        onOpenReport={id => { setSelectedID(id); setViewingReportID(id); setComparingReportIDs([]) }} /> : search.empty && !isViewingReport ? <CatalogSearchEmpty onClear={clearFilters} /> : items.length === 0 && !isViewingReport ? (
        <ScrollArea className="min-h-0 flex-1 border-t">
          <Empty><EmptyTitle>{t("empty")}</EmptyTitle><EmptyDescription>{t("emptyHint")}</EmptyDescription></Empty>
        </ScrollArea>
      ) : isViewingReport ? (
        <div className="flex min-h-0 flex-1 flex-col">
          {selectedBenchmark ? <BenchmarkReportBody key={selectedBenchmark.id} runID={selectedBenchmark.run.id} result={selectedBenchmark.result} client={benchmarkClient} saveExport={saveReportExport} /> : selectedComparison ? comparisonReport.content :
            showFingerprint ? <FingerprintReportBody {...fingerprint} /> :
              <ReportContent key={selectedReportID} summary={selected} detail={detail} error={detailError} />}
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col">
          <ScrollArea className="min-h-0 flex-1 px-4">
            <Table aria-label={t("catalogAria")} className="min-w-[840px]">
              <TableHeader className="sticky top-0 z-10 bg-background"><TableRow className="hover:bg-transparent">
                {compareReports ? <TableHead className="w-9"><Checkbox aria-label={t("compare.selectVisible")} checked={allVisibleChecked ? true : selectableReportIDs.some(id => availableCheckedIDs.includes(id)) ? "indeterminate" : false}
                  disabled={!selectableReportIDs.length || (!allVisibleChecked && new Set([...availableCheckedIDs, ...selectableReportIDs]).size > MAX_COMPARISON_REPORTS)}
                  onCheckedChange={checked => setCheckedReportIDs(checked === true ? [...new Set([...availableCheckedIDs, ...selectableReportIDs])] : availableCheckedIDs.filter(id => !selectableReportIDs.includes(id)))} /></TableHead> : null}
                <TableHead className="h-8 w-[88px] pl-2 text-[11px]">{t("columns.verdict")}</TableHead><TableHead className="h-8 text-[11px]">{t("columns.reportPlan")}</TableHead><TableHead className="h-8 text-[11px]">{t("columns.target")}</TableHead><TableHead className="h-8 text-[11px]">{t(visibleComparisons.length ? "columns.casesAndPlanItems" : "columns.cases")}</TableHead><TableHead className="h-8 text-[11px]">{t("columns.generated")}</TableHead><TableHead className="h-8 w-[96px] pr-2 text-right text-[11px]">{t("columns.view")}</TableHead>
              </TableRow></TableHeader>
              <TableBody>{search.rows.map((item) => {
                if (item.kind === "benchmark") return <TableRow key={item.id} data-state={item.id === selectedItem?.id ? "selected" : undefined} aria-selected={item.id === selectedItem?.id} onClick={() => setSelectedID(item.id)}>
                  {compareReports ? <TableCell><span className="sr-only">{t("compare.benchmarkUnavailable")}</span></TableCell> : null}
                  <TableCell><BenchmarkStatus status={item.result.status} /></TableCell>
                  <TableCell className="whitespace-normal"><p className="text-xs font-medium">{item.result.dataset.name}</p><p className="mt-1 text-[10px] text-muted-foreground">{t("benchmarks:kind")}</p></TableCell>
                  <TableCell className="whitespace-normal text-xs"><p>{item.run.target.model}</p><p className="mt-1 text-[10px] text-muted-foreground">{item.run.target.channel_name}</p></TableCell>
                  <TableCell className="whitespace-normal text-xs tabular-nums">{item.result.completed}/{item.result.total}<p className="mt-1 text-[10px] text-muted-foreground">{item.result.metrics.slice(0,2).map(metric => `${metric.name}: ${metric.value.toLocaleString(i18n.resolvedLanguage ?? i18n.language, { maximumFractionDigits:4 })}`).join(" · ")}</p></TableCell>
                  <TableCell className="text-xs tabular-nums">{item.result.finished_at ? formatTimestamp(item.result.finished_at, i18n.resolvedLanguage ?? i18n.language) : "—"}</TableCell>
                  <TableCell className="text-right"><Button variant="secondary" size="xs" aria-label={t("benchmarks:reportTitle", { dataset:item.result.dataset.name })} onClick={event => { event.stopPropagation(); setSelectedID(item.id); setViewingReportID(item.id) }}>{t("view")}</Button></TableCell>
                </TableRow>
                if (item.kind === "comparison") {
                  const comparison = item.comparison
                  return <TableRow key={item.id} data-state={item.id === selectedItem?.id ? "selected" : undefined} aria-selected={item.id === selectedItem?.id}
                    className="h-11" onClick={() => setSelectedID(item.id)}>
                    {compareReports ? <TableCell /> : null}
                    <TableCell className="py-1 pl-2 text-xs"><Badge variant="secondary">{t(`status.${comparison.status}`)}</Badge></TableCell>
                    <TableCell className="py-1 text-xs"><div className="font-medium">{t(comparison.channels[0]?.protocol ? "protocolComparison.title" : "comparison.title")}</div><div className="mt-0.5 text-[10px] text-muted-foreground">{comparison.plan_name}</div></TableCell>
                    <TableCell className="py-1 text-xs"><div>{comparison.plan_name}</div><div className="mt-0.5 text-[10px] text-muted-foreground">{comparison.channels.map(comparisonTargetLabel).join(" / ")}</div></TableCell>
                    <TableCell className="py-1 text-[11px]"><ComparisonPlanItems reportID={comparison.channels.map(channel => reportsByRun.get(channel.run_id)?.id).find(Boolean)} getDetail={getDetail} /></TableCell>
                    <TableCell className="py-1 text-xs tabular-nums">{formatTimestamp(comparison.created_at, i18n.resolvedLanguage ?? i18n.language)}</TableCell>
                    <TableCell className="py-1 pr-2 text-right"><Button variant="outline" size="xs" aria-label={t("comparison.viewAria", { model: comparison.model_name })}
                      onClick={event => { event.stopPropagation(); openBatchReports(comparison) }}>{t("comparison.view")}</Button></TableCell>
                  </TableRow>
                }
                const report = item.report
                const fingerprint = inspectFingerprint && isFingerprintReport(report)
                return (
                <TableRow key={report.id} data-state={report.id === selected?.id || availableCheckedIDs.includes(report.id) ? "selected" : undefined} aria-selected={report.id === selected?.id || availableCheckedIDs.includes(report.id)} onClick={() => setSelectedID(report.id)} className="h-11">
                  {compareReports ? <TableCell onClick={event => event.stopPropagation()}><Checkbox checked={availableCheckedIDs.includes(report.id)}
                    aria-label={t("compare.select", { channel: report.channel_name, model: report.model_name, time: formatTimestamp(report.generated_at, i18n.resolvedLanguage ?? i18n.language) })}
                    disabled={!availableCheckedIDs.includes(report.id) && availableCheckedIDs.length >= MAX_COMPARISON_REPORTS}
                    onCheckedChange={checked => toggleReport(report.id, checked === true)} /></TableCell> : null}
                  <TableCell className="py-1 pl-2">{fingerprint ? <Badge variant="secondary">{t(`status.${report.run_status}`)}</Badge> :
                    <ConclusionBadge passed={report.passed} verdict={report.verdict} status={report.run_status} />}</TableCell>
                  <TableCell className="py-1"><div className="max-w-[240px] truncate text-xs font-medium">{reportTitle(report)}</div><div className="mt-0.5 truncate text-[10px] text-muted-foreground">{displayReportPlan(report, t)}</div></TableCell>
                  <TableCell className="py-1"><div className="truncate text-xs">{report.model_name}</div><div className="mt-0.5 truncate text-[10px] text-muted-foreground">{report.channel_name}</div></TableCell>
                  <TableCell className="py-1 text-xs tabular-nums">{fingerprint ? report.case_count : `${report.passed_case_count}/${report.verified_case_count}`}</TableCell>
                  <TableCell className="py-1 text-xs tabular-nums">{formatTimestamp(report.generated_at, i18n.resolvedLanguage ?? i18n.language)}</TableCell>
                  <TableCell className="py-1 pr-2 text-right"><Button variant="outline" size="xs" aria-label={t("viewAria", { name: reportTitle(report) })} onClick={(event) => { event.stopPropagation(); setSelectedID(report.id); setViewingReportID(report.id); setExecutionDetailsID("") }}>{t("view")}</Button></TableCell>
                </TableRow>
                )
              })}</TableBody>
            </Table>
          </ScrollArea>
        </div>
      )}
    </PageFrame>
    {comparisonReport.exportSurface}
    {exportDocument ? (
      <ReportExportSurface
        ref={attachExportDocument}
        document={exportDocument}
        includeRequestEvidence={exporting === "html"}
      />
    ) : null}
  </ReportSectionVisibility>
}

const ReportContent = memo(function ReportContent({ summary, detail, error }: { summary?: ReportSummary; detail: ReportDetail | null; error: string }) {
  const { t } = useTranslation("reports")
  if (error) return <div role="alert" className="border-t px-4 py-3 text-xs text-destructive">{error}</div>
  if (!detail) {
    return (
      <div
        role="status"
        aria-live="polite"
        aria-busy="true"
        className="flex min-h-0 flex-1 items-center justify-center border-t px-4 py-12"
      >
        <div className="flex max-w-sm flex-col items-center text-center">
          <Spinner className="size-7 text-primary" />
          <p className="mt-3 text-sm font-medium text-foreground">{t("detailLoading")}</p>
          <p className="mt-1 text-xs text-muted-foreground">{t("detailLoadingHint")}</p>
        </div>
      </div>
    )
  }
  if (detail.source === "quick_performance") return <QuickPerformanceDetail detail={detail} />
  return <RunReportDetail detail={detail} summary={summary} />
})

function RunReportDetail({ detail, summary }: { detail: Extract<ReportDetail, { source: "run" }>; summary?: ReportSummary }) {
  return (
    <ScrollArea className="min-h-[180px] flex-[3] border-t [&>[data-slot=scroll-area-viewport]>div]:block!">
      <RunReportBody detail={detail} summary={summary} />
    </ScrollArea>
  )
}

function RunReportBody({ detail, summary, paginate = true }: { detail: Extract<ReportDetail, { source: "run" }>; summary?: ReportSummary; paginate?: boolean }) {
  const { t: tx } = useTranslation()
  const htmlExport = useContext(ReportExportMode) === "html"
  const evidenceReportID = htmlExport ? detail.report.id : undefined
  const [selectedCase, setSelectedCase] = useState<ReportCaseTarget | null>(null)
  const [caseNavigationRequest, setCaseNavigationRequest] = useState(0)
  const entries = detail.entries
  const unassignedResults = detail.unassigned_request_results
  const planLabel = tx("desktop:reports_plan_report")
  const unassignedLabel = tx("desktop:reports_unassigned_requests")
  return (
    <section aria-label={planLabel} className="space-y-4 p-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold">{planLabel}</h2>
          <p className="mt-0.5 truncate text-[10px] text-muted-foreground">
            {detail.report.model.name} · {detail.report.channel.name}
          </p>
        </div>
        <ConclusionBadge passed={detail.report.conclusion.passed} verdict={detail.report.conclusion.verdict} status={detail.report.run_status} />
      </header>
      <div data-report-functional-overview className={summary && detail.dimension_statistics?.length ? "grid min-w-0 grid-cols-[minmax(0,1fr)_460px] items-start gap-6" : "min-w-0"}>
        <div className="min-w-0 space-y-3">
          {summary && (!detail.performance_summary || entries.some(entry => entry.target_kind !== "performance")) ? <>
            <h3 className="text-xs font-semibold">{tx("reports:headline.functional")}</h3>
            <FunctionalReportHeadline report={summary} />
          </> : null}
          <CaseOutcomeNavigator
            entries={entries}
            selected={selectedCase}
            evidenceReportID={evidenceReportID}
            onSelect={(target) => {
              setSelectedCase(target)
              setCaseNavigationRequest((request) => request + 1)
            }}
          />
        </div>
        <DimensionStatistics statistics={detail.dimension_statistics} />
      </div>
      {detail.performance_summary ? <PlanPerformanceSummary summary={detail.performance_summary} /> : null}
      {!paginate && <ExecutionOriginDetails origin={detail.report.execution_origin} standalone={htmlExport} />}
      {entries.map((suite) => (
        <SuiteReportSection
          key={suite.entry_id}
          suite={suite}
          timeSliceID={`${detail.report.id}:${suite.entry_id}`}
          selectedCaseID={selectedCase?.entryID === suite.entry_id ? selectedCase.caseID : ""}
          caseNavigationRequest={caseNavigationRequest}
          paginate={paginate}
          evidenceReportID={evidenceReportID}
          collapsePerformance={detail.performance_summary !== undefined}
          performanceOverview={detail.performance_overviews?.[suite.entry_id]}
        />
      ))}
      {unassignedResults.length ? (
        <section aria-label={unassignedLabel} className="min-w-0 overflow-hidden">
          <header className="border-b bg-muted/25 py-2">
            <h3 className="text-xs font-semibold">{unassignedLabel}</h3>
          </header>
          <div className="p-3"><ExecutionDetails results={unassignedResults} paginate={paginate} /></div>
        </section>
      ) : null}
    </section>
  )
}

function SuiteReportSection({
  suite,
  timeSliceID,
  selectedCaseID,
  caseNavigationRequest,
  paginate = true,
  evidenceReportID,
  collapsePerformance = false,
  performanceOverview,
}: {
  suite: ReportEntryDetail
  timeSliceID: string
  selectedCaseID: string
  caseNavigationRequest: number
  paginate?: boolean
  evidenceReportID?: string
  collapsePerformance?: boolean
  performanceOverview?: PerformanceOverview
}) {
  const { t: tx } = useTranslation()
  const { t } = useTranslation("reports")
  const displayName = suite.name
  const visibility = useContext(ReportSectionVisibility)
  const exporting = useContext(ReportExportMode) !== null
  const collapsible = collapsePerformance && suite.target_kind === "performance"
  const visibilityID = `performance:${timeSliceID}`
  const open = !collapsible || visibility.expanded.has(visibilityID)
  return (
    <Collapsible.Root open={open} onOpenChange={value => visibility.setExpanded(visibilityID, value)} asChild>
    <section aria-label={tx("desktop:reports_suite_aria", { value1: displayName })} className="min-w-0 overflow-hidden">
      <header className={`flex flex-wrap items-center justify-between gap-2 py-2.5${collapsible ? "" : " border-b bg-muted/30"}`}>
        <div className="min-w-0">
          <h3 className="text-sm font-semibold [overflow-wrap:anywhere]">{collapsible && !exporting ? (
            <Collapsible.Trigger asChild><Button variant="ghost" size="sm" className="group h-auto max-w-full whitespace-normal text-left" aria-label={t("performanceSummary.itemDetails", { name: displayName })}>
              <ChevronRightIcon aria-hidden="true" className="size-4 shrink-0 group-data-[state=open]:rotate-90" />{displayName}
            </Button></Collapsible.Trigger>
          ) : displayName}</h3>
          <p className="mt-0.5 truncate font-mono text-[10px] text-muted-foreground">
            {suite.protocol}
          </p>
          {collapsible && suite.performance ? <p className="mt-1 text-[11px] tabular-nums text-muted-foreground">{t("performanceSummary.itemMetrics", { count: suite.performance.metrics.completed, rate: suite.performance.metrics.prompt_tokens > 0 ? `${formatMetric(suite.performance.metrics.cache_rate_percent)}%` : "—" })}</p> : null}
        </div>
        <div className="flex items-center gap-2">
          <SuiteStatusBadge status={suite.status} label={suiteStatusLabel(suite.status, t)} />
          {suite.status === "completed" ? <VerificationBadge status={suite.verification.status} /> : null}
        </div>
      </header>
      <Collapsible.Content forceMount={exporting && open ? true : undefined} hidden={exporting && !open}>
      {suite.conclusion.issues.length ? (
        <ul className="border-b py-2 text-[11px] text-destructive">
          {suite.conclusion.issues.map((issue) => <li key={issue}>{suiteIssueLabel(issue, t)}</li>)}
        </ul>
      ) : null}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 border-b px-3 py-2 text-[11px] text-muted-foreground">
        <VerificationCounts summary={suite.verification} />
        <span>{t(suite.load.mode === "single" ? "protocolDesign.caseConcurrencySummary" : "protocolDesign.loadSummary", { mode: suite.load.mode, concurrency: suite.load.concurrency, count: suite.load.request_count, timeout: suite.load.request_timeout_ms })}</span>
        <span>Seed {suite.seed}</span>
        <span>{t("protocolDesign.warmup", { count: suite.warmup_count })}</span>
        {Object.entries(suite.settings).map(([key, value]) => <span key={key}>{t(`protocolDesign.${key}`)}: {value} ms</span>)}
        {Object.entries(suite.parameters).map(([key, value]) => <span key={key} className="max-w-72 truncate" title={JSON.stringify(value)}>{key}: {typeof value === "string" ? value : JSON.stringify(value)}</span>)}
      </div>
      {Object.keys(suite.metrics).length || Object.keys(suite.sla).length ? <details className="border-b px-3 py-2">
        <summary className="cursor-pointer rounded-sm text-[11px] text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring">{t("inspector.coreMetrics")}</summary>
        <div className="grid gap-3 pt-2 md:grid-cols-2"><SuiteMetricSummary title={t("inspector.coreMetrics")} metrics={suite.metrics} /><SuiteMetricSummary title="SLA" metrics={suite.sla} /></div>
      </details> : null}
      {suite.performance ? <QuickPerformanceBody detail={{schema_version:1,source:"quick_performance",performance:suite.performance}} overview={performanceOverview} timeSliceID={timeSliceID} includeRequestAnalysis /> :
        <EntryCaseTable entry={suite} selectedCaseID={selectedCaseID} caseNavigationRequest={caseNavigationRequest}
          paginate={paginate} exportLayout={exporting} evidenceReportID={evidenceReportID} />}
      </Collapsible.Content>
    </section>
    </Collapsible.Root>
  )
}

function SuiteMetricSummary({
  title,
  metrics,
}: {
  title: string
  metrics: Record<string, ReportMetric>
}) {
  const { t } = useTranslation("reports")
  const entries = Object.entries(metrics)
  if (!entries.length) return null
  return (
    <section className="min-w-0 py-2.5">
      <h4 className="mb-2 text-[11px] font-semibold">{title}</h4>
      <dl className="grid gap-2 sm:grid-cols-2">
        {entries.map(([name, metric]) => (
          <div key={name} className="min-w-0 py-1.5">
            <dt className="truncate font-mono text-[10px] text-muted-foreground">{name}</dt>
            <dd className="mt-0.5 text-xs font-semibold tabular-nums">
              {formatMetric(metric.value)} {metric.unit}
            </dd>
            <dd className="text-[10px] text-muted-foreground">
              {t("inspector.samples")}: {formatMetric(metric.samples)}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

function suiteStatusLabel(status: ReportEntryStatus, t: ReturnType<typeof useTranslation<"reports">>["t"]): string {
  if (status === "completed") return t("suiteStatus.completed")
  if (status === "failed") return t("suiteStatus.failed")
  if (status === "cancelled") return t("suiteStatus.cancelled")
  return t("suiteStatus.notStarted")
}

function SuiteStatusBadge({ status, label }: { status: ReportEntryStatus; label: string }) {
  const className = status === "failed"
    ? "border-destructive/25 bg-destructive/10 text-destructive"
    : status === "cancelled"
      ? "border-warning/25 bg-warning-soft text-warning-strong"
      : status === "not_started"
        ? "border-border bg-muted text-muted-foreground"
        : undefined
  return <Badge variant="outline" className={className}>{label}</Badge>
}

function suiteIssueLabel(issue: string, t: ReturnType<typeof useTranslation<"reports">>["t"]): string {
  if (issue === "suite execution failed") return t("suiteIssue.failed")
  if (issue === "suite execution was cancelled") return t("suiteIssue.cancelled")
  if (issue === "suite execution was not started") return t("suiteIssue.notStarted")
  return issue
}

function QuickPerformanceDetail({ detail }: { detail: Extract<ReportDetail, { source: "quick_performance" }> }) {
  return (
    <ScrollArea className="min-h-[260px] flex-[3] border-t [&>[data-slot=scroll-area-viewport]>div]:block!">
      <QuickPerformanceBody detail={detail} includeRequestAnalysis />
    </ScrollArea>
  )
}

function QuickPerformanceBody({ detail, overview = detail.performance_overviews?.[detail.performance.report_id ?? ""], includeRequestAnalysis = false, showExecutionOrigin = false, timeSliceID = detail.performance.report_id ?? "" }: {
  detail: Extract<ReportDetail, { source: "quick_performance" }>
  includeRequestAnalysis?: boolean
  showExecutionOrigin?: boolean
  timeSliceID?: string
  overview?: PerformanceOverview
}) {
  const { t: tx } = useTranslation()
  const { t } = useTranslation("reports")
  const htmlExport = useContext(ReportExportMode) === "html"
  const report = detail.performance
  const completion = performanceCompletion(report.profile.request_count, report.metrics.completed, report.progress.planned)
  const targetRanges = performanceTargetRanges(report)
  const hasPhaseThreeData = report.request_budget !== undefined || report.warmup !== undefined || report.ramp !== undefined || report.time_slices !== undefined ||
    report.profile.warmup_requests !== undefined || report.profile.ramp_duration_ms !== undefined || report.profile.ramp_request_cap !== undefined || report.profile.slice_duration_ms !== undefined
  return <section aria-label={tx("desktop:reports_archived_performance_report")} className="@container space-y-4 p-4">
    {overview ? <PerformanceOverviewPanel overview={overview}>
      {report.capacity_result ? <PerformanceAssessmentBadge status={report.capacity_result.status} label={t(`headline.capacityStatus.${report.capacity_result.status}`)} /> : null}
    </PerformanceOverviewPanel> : <PerformanceReportHeadline report={report} />}
    {showExecutionOrigin && <ExecutionOriginDetails origin={report.execution_origin} standalone={htmlExport} />}
    <div>
      <h4 className="mb-2 text-xs font-semibold">{t("performance.config")}</h4>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-xs sm:grid-cols-3 xl:grid-cols-6">
        <ContextValue label={tx("desktop:catalog_protocol")} value={report.protocol} />
        <ContextValue label={tx("desktop:catalog_model")} value={report.model_id} />
        <ContextValue label={tx("desktop:quick-test_endpoint")} value={report.endpoint} mono />
        <ContextValue label={tx("desktop:catalog_load_mode")} value={performanceLoadMode(report.profile.load_mode)} />
        {report.profile.load_mode === "open_loop" ? <ContextValue label={tx("desktop:quick-test_arrival_distribution")} value={performanceArrivalPattern(report)} /> : null}
        <ContextValue label={tx("desktop:quick-test_workload")} value={performanceWorkloadMode(report)} />
        <ContextValue label={tx("desktop:quick-test_random_input")} value={report.profile.random_input ? tx("desktop:quick-test_enabled") : tx("desktop:quick-test_disabled")} />
        <ContextValue label={tx("quickTest:performance.affinity")} value={report.profile.affinity_enabled ? tx("desktop:quick-test_enabled") : tx("desktop:quick-test_disabled")} />
        <ContextValue label={tx("desktop:reports_stop_condition")} value={performanceMode(report.profile.request_count, report.profile.duration_ms)} />
        <ContextValue label={report.profile.load_mode === "open_loop" ? tx("desktop:quick-test_maximum_in_flight") : tx("desktop:reports_configured_concurrency")} value={formatMetric(report.profile.load_mode === "open_loop" ? (report.profile.max_in_flight ?? 0) : report.profile.concurrency)} />
        <ContextValue label={tx("desktop:reports_request_timeout")} value={formatDuration(report.profile.timeout_ms)} />
        <ContextValue label={report.profile.workload_mode === "normal" ? tx("desktop:reports_mean_tokens_input_output") : tx("desktop:reports_target_tokens_input_output")} value={`${formatMetric(report.profile.input_tokens)} / ${formatMetric(report.profile.output_tokens)}`} />
        {report.profile.workload_mode === "normal" ? <ContextValue label={tx("desktop:reports_token_standard_deviation_input_output")} value={`${formatMetric(report.profile.input_tokens_stddev ?? 0)} / ${formatMetric(report.profile.output_tokens_stddev ?? 0)}`} /> : null}
        <ContextValue label={tx("desktop:quick-test_random_seed")} value={performanceSeed(report)} />
        <ContextValue label={tx("desktop:quick-test_shared_prefix")} value={performanceSharedPrefix(report)} />
        {targetRanges ? <ContextValue label={tx("desktop:quick-test_sampled_target_range_input_output")} value={targetRanges} /> : null}
        {hasPhaseThreeData ? <ContextValue label={tx("desktop:reports_warmup_requests")} value={performanceWarmupConfiguration(report)} /> : null}
        {hasPhaseThreeData ? <ContextValue label={tx("desktop:reports_ramp_configuration")} value={performanceRampConfiguration(report)} /> : null}
        {hasPhaseThreeData ? <ContextValue label={tx("desktop:reports_slice_resolution")} value={performanceSliceConfiguration(report)} /> : null}
      </dl>
    </div>
    {hasPhaseThreeData ? (
      <>
        <Separator />
        <div>
          <h4 className="mb-2 text-xs font-semibold">{tx("desktop:reports_preparation_and_budget")}</h4>
          <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-3 xl:grid-cols-6">
            {report.request_budget ? <SummaryValue label={tx("desktop:quick-test_request_budget")} value={formatRequestBudget(report)} /> : null}
            {report.warmup ? <SummaryValue label={tx("desktop:reports_warmup_traffic")} value={formatTrafficSummary(report.warmup)} /> : null}
            {report.warmup ? <SummaryValue label={tx("desktop:reports_warmup_tokens_input_output_cached")} value={formatTrafficTokens(report.warmup)} /> : null}
            {report.ramp ? <SummaryValue label={tx("desktop:reports_ramp_traffic")} value={formatTrafficSummary(report.ramp.traffic)} /> : null}
            {report.ramp ? <SummaryValue label={tx("desktop:reports_ramp_target")} value={formatRampTarget(report)} /> : null}
            {report.ramp ? <SummaryValue label={tx("desktop:reports_ramp_duration_sending_draining_total")} value={formatTrafficDuration(report.ramp.traffic)} /> : null}
          </div>
          {report.ramp && !report.ramp.completed_window ? <p role="status" className="mt-3 rounded-md border border-warning/25 bg-warning-soft px-3 py-2 text-[11px] text-warning">{tx("desktop:reports_the_ramp_window_did_not_complete_primary_metrics_still_cover")}</p> : null}
        </div>
      </>
    ) : null}
    <Separator />
    <div>
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <h4 className="text-xs font-semibold">{tx("desktop:reports_steady_state_results")}</h4>
        <span className="text-[10px] text-muted-foreground">{tx("desktop:reports_primary_metrics_cover_steady_state_only")}</span>
      </div>
      <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-3 xl:grid-cols-6">
        <SummaryValue label={completion.label} value={completion.value} />
        <SummaryValue label={tx("desktop:quick-test_succeeded")} value={String(report.metrics.succeeded)} />
        <SummaryValue label={tx("desktop:quick-test_failed")} value={String(report.metrics.failed)} />
        <SummaryValue label={tx("desktop:quick-test_success_rate")} value={`${formatMetric(report.metrics.success_rate_percent)}%`} />
        <SummaryValue label={tx("desktop:quick-test_target_send_rate")} value={performanceTargetRate(report)} />
        <SummaryValue label={tx("desktop:quick-test_offered_load")} value={optionalRequestRate(report.metrics.offered_qps)} />
        <SummaryValue label={tx("desktop:quick-test_actual_send_rate")} value={optionalRequestRate(report.metrics.launched_qps)} />
        <SummaryValue label={tx("desktop:quick-test_completed_request_throughput")} value={optionalRequestRate(report.metrics.completed_qps)} />
        <SummaryValue label={tx("desktop:quick-test_successful_request_throughput")} value={optionalRequestRate(report.metrics.successful_request_qps)} />
        <SummaryValue label={report.profile.load_mode === "open_loop" ? tx("desktop:quick-test_peak_in_flight_limit") : tx("desktop:quick-test_peak_in_flight_configured_concurrency")} value={`${report.progress.peak_in_flight} / ${report.profile.load_mode === "open_loop" ? (report.profile.max_in_flight ?? "—") : (report.progress.capacity_target ?? report.profile.concurrency)}`} />
        <SummaryValue label={tx("desktop:quick-test_total_duration")} value={`${formatMetric(report.progress.total_duration_ms / 1_000)} s`} />
        <SummaryValue label="RPM" value={formatPerformanceInteger(report.metrics.rpm)} />
        <SummaryValue label={tx("desktop:reports_input_tpm")} value={`${formatPerformanceInteger(report.metrics.input_tpm)} TPM`} />
        <SummaryValue label={tx("desktop:reports_output_tpm")} value={`${formatPerformanceInteger(report.metrics.output_tpm)} TPM`} />
        <SummaryValue label={tx("desktop:reports_total_tpm")} value={`${formatPerformanceInteger(report.metrics.total_tpm)} TPM`} />
        <SummaryValue label={tx("desktop:reports_aggregate_output_throughput")} value={`${formatPerformanceInteger(report.metrics.generation_tps)} token/s`} />
        <SummaryValue label={t("performance.tokenTotals")} value={`${formatPerformanceInteger(report.metrics.prompt_tokens)} / ${formatPerformanceInteger(report.metrics.completion_tokens)} / ${formatPerformanceInteger(report.metrics.cached_tokens)}`} />
        <SummaryValue label={t("performance.cacheRate")} value={report.metrics.prompt_tokens > 0 ? `${formatMetric(report.metrics.cache_rate_percent)}%` : "—"} />
      </div>
    </div>
    <PerformanceLatencyTable metrics={report.metrics} />
    <PerformanceStreamingTimingTable metrics={report.metrics} />
    {report.time_slices !== undefined ? <PerformanceTimeSliceTable slices={report.time_slices} visibilityID={timeSliceID} /> : null}
    <PerformanceCharts samples={report.samples} percentiles={report.metrics} />
    {includeRequestAnalysis ? (
      <>
        <Separator />
        <QuickPerformanceRequestAnalysis report={report} />
      </>
    ) : null}
  </section>
}

async function fitExportCaseTables(element: HTMLElement) {
  const tables = element.querySelectorAll<HTMLTableElement>("[data-report-export-case-table]")
  if (!tables.length) return

  await document.fonts?.ready
  const initialWidth = element.getBoundingClientRect().width
  let extraWidth = 0
  for (const table of tables) {
    const availableWidth = table.parentElement!.getBoundingClientRect().width
    extraWidth = Math.max(extraWidth, table.getBoundingClientRect().width - availableWidth)
  }
  if (extraWidth > 0) element.style.width = `${Math.ceil(initialWidth + extraWidth)}px`
}

function ReportExportSurface({ ref, document, includeRequestEvidence }: {
  ref: React.Ref<HTMLElement>
  document: ReportExportDocument
  includeRequestEvidence: boolean
}) {
  const { t, i18n } = useTranslation("reports")
  const { report, watermark } = document
  const fingerprint = document.kind === "fingerprint" ? document.inspection : undefined
  const detail = document.kind === "execution" ? document.detail : undefined
  const hasCaseTables = detail?.source === "run" && detail.entries.some(entry => !entry.performance)
  return <div aria-hidden="true" className="pointer-events-none fixed top-0 right-full z-[-1] w-max">
    <article ref={ref} data-report-export-document className={`relative overflow-hidden bg-background text-foreground ${hasCaseTables || fingerprint ? "w-[960px]" : "w-[1200px]"}`}>
      <ReportExportHeader title={t(fingerprint ? "shell:fingerprint.reportTitle" : "detailTitle")}>
        <p className="mt-1 text-[11px] text-muted-foreground [overflow-wrap:anywhere]">{fingerprint ?
          `${report.model_name} · ${report.channel_name}` : t("detailDescription", { name: displayReportVerdict(report, t) })}</p>
        <p className="mt-1 text-[11px] text-muted-foreground">{t("inspector.generated")}: <time className="tabular-nums" dateTime={report.generated_at}>{formatReportTimestamp(report.generated_at, i18n.resolvedLanguage ?? i18n.language)}</time></p>
      </ReportExportHeader>
      {fingerprint ? <div className="@container space-y-4 border-t px-4 py-3">
        <FingerprintReportContent inspection={fingerprint} />
      </div> : null}
      {detail ? <ReportExportMode value={includeRequestEvidence ? "html" : "image"}>
        <div className="border-t">
          {detail.source === "quick_performance" ? <QuickPerformanceBody detail={detail} showExecutionOrigin /> : <RunReportBody detail={detail} summary={report} paginate={false} />}
        </div>
      </ReportExportMode> : null}
      {detail && includeRequestEvidence ? <HTMLRequestEvidence reports={[detail]} /> : null}
      <ReportExportWatermark watermark={watermark} className="z-10" />
    </article>
  </div>
}

function FunctionalReportHeadline({ report }: { report: ReportSummary }) {
  const { t } = useTranslation("reports")
  return <dl aria-label={t("headline.functional")} className="grid min-w-0 grid-cols-4 gap-x-4 gap-y-3 rounded-md bg-surface-subtle px-3 py-3">
    <HeadlineValue label={t("headline.failedCases")} value={formatMetric(report.failed_case_count)} tone={report.failed_case_count > 0 ? "failed" : undefined} />
    <HeadlineValue label={t("headline.indeterminateCases")} value={formatMetric(report.indeterminate_case_count)} tone={report.indeterminate_case_count > 0 ? "review" : undefined} />
    <HeadlineValue label={t("headline.passedCases")} value={formatMetric(report.passed_case_count)} />
    <HeadlineValue label={t("headline.observedCases")} value={formatMetric(report.observed_case_count)} tone={report.observed_case_count > 0 ? "review" : undefined} />
  </dl>
}

function PerformanceReportHeadline({ report }: { report: QuickPerformanceReport }) {
  const { t: tx } = useTranslation()
  const { t } = useTranslation("reports")
  return <section aria-label={t("headline.performance")} className="space-y-2">
    <header className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="text-sm font-semibold">{t("headline.performance")}</h3>
      <div className="flex flex-wrap gap-1.5">
        <PerformanceAssessmentBadge status={report.success ? "passed" : "failed"} label={`${tx("desktop:quick-test_transport_and_protocol")}${report.success ? tx("desktop:quick-test_passed") : tx("desktop:quick-test_failed_301")}`} />
        {report.slo_assessment ? <PerformanceAssessmentBadge status={report.slo_assessment.status} label={performanceSLOStatusLabel(report.slo_assessment.status)} /> : null}
        {report.capacity_result ? <PerformanceAssessmentBadge status={report.capacity_result.status} label={t(`headline.capacityStatus.${report.capacity_result.status}`)} /> : null}
      </div>
    </header>
    <dl className="grid grid-cols-2 gap-x-5 gap-y-3 rounded-md bg-surface-subtle px-3 py-3 sm:grid-cols-4">
      <HeadlineValue label={tx("desktop:quick-test_success_rate")} value={`${formatMetric(report.metrics.success_rate_percent)}%`} />
      <HeadlineValue label={tx("desktop:quick-test_successful_request_throughput")} value={optionalRequestRate(report.metrics.successful_request_qps)} />
      <HeadlineValue label={t("headline.ttftP95")} value={report.metrics.succeeded === 0 || report.metrics.ttft_samples === 0 ? "—" : `${formatPerformanceInteger(report.metrics.ttft_p95_ms)} ms`} />
      <HeadlineValue label="E2E P95" value={report.metrics.succeeded === 0 ? "—" : `${formatPerformanceInteger(report.metrics.e2e_p95_ms)} ms`} />
    </dl>
    <p className="text-[10px] text-muted-foreground">{tx("desktop:reports_primary_metrics_cover_steady_state_only")}</p>
  </section>
}

function HeadlineValue({ label, value, tone }: { label: string; value: string; tone?: "failed" | "review" }) {
  const color = tone === "failed" ? "text-outcome-fail" : tone === "review" ? "text-outcome-review" : "text-foreground"
  return <div className="min-w-0 [overflow-wrap:anywhere]">
    <dt className="text-[11px] text-muted-foreground">{label}</dt>
    <dd className={`mt-1 text-lg font-semibold tabular-nums ${color}`}>{value}</dd>
  </div>
}

function SummaryValue({ label, value }: { label: string; value: string }) {
  return <div className="min-w-0"><div className="text-[10px] text-muted-foreground">{label}</div><div className="mt-0.5 truncate font-medium tabular-nums" title={value}>{value}</div></div>
}

function PerformanceAssessmentBadge({ status, label }: { status: NonNullable<QuickPerformanceReport["slo_assessment"]>["status"]; label: string }) {
  const { t } = useTranslation("reports")
  return <TooltipProvider><Tooltip><TooltipTrigger asChild><Badge
    tabIndex={0}
    aria-label={label}
    variant={status === "failed" ? "destructive" : "outline"}
    className={`outline-none focus-visible:ring-2 focus-visible:ring-ring ${status === "passed" ? "border-success/25 bg-success-soft text-success-strong" : status === "not_evaluated" ? "border-warning/25 bg-warning-soft text-warning" : ""}`}
  >{t(`assessmentStatus.${status}`)}</Badge></TooltipTrigger><TooltipContent>{label}</TooltipContent></Tooltip></TooltipProvider>
}

function ContextValue({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
  return <div className="min-w-0"><dt className="text-[10px] text-muted-foreground">{label}</dt><dd className={`mt-0.5 truncate font-medium ${mono ? "font-mono text-[11px]" : "tabular-nums"}`} title={value}>{value}</dd></div>
}

function FingerprintReportInspector({ report, recycleAction, onOpen }: {
  report: ReportSummary
  recycleAction: ReactNode
  onOpen?: () => void
}) {
  const { t, i18n } = useTranslation("reports")
  return <>
    <InspectorHeader title={t("shell:fingerprint.reportTitle")} subtitle={report.id}
      trailing={<Badge variant="secondary">{t(`status.${report.run_status}`)}</Badge>} />
    <dl className="space-y-1 px-4 py-2">
      <InspectorRow label={t("inspector.modelChannel")} value={`${report.model_name} · ${report.channel_name}`} />
      <InspectorRow label={t("inspector.generated")} value={formatTimestamp(report.generated_at, i18n.resolvedLanguage ?? i18n.language)} />
    </dl>
    {onOpen || recycleAction ? <div className="flex flex-wrap items-center gap-2 px-4 py-2">
      {onOpen ? <Button size="sm" onClick={onOpen}>{t("openReport")}</Button> : null}
      {recycleAction}
    </div> : null}
  </>
}

function ReportInspector({ report, detail, detailError, exporting, exportError, watermark, onWatermarkChange, onExport, onCopyPNG, shortcuts, recycleAction }: {
  report: ReportSummary
  detail: ReportDetail | null
  detailError: string
  exporting: ReportExportFormat | "copy" | ""
  exportError: string
  watermark: string
  onWatermarkChange: (value: string) => void
  onExport: (format: ReportExportFormat) => Promise<void>
  onCopyPNG: () => Promise<void>
  shortcuts?: ReactNode
  recycleAction?: ReactNode
}) {
  const { t: tx } = useTranslation()
  const { t, i18n } = useTranslation("reports")
  const locale = i18n.resolvedLanguage ?? i18n.language
  const metrics = useMemo(() => detail?.source === "run" ? Object.entries(detail.report.metrics).slice(0, 8) : [], [detail])
  const quick = detail?.source === "quick_performance" ? detail.performance : null
  return <>
    <InspectorHeader title={displayReportVerdict(report, t)} subtitle={report.id}
      trailing={<ConclusionBadge passed={report.passed} verdict={report.verdict} status={report.run_status} />} />
    {shortcuts || (recycleAction ? <div className="border-t border-divider px-4 py-3">{recycleAction}</div> : null)}
    <Separator />
    <dl className="space-y-1 px-4 py-2">
      <InspectorRow label={t("inspector.source")} value={t(report.source === "quick_performance" ? "inspector.quickPerformance" : "inspector.planExecution")} />{report.run_id ? <InspectorRow label={t("inspector.run")} value={`${t(`status.${report.run_status}`)} · ${report.run_id}`} /> : null}<InspectorRow label={t("inspector.plan")} value={displayReportPlan(report, t)} /><InspectorRow label={t("inspector.modelChannel")} value={`${report.model_name} · ${report.channel_name}`} /><InspectorRow label={t(report.source === "quick_performance" ? "inspector.requestConclusion" : "inspector.caseConclusion")} value={t("inspector.conclusionValue", { passed: report.passed_case_count, total: report.verified_case_count, failed: report.failed_case_count, observed: report.observed_case_count, indeterminate: report.indeterminate_case_count })} /><InspectorRow label={t("inspector.issues")} value={t("inspector.items", { count: report.issue_count })} /><InspectorRow label={t("inspector.generated")} value={formatTimestamp(report.generated_at, locale)} />
    </dl>
    <Separator />
    <ReportExportControls watermark={watermark} onWatermarkChange={onWatermarkChange} exporting={exporting} error={exportError} onExport={onExport} onCopyPNG={onCopyPNG} />
    {detailError ? <div role="alert" className="px-4 pb-3 text-[11px] text-destructive">{detailError}</div> : null}
    {detail && <><Separator /><div className="min-w-0 px-4 py-3"><ExecutionOriginDetails origin={detail.source === "run" ? detail.report.execution_origin : detail.performance.execution_origin} /></div></>}
    {detail?.source === "run" ? <><Separator /><div className="px-4 py-3"><div className="text-[11px] font-semibold">{tx("desktop:reports_core_metrics")}</div><dl className="mt-2 space-y-1">{metrics.map(([name, value]) => <InspectorRow key={name} label={`${name} · ${value.samples} samples`} value={`${formatMetric(value.value)} ${value.unit}`} />)}</dl><div className="mt-3 text-[10px] text-muted-foreground">{tx("executionOrigin:preparationEnvironment")}: {detail.report.environment.os}/{detail.report.environment.arch} · {detail.report.environment.app_version} · {detail.report.environment.engine_version}</div></div></> : quick ? <><Separator /><dl className="space-y-1 px-4 py-3"><InspectorRow label={tx("desktop:reports_target")} value={quick.model_id} /><InspectorRow label={tx("desktop:quick-test_actual_send_rate")} value={optionalRequestRate(quick.metrics.launched_qps)} /><InspectorRow label={tx("desktop:quick-test_successful_request_throughput")} value={optionalRequestRate(quick.metrics.successful_request_qps)} /><InspectorRow label="TTFT P50 / P95" value={`${formatPerformanceInteger(quick.metrics.ttft_p50_ms)} / ${formatPerformanceInteger(quick.metrics.ttft_p95_ms)} ms`} /><InspectorRow label="TPOT P50 / P95" value={`${formatPerformanceInteger(quick.metrics.tpot_p50_ms)} / ${formatPerformanceInteger(quick.metrics.tpot_p95_ms)} ms/token`} /><InspectorRow label="E2E P50 / P95" value={`${formatPerformanceInteger(quick.metrics.e2e_p50_ms)} / ${formatPerformanceInteger(quick.metrics.e2e_p95_ms)} ms`} /></dl></> : null}
  </>
}

function ConclusionBadge({ passed, status, verdict }: { passed: boolean; status?: ReportSummary["run_status"]; verdict?: string }) {
  const { t } = useTranslation("reports")
  if (verdict === "observed" || verdict === "not_applicable") return <VerificationBadge status="not_applicable" />
  if (verdict === "indeterminate") return <VerificationBadge status="indeterminate" />
  if (status === "cancelled") {
    return <Badge variant="outline" className="border-warning/25 bg-warning-soft text-warning-strong">{t("system.cancelled")}</Badge>
  }
  return <Badge variant="outline" className={passed ? "border-success/25 bg-success-soft text-success-strong" : "border-destructive/25 bg-destructive-soft text-destructive"}>{t(passed ? "conclusion.passed" : "conclusion.failed")}</Badge>
}

function formatMetric(value: number, locale: string = desktopLocale()): string { return new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(value) }
function optionalRequestRate(value?: number): string { return value === undefined ? "—" : `${formatPerformanceInteger(value)} req/s` }
function performanceLoadMode(mode?: "fixed_concurrency" | "open_loop"): string { return mode === "open_loop" ? tx("desktop:quick-test_open_arrival_rps") : mode === "fixed_concurrency" ? tx("desktop:catalog_fixed_concurrency") : tx("desktop:reports_legacy_fixed_concurrency") }
type QuickPerformanceReport = Extract<ReportDetail, { source: "quick_performance" }>["performance"]
function performanceTargetRate(report: QuickPerformanceReport): string {
  const target = report.progress.capacity_target ?? report.profile.rate_per_second
  return report.profile.load_mode === "open_loop" && target !== undefined ? `${formatMetric(target)} req/s` : tx("desktop:quick-test_fixed_concurrency")
}
function performanceArrivalPattern(report: QuickPerformanceReport): string {
  if (report.profile.arrival_pattern === "poisson") return tx("desktop:quick-test_poisson_arrivals")
  return tx("desktop:quick-test_constant_interval")
}

function PerformanceTimeSliceTable({ slices, visibilityID }: { slices: NonNullable<QuickPerformanceReport["time_slices"]>; visibilityID: string }) {
  const { t: tx } = useTranslation()
  const visibility = useContext(ReportSectionVisibility)
  const exporting = useContext(ReportExportMode)
  const open = visibility.expanded.has(visibilityID)
  if (exporting && !open) return null
  return <Collapsible.Root open={open} onOpenChange={value => visibility.setExpanded(visibilityID, value)}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h4 className="text-xs font-semibold">{exporting ? tx("desktop:quick-test_time_slices") : (
        <Collapsible.Trigger asChild>
          <Button variant="ghost" size="sm" className="group -ml-2.5 text-xs font-semibold">
            <ChevronRightIcon aria-hidden="true" className="size-4 group-data-[state=open]:rotate-90" />
            {tx("desktop:quick-test_time_slices")}
          </Button>
        </Collapsible.Trigger>
      )}</h4>
      <span className="text-[10px] text-muted-foreground">{tx("desktop:reports_only_steady_state_windows_recorded_by_the_backend_are_listed")}</span>
    </div>
    <Collapsible.Content className="mt-2 min-w-0"><ScrollArea>
      <Table aria-label={tx("desktop:quick-test_time_slices")} className="min-w-[1040px]">
        <TableHeader><TableRow className="hover:bg-transparent">
          <TableHead className="h-8 pl-3 text-[11px]">{tx("desktop:reports_slices")}</TableHead>
          <TableHead className="h-8 text-[11px]">{tx("desktop:reports_window")}</TableHead>
          <TableHead className="h-8 text-[11px]">{tx("desktop:reports_offered")}</TableHead>
          <TableHead className="h-8 text-[11px]">{tx("desktop:reports_sent")}</TableHead>
          <TableHead className="h-8 text-[11px]">{tx("desktop:quick-test_succeeded")}</TableHead>
          <TableHead className="h-8 text-[11px]">{tx("desktop:quick-test_failed")}</TableHead>
          <TableHead className="h-8 text-[11px]">{tx("desktop:reports_rejected")}</TableHead>
          <TableHead className="h-8 text-[11px]">{tx("desktop:reports_tokens_input_output_cached")}</TableHead>
          <TableHead className="h-8 text-[11px]">TTFT P95</TableHead>
          <TableHead className="h-8 text-[11px]">TPOT P95</TableHead>
          <TableHead className="h-8 pr-3 text-[11px]">E2E P95</TableHead>
        </TableRow></TableHeader>
        <TableBody>{slices.length ? slices.map((slice) => (
          <TableRow key={slice.slice_index} className="h-9">
            <TableCell className="py-1 pl-3 text-xs tabular-nums">#{slice.slice_index}</TableCell>
            <TableCell className="py-1 text-xs tabular-nums">{formatSliceWindow(slice.start_ms, slice.end_ms, slice.partial)}</TableCell>
            <TableCell className="py-1 text-xs tabular-nums">{formatMetric(slice.offered)}</TableCell>
            <TableCell className="py-1 text-xs tabular-nums">{formatMetric(slice.launched)}</TableCell>
            <TableCell className="py-1 text-xs tabular-nums">{formatMetric(slice.succeeded)}</TableCell>
            <TableCell className="py-1 text-xs tabular-nums">{formatMetric(slice.failed)}</TableCell>
            <TableCell className="py-1 text-xs tabular-nums">{formatMetric(slice.rejected)}</TableCell>
            <TableCell className="py-1 text-xs tabular-nums">{formatMetric(slice.prompt_tokens)} / {formatMetric(slice.completion_tokens)} / {formatMetric(slice.cached_tokens)}</TableCell>
            <TableCell className="py-1 text-xs tabular-nums">{formatSliceP95(slice.ttft)}</TableCell>
            <TableCell className="py-1 text-xs tabular-nums">{formatSliceP95(slice.tpot)}</TableCell>
            <TableCell className="py-1 pr-3 text-xs tabular-nums">{formatSliceP95(slice.e2e)}</TableCell>
          </TableRow>
        )) : <TableRow><TableCell colSpan={11} className="h-20 text-center text-xs text-muted-foreground">{tx("desktop:reports_no_valid_time_slices_recorded")}</TableCell></TableRow>}</TableBody>
      </Table>
    </ScrollArea></Collapsible.Content>
  </Collapsible.Root>
}
function performanceWorkloadMode(report: QuickPerformanceReport): string {
  if (report.profile.workload_mode === "normal") return tx("desktop:quick-test_normal_distribution")
  return tx("desktop:quick-test_fixed_tokens")
}
function performanceSeed(report: QuickPerformanceReport): string {
  if (report.profile.random_seed === undefined) return tx("desktop:quick-test_not_used")
  return report.profile.random_seed > 0 ? formatMetric(report.profile.random_seed) : tx("desktop:quick-test_not_used")
}
function performanceSharedPrefix(report: QuickPerformanceReport): string {
  if (report.profile.shared_prefix_tokens === undefined) return "0 Token"
  return `${formatMetric(report.profile.shared_prefix_tokens)} Token`
}
function performanceWarmupConfiguration(report: QuickPerformanceReport): string {
  const requests = report.profile.warmup_requests ?? 0
  return requests > 0 ? tx("desktop:reports_value_requests", { value1: formatMetric(requests) }) : tx("desktop:reports_0_disabled")
}
function performanceRampConfiguration(report: QuickPerformanceReport): string {
  const durationMS = report.profile.ramp_duration_ms ?? 0
  if (durationMS === 0) return tx("desktop:reports_0_disabled")
  if (report.profile.load_mode === "fixed_concurrency") {
    return tx("desktop:reports_value_cap_value", { value1: formatDuration(durationMS), value2: formatMetric(report.profile.ramp_request_cap ?? 0) })
  }
  return tx("desktop:reports_value_10_linear_steps", { value1: formatDuration(durationMS) })
}
function performanceSliceConfiguration(report: QuickPerformanceReport): string {
  const durationMS = report.profile.slice_duration_ms ?? 0
  return durationMS > 0 ? formatDuration(durationMS) : tx("desktop:reports_0_disabled")
}
function formatRequestBudget(report: QuickPerformanceReport): string {
  const budget = report.request_budget
  if (!budget) return "—"
  return tx("desktop:reports_value_value_warmup_value_ramp_value_steady_state_value", { value1: formatMetric(budget.total_cap), value2: formatMetric(budget.limit), value3: formatMetric(budget.warmup_cap), value4: formatMetric(budget.ramp_cap), value5: formatMetric(budget.measured_cap) })
}
function formatTrafficSummary(traffic: NonNullable<QuickPerformanceReport["warmup"]>): string {
  const flags = `${traffic.capped ? tx("desktop:reports_cap_reached") : ""}${traffic.stopped ? tx("desktop:reports_stopped_early") : ""}`
  return tx("desktop:reports_value_value_completed_offered_value_sent_value_succeeded_value_failed", { value1: formatMetric(traffic.completed), value2: formatMetric(traffic.request_cap), value3: formatMetric(traffic.offered), value4: formatMetric(traffic.launched), value5: formatMetric(traffic.succeeded), value6: formatMetric(traffic.failed), value7: formatMetric(traffic.rejected), value8: flags })
}
function formatTrafficTokens(traffic: NonNullable<QuickPerformanceReport["warmup"]>): string {
  return `${formatMetric(traffic.prompt_tokens)} / ${formatMetric(traffic.completion_tokens)} / ${formatMetric(traffic.cached_tokens)}`
}
function formatTrafficDuration(traffic: NonNullable<QuickPerformanceReport["warmup"]>): string {
  return `${formatDuration(traffic.send_duration_ms)} / ${formatDuration(traffic.drain_duration_ms)} / ${formatDuration(traffic.total_duration_ms)}`
}
function formatRampTarget(report: QuickPerformanceReport): string {
  const ramp = report.ramp
  if (!ramp) return "—"
  const target = ramp.target_concurrency !== undefined
    ? tx("desktop:reports_target_concurrency_value", { value1: formatMetric(ramp.target_concurrency) })
    : tx("desktop:reports_target_value_req_s", { value1: formatMetric(ramp.target_rate_per_second ?? 0) })
  return tx("desktop:reports_value_linear_steps_value_value", { value1: formatMetric(ramp.steps), value2: target, value3: ramp.completed_window ? tx("desktop:reports_complete_window") : tx("desktop:reports_incomplete_window") })
}
function formatSliceWindow(startMS: number, endMS: number, partial: boolean): string {
  return `${formatMetric(startMS / 1_000)}–${formatMetric(endMS / 1_000)} s${partial ? tx("desktop:reports_partial") : ""}`
}
function formatSliceP95(latency: NonNullable<QuickPerformanceReport["time_slices"]>[number]["ttft"]): string {
  return latency.count === 0 ? "—" : `${formatPerformanceInteger(latency.p95_ms)} ms`
}
function performanceTargetRanges(report: QuickPerformanceReport): string | undefined {
  const inputTargets = report.samples.flatMap((sample) => sample.target_input_tokens === undefined ? [] : [sample.target_input_tokens])
  const outputTargets = report.samples.flatMap((sample) => sample.target_output_tokens === undefined ? [] : [sample.target_output_tokens])
  if (inputTargets.length === 0 && outputTargets.length === 0) return undefined
  return `${formatIntegerRange(inputTargets)} / ${formatIntegerRange(outputTargets)}`
}
function formatIntegerRange(values: number[]): string {
  if (values.length === 0) return "—"
  const minimum = Math.min(...values)
  const maximum = Math.max(...values)
  return minimum === maximum ? formatMetric(minimum) : `${formatMetric(minimum)}–${formatMetric(maximum)}`
}
function formatDuration(valueMS: number): string { return valueMS >= 1_000 ? `${formatMetric(valueMS / 1_000)} s` : `${formatPerformanceInteger(valueMS)} ms` }
function performanceMode(requestCount: number, durationMS: number): string {
  return requestCount > 0 ? tx("desktop:reports_fixed_count_value_requests", { value1: formatMetric(requestCount) }) : tx("desktop:reports_duration_value", { value1: formatDuration(durationMS) })
}
function formatTimestamp(value: string, locale: string = desktopLocale()): string {
  return new Intl.DateTimeFormat(locale, { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(value)).replaceAll("/", "-")
}

function displayReportVerdict(report: ReportSummary, t: (key: string) => string): string {
  const key = reportVerdictTranslationKey(report)
  return key ? t(key) : report.verdict
}

function displayReportPlan(report: ReportSummary, t: (key: string) => string): string {
  const key = reportPlanTranslationKey(report)
  return key ? t(key) : report.plan_name
}

function ComparisonPlanItems({ reportID, getDetail }: { reportID?: string; getDetail: (id: string) => Promise<ReportDetail> }) {
  const { t } = useTranslation("reports")
  const [expanded, setExpanded] = useState(false)
  const [state, setState] = useState<{ id: string; names: string[]; failed?: boolean }>({ id: "", names: [] })
  useEffect(() => {
    if (!expanded || !reportID || state.id === reportID) return
    let active = true
    void Promise.resolve().then(() => getDetail(reportID)).then(detail => {
      if (active) setState({ id: reportID, names: detail.source === "run" && detail.report.id === reportID ? detail.entries.map(entry => entry.name) : [] })
    }).catch(() => {
      if (active) setState({ id: reportID, names: [], failed: true })
    })
    return () => { active = false }
  }, [expanded, reportID, getDetail, state.id])
  if (!reportID) return <span className="text-muted-foreground">—</span>
  return <details onToggle={event => setExpanded(event.currentTarget.open)}>
    <summary className="cursor-pointer rounded-sm focus-visible:outline-2 focus-visible:outline-ring">{t("comparison.planItems")}</summary>
    {expanded ? state.id !== reportID ? <Spinner className="mt-1 size-3" aria-label={t("detailLoading")} /> :
      state.failed ? <div role="alert" className="text-destructive">{t("detailError")} <Button size="xs" variant="ghost"
        onClick={() => setState({ id: "", names: [] })}>{t("comparison.retry")}</Button></div> :
        <div className="mt-1 space-y-0.5 [overflow-wrap:anywhere]">{state.names.length ? state.names.map((name, index) => <div key={index}>{name}</div>) : "—"}</div> : null}
  </details>
}
