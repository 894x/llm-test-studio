import { useState } from "react"
import { useTranslation } from "react-i18next"
import { Badge } from "@/components/ui/badge"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { formatReportTimestamp } from "@/features/reports/report-timestamp"
import { cn } from "@/lib/utils"
import type { FingerprintCandidate, FingerprintInspection, FingerprintSnapshot } from "./data"
import { FingerprintComparisonChart } from "./fingerprint-comparison"
import { fingerprintMatrixSimilarityThreshold, type FingerprintMatrixRow } from "./fingerprint-matrix-data"
import { FingerprintMatrixScoreCell } from "./fingerprint-matrix-score-cell"
import { fingerprintBaselineLabel, isPreviewFingerprintComparison } from "./fingerprint-provenance"

type MatrixCell = { reportID?: string; model?: string }
export type FingerprintReportComparison = {
  report: FingerprintMatrixRow["report"]
  inspection: FingerprintInspection
  reference: FingerprintSnapshot
  candidate: FingerprintCandidate
}

export function FingerprintMatrixTable({ rows, references, loading, fixedColumns, hideHeader, onOpen }: {
  rows: FingerprintMatrixRow[]
  references: FingerprintSnapshot[]
  loading?: boolean
  fixedColumns?: boolean
  hideHeader?: boolean
  onOpen?: (comparison: FingerprintReportComparison, trigger: HTMLButtonElement) => void
}) {
  const { t, i18n } = useTranslation("shell", { keyPrefix: "fingerprint" })
  const locale = i18n.resolvedLanguage ?? i18n.language
  const [hovered, setHovered] = useState<MatrixCell>()
  const [focused, setFocused] = useState<MatrixCell>()
  const highlighted = hovered ?? focused
  function highlightCell({ reportID, model }: MatrixCell) {
    if (!onOpen) return {}
    const sameRow = reportID !== undefined && reportID === highlighted?.reportID
    const sameColumn = model !== undefined && model === highlighted?.model
    return {
      "data-crosshair": sameRow || sameColumn || undefined,
      "data-intersection": (sameRow && sameColumn) || undefined,
      onMouseEnter: () => setHovered({ reportID, model }),
    }
  }

  return <Table aria-label={t("matrix.title")} aria-busy={loading}
    className={cn("text-xs", fixedColumns ? "table-fixed" : "w-max min-w-full", onOpen && "fingerprint-matrix")}
    onMouseLeave={() => setHovered(undefined)}
    onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(undefined) }}>
    {fixedColumns ? <colgroup>
      <col className="w-56" />
      {references.map(reference => <col key={reference.model} className="w-40" />)}
    </colgroup> : null}
    {!hideHeader ? <TableHeader className={onOpen ? undefined : "static"}><TableRow>
      <TableHead scope="col" onMouseEnter={() => setHovered(undefined)}
        className={cn("w-56 min-w-56", onOpen && "sticky left-0 z-10")}>{t("matrix.channelTest")}</TableHead>
      {references.map(reference => <TableHead key={reference.model} scope="col" {...highlightCell({ model: reference.model })}
        className="w-40 min-w-40 max-w-40 text-center">
        {reference.model}
        <span className="block font-normal text-muted-foreground">{reference.documented_version}</span>
      </TableHead>)}
    </TableRow></TableHeader> : null}
    <TableBody>{rows.map(({ report, inspection }) => {
      const rowStatus = loading ? undefined : !inspection ? t(onOpen ? "matrix.readError" : "matrix.export.unavailable")
        : !inspection.compatible ? t("incompatible")
          : !inspection.valid_samples ? t("noValidResponses") : undefined
      const isV4 = inspection?.reference.library_version === "4"
      const preview = Boolean(isV4 && inspection && isPreviewFingerprintComparison(inspection))
      const rowReferences = new Map(inspection?.reference.references.map(reference => [reference.model, reference]))
      return <TableRow key={report.id}>
        <TableHead scope="row" {...highlightCell({ reportID: report.id })}
          className={cn("h-auto bg-background py-2 text-xs", onOpen && "sticky left-0 z-10")}>
          <span className="block max-w-52">{report.channel_name}</span>
          <span className="block max-w-52 font-normal text-muted-foreground">{report.model_name}</span>
          <time dateTime={report.generated_at} className="block font-normal tabular-nums text-muted-foreground">
            {onOpen ? new Date(report.generated_at).toLocaleString(locale) : formatReportTimestamp(report.generated_at, locale)}
          </time>
          {rowStatus ? <p className="max-w-52 font-normal text-muted-foreground">{rowStatus}</p>
            : inspection ? <div className="mt-1 flex flex-wrap gap-1">
              {isV4 ? <span className="w-full font-normal tabular-nums text-muted-foreground">
                {t("responseCoverage", {
                  count: inspection.valid_samples,
                  target: inspection.reference.probes.length * inspection.reference.samples_per_probe,
                })}
              </span> : null}
              {!inspection.complete ? <Badge variant="secondary">{t("partialSample")}</Badge> : null}
              {preview ? <Badge variant="secondary">{t("previewSimilarityLabel")}</Badge> : null}
            </div> : null}
        </TableHead>
        {references.map(reference => {
          const cell = { reportID: report.id, model: reference.model }
          const candidate = inspection?.candidates.find(item => item.model === reference.model)
          const comparedReference = rowReferences.get(reference.model)
          const baseline = isV4 && comparedReference && comparedReference.reference_samples > 0
            ? fingerprintBaselineLabel(comparedReference, t) : undefined
          const recorded = inspection?.recorded_model === reference.model
          if (!inspection || !candidate || !comparedReference) return <TableCell key={reference.model} {...highlightCell(cell)}
            className="h-40 whitespace-normal text-center text-muted-foreground">
            {rowStatus || loading ? "—" : recorded ? <>
              <span>{t("recorded")}</span>
              {baseline ? <span className="block tabular-nums">{baseline}</span> : null}
            </> : t("referenceUnavailable")}
          </TableCell>
          const displayedSimilarity = Math.round(candidate.similarity * 10) / 10
          const score = `${displayedSimilarity.toLocaleString(locale)} / 100`
          const closest = candidate.rank === 1 && (isV4 || inspection.candidates.length > 1)
          const belowThreshold = isV4 && closest && displayedSimilarity < fingerprintMatrixSimilarityThreshold
          const notes = [
            baseline,
            preview ? t("previewSimilarityLabel") : undefined,
            belowThreshold ? t("matrix.belowThreshold", { threshold: fingerprintMatrixSimilarityThreshold }) : undefined,
          ].filter(Boolean)
          return <TableCell key={reference.model} {...highlightCell(cell)} className="h-40 p-0">
            <FingerprintMatrixScoreCell score={score} highlight={closest ? (belowThreshold ? "warning" : "pass") : undefined}
              label={t("matrix.openComparison", { model: reference.model, score, channel: report.channel_name })}
              description={notes.join(" · ") || undefined}
              onFocus={() => setFocused(cell)}
              onOpen={onOpen ? trigger => onOpen({ report, inspection, reference: comparedReference, candidate }, trigger) : undefined}>
              <FingerprintComparisonChart snapshot={comparedReference} inspection={inspection} candidate={candidate} compact />
            </FingerprintMatrixScoreCell>
          </TableCell>
        })}
      </TableRow>
    })}</TableBody>
  </Table>
}
