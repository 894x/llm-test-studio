import { renderToStaticMarkup } from "react-dom/server"
import type { TFunction } from "i18next"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { PROTOCOL_LABELS } from "@/features/catalog/protocols"
import type { CaseMatrixExportSnapshot } from "./case-matrix-data"
import { CaseMatrixStatusLabel } from "./case-matrix-status-label"
import { ReportExportHeader, ReportExportWatermark } from "./report-export-decoration"
import { reportCanvasesToPNG } from "./report-png-stack"
import { formatReportTimestamp } from "./report-timestamp"
import { captureReportCanvas, reportCanvasesToPDF, standaloneReportHTML, type VisualReportExport } from "./visual-report-export"
import "./case-matrix-visual-export.css"

const rowsPerPage = 16
const columnsPerPage = 6

type PageRange = { start: number; end: number }
type Page = { rows: PageRange; columns: PageRange }
type NumberedPage = Page & { index: number; total: number }
const caseColumnWidth = 228

export function caseMatrixExportPages(rowCount: number, columnCount: number): Page[] {
  const columns = pageRanges(columnCount, columnsPerPage)
  return pageRanges(rowCount, rowsPerPage).flatMap(rows => columns.map(range => ({ rows, columns: range })))
}

function pageRanges(count: number, size: number): PageRange[] {
  return Array.from({ length: Math.max(1, Math.ceil(count / size)) }, (_, index) => ({
    start: index * size, end: Math.min(count, (index + 1) * size),
  }))
}

export async function exportCaseMatrixVisual(
  report: CaseMatrixExportSnapshot,
  format: "html" | "png" | "pdf",
  t: TFunction<"reports">,
  locale: string,
): Promise<VisualReportExport> {
  const time = report.exported_at.slice(0, 19).replaceAll("-", "").replaceAll(":", "")
  const reportID = `case-matrix-${report.filters.mode}-${time}Z`
  const filename = `llm-test-studio-${reportID}.${format}`
  if (format === "html") {
    const mediaType = "text/html; charset=utf-8"
    const element = document.createElement("template")
    element.innerHTML = renderToStaticMarkup(matrixPageMarkup({ report, t, locale }))
    const html = standaloneReportHTML(element.content.firstElementChild as HTMLElement, reportID, t("matrix.export.title"))
    return { filename, mediaType, blob: new Blob([html], { type: mediaType }) }
  }
  const pages = renderPages(report, t, locale)
  const blob = format === "pdf" ? await reportCanvasesToPDF(pages) : await reportCanvasesToPNG(pages)
  return { filename, mediaType: blob.type, blob }
}

async function* renderPages(report: CaseMatrixExportSnapshot, t: TFunction<"reports">, locale: string) {
  const pages = caseMatrixExportPages(report.rows.length, report.columns.length)
  const { getFontEmbedCSS } = await import("html-to-image")
  let fontEmbedCSS: string | undefined
  const host = document.createElement("div")
  host.className = "case-matrix-export-host"
  host.setAttribute("aria-hidden", "true")
  document.body.append(host)
  try {
    for (const [index, page] of pages.entries()) {
      host.innerHTML = renderToStaticMarkup(matrixPageMarkup({ report, page: { ...page, index: index + 1, total: pages.length }, t, locale }))
      const element = host.firstElementChild as HTMLElement
      fontEmbedCSS ??= await getFontEmbedCSS(element)
      const width = element.scrollWidth * 2
      const height = element.scrollHeight * 2
      const canvas = await captureReportCanvas(element, { fontEmbedCSS, skipAutoScale: true })
      if (canvas.width !== width || canvas.height !== height) {
        throw new Error("The webview could not render a complete Case matrix page")
      }
      try {
        yield canvas
      } finally {
        canvas.width = 0
        canvas.height = 0
      }
    }
  } finally {
    host.remove()
  }
}

