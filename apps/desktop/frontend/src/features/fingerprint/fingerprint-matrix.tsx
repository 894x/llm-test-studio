import { useEffect, useMemo, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import type { DesktopClient } from "@/app/desktop-client"
import { Button } from "@/components/ui/button"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Spinner } from "@/components/ui/spinner"
import type { ReportSummary } from "@/features/reports/data"
import { fingerprintReportVersion, type FingerprintInspection, type FingerprintLibrary } from "./data"
import { FingerprintBuiltinMatrix } from "./fingerprint-builtin-matrix"
import { FingerprintWeightLegend } from "./fingerprint-comparison"
import {
  fingerprintMatrixPageSize as pageSize, fingerprintMatrixSimilarityThreshold,
  readFingerprintMatrixRows, type FingerprintMatrixRow, type InspectFingerprint,
} from "./fingerprint-matrix-data"
import { FingerprintMatrixExport } from "./fingerprint-matrix-export"
import { FingerprintMatrixDetail } from "./fingerprint-matrix-detail"
import { FingerprintMatrixTable, type FingerprintReportComparison } from "./fingerprint-matrix-table"
import {
  fingerprintBaselineLabel, fingerprintCategoryWeights, formatFingerprintCategoryWeight, isPreviewFingerprintComparison,
} from "./fingerprint-provenance"

export function FingerprintMatrix({ active, library, reports, mode, version, page: requestedPage, onPageChange, inspect, saveReportExport, copyReportPNG, onOpen }: {
  active: boolean
  library: FingerprintLibrary
  reports: ReportSummary[]
  mode: "reports" | "builtin"
  version: string
  page: number
  onPageChange: (page: number) => void
  inspect?: InspectFingerprint
  saveReportExport?: DesktopClient["saveReportExport"]
  copyReportPNG?: DesktopClient["copyReportPNG"]
  onOpen: (inspection: FingerprintInspection, model: string) => void
}) {
  const { t, i18n } = useTranslation("shell", { keyPrefix: "fingerprint" })
  const [detail, setDetail] = useState<FingerprintReportComparison>()
  const detailTrigger = useRef<HTMLButtonElement>(null)
  const matchingReports = useMemo(() => reports.filter(report => fingerprintReportVersion(report) === version), [reports, version])
  const pageCount = Math.ceil(matchingReports.length / pageSize)
  const page = Math.min(requestedPage, Math.max(pageCount - 1, 0))
  const visibleReports = useMemo(() => matchingReports.slice(page * pageSize, (page + 1) * pageSize), [matchingReports, page])
  const [loaded, setLoaded] = useState<{
    reports: ReportSummary[]
    library: FingerprintLibrary
    rows: FingerprintMatrixRow[]
  }>()
  const [archivedLibrary, setArchivedLibrary] = useState<FingerprintLibrary>()
  const currentPage = loaded?.reports === visibleReports && loaded.library === library ? loaded : undefined
  const loading = Boolean(inspect && visibleReports.length && !currentPage)

  useEffect(() => {
    if (!active || mode !== "reports" || !inspect || !loading) return
    let current = true
    void readFingerprintMatrixRows(visibleReports, version, inspect).then(rows => {
      if (!current) return
      const reference = rows.find(row => row.inspection)?.inspection?.reference
      if (reference && version !== library.library_version) setArchivedLibrary(reference)
      setLoaded({ reports: visibleReports, library, rows })
    })
    return () => { current = false }
  }, [active, inspect, library, loading, mode, version, visibleReports])

  const snapshots = version === library.library_version ? library : archivedLibrary
  const references = snapshots?.library_version === version ? snapshots.references : []
  const rows = currentPage?.rows ?? visibleReports.map(report => ({ report }))
  const scores = new Map(detail?.candidate.category_similarity.map(axis => [axis.category, axis.score]))
  const detailWeights = detail ? fingerprintCategoryWeights(detail.reference.probes, detail.inspection.probe_counts) : undefined
  const scoringRule = version === "4"
    ? t("matrix.scoringRule", { threshold: fingerprintMatrixSimilarityThreshold }) : undefined
  const legendProbes = visibleReports.length && inspect ? references[0]?.probes : undefined
  const showToolbar = Boolean(legendProbes?.length || loading || (inspect && saveReportExport))
  return <>
    {mode === "builtin" ? <FingerprintBuiltinMatrix active={active} library={library} /> : <>
    {showToolbar ? <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-2 text-xs">
      <FingerprintWeightLegend probes={legendProbes} />
      <div className="ml-auto flex items-center gap-2">
        {loading ? <span role="status" className="flex items-center gap-2 text-muted-foreground">
          <Spinner />{t("loadingComparison")}
        </span> : null}
        {inspect && saveReportExport ? <FingerprintMatrixExport version={version} references={references}
          reports={matchingReports} visibleRows={rows} inspect={inspect} disabled={!active || loading || !matchingReports.length}
          saveReportExport={saveReportExport} copyReportPNG={copyReportPNG} scoringRule={scoringRule} /> : null}
      </div>
    </div> : null}
    {!visibleReports.length ? <p className="text-xs text-muted-foreground">{t("noReports")}</p>
      : !inspect ? <p role="status" className="text-xs text-muted-foreground">{t("matrix.readError")}</p>
        : <ScrollArea className="flex-1">
          <FingerprintMatrixTable rows={rows} references={references} loading={loading} onOpen={(comparison, trigger) => {
            detailTrigger.current = trigger
            setDetail(comparison)
          }} />
        </ScrollArea>}
    <FingerprintMatrixDetail active={active} trigger={detailTrigger} onClose={() => setDetail(undefined)}
      detail={detail ? {
        title: t("matrix.pairTitle", { left: detail.report.channel_name, right: detail.candidate.model }),
        scoreLabel: t(isPreviewFingerprintComparison(detail.inspection) ? "previewSimilarityLabel" : "similarityLabel"),
        baseline: detail.reference.library_version === "4" ? fingerprintBaselineLabel(detail.reference, t) : undefined,
        similarity: detail.candidate.similarity,
        scope: t(detail.inspection.complete ? "channelRadarScope" : "partialRadarScope"),
        scores: [...new Set(detail.reference.probes.map(probe => probe.category))].map(category => {
          const weightInfo = detailWeights?.get(category)
          const { meta, detail: weightDetail } = formatFingerprintCategoryWeight(weightInfo, t, i18n.resolvedLanguage)
          return { category, score: scores.get(category) ?? null, weight: weightInfo?.total, meta, weightDetail }
        }),
        onShowReport: () => onOpen(detail.inspection, detail.candidate.model),
      } : undefined} />
    {pageCount > 1 ? <div className="flex shrink-0 items-center justify-end gap-2 text-xs">
      <span className="tabular-nums text-muted-foreground">{t("matrix.page", { page: page + 1, count: pageCount })}</span>
      <Button variant="outline" size="xs" disabled={!page} onClick={() => onPageChange(page - 1)}>{t("matrix.previous")}</Button>
      <Button variant="outline" size="xs" disabled={page + 1 >= pageCount} onClick={() => onPageChange(page + 1)}>{t("matrix.next")}</Button>
    </div> : null}
    </>}
  </>
}
