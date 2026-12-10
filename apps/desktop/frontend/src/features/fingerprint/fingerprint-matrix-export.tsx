import { useState } from "react"
import { useTranslation } from "react-i18next"
import type { DesktopClient } from "@/app/desktop-client"
import type { ReportExportFormat, ReportSummary } from "@/features/reports/data"
import { copyReportPNGToClipboard } from "@/features/reports/report-clipboard"
import { ReportExportPopover } from "@/features/reports/report-export-controls"
import { blobToBase64 } from "@/features/reports/report-export-encoding"
import type { FingerprintSnapshot } from "./data"
import { readFingerprintMatrixRows, type FingerprintMatrixRow, type InspectFingerprint } from "./fingerprint-matrix-data"

type ExportOperation = ReportExportFormat | "copy"

export function FingerprintMatrixExport({
  version, references, reports, visibleRows, inspect, saveReportExport, copyReportPNG, disabled, scoringRule,
}: {
  version: string
  references: FingerprintSnapshot[]
  reports: ReportSummary[]
  visibleRows: FingerprintMatrixRow[]
  inspect: InspectFingerprint
  saveReportExport: DesktopClient["saveReportExport"]
  copyReportPNG?: DesktopClient["copyReportPNG"]
  disabled: boolean
  scoringRule?: string
}) {
  const { t, i18n } = useTranslation("shell", { keyPrefix: "fingerprint.matrix.export" })
  const [watermark, setWatermark] = useState("rhzs")
  const [exporting, setExporting] = useState<ExportOperation | "">("")
  const [status, setStatus] = useState<"saved" | "copied" | "error" | "">("")

  async function exportMatrix(operation: ExportOperation) {
    if (disabled || exporting || (operation === "copy" && !copyReportPNG)) return
    setExporting(operation)
    setStatus("")
    try {
      const [{ exportFingerprintMatrixReport }, rows] = await Promise.all([
        import("./fingerprint-matrix-report"),
        readFingerprintMatrixRows(reports, version, inspect, visibleRows),
      ])
      const columns = new Map(references.map(reference => [reference.model, reference]))
      for (const row of rows) {
        for (const reference of row.inspection?.reference.references ?? []) {
          if (!columns.has(reference.model)) columns.set(reference.model, reference)
        }
      }
      const format = operation === "copy" ? "png" : operation
      const document = await exportFingerprintMatrixReport({
        rows, references: [...columns.values()], version, scoringRule,
        watermark: watermark.trim() || "rhzs", exportedAt: new Date().toISOString(),
      }, format, i18n)
      if (operation === "copy" && copyReportPNG) {
        await copyReportPNGToClipboard(document.blob, copyReportPNG)
        setStatus("copied")
      } else {
        const locale = i18n.resolvedLanguage ?? i18n.language
        const saved = await saveReportExport(document.filename, document.mediaType, await blobToBase64(document.blob), locale)
        setStatus(saved ? "saved" : "")
      }
    } catch {
      setStatus("error")
    } finally {
      setExporting("")
    }
  }

  return <>
    <ReportExportPopover watermark={watermark} onWatermarkChange={setWatermark} exporting={exporting}
      error={status === "error" ? t("error") : ""} disabled={disabled} onExport={exportMatrix}
      onCopyPNG={copyReportPNG ? () => exportMatrix("copy") : undefined} />
    <span role="status" className="sr-only">
      {exporting ? t("working") : status === "saved" || status === "copied" ? t(status) : null}
    </span>
  </>
}