function matrixPageMarkup({ report, page, t, locale }: {
  report: CaseMatrixExportSnapshot
  page?: NumberedPage
  t: TFunction<"reports">
  locale: string
}) {
  const { filters, exported_at, watermark } = report
  const columns = page ? report.columns.slice(page.columns.start, page.columns.end) : report.columns
  const rows = page ? report.rows.slice(page.rows.start, page.rows.end) : report.rows
  const baseline = report.columns.find(column => column.id === filters.baseline_id)
  const resultDate = new Intl.DateTimeFormat(locale, { year: "numeric", month: "short", day: "numeric" })
  const period = filters.period_days ? t("matrix.days", { count: filters.period_days }) : t("matrix.allTime")
  const metadata = [
    filters.model && { label: t("filters.model"), value: filters.model.name },
    filters.protocol && { label: t("matrix.protocol"), value: PROTOCOL_LABELS[filters.protocol] },
    filters.channel && { label: t("filters.channel"), value: filters.channel.name },
    filters.suite && { label: t("matrix.suite"), value: filters.suite.name },
    { label: t("matrix.period"), value: period },
    filters.search && { label: t("matrix.export.search"), value: filters.search },
    baseline && {
      label: t("compare.baseline"),
      value: baseline.at ? `${baseline.name} · ${formatReportTimestamp(baseline.at, locale)}` : baseline.name,
    },
    filters.differences && {
      label: t(filters.mode === "history" ? "matrix.changesOnly" : "compare.onlyDifferences"), value: "✓",
    },
  ]
  const dimensions = t("dimensions.names", { returnObjects: true }) as Record<string, string>
  const tableWidth = caseColumnWidth + columns.length * 108
  return <article data-report-export-document data-case-matrix-export
    className={`relative overflow-hidden bg-background text-foreground ${page ? "case-matrix-export-page" : ""}`}>
    <ReportExportHeader title={t("matrix.export.title")}>
      <p className="mt-1 text-[11px] text-muted-foreground">
        {t(`matrix.${filters.mode}`)} · {t("matrix.count", { count: report.rows.length })} · {formatReportTimestamp(exported_at, locale)}
      </p>
    </ReportExportHeader>
    <div className="border-t px-4 py-3">
      <dl className="mb-3 flex flex-wrap gap-x-6 gap-y-2 text-xs [overflow-wrap:anywhere]">
        {metadata.map(item => item ? <div key={item.label} className="min-w-0 max-w-full">
          <dt className="text-[11px] text-muted-foreground">{item.label}</dt>
          <dd>{item.value}</dd>
        </div> : null)}
      </dl>
      {page ? <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
        <span>{t("matrix.export.page", { index: page.index, total: page.total })}</span>
        {rows.length ? <span>{t("matrix.export.caseRange", { first: page.rows.start + 1, last: page.rows.end, total: report.rows.length })}</span> : null}
        {columns.length ? <span>{t(filters.mode === "history" ? "matrix.export.runRange" : "matrix.channelRange", {
          first: page.columns.start + 1, last: page.columns.end, total: report.columns.length,
        })}</span> : null}
      </div> : null}
      {columns.length ? <div className={page ? undefined : "case-matrix-export-scroll"} role={page ? undefined : "region"}
        aria-label={page ? undefined : t("matrix.title")} tabIndex={page ? undefined : 0}>
        <Table className="table-fixed text-xs" style={page ? undefined : { minWidth: tableWidth }}>
          <colgroup><col style={{ width: caseColumnWidth }} />{columns.map(column => <col key={column.id} />)}</colgroup>
          <TableHeader className={page ? "static" : undefined}><TableRow>
            <TableHead scope="col">{t("matrix.case")}</TableHead>
            {columns.map(column => <TableHead key={column.id} scope="col" className="py-2 align-top"
              data-baseline={column.id === filters.baseline_id || undefined}>
              {column.name}
              {column.at ? <small className="block text-[11px] text-muted-foreground">{formatReportTimestamp(column.at, locale)}</small> : null}
              <small className="block text-[11px] text-muted-foreground">{t("matrix.coverage", { tested: column.tested, total: column.total })}
                {column.id === filters.baseline_id ? ` · ${t("compare.baseline")}` : null}
              </small>
            </TableHead>)}
          </TableRow></TableHeader>
          <TableBody>{rows.map(row => <TableRow key={row.id}>
            <TableHead scope="row" className="h-auto py-1.5 align-top">
              {row.name}
              <small className="block text-[11px] text-muted-foreground">{[row.key, dimensions[row.dimension] ?? row.dimension].filter(Boolean).join(" · ")}</small>
            </TableHead>
            {(page ? row.cells.slice(page.columns.start, page.columns.end) : row.cells).map((cell, index) =>
              <TableCell key={columns[index].id} className="text-center align-top">
                <CaseMatrixStatusLabel status={cell.status} label={t(`matrix.full.${cell.status}`)} />
                {filters.mode === "channels" && cell.at ? <small className="block text-[11px] text-muted-foreground">{resultDate.format(new Date(cell.at))}</small> : null}
                {cell.change ? <small className="block text-[11px] text-muted-foreground">{t(`matrix.change.${cell.change}`)}</small> : null}
              </TableCell>,
            )}
          </TableRow>)}</TableBody>
        </Table>
      </div> : null}
      {!rows.length ? <p className="text-xs text-muted-foreground">{t("matrix.noMatches")}</p> : null}
    </div>
    <ReportExportWatermark watermark={watermark} className="z-10" />
  </article>
}
