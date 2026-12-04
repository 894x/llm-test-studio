import { Fragment, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react"
import { useTranslation } from "react-i18next"
import ArrowLeftIcon from "lucide-react/dist/esm/icons/arrow-left.mjs"
import Columns3Icon from "lucide-react/dist/esm/icons/columns-3.mjs"
import HistoryIcon from "lucide-react/dist/esm/icons/history.mjs"
import RefreshCwIcon from "lucide-react/dist/esm/icons/refresh-cw.mjs"
import XIcon from "lucide-react/dist/esm/icons/x.mjs"

import { publicDesktopOperationErrorMessage } from "@/app/desktop-client"
import { createLazyResource, useResource, type LazyResource, type ResourceState } from "@/app/lazy-resource"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group"
import { ScrollArea, ScrollAreaRoot, ScrollAreaViewport, ScrollBar } from "@/components/ui/scroll-area"
import { SearchableSelect } from "@/components/ui/searchable-select"
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet"
import { Spinner } from "@/components/ui/spinner"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip"
import { PROTOCOL_LABELS, type ProtocolID } from "@/features/catalog/protocols"
import { InspectorHeader, InspectorRow, PageFrame } from "@/features/shell/page-frame"
import { cn } from "@/lib/utils"
import {
  emptyCaseMatrix, type CaseMatrix, type CaseMatrixRequest, type MatrixCell, type MatrixColumn, type MatrixMode,
  type MatrixRow, type ReadCaseMatrix, type ReadCaseMatrixExport, type SaveCaseMatrixJSON,
} from "./case-matrix-data"
import { CaseMatrixStatusLabel } from "./case-matrix-status-label"
import type { ReportDetail, ReportExportFormat } from "./data"
import { ExecutionDetails } from "./entry-case-table"
import { copyReportPNGToClipboard } from "./report-clipboard"
import { ReportExportPopover } from "./report-export-controls"
import { blobToBase64 } from "./report-export-encoding"
import { formatReportTimestamp } from "./report-timestamp"
import "./case-matrix-workspace.css"

const CASE_COLUMN_WIDTH = 220
const STANDARD_CHANNEL_WIDTH = 108
const VERTICAL_CHANNEL_WIDTH = 56
const TABLE_INSETS = 32
const jsonExportFormat = ["json"] as const
const initialQuery: CaseMatrixRequest = {
  mode: "channels", model_id: "", protocol: "", channel_id: "", suite_id: "", period_days: 30,
  search: "", differences: false, page: 0, run_page: 0, baseline_id: "", case_id: "",
}
const compactInspector = "(max-width: 1179px)"
const getCompactInspector = () => window.matchMedia(compactInspector).matches
const subscribeCompact = (listener: () => void) => {
  const media = window.matchMedia(compactInspector)
  media.addEventListener("change", listener)
  return () => media.removeEventListener("change", listener)
}

type Selection = { row: MatrixRow; cell?: MatrixCell; column: string; channel: string }
type MatrixReadTarget = { request: CaseMatrixRequest; read: ReadCaseMatrix; revision: unknown }
type MatrixExportState =
  | { status: "idle" | "saved" | "copied" }
  | { status: "saving"; operation: ReportExportFormat | "copy" }
  | { status: "error"; message: string }
type ReportReader = (id: string) => Promise<ReportDetail>
type ReportTarget = "executions" | "original"
type ReportResource = { id: string; reader: ReportReader; resource: LazyResource<ReportDetail> }
const noReport = createLazyResource<ReportDetail>(async () => { throw new Error("A report must be selected before reading") })

function useMatrix(read: ReadCaseMatrix, request: CaseMatrixRequest | null, revision: unknown) {
  const target = useMemo(() => request && ({ request, read, revision }), [read, request, revision])
  const [state, setState] = useState<{
    settled: MatrixReadTarget | null
    ready: { data: CaseMatrix; request: CaseMatrixRequest } | null
    error: boolean
  }>({
    settled: null, ready: null, error: false,
  })
  const inFlight = useRef<{ target: MatrixReadTarget; promise: Promise<CaseMatrix> } | null>(null)
  useEffect(() => {
    if (!target) return
    let active = true
    const load = async () => {
      // Wails reads cannot be cancelled from React. Keep one in flight and
      // skip any intermediate filter changes that have already been replaced.
      const pending = inFlight.current
      if (pending && pending.target !== target) await pending.promise.catch(() => undefined)
      if (!active) return
      let job = inFlight.current
      if (!job || job.target !== target) {
        const promise = Promise.resolve().then(() => target.read(target.request))
        job = { target, promise }
        inFlight.current = job
        const clear = () => { if (inFlight.current === job) inFlight.current = null }
        void promise.then(clear, clear)
      }
      try {
        const data = await job.promise
        if (active) setState({ settled: target, ready: { data, request: target.request }, error: false })
      } catch {
        if (active) setState(previous => ({ ...previous, settled: target, error: true }))
      }
    }
    void load()
    return () => { active = false }
  }, [target])
  return {
    data: state.ready?.data ?? emptyCaseMatrix,
    lastRequest: state.ready?.request,
    pending: target !== null && state.settled !== target,
    error: state.settled === target && state.error,
  }
}

export function CaseMatrixWorkspace({
  read, readExport, saveJSON, saveReportExport, copyReportPNG, getDetail, onBack, renderReport, archiveRevision,
}: {
  read: ReadCaseMatrix
  readExport?: ReadCaseMatrixExport
  saveJSON?: SaveCaseMatrixJSON
  saveReportExport?: (filename: string, mediaType: string, data: string, locale: string) => Promise<boolean>
  copyReportPNG?: (dataBase64: string) => Promise<void>
  getDetail: ReportReader
  onBack: () => void
  renderReport: (detail: ReportDetail) => ReactNode
  archiveRevision: unknown
}) {
  const { t, i18n } = useTranslation("reports")
  const locale = i18n.resolvedLanguage ?? i18n.language
  const [query, setQuery] = useState(initialQuery)
  const [search, setSearch] = useState("")
  const [composing, setComposing] = useState(false)
  const [exportState, setExportState] = useState<MatrixExportState>({ status: "idle" })
  const [watermark, setWatermark] = useState("rhzs")
  const [selection, setSelection] = useState<Selection | null>(null)
  const [hoveredColumn, setHoveredColumn] = useState<string>()
  const [historyPage, setHistoryPage] = useState(0)
  const [channelAnchor, setChannelAnchor] = useState("")
  const [reportTarget, setReportTarget] = useState<ReportTarget | null>(null)
  const [verticalHeaderPreference, setVerticalHeaderPreference] = useState<boolean | null>(null)
  const [matrixWidth, setMatrixWidth] = useState(0)
  const [headerMeasurement, setHeaderMeasurement] = useState<{ columns: MatrixColumn[]; widths: number[] } | null>(null)
  const [retry, setRetry] = useState(0)
  const [historyRetry, setHistoryRetry] = useState(0)
  const [reportResource, setReportResource] = useState<ReportResource | null>(null)
  const compact = useSyncExternalStore(subscribeCompact, getCompactInspector)
  const lastTrigger = useRef<HTMLElement>(null)
  const originalTrigger = useRef<HTMLButtonElement>(null)
  const backToMatrix = useRef<HTMLButtonElement>(null)
  const returnReportTarget = useRef<ReportTarget | null>(null)
  const searchInput = useRef<HTMLInputElement>(null)
  const matrixSection = useRef<HTMLElement>(null)
  const tableViewport = useRef<HTMLDivElement>(null)
  const channelHeaderRow = useRef<HTMLTableRowElement>(null)
  const savedScroll = useRef<{ left: number; top: number } | null>(null)
  const formatters = useMemo(() => ({
    date: new Intl.DateTimeFormat(locale, { month: "short", day: "numeric" }),
    run: new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }),
  }), [locale])
  const searchText = search.trim()
  useEffect(() => {
    if (composing || query.search === searchText) return
    const timer = window.setTimeout(() => {
      setQuery(previous => ({ ...previous, search: searchText, page: 0 }))
    }, 160)
    return () => window.clearTimeout(timer)
  }, [composing, query.search, searchText])
  const revision = useMemo(() => ({ retry, archiveRevision }), [retry, archiveRevision])
  const matrix = useMatrix(read, query, revision)
  const { data } = matrix
  const mode = query.mode
  const history = mode === "history"
  const sameScope =
    (!query.model_id || query.model_id === data.model_id) &&
    (!query.protocol || query.protocol === data.protocol)
  const sameAxes = sameScope && matrix.lastRequest?.mode === mode &&
    ((history && !query.channel_id) || query.channel_id === data.channel_id)
  const showTable = sameAxes && data.rows.length > 0
  const staleRows = matrix.lastRequest !== query
  const exportReady = Boolean(data.model_id) && sameAxes && !staleRows &&
    !matrix.pending && !matrix.error && !composing && searchText === query.search
  const exporting = exportState.status === "saving" ? exportState.operation : ""
  const standardWidth = CASE_COLUMN_WIDTH + data.columns.length * STANDARD_CHANNEL_WIDTH
  const availableTableWidth = matrixWidth - TABLE_INSETS
  const verticalHeaders = !history && (verticalHeaderPreference ??
    (data.columns.length > 1 && standardWidth > availableTableWidth))
  const horizontalHeaders = !history && !verticalHeaders
  const channelWidth = verticalHeaders ? VERTICAL_CHANNEL_WIDTH : STANDARD_CHANNEL_WIDTH
  const channelPageSize = Math.max(1, Math.floor((availableTableWidth - CASE_COLUMN_WIDTH) / channelWidth))
  const channelPage = history ? 0 : Math.floor(
    Math.max(0, data.columns.findIndex(column => column.id === channelAnchor)) / channelPageSize,
  )
  const columnStart = channelPage * channelPageSize
  const visibleColumns = useMemo(() => {
    if (history || (columnStart === 0 && channelPageSize >= data.columns.length)) return data.columns
    return data.columns.slice(columnStart, columnStart + channelPageSize)
  }, [history, data.columns, columnStart, channelPageSize])
  const columnEnd = columnStart + visibleColumns.length
  const baseTableWidth = CASE_COLUMN_WIDTH + visibleColumns.length * channelWidth
  const headerWidths = horizontalHeaders && headerMeasurement?.columns === visibleColumns
    ? fitHorizontalHeaderWidths(headerMeasurement.widths, Math.max(0, availableTableWidth - baseTableWidth))
    : undefined
  const tableWidth = headerWidths
    ? CASE_COLUMN_WIDTH + headerWidths.reduce((sum, width) => sum + width, 0)
    : baseTableWidth
  const model = query.model_id || data.model_id
  const protocol = query.protocol || (model === data.model_id ? data.protocol : "")
  const channel = history ? query.channel_id || data.channel_id : query.channel_id
  const modelOptions = [...new Map(data.scopes.map(scope => [scope.model.id, scope.model.name]))]
    .map(([value, label]) => ({ value, label }))
  const protocolOptions = data.scopes.filter(scope => scope.model.id === model)
    .map(scope => ({ value: scope.protocol, label: PROTOCOL_LABELS[scope.protocol] }))
  const channelOptions = useMemo(() => data.channels.map(item => ({ value: item.id, label: item.name })), [data.channels])
  const firstChannel = data.channels[0]?.id ?? ""
  const hasFilters = Boolean(query.search || query.suite_id || query.differences ||
    (!history && query.channel_id) || query.period_days !== initialQuery.period_days)
  const dimensionNames = t("dimensions.names", { returnObjects: true }) as Record<string, string>
  const historyCaseID = selection && !selection.cell ? selection.row.id : ""
  const historyChannelID = selection?.channel ?? ""
  const historyRequest = useMemo(() => historyCaseID && historyChannelID ? {
    ...initialQuery, mode: "history" as const, case_id: historyCaseID, channel_id: historyChannelID,
    model_id: model, protocol, period_days: query.period_days, suite_id: query.suite_id, page: historyPage,
  } : null, [historyCaseID, historyChannelID, model, protocol, query.period_days, query.suite_id, historyPage])
  const historyRevision = useMemo(() => ({ retry: historyRetry, archiveRevision }), [historyRetry, archiveRevision])
  const caseHistory = useMatrix(read, historyRequest, historyRevision)
  const sourceID = selection?.cell?.report_id
  const matchingReport = reportResource && reportResource.id === sourceID && reportResource.reader === getDetail ? reportResource : null
  const source = useResource(matchingReport?.resource ?? noReport)
  const showOriginal = reportTarget === "original" && source.data !== null
  useLayoutEffect(() => {
    if (showOriginal) {
      backToMatrix.current?.focus()
      return
    }
    const section = matrixSection.current
    if (!section) return
    const measure = () => setMatrixWidth(section.clientWidth)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(section)
    return () => observer.disconnect()
  }, [showOriginal])
  useLayoutEffect(() => {
    const header = channelHeaderRow.current
    if (!horizontalHeaders || !header) return
    let active = true
    const measure = () => {
      if (!active) return
      const widths = Array.from(header.cells).slice(1).map(measureHorizontalHeader)
      setHeaderMeasurement(previous => previous?.columns === visibleColumns &&
        widths.every((width, index) => width === previous.widths[index])
        ? previous
        : { columns: visibleColumns, widths })
    }
    measure()
    void document.fonts?.ready.then(measure)
    return () => { active = false }
  }, [horizontalHeaders, visibleColumns, locale, showTable, showOriginal])
  useLayoutEffect(() => {
    if (tableViewport.current) tableViewport.current.scrollTop = 0
  }, [matrix.lastRequest])
  useLayoutEffect(() => {
    const viewport = tableViewport.current
    const position = savedScroll.current
    if (showOriginal || !viewport || !position) return
    viewport.scrollLeft = position.left
    viewport.scrollTop = position.top
    savedScroll.current = null
    originalTrigger.current?.focus()
  }, [showOriginal])

  function filter(patch: Partial<CaseMatrixRequest>) {
    setSelection(null)
    setReportTarget(null)
    setQuery(previous => ({ ...previous, search: composing ? previous.search : searchText, page: 0, ...patch }))
  }

  async function exportMatrix(operation: ReportExportFormat | "copy") {
    if (!saveJSON || !exportReady || exporting) return
    const copying = operation === "copy"
    const request = {
      ...query,
      model_id: data.model_id,
      protocol: data.protocol,
      channel_id: data.channel_id,
      baseline_id: data.baseline_id,
      page: 0,
      run_page: 0,
    }
    setExportState({ status: "saving", operation })
    try {
      let saved: boolean
      if (operation === "json") {
        saved = await saveJSON(request, watermark, locale)
      } else {
        if (!readExport) throw new Error("The Case matrix export snapshot is unavailable")
        const [{ exportCaseMatrixVisual }, report] = await Promise.all([
          import("./case-matrix-visual-export"),
          readExport(request, watermark),
        ])
        const document = await exportCaseMatrixVisual(report, copying ? "png" : operation, t, locale)
        if (copying) {
          if (!copyReportPNG) throw new Error("The report clipboard is unavailable")
          await copyReportPNGToClipboard(document.blob, copyReportPNG)
          setExportState({ status: "copied" })
          return
        }
        if (!saveReportExport) throw new Error("Saving visual reports is unavailable")
        saved = await saveReportExport(document.filename, document.mediaType, await blobToBase64(document.blob), locale)
      }
      setExportState({ status: saved ? "saved" : "idle" })
    } catch (error) {
      setExportState({ status: "error", message: publicDesktopOperationErrorMessage(
        error,
        copying ? t("export.copyOperation", { name: t("matrix.title") }) : t("inspector.exportAria"),
        copying ? t("export.copyError") : t("matrix.export.error"),
      ) })
    }
  }

  function changeScope(patch: Partial<CaseMatrixRequest>) {
    setChannelAnchor("")
    filter({ run_page: 0, baseline_id: "", ...patch })
  }
  function changeChannelPage(page: number) {
    setChannelAnchor(data.columns[page * channelPageSize]?.id ?? "")
    setSelection(null)
    setReportTarget(null)
  }
  function changeMode(mode: MatrixMode, channelID = "") {
    changeScope({ mode, channel_id: channelID, differences: false })
  }
  function clearSearch() {
    setSearch("")
    filter({ search: "" })
    searchInput.current?.focus()
  }
  function clearFilters() {
    setSearch("")
    changeScope({ search: "", channel_id: history ? channel : "", suite_id: "", differences: false, period_days: initialQuery.period_days })
    searchInput.current?.focus()
  }
  function closeInspector() {
    setSelection(null)
    setReportTarget(null)
    if (!compact) requestAnimationFrame(() => lastTrigger.current?.focus())
  }
  const selectRow = useCallback((selection: Selection, trigger: HTMLElement) => {
    lastTrigger.current = trigger
    if (!history && selection.column) setChannelAnchor(selection.column)
    setHistoryPage(0)
    setReportTarget(null)
    setSelection(selection)
  }, [history])
  function readReport(target: ReportTarget) {
    if (!sourceID || source.pending) return
    if (target === "executions" && reportTarget === target && source.data) {
      setReportTarget(null)
      return
    }
    const report = matchingReport ?? { id: sourceID, reader: getDetail, resource: createLazyResource(() => getDetail(sourceID)) }
    setReportResource(report)
    setReportTarget(target)
    if (target === "original" && tableViewport.current) {
      if (reportTarget !== "original") returnReportTarget.current = reportTarget
      savedScroll.current = { left: tableViewport.current.scrollLeft, top: tableViewport.current.scrollTop }
    }
    void report.resource.load().catch(() => undefined)
  }
  const detail = selection && <MatrixInspector
    key={selection.row.id + selection.column}
    selection={selection} locale={locale} runFormatter={formatters.run} source={source} reportTarget={reportTarget}
    channelName={data.channels.find(item => item.id === selection.channel)?.name ?? ""}
    channelOptions={channelOptions}
    history={caseHistory} historyPage={historyPage} onHistoryPage={setHistoryPage}
    onHistory={() => { setReportTarget(null); setHistoryPage(0); setSelection({ ...selection, cell: undefined, column: "" }) }}
    onHistoryChannel={channel => { setHistoryPage(0); setSelection({ ...selection, channel }) }}
    onSelectHistory={cell => { setReportTarget(null); setSelection({ ...selection, cell, column: cell.run_id ?? "" }) }}
    onReadReport={readReport} onHistoryRetry={() => setHistoryRetry(value => value + 1)}
    originalTrigger={originalTrigger}
    onClose={compact ? undefined : closeInspector}
  />
  if (showOriginal && source.data) {
    return <PageFrame title={t("matrix.originalTitle")} description={selection?.row.name ?? ""}
      actions={<Button ref={backToMatrix} size="sm" variant="ghost" onClick={() => setReportTarget(returnReportTarget.current)}><ArrowLeftIcon />{t("matrix.title")}</Button>}>
      {renderReport(source.data)}
    </PageFrame>
  }

  return <main className="flex min-h-0 min-w-0 flex-1" aria-labelledby="case-matrix-title">
    <section ref={matrixSection} className="@container flex min-w-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center justify-between gap-2 px-4 py-3">
        <h1 id="case-matrix-title" className="text-lg font-semibold tracking-tight">{t("matrix.title")}</h1>
        <div className="flex items-center gap-1">
          <span className="inline-flex min-w-20 items-center justify-end gap-1 whitespace-nowrap text-[11px] tabular-nums text-muted-foreground" role="status">
            {matrix.pending && showTable ? <><Spinner aria-hidden="true" className="size-3" />{t("matrix.updating")}</> :
              sameAxes && !matrix.error ? t("matrix.count", { count: data.total_rows }) : null}
          </span>
          {!history ? <Button size="sm" variant={verticalHeaders ? "secondary" : "ghost"} aria-pressed={verticalHeaders}
            disabled={!data.columns.length} onClick={() => setVerticalHeaderPreference(!verticalHeaders)}>
            <Columns3Icon aria-hidden="true" />{t("matrix.verticalHeaders")}
          </Button> : null}
          <Button size="icon-sm" variant="ghost" aria-label={t("matrix.refresh")} title={t("matrix.refresh")} disabled={matrix.pending}
            onClick={() => setRetry(value => value + 1)}><RefreshCwIcon /></Button>
          {saveJSON ? <ReportExportPopover watermark={watermark} onWatermarkChange={setWatermark} exporting={exporting}
            error={exportState.status === "error" ? exportState.message : ""} disabled={!exportReady}
            formats={readExport && saveReportExport ? undefined : jsonExportFormat} onExport={exportMatrix}
            onCopyPNG={readExport && copyReportPNG ? () => exportMatrix("copy") : undefined} /> : null}
          <Button size="sm" variant="ghost" onClick={onBack}><ArrowLeftIcon />{t("title")}</Button>
        </div>
      </div>
      <span className="sr-only" role="status">
        {exporting && t(exporting === "copy" ? "inspector.copying" : "matrix.export.saving")}
        {exportState.status === "saved" && t("matrix.export.saved")}
        {exportState.status === "copied" && t("matrix.export.copied")}
      </span>
      <div className="flex shrink-0 flex-wrap items-center gap-2 px-4 pb-2 @min-[900px]:flex-nowrap" aria-label={t("matrix.filters")} role="group">
        <div className="flex shrink-0 rounded-md bg-surface-control p-0.5" role="group" aria-label={t("matrix.mode")}>
          {(["channels", "history"] as const).map(option => <Button key={option} size="sm"
            variant={mode === option ? "secondary" : "ghost"} aria-pressed={mode === option}
            onClick={() => { if (mode !== option) changeMode(option, mode === "channels" ? channel : "") }}>
            {t(`matrix.${option}`)}
          </Button>)}
        </div>
        <SearchableSelect className="w-auto flex-[1.25_1_122px]" showSelectedTitle aria-label={t("filters.model")} value={model} options={modelOptions}
          disabled={modelOptions.length === 0}
          onValueChange={model_id => changeScope({ model_id, protocol: "", channel_id: "", suite_id: "", differences: false })} />
        <SearchableSelect className="w-auto flex-[1_1_118px]" showSelectedTitle aria-label={t("matrix.protocol")} value={protocol} options={protocolOptions}
          disabled={protocolOptions.length === 0}
          onValueChange={value => changeScope({ model_id: model, protocol: value as ProtocolID, channel_id: "", suite_id: "", differences: false })} />
        <SearchableSelect className="w-auto flex-[0.75_1_92px]" aria-label={t("matrix.period")} value={String(query.period_days)}
          options={[7, 30, 90, 0].map(value => ({ value: String(value), label: value ? t("matrix.days", { count: value }) : t("matrix.allTime") }))}
          onValueChange={value => changeScope({ period_days: Number(value) })} />
        <SearchableSelect className="w-auto flex-[1_1_104px]" showSelectedTitle aria-label={t("filters.channel")} value={channel || "all"}
          options={[...(history ? [] : [{ value: "all", label: t("filters.all.channel") }]), ...channelOptions]}
          disabled={!sameScope || !data.channels.length} onValueChange={value => changeScope({
            channel_id: value === "all" ? "" : value, differences: history && query.differences,
          })} />
        <InputGroup className="flex-[1.5_1_152px]">
          <InputGroupInput ref={searchInput} role="searchbox" type="text" maxLength={100} className="text-xs md:text-xs"
            value={search} onChange={event => { setSearch(event.target.value); setSelection(null); setReportTarget(null) }}
            aria-label={t("matrix.search")} placeholder={t("matrix.search")}
            onCompositionStart={() => setComposing(true)} onCompositionEnd={() => setComposing(false)}
            onKeyDown={event => {
              if (event.nativeEvent.isComposing || composing) return
              if (event.key === "Escape" && search) { event.preventDefault(); event.stopPropagation(); clearSearch() }
              if (event.key === "Enter" && query.search !== searchText) { event.preventDefault(); filter({ search: searchText }) }
            }} />
          <InputGroupAddon>
            <Button type="button" variant="ghost" size="icon-xs" aria-label={t("catalog:search.clear")} title={t("catalog:search.clear")}
              disabled={!search} onClick={clearSearch}><XIcon aria-hidden="true" /></Button>
          </InputGroupAddon>
        </InputGroup>
        <SearchableSelect className="w-auto flex-[1_1_100px]" showSelectedTitle aria-label={t("matrix.suite")} value={query.suite_id || "all"}
          disabled={!sameScope}
          options={[{ value: "all", label: t("matrix.allSuites") }, ...data.suites.map(item => ({ value: item.id, label: item.name }))]}
          onValueChange={value => changeScope({ suite_id: value === "all" ? "" : value })} />
        <label className="flex h-8 shrink-0 items-center gap-2 whitespace-nowrap px-1 text-xs">
          <Checkbox checked={query.differences} disabled={!query.differences && (!sameAxes || data.columns.length < 2)}
            onCheckedChange={value => filter({ differences: value === true })} />
          {t(history ? "matrix.changesOnly" : "compare.onlyDifferences")}
        </label>
      </div>
      {showTable && matrix.error ? (
        <div role="alert" className="flex shrink-0 items-center gap-2 px-4 pb-2 text-xs text-destructive">
          {t("matrix.error")}<Button size="xs" variant="ghost" onClick={() => setRetry(value => value + 1)}>{t("comparison.retry")}</Button>
        </div>
      ) : null}
      {!showTable ? (
        <div className="flex min-h-0 flex-1 items-center justify-center gap-2 px-4 text-sm text-muted-foreground" role={matrix.error ? "alert" : "status"}>
          {matrix.pending ? <><Spinner />{t("matrix.loading")}</> : matrix.error ? <>
            {t("matrix.error")}<Button size="sm" variant="secondary" onClick={() => setRetry(value => value + 1)}>{t("comparison.retry")}</Button>
          </> : <>
            {t(data.scopes.length ? "matrix.noMatches" : "matrix.empty")}
            {hasFilters && data.scopes.length ? <Button size="sm" variant="ghost" onClick={clearFilters}>{t("filters.clear")}</Button> : null}
          </>}
        </div>
      ) : (
        <ScrollAreaRoot className="flex-1 px-4">
          <ScrollAreaViewport ref={tableViewport} contentWidth="viewport">
          <TooltipProvider>
            <Table aria-label={t(history ? "matrix.history" : "matrix.channels")} aria-busy={matrix.pending} className="case-matrix-table table-fixed text-xs"
              onPointerOver={event => {
                if (event.pointerType === "touch" || !(event.target instanceof Element)) return
                const column = event.target.closest<HTMLTableCellElement>("td[data-matrix-column]")?.dataset.matrixColumn
                if (column !== hoveredColumn) setHoveredColumn(column)
              }}
              onPointerLeave={() => setHoveredColumn(undefined)}
              style={history ? { minWidth: tableWidth } : { width: tableWidth }}>
              <colgroup>
                <col style={{ width: CASE_COLUMN_WIDTH }} />
                {visibleColumns.map((column, index) => <col key={column.id} style={{ width: headerWidths?.[index] }}
                  className={column.id === hoveredColumn ? "bg-surface-hover" : undefined} />)}
              </colgroup>
              <TableHeader><TableRow ref={channelHeaderRow}>
                <TableHead scope="col" className="sticky left-0 z-10">{t("matrix.case")}</TableHead>
                {visibleColumns.map(column => <TableHead scope="col" key={column.id}
                  data-column-hovered={column.id === hoveredColumn || undefined} className={cn(
                    "py-1 text-center", verticalHeaders && "px-0.5 align-top", column.id === data.baseline_id && "bg-surface-active!",
                  )}>
                  {history ? <>
                    <Button size="xs" variant="ghost" className="h-auto min-h-6 w-full whitespace-normal" aria-pressed={column.id === data.baseline_id}
                      disabled={staleRows} onClick={() => { if (column.id !== data.baseline_id) filter({ baseline_id: column.id }) }}>
                      {column.at && formatters.run.format(new Date(column.at))}
                    </Button>
                    <div className="text-[11px] text-muted-foreground">{column.name}{column.id === data.baseline_id ? ` · ${t("compare.baseline")}` : ""}</div>
                  </> : <MatrixChannelHeader column={column} vertical={verticalHeaders}
                    disabled={staleRows} onOpenHistory={() => changeMode("history", column.channel_id)} />}
                </TableHead>)}
              </TableRow></TableHeader>
              <TableBody>
                {data.rows.map((row, index) => <Fragment key={row.id}>
                  {row.dimension && row.dimension !== data.rows[index - 1]?.dimension ? <TableRow>
                    <th scope="rowgroup" className="sticky left-0 bg-background px-2 pt-2 pb-1 text-left text-[11px] font-medium text-muted-foreground">
                      {Object.hasOwn(dimensionNames, row.dimension) ? dimensionNames[row.dimension] : row.dimension}
                    </th>
                    <td colSpan={visibleColumns.length} />
                  </TableRow> : null}
                  <MatrixDataRow row={row} columns={data.columns} columnStart={columnStart} columnEnd={columnEnd}
                    history={history} dateFormatter={formatters.date}
                    selectedColumn={selection?.row.id === row.id ? selection.column : undefined}
                    channel={channel} firstChannel={firstChannel} disabled={staleRows} onSelect={selectRow} />
                </Fragment>)}
              </TableBody>
            </Table>
          </TooltipProvider>
          </ScrollAreaViewport>
          <ScrollBar />
          <ScrollBar orientation="horizontal" />
        </ScrollAreaRoot>
      )}
      <div className="flex min-h-9 shrink-0 flex-wrap items-center justify-between gap-2 px-4 py-1 text-xs text-muted-foreground">
        <div className="flex flex-wrap items-center gap-2">
          <span>{t(history ? "matrix.historyHint" : "matrix.latestHint")}</span>
          {history ? <Pager value={query.run_page} more={data.more_runs} pending={matrix.pending}
            onChange={run_page => changeScope({ run_page })} previous={t("matrix.newer")} next={t("matrix.older")} />
            : showTable && visibleColumns.length > 0 ? <>
              <span className="tabular-nums">{t("matrix.channelRange", { first: columnStart + 1, last: columnEnd, total: data.columns.length })}</span>
              <Pager value={channelPage} more={columnEnd < data.columns.length} pending={matrix.pending}
                onChange={changeChannelPage} previous={t("matrix.previousChannels")} next={t("matrix.nextChannels")} />
            </> : null}
        </div>
        <Pager value={query.page} more={data.more_rows} pending={matrix.pending}
          onChange={page => filter({ page })}
          previous={t("matrix.previous")} next={t("matrix.next")} />
      </div>
    </section>
    {compact ? <Sheet open={selection !== null} onOpenChange={open => { if (!open) closeInspector() }}>
      <SheetContent className="data-[side=right]:w-[340px] max-w-full gap-0 p-0 pt-8" aria-describedby={undefined}
        onCloseAutoFocus={event => { event.preventDefault(); lastTrigger.current?.focus() }}>
        <SheetTitle className="sr-only">{t("matrix.details")}</SheetTitle>
        <ScrollArea contentWidth="viewport" className="flex-1">{detail}</ScrollArea>
      </SheetContent>
    </Sheet> : detail ? <aside aria-label={t("matrix.details")} className="flex w-[320px] shrink-0 flex-col border-l border-divider">
      <ScrollArea contentWidth="viewport" className="flex-1">
        {detail}
      </ScrollArea>
    </aside> : null}
  </main>
}

