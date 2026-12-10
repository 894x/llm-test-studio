import { useEffect, useId, useRef, useState } from "react"
import CircleHelpIcon from "lucide-react/dist/esm/icons/circle-help.mjs"
import { useTranslation } from "react-i18next"
import { type DesktopClient } from "@/app/desktop-client"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { ScrollArea } from "@/components/ui/scroll-area"
import { SearchableSelect } from "@/components/ui/searchable-select"
import { Spinner } from "@/components/ui/spinner"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import type { ReportSummary } from "@/features/reports/data"
import { fingerprintReportVersion, isFingerprintReport, type FingerprintInspection, type FingerprintLibrary } from "./data"
import { FingerprintComparisonChart, FingerprintComparisonSummary } from "./fingerprint-comparison"
import { FingerprintGuideSheet } from "./fingerprint-guide-sheet"
import { FingerprintMatrix } from "./fingerprint-matrix"

type FingerprintClient = Pick<DesktopClient, "getModelFingerprint" | "getReports" | "inspectFingerprintReport"> &
  Partial<Pick<DesktopClient, "saveReportExport" | "copyReportPNG">>

export function FingerprintWorkspace({ client, onOpenPlans }: {
  client: FingerprintClient
  onOpenPlans: () => void
}) {
  const { t } = useTranslation("shell", { keyPrefix: "fingerprint" })
  const reportInput = useId()
  const matrixToggle = useRef<HTMLButtonElement>(null)
  const guideTrigger = useRef<HTMLButtonElement>(null)
  const [library, setLibrary] = useState<FingerprintLibrary>()
  const [showMatrix, setShowMatrix] = useState(false)
  const [matrixMode, setMatrixMode] = useState<"reports" | "builtin">("reports")
  const [matrixSelection, setMatrixSelection] = useState<{ version?: string; page: number }>({ page: 0 })
  const [guideOpen, setGuideOpen] = useState(false)
  const [selectedModel, setSelectedModel] = useState("")
  const [reports, setReports] = useState<ReportSummary[]>([])
  const [selected, setSelected] = useState("")
  const [inspection, setInspection] = useState<FingerprintInspection>()
  const [loading, setLoading] = useState(true)
  const [refreshCount, setRefreshCount] = useState(0)
  const [working, setWorking] = useState(false)
  const [error, setError] = useState<"loadError" | "inspectError">()

  useEffect(() => {
    let active = true
    const library = client.getModelFingerprint?.() ?? Promise.reject(new Error("Fingerprint library unavailable"))
    void Promise.all([library, client.getReports()]).then(([reference, archived]) => {
      if (!active) return
      setLibrary(reference)
      const matches = archived.reports.filter(isFingerprintReport)
      setReports(matches)
      setError(undefined)
    }, () => {
      if (active) setError("loadError")
    }).finally(() => {
      if (active) setLoading(false)
    })
    return () => { active = false }
  }, [client, refreshCount])

  async function inspect(record: boolean) {
    if (!selected || !client.inspectFingerprintReport || working || loading) return
    setWorking(true)
    setError(undefined)
    try {
      const value = await client.inspectFingerprintReport(selected, record)
      setInspection(value)
      if (record) {
        setLibrary(current => current?.library_version === value.reference.library_version
          ? { ...value.reference, builtin_pairs: current.builtin_pairs, builtin_references: current.builtin_references }
          : current)
      }
      if (!record) setSelectedModel(value.candidates[0]?.model ?? "")
    } catch {
      setError("inspectError")
    } finally {
      setWorking(false)
    }
  }

  const displayLibrary = inspection?.reference ?? library
  const snapshot = displayLibrary?.references.find(reference => reference.model === selectedModel) ?? displayLibrary
  const target = snapshot ? snapshot.probes.length * (snapshot.library_version === "4"
    ? snapshot.samples_per_probe : snapshot.reference_samples_per_probe) : 0
  const status = !snapshot?.reference_samples ? "pending" : snapshot.reference_samples >= target ? "ready" : "collecting"
  const candidate = inspection?.candidates.find(item => item.model === snapshot?.model)
  const hasChart = Boolean((inspection ? candidate?.category_similarity : snapshot?.reference_consistency)?.length)
  const reportOptions = reports.map(report => ({
    value: report.id,
    label: `${report.model_name} · ${report.channel_name} · ${new Date(report.generated_at).toLocaleString()}`,
  }))
  const matrixVersions = library
    ? [...new Set([library.library_version, ...reports.flatMap(report => fingerprintReportVersion(report) ?? [])])]
    : []
  const matrixVersion = library
    ? (matrixSelection.version && matrixVersions.includes(matrixSelection.version) ? matrixSelection.version : library.library_version)
    : ""
  const builtinVersions = new Set(library?.builtin_references?.map(reference => reference.source_version))
  const builtinHeadingVersion = builtinVersions.size === 1
    ? builtinVersions.values().next().value
    : (library?.library_version === "4" ? undefined : library?.library_version)
  return <section aria-label={t("title")} className="flex h-full min-h-0 min-w-0 flex-col gap-3 px-4 py-3">
    <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h1 className="text-base font-semibold">{t("title")}</h1>
        {showMatrix && library ? <>
          <div role="group" aria-label={t("matrix.mode")} className="flex flex-wrap items-center gap-1">
            <Button size="sm" variant={matrixMode === "reports" ? "secondary" : "ghost"} aria-pressed={matrixMode === "reports"}
              onClick={() => setMatrixMode("reports")}>{t("matrix.reportMode")}</Button>
            <Button size="sm" variant={matrixMode === "builtin" ? "secondary" : "ghost"} aria-pressed={matrixMode === "builtin"}
              onClick={() => setMatrixMode("builtin")}>{t("matrix.builtinMode")}</Button>
          </div>
          {matrixMode === "reports" ? (
            matrixVersions.length > 1
              ? <SearchableSelect className="w-36" aria-label={t("matrix.version")}
                  options={matrixVersions.map(value => ({ value, label: t("probeLibraryVersion", { version: value }) }))}
                  value={matrixVersion} onValueChange={value => setMatrixSelection({ version: value, page: 0 })} />
              : <span className="text-xs text-muted-foreground">{t("probeLibraryVersion", { version: matrixVersion })}</span>
          ) : builtinHeadingVersion ? (
            <span className="text-xs text-muted-foreground">{t("probeLibraryVersion", { version: builtinHeadingVersion })}</span>
          ) : null}
        </> : null}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" size="sm" ref={guideTrigger} onClick={() => setGuideOpen(true)}>
          <CircleHelpIcon aria-hidden="true" className="size-3.5" />
          {t("guide.trigger")}
        </Button>
        <Button variant="outline" size="sm" ref={matrixToggle} aria-pressed={showMatrix} disabled={working}
          className="aria-pressed:bg-surface-active" onClick={() => setShowMatrix(value => !value)}>{t("matrix.title")}</Button>
        <Button variant="ghost" size="sm" disabled={loading || working} onClick={() => {
          setLoading(true)
          setInspection(undefined)
          setRefreshCount(current => current + 1)
        }}>{t("refresh")}</Button>
        <Button size="sm" onClick={onOpenPlans}>{t("openPlans")}</Button>
      </div>
    </div>
    {error ? <Alert variant="destructive"><AlertDescription>{t(error)}</AlertDescription></Alert> : null}
    {!snapshot && loading ? <Spinner /> : null}
    {library ? <div hidden={!showMatrix} className="flex min-h-0 min-w-0 flex-1 flex-col gap-3">
      <FingerprintMatrix active={showMatrix && !loading} library={library} reports={reports}
        mode={matrixMode} version={matrixVersion} page={matrixSelection.page}
        onPageChange={page => setMatrixSelection({ version: matrixVersion, page })}
        inspect={client.inspectFingerprintReport} saveReportExport={client.saveReportExport} copyReportPNG={client.copyReportPNG}
        onOpen={(result, model) => {
          setSelected(result.report_id)
          setInspection(result)
          setSelectedModel(model)
          setShowMatrix(false)
          matrixToggle.current?.focus()
        }} />
    </div> : null}
    {snapshot && displayLibrary ? <div hidden={showMatrix} className="flex min-h-0 min-w-0 flex-1 flex-col gap-3">
      <div className="shrink-0 space-y-1.5 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <SearchableSelect className="w-full max-w-60" aria-label={t("referenceModel")}
            value={snapshot.model} onValueChange={setSelectedModel}
            options={displayLibrary.references.map(reference => ({ value: reference.model, label: reference.model }))} />
          <span className="text-muted-foreground">{snapshot.documented_version}</span>
          <Badge variant="secondary">{t(status)}</Badge>
          <span className="tabular-nums text-muted-foreground">{t("reference", { count: snapshot.reference_samples, target })}</span>
        </div>
        {snapshot.reference_source_version ? <p className="text-muted-foreground">
          {t("referenceInherited", { version: snapshot.reference_source_version })}
        </p> : null}
        <p className="text-muted-foreground [overflow-wrap:anywhere]">{snapshot.endpoint}</p>
        <p className="text-muted-foreground">{t("settings", {
          version: snapshot.library_version, probes: snapshot.probes.length, repeats: snapshot.samples_per_probe,
        })}</p>
      </div>
      <div className="shrink-0 space-y-1.5 text-xs">
        <label htmlFor={reportInput} className="font-medium">{t("report")}</label>
        <div className="flex flex-wrap items-center gap-2">
          <SearchableSelect id={reportInput} value={selected} onValueChange={value => {
            setSelected(value)
            setInspection(undefined)
          }} placeholder={t(reportOptions.length ? "chooseReport" : "noReports")}
          className="max-w-lg flex-1 basis-60" disabled={!reportOptions.length || loading || working}
          options={reportOptions} />
          <Button size="sm" variant="secondary" disabled={!selected || loading || working}
            onClick={() => void inspect(false)}>{working ? <Spinner /> : null}{t(inspection ? "recompare" : "inspect")}</Button>
          {inspection?.can_record ? <Button size="sm" variant="secondary" disabled={working || loading}
            onClick={() => void inspect(true)}>{t("record")}</Button> : null}
        </div>
        {!inspection ? <p className="text-muted-foreground">{t("startHint", { plan: snapshot.plan_name })}</p> : null}
      </div>
      <div className="flex min-h-0 min-w-0 flex-1 gap-4">
        {hasChart ? <aside className="min-h-0 w-[clamp(17rem,38%,32rem)] shrink-0">
          <ScrollArea contentWidth="viewport" className="h-full">
            <FingerprintComparisonChart snapshot={snapshot} inspection={inspection} candidate={candidate} />
          </ScrollArea>
        </aside> : null}
        <ScrollArea contentWidth="viewport" className="min-h-0 min-w-0 flex-1">
        {inspection ? <div className="pb-3"><FingerprintComparisonSummary inspection={inspection} /></div> : null}
        <Table className="table-fixed text-xs">
          <TableHeader><TableRow>
            <TableHead scope="col" className="w-[23%]">{t("probe")}</TableHead>
            <TableHead scope="col">{t("question")}</TableHead>
            <TableHead scope="col" className="w-[16%]">{t("counts")}</TableHead>
            {inspection?.compatible ? <TableHead scope="col" className="w-[16%]">{t("reportCounts")}</TableHead> : null}
          </TableRow></TableHeader>
          <TableBody>{snapshot.probes.map(probe => {
            const reportCounts = inspection?.probe_counts[probe.id]
            return <TableRow key={probe.id}>
              <TableCell className="align-top"><span className="font-medium">{probe.name}</span>
                <p className="pt-1 text-muted-foreground">{t(`categories.${probe.category}`)}</p>
              </TableCell>
              <TableCell className="align-top whitespace-pre-line">{probe.prompt}</TableCell>
              <TableCell className="align-top"><AnswerCounts values={probe.counts} /></TableCell>
              {inspection?.compatible ? <TableCell className="align-top">
                {reportCounts ? <AnswerCounts values={reportCounts} /> : "–"}
              </TableCell> : null}
            </TableRow>
          })}</TableBody>
        </Table>
        </ScrollArea>
      </div>
    </div> : null}
    <FingerprintGuideSheet open={guideOpen} trigger={guideTrigger} onClose={() => setGuideOpen(false)} />
  </section>
}

function AnswerCounts({ values }: { values: readonly number[] }) {
  return <span className="flex flex-wrap gap-x-2 gap-y-0.5 tabular-nums text-muted-foreground">
    {["A", "B", "C", "D", "OTHER"].map((label, index) => <span key={label} className="whitespace-nowrap">
      {label} {values[index]}
    </span>)}
  </span>
}
