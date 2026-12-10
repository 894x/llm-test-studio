import type { i18n } from "i18next"
import { renderToStaticMarkup } from "react-dom/server"
import { I18nextProvider } from "react-i18next"
import type { ReportExportFormat } from "@/features/reports/data"
import { ReportExportHeader, ReportExportWatermark } from "@/features/reports/report-export-decoration"
import { reportCanvasesToPNG } from "@/features/reports/report-png-stack"
import { formatReportTimestamp } from "@/features/reports/report-timestamp"
import {
  captureReportCanvas, reportCanvasesToPDF, standaloneReportHTML, type VisualReportExport,
} from "@/features/reports/visual-report-export"
import type { FingerprintSnapshot } from "./data"
import { FingerprintWeightLegend } from "./fingerprint-comparison"
import { fingerprintMatrixPageSize, type FingerprintMatrixRow } from "./fingerprint-matrix-data"
import { FingerprintMatrixTable } from "./fingerprint-matrix-table"
import { isPreviewFingerprintComparison } from "./fingerprint-provenance"

const columnsPerImage = 6

type MatrixReport = {
  rows: FingerprintMatrixRow[]
  references: FingerprintSnapshot[]
  version: string
  watermark: string
  exportedAt: string
  scoringRule?: string
}

export async function exportFingerprintMatrixReport(
  report: MatrixReport, format: ReportExportFormat, i18n: i18n,
): Promise<VisualReportExport> {
  const time = report.exportedAt.slice(0, 19).replaceAll("-", "").replaceAll(":", "")
  const id = `fingerprint-matrix-v${report.version}-${time}Z`
  const filename = `llm-test-studio-${id}.${format}`
  if (format === "json") {
    const document = {
      schema_version: 1,
      kind: "fingerprint_matrix",
      library_version: report.version,
      exported_at: report.exportedAt,
      watermark: report.watermark,
      ...(report.scoringRule ? { scoring_rule: report.scoringRule } : {}),
      references: report.references.map(reference => ({
        model: reference.model,
        documented_version: reference.documented_version,
        reference_samples: reference.reference_samples,
        reference_batches: reference.reference_batches,
        ...(report.version === "4" ? {
          reference_source_version: reference.reference_source_version ?? reference.library_version,
        } : {}),
      })),
      rows: report.rows.map(({ report, inspection }) => ({
        id: report.id,
        run_id: report.run_id,
        generated_at: report.generated_at,
        run_status: report.run_status,
        model_name: report.model_name,
        channel_name: report.channel_name,
        comparison: inspection ? {
          compatible: inspection.compatible,
          complete: inspection.complete,
          valid_samples: inspection.valid_samples,
          target_samples: inspection.reference.probes.length * inspection.reference.samples_per_probe,
          recorded: inspection.recorded,
          ...(inspection.reference.library_version === "4" ? {
            preview: isPreviewFingerprintComparison(inspection),
            recorded_model: inspection.recorded_model,
            references: inspection.reference.references.map(reference => ({
              model: reference.model,
              reference_samples: reference.reference_samples,
              reference_source_version: reference.reference_source_version ?? reference.library_version,
            })),
          } : {}),
          candidates: inspection.candidates,
        } : null,
      })),
    }
    const mediaType = "application/json"
    return { filename, mediaType, blob: new Blob([JSON.stringify(document, null, 2) + "\n"], { type: mediaType }) }
  }
  if (format === "html") {
    const element = document.createElement("template")
    element.innerHTML = renderReport(report, i18n)
    const title = i18n.t("shell:fingerprint.matrix.export.title")
    const html = standaloneReportHTML(element.content.firstElementChild as HTMLElement, id, title)
    const mediaType = "text/html; charset=utf-8"
    return { filename, mediaType, blob: new Blob([html], { type: mediaType }) }
  }
  const canvases = renderPages(report, i18n)
  const blob = format === "pdf" ? await reportCanvasesToPDF(canvases) : await reportCanvasesToPNG(canvases)
  return { filename, mediaType: blob.type, blob }
}

async function* renderPages(report: MatrixReport, i18n: i18n) {
  const rowPages = Math.ceil(report.rows.length / fingerprintMatrixPageSize)
  const columnPages = Math.max(1, Math.ceil(report.references.length / columnsPerImage))
  const width = Math.max(960, 256 + Math.min(columnsPerImage, report.references.length) * 160)
  const { getFontEmbedCSS } = await import("html-to-image")
  let fontEmbedCSS: string | undefined
  const host = document.createElement("div")
  host.className = "pointer-events-none fixed -left-[20000px] top-0"
  host.setAttribute("aria-hidden", "true")
  document.body.append(host)
  try {
    for (let rowPage = 0; rowPage < rowPages; rowPage++) {
      const rowStart = rowPage * fingerprintMatrixPageSize
      const rows = report.rows.slice(rowStart, rowStart + fingerprintMatrixPageSize)
      for (let columnPage = 0; columnPage < columnPages; columnPage++) {
        const columnStart = columnPage * columnsPerImage
        const references = report.references.slice(columnStart, columnStart + columnsPerImage)
        const page = { width, number: rowPage * columnPages + columnPage + 1, count: rowPages * columnPages }
        host.innerHTML = renderReport({ ...report, rows, references }, i18n, page)
        const element = host.firstElementChild as HTMLElement
        fontEmbedCSS ??= await getFontEmbedCSS(element)
        const canvas = await captureReportCanvas(element, { fontEmbedCSS, skipAutoScale: true })
        try {
          if (canvas.width !== width * 2 || canvas.height !== element.scrollHeight * 2) {
            throw new Error("The webview could not render a complete fingerprint matrix page")
          }
          yield canvas
        } finally {
          canvas.width = 0
          canvas.height = 0
        }
      }
    }
  } finally {
    host.remove()
  }
}

function renderReport(report: MatrixReport, i18n: i18n, page?: { width: number; number: number; count: number }) {
  const t = i18n.getFixedT(null, "shell", "fingerprint")
  const date = formatReportTimestamp(report.exportedAt, i18n.resolvedLanguage ?? i18n.language)
  return renderToStaticMarkup(<I18nextProvider i18n={i18n}>
    <article data-report-export-document data-fingerprint-matrix-export className="relative bg-background text-foreground"
      style={page ? { width: page.width } : undefined}>
      <ReportExportHeader title={t("matrix.export.title")}>
        <p className="mt-1 text-xs text-muted-foreground">
          {t("probeLibraryVersion", { version: report.version })} · {date}
          {page ? ` · ${t("matrix.page", { page: page.number, count: page.count })}` : ""}
        </p>
        {report.scoringRule ? <p className="mt-2 text-xs wrap-anywhere text-muted-foreground">
          <span className="font-medium text-foreground">{t("matrix.scoringRuleTitle")}</span>{" "}{report.scoringRule}
        </p> : null}
        <div className="mt-2">
          <FingerprintWeightLegend probes={report.references[0]?.probes} />
        </div>
      </ReportExportHeader>
      <div className={page ? "px-4 pb-4" : "overflow-x-auto px-4 pb-4"}>
        <FingerprintMatrixTable rows={report.rows} references={report.references} />
      </div>
      <ReportExportWatermark watermark={report.watermark} />
    </article>
  </I18nextProvider>)
}