const MatrixDataRow = memo(function MatrixDataRow({
  row, columns, columnStart, columnEnd, history, dateFormatter, selectedColumn, channel, firstChannel, disabled, onSelect,
}: {
  row: MatrixRow
  columns: MatrixColumn[]
  columnStart: number
  columnEnd: number
  history: boolean
  dateFormatter: Intl.DateTimeFormat
  selectedColumn?: string
  channel: string
  firstChannel: string
  disabled: boolean
  onSelect: (selection: Selection, trigger: HTMLElement) => void
}) {
  const { t } = useTranslation("reports")
  return <TableRow>
    <th scope="row" className="table-sticky-cell sticky left-0 z-10 bg-background px-2 py-1 text-left align-middle font-normal">
      <Tooltip>
        <TooltipTrigger asChild>
          <button type="button" className="block w-full rounded-md text-left focus-visible:outline-2 focus-visible:outline-ring"
            disabled={disabled} aria-label={t("matrix.viewCaseHistory", { name: row.name })}
            onClick={event => {
              const recorded = columns.find((_, index) => row.cells[index].report_id)
              onSelect({ row, column: "", channel: channel || recorded?.channel_id || firstChannel }, event.currentTarget)
            }}>
            <span className="block truncate font-medium">{row.name}</span>
            <span className="block truncate font-mono text-[11px] text-muted-foreground">{row.key}</span>
          </button>
        </TooltipTrigger>
        <TooltipContent side="right" align="start" sideOffset={6} className="flex-col items-start gap-0.5 whitespace-normal [overflow-wrap:anywhere]">
          <span>{row.name}</span>
          <span className="font-mono">{row.key}</span>
        </TooltipContent>
      </Tooltip>
    </th>
    {row.cells.slice(columnStart, columnEnd).map((cell, position) => {
      const column = columns[columnStart + position]
      const selected = selectedColumn === column.id
      const status = t(`matrix.status.${cell.status}`)
      const meaning = t(`matrix.full.${cell.status}`)
      const accessibleStatus = status === meaning ? status : `${status} · ${meaning}`
      const button = <button className={cn("flex min-h-10 w-full flex-col items-center justify-center gap-0.5 rounded-md py-0.5 focus-visible:outline-2 focus-visible:outline-ring", selected && "bg-surface-active ring-1 ring-inset ring-ring")}
        disabled={disabled} aria-label={`${row.name} · ${column.name} · ${accessibleStatus}`} aria-pressed={selected}
        onClick={event => onSelect({ row, cell, column: column.id, channel: column.channel_id }, event.currentTarget)}>
        <CaseMatrixStatusLabel status={cell.status} label={status} />
        {history && cell.change ? <span className="text-[11px] text-muted-foreground">{t(`matrix.change.${cell.change}`)}</span> :
          !history && cell.at ? <span className="text-[11px] tabular-nums text-muted-foreground">{dateFormatter.format(new Date(cell.at))}</span> : null}
      </button>
      return <TableCell key={column.id} data-matrix-column={column.id} className="p-0.5 text-center">
        {status === meaning ? button : <Tooltip><TooltipTrigger asChild>{button}</TooltipTrigger><TooltipContent>{meaning}</TooltipContent></Tooltip>}
      </TableCell>
    })}
  </TableRow>
})

