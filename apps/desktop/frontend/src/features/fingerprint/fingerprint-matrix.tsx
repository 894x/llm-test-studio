import { useEffect, useMemo, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import type { DesktopClient } from "@/app/desktop-client"
import { Button } from "@/components/ui/button"
import { ScrollArea } from "@/components/ui/scroll-area"
import { SearchableSelect } from "@/components/ui/searchable-select"
import { Spinner } from "@/components/ui/spinner"
import type { ReportSummary } from "@/features/reports/data"
import { fingerprintReportVersion, type FingerprintInspection, type FingerprintLibrary } from "./data"
import { FingerprintBuiltinMatrix } from "./fingerprint-builtin-matrix"
import { fingerprintMatrixPageSize as pageSize, readFingerprintMatrixRows, type FingerprintMatrixRow, type InspectFingerprint } from "./fingerprint-matrix-data"
import { FingerprintMatrixExport } from "./fingerprint-matrix-export"
import { FingerprintMatrixDetail } from "./fingerprint-matrix-detail"
import { FingerprintMatrixTable, type FingerprintReportComparison } from "./fingerprint-matrix-table"
import { fingerprintBaselineLabel, isPreviewFingerprintComparison } from "./fingerprint-provenance"

export function FingerprintMatrix({ active, library, reports, inspect, saveReportExport, copyReportPNG, onOpen }: {
  active: boolean
  library: FingerprintLibrary
  reports: ReportSummary[]
  inspect?: InspectFingerprint
  saveReportExport?: DesktopClient["saveReportExport"]
  copyReportPNG?: DesktopClient["copyReportPNG"]
  onOpen: (inspection: FingerprintInspection, model: string) => void
}) {
  const { t } = useTranslation("shell", { keyPrefix: "fingerprint" })
  const [mode, setMode] = useState<"reports" | "builtin">("reports")
  const [detail, setDetail] = useState<FingerprintReportComparison>()
  const detailTrigger = useRef<HTMLButtonElement>(null)
  const [selection, setSelection] = useState({ version: library.library_version, page: 0 })
  const versions = [...new Set([library.library_version, ...reports.flatMap(report => fingerprintReportVersion(report) ?? [])])]
  const version = versions.includes(selection.version) ? selection.version : library.library_version
  const matchingReports = useMemo(() => reports.filter(report => fingerprintReportVersion(report) === version), [reports, version])
  const pageCount = Math.ceil(matchingReports.length / pageSize)
  const page = Math.min(selection.page, Math.max(pageCount - 1, 0))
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
  return <>
    <div role="group" aria-label={t("matrix.mode")} className="flex shrink-0 flex-wrap gap-1">
      <Button size="sm" variant={mode === "reports" ? "secondary" : "ghost"} aria-pressed={mode === "reports"}
        onClick={() => setMode("reports")}>{t("matrix.reportMode")}</Button>
      <Button size="sm" variant={mode === "builtin" ? "secondary" : "ghost"} aria-pressed={mode === "builtin"}
        onClick={() => setMode("builtin")}>{t("matrix.builtinMode")}</Button>
    </div>
    {mode === "builtin" ? <FingerprintBuiltinMatrix active={active} library={library} /> : <>
    <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 text-xs">
      {versions.length > 1 ? <SearchableSelect className="w-36" aria-label={t("matrix.version")}
        options={versions.map(value => ({ value, label: t("probeLibraryVersion", { version: value }) }))}
        value={version} onValueChange={value => setSelection({ version: value, page: 0 })} />
        : <span className="text-muted-foreground">{t("probeLibraryVersion", { version })}</span>}
      <div className="ml-auto flex items-center gap-2">
        {loading ? <span role="status" className="flex items-center gap-2 text-muted-foreground">
          <Spinner />{t("loadingComparison")}
        </span> : null}
        {inspect && saveReportExport ? <FingerprintMatrixExport version={version} references={references}
          reports={matchingReports} visibleRows={rows} inspect={inspect} disabled={!active || loading || !matchingReports.length}
          saveReportExport={saveReportExport} copyReportPNG={copyReportPNG} /> : null}
      </div>
    </div>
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
        scores: [...new Set(detail.reference.probes.map(probe => probe.category))].map(category => ({
          category, score: scores.get(category) ?? null,
        })),
        onShowReport: () => onOpen(detail.inspection, detail.candidate.model),
      } : undefined} />
    {pageCount > 1 ? <div className="flex shrink-0 items-center justify-end gap-2 text-xs">
      <span className="tabular-nums text-muted-foreground">{t("matrix.page", { page: page + 1, count: pageCount })}</span>
      <Button variant="outline" size="xs" disabled={!page} onClick={() => setSelection({ version, page: page - 1 })}>{t("matrix.previous")}</Button>
      <Button variant="outline" size="xs" disabled={page + 1 >= pageCount} onClick={() => setSelection({ version, page: page + 1 })}>{t("matrix.next")}</Button>
    </div> : null}
    </>}
  </>
}