function measureHorizontalHeader(cell: HTMLTableCellElement) {
  const name = cell.querySelector<HTMLElement>("[data-matrix-channel-name]")
  const coverage = cell.querySelector<HTMLElement>("[data-matrix-channel-coverage]")
  const button = name?.closest("button")
  const content = coverage?.parentElement
  if (!name || !button || !coverage || !content) return STANDARD_CHANNEL_WIDTH

  const nameAndButtonWidth = button.offsetWidth - name.offsetWidth + name.scrollWidth
  const cellInsets = cell.offsetWidth - content.offsetWidth
  return Math.max(STANDARD_CHANNEL_WIDTH, cellInsets + Math.max(nameAndButtonWidth, coverage.scrollWidth) + 1)
}

function fitHorizontalHeaderWidths(widths: number[], spareWidth: number) {
  const extraWidth = widths.reduce((sum, width) => sum + width - STANDARD_CHANNEL_WIDTH, 0)
  if (extraWidth <= spareWidth) return widths
  return widths.map(width =>
    STANDARD_CHANNEL_WIDTH + Math.floor((width - STANDARD_CHANNEL_WIDTH) * spareWidth / extraWidth),
  )
}

function MatrixChannelHeader({ column, vertical, disabled, onOpenHistory }: {
  column: MatrixColumn; vertical: boolean; disabled: boolean; onOpenHistory: () => void
}) {
  const { t } = useTranslation("reports")
  return <div className={vertical ? undefined : "flex min-w-0 flex-col items-center"}>
    <Tooltip>
      <TooltipTrigger asChild>
        <Button type="button" size="xs" variant="ghost"
          className={vertical ? "relative h-28 w-full px-0" : "h-6 max-w-full"}
          disabled={disabled} aria-label={`${column.name} · ${t("matrix.viewChannelHistory")}`}
          onClick={onOpenHistory}>
          {vertical ? <span className="case-matrix-vertical-label">{column.name}</span> :
            <><span data-matrix-channel-name className="min-w-0 truncate">{column.name}</span><HistoryIcon aria-hidden="true" /></>}
        </Button>
      </TooltipTrigger>
      <TooltipContent className="max-w-72 flex-col items-start whitespace-normal [overflow-wrap:anywhere]">
        <span>{column.name} · {t("matrix.viewChannelHistory")}</span>
        {!vertical ? <span>{t("matrix.coverage", column)}</span> : null}
      </TooltipContent>
    </Tooltip>
    <div data-matrix-channel-coverage={vertical ? undefined : ""} className={cn(
      "text-[11px] tabular-nums text-muted-foreground", !vertical && "max-w-full truncate",
    )}>
      {vertical ? <>
        <span className="block">{t("matrix.coverageTested", column)}</span>
        <span className="block">{t("matrix.coverageTotal", column)}</span>
      </> : t("matrix.coverage", column)}
    </div>
  </div>
}

function Pager({ value, more, pending, onChange, previous, next }: {
  value: number; more: boolean; pending: boolean; onChange: (value: number) => void; previous: string; next: string
}) {
  if (!value && !more) return null
  return <div className="flex items-center gap-1">
    <Button size="xs" variant="ghost" disabled={pending || !value} onClick={() => onChange(value - 1)}>{previous}</Button>
    <Button size="xs" variant="ghost" disabled={pending || !more} onClick={() => onChange(value + 1)}>{next}</Button>
  </div>
}

function MatrixInspector({
  selection, locale, runFormatter, source, reportTarget, channelName, channelOptions, history, historyPage, onHistoryPage,
  onHistory, onHistoryChannel, onSelectHistory, onReadReport, onHistoryRetry, originalTrigger, onClose,
}: {
  selection: Selection; locale: string; channelName: string
  runFormatter: Intl.DateTimeFormat
  source: ResourceState<ReportDetail>
  reportTarget: ReportTarget | null
  channelOptions: { value: string; label: string }[]
  history: ReturnType<typeof useMatrix>; historyPage: number
  onHistoryPage: (page: number) => void; onHistory: () => void
  onHistoryChannel: (channel: string) => void
  onSelectHistory: (cell: MatrixCell) => void
  onReadReport: (target: ReportTarget) => void
  onHistoryRetry: () => void
  originalTrigger: React.RefObject<HTMLButtonElement | null>; onClose?: () => void
}) {
  const { t } = useTranslation("reports")
  const cell = selection.cell
  const fullStatus = cell ? t(`matrix.full.${cell.status}`) : ""
  const label = cell ? t(`matrix.status.${cell.status}`) : ""
  const entry = reportTarget === "executions" && source.data?.source === "run" ?
    source.data.entries.find(entry => entry.entry_id === cell?.entry_id) : undefined
  const results = entry?.cases.find(item => item.case_id === selection.row.id)?.request_results ?? []
  return <>
    <InspectorHeader title={selection.row.name} subtitle={selection.row.key} trailing={onClose &&
      <Button variant="ghost" size="icon-sm" aria-label={t("common:actions.close")} onClick={onClose}><XIcon /></Button>} />
    <div className="px-4 pb-4 text-xs">
      {cell ? <>
        <div className="flex flex-wrap items-center gap-2">
          <CaseMatrixStatusLabel status={cell.status} label={label} />{fullStatus !== label ? fullStatus : null}
        </div>
        <dl className="mt-2">
          <InspectorRow label={t("filters.channel")} value={channelName} />
          {cell.at ? <InspectorRow label={t("matrix.time")} value={formatReportTimestamp(cell.at, locale)} /> : null}
          {cell.entry_name ? <InspectorRow label={t("matrix.source")} value={cell.entry_name} /> : null}
          {cell.upstream_model ? <InspectorRow label={t("matrix.upstreamModel")} value={cell.upstream_model} /> : null}
          {cell.revision ? <InspectorRow label={t("matrix.revision")} value={String(cell.revision)} /> : null}
          {cell.run_id ? <InspectorRow label="Run ID" value={cell.run_id} /> : null}
          {cell.change ? <InspectorRow label={t("matrix.changeTitle")} value={t(`matrix.change.${cell.change}`)} /> : null}
        </dl>
        <div className="mt-2 flex flex-wrap gap-2">
          {cell.report_id ? <Button ref={originalTrigger} size="sm" variant="secondary"
            disabled={source.pending} onClick={() => onReadReport("original")}>{t("matrix.original")}</Button> : null}
          {cell.report_id ? <Button size="sm" variant="ghost" aria-expanded={reportTarget === "executions"}
            aria-busy={reportTarget === "executions" && source.pending} aria-disabled={source.pending}
            onClick={() => onReadReport("executions")}>{t("matrix.executions")}</Button> : null}
          {selection.channel ? <Button size="sm" variant="ghost" onClick={onHistory}>{t("matrix.caseHistory")}</Button> : null}
        </div>
        {reportTarget ? <div className="mt-3">
          {source.pending ? <span role="status" className="flex items-center gap-1"><Spinner />{t("detailLoading")}</span> :
            source.error ? <div role="alert" className="text-destructive">{t("detailError")} <Button size="xs" variant="ghost"
              onClick={() => onReadReport(reportTarget)}>{t("comparison.retry")}</Button></div> :
              reportTarget === "executions" && source.data ? <ExecutionDetails results={results} summaryOnly /> : null}
        </div> : null}
      </> : <>
        <h2 className="mb-2 font-medium">{t("matrix.caseHistory")}</h2>
        <SearchableSelect className="mb-2" aria-label={t("filters.channel")} value={selection.channel}
          options={channelOptions} onValueChange={onHistoryChannel} />
        {history.pending ? <span role="status" className="flex items-center gap-1"><Spinner />{t("matrix.loading")}</span> :
          history.error ? <div role="alert">{t("matrix.error")} <Button size="xs" variant="ghost" onClick={onHistoryRetry}>{t("comparison.retry")}</Button></div> :
          history.data.history.length ? <ul className="space-y-1">
            {history.data.history.map(item => <li key={item.run_id}>
              <button className="flex w-full items-center justify-between gap-2 rounded-md px-1 py-1.5 text-left hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-ring"
                onClick={() => onSelectHistory(item)}>
                <span>{item.at && runFormatter.format(new Date(item.at))}<span className="block text-muted-foreground">{item.entry_name}</span></span>
                <CaseMatrixStatusLabel status={item.status} label={t(`matrix.status.${item.status}`)} />
              </button>
            </li>)}
          </ul> : <p className="text-muted-foreground">{t("matrix.noMatches")}</p>}
        <Pager value={historyPage} more={history.data.more_rows} pending={history.pending} onChange={onHistoryPage}
          previous={t("matrix.newer")} next={t("matrix.older")} />
      </>}
    </div>
  </>
}
