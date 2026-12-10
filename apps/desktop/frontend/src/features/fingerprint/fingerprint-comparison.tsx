import { useId } from "react"
import { useTranslation } from "react-i18next"
import { Badge } from "@/components/ui/badge"
import { RadarChart } from "@/components/ui/radar-chart"
import { RADAR_SCORE_TIERS, radarWeightTone } from "@/components/ui/radar-weight"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import type { FingerprintCandidate, FingerprintInspection, FingerprintProbe, FingerprintSnapshot } from "./data"
import { fingerprintMatrixRadarSize } from "./fingerprint-matrix-score-cell"
import {
  fingerprintBaselineLabel, fingerprintCategoryWeights, formatFingerprintCategoryWeight, hasPreviewFingerprintBaseline,
} from "./fingerprint-provenance"

export function FingerprintComparisonSummary({ inspection }: { inspection: FingerprintInspection }) {
  const { t, i18n } = useTranslation("shell", { keyPrefix: "fingerprint" })
  const title = useId()
  const { reference, candidates } = inspection
  const closest = candidates.filter(candidate => candidate.rank === 1)
  const differingBaselines = candidates.some(candidate => candidate.sampling_mode !== candidates[0].sampling_mode ||
    candidate.reference_samples !== candidates[0].reference_samples)
  const references = new Map(reference.references.map(snapshot => [snapshot.model, snapshot]))
  const previewBaseline = hasPreviewFingerprintBaseline(inspection)
  const covered = Object.values(inspection.probe_counts).filter(counts => counts.some(count => count > 0)).length
  const formatScore = (score: number) => score.toLocaleString(i18n.resolvedLanguage, { maximumFractionDigits: 1 })
  if (!inspection.compatible) return <p role="status" className="text-xs text-muted-foreground">{t("incompatible")}</p>

  return <section aria-labelledby={title} className="space-y-2.5">
    <h2 id={title} className="text-sm font-semibold">{t("comparisonTitle")}</h2>
    {candidates.length ? <>
      <dl className="rounded-lg bg-surface-subtle px-3 py-2.5">
        <dt className="text-xs text-muted-foreground">{t(candidates.length === 1 ? "referenceModel" :
          previewBaseline ? "previewClosest" : closest.length > 1 ? "closestTie" : "closestModel")}</dt>
        <dd className="text-base font-semibold [overflow-wrap:anywhere]">{closest.map(candidate => candidate.model).join(" · ")}</dd>
      </dl>
      <Table aria-label={t("candidateRanking")} className="table-fixed text-xs">
        <TableHeader><TableRow>
          <TableHead scope="col" className="w-12">{t("rank")}</TableHead>
          <TableHead scope="col">{t("referenceModel")}</TableHead>
          <TableHead scope="col">{t("baseline")}</TableHead>
          <TableHead scope="col" className="w-[28%] text-right">{t(inspection.complete && !previewBaseline ? "similarityLabel" : "previewSimilarityLabel")}</TableHead>
        </TableRow></TableHeader>
        <TableBody>{candidates.map(candidate => {
          const isClosest = candidates.length > 1 && candidate.rank === 1
          const snapshot = references.get(candidate.model)
          const score = `${formatScore(candidate.similarity)} / 100`
          return <TableRow key={candidate.model}>
            <TableCell className="tabular-nums">{candidate.rank}</TableCell>
            <TableCell className="font-medium whitespace-normal [overflow-wrap:anywhere]">{candidate.model}</TableCell>
            <TableCell className="whitespace-normal text-muted-foreground">
              {t(`samplingMode.${candidate.sampling_mode}`)} · {snapshot
                ? fingerprintBaselineLabel(snapshot, t) : t("baselineSamples", { count: candidate.reference_samples })}
            </TableCell>
            <TableCell className="text-right font-medium tabular-nums" aria-label={isClosest ? t("closestScore", { score }) : undefined}>
              {isClosest ? <Badge>{score}</Badge> : score}
            </TableCell>
          </TableRow>
        })}</TableBody>
      </Table>
    </> : null}
    <div role="status" className="space-y-1 text-xs text-muted-foreground">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums">
        <span>{t("probeLibraryVersion", { version: reference.library_version })}</span>
        <span>{t("responseCoverage", { count: inspection.valid_samples, target: reference.probes.length * reference.samples_per_probe })}</span>
        <span>{t("probeCoverage", { count: covered, target: reference.probes.length })}</span>
        {inspection.complete ? null : <Badge variant="secondary">{t("partialSample")}</Badge>}
      </div>
      {previewBaseline ? <p>{t("incompleteV4Baseline")}</p> : null}
      {candidates.length ? <p>{candidates.length === 1 ? t("singleReference") : differingBaselines ? t("samplingDifference") : null} {t(inspection.complete ? "uncalibrated" : "previewNotice")}</p> :
        <p>{t(inspection.recorded ? "recorded" : inspection.valid_samples === 0 ? "noValidResponses" :
          inspection.can_record ? "referenceSampleReady" : "referenceUnavailable")}</p>}
    </div>
  </section>
}

export function FingerprintComparisonChart({ snapshot, inspection, candidate, ranked = false, compact = false }: {
  snapshot: FingerprintSnapshot
  inspection?: FingerprintInspection
  candidate?: FingerprintCandidate
  ranked?: boolean
  compact?: boolean
}) {
  const { t, i18n } = useTranslation("shell", { keyPrefix: "fingerprint" })
  const scores = inspection ? candidate?.category_similarity ?? [] : snapshot.reference_consistency
  if (!scores.length) return null
  const title = candidate ? t(ranked ? "rankedCandidateRadar" : "candidateRadar", {
    model: candidate.model, rank: candidate.rank,
  }) : t("referenceRadar")
  const scope = t(inspection ? inspection.complete ? "channelRadarScope" : "partialRadarScope" : "referenceRadarScope")
  const categories = [...new Set(snapshot.probes.map(probe => probe.category))]
  const weights = fingerprintCategoryWeights(snapshot.probes, inspection?.probe_counts)
  const scored = new Map(scores.map(axis => [axis.category, axis.score]))
  const axes = (ranked || compact ? categories : scores.map(axis => axis.category)).map(category => {
    const name = t(`categories.${category}`)
    const value = scored.get(category) ?? null
    const valueLabel = value === null ? "—" : value.toLocaleString(i18n.resolvedLanguage, { maximumFractionDigits: 1 })
    const scoreText = value === null ? t("noCategoryResponses") : `${valueLabel} / 100`
    const weightInfo = weights.get(category)
    const { meta, detail } = formatFingerprintCategoryWeight(weightInfo, t, i18n.resolvedLanguage)
    const description = [name, detail, scoreText].filter(Boolean).join(" · ")
    return { id: category, name, value, valueLabel, meta, weight: weightInfo?.total, description }
  })

  return <div className="max-w-lg">
    {axes.length === categories.length
      ? <RadarChart title={title} ariaLabel={title} scope={scope} scaleLabel={t("radarScale")}
          chartClassName={compact ? fingerprintMatrixRadarSize : "max-h-72"} compact={compact} axes={axes} />
      : <section aria-label={title} className="mb-2 space-y-2 text-xs">
        <h2 className="font-semibold">{title}</h2>
        <dl className="max-w-xs space-y-1">
          {axes.map(axis => <div key={axis.id} className="flex justify-between gap-2">
            <dt className="min-w-0">
              <span>{axis.name}</span>
              {axis.meta ? <span className="ml-1.5 tabular-nums text-muted-foreground">{axis.meta}</span> : null}
            </dt>
            <dd className="shrink-0 tabular-nums">{axis.valueLabel} / 100</dd>
          </div>)}
        </dl>
      </section>}
    {ranked || compact ? null : <p className="text-xs text-muted-foreground">{scope}</p>}
  </div>
}

export function FingerprintWeightLegend({ probes }: { probes?: FingerprintProbe[] }) {
  const { t, i18n } = useTranslation("shell", { keyPrefix: "fingerprint" })
  if (!probes?.length) return null
  const weights = fingerprintCategoryWeights(probes)
  const items = [...weights.entries()].filter(([, info]) => info.total > 0)
  if (items.length < 2) return null
  const maxWeight = Math.max(...items.map(([, info]) => info.total))
  return <div role="note" aria-label={t("matrix.weightLegend")}
    className="flex max-w-full shrink-0 flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <span className="font-medium text-foreground">{t("matrix.weightLegend")}</span>
      {items.map(([category, info]) => {
        const tone = radarWeightTone(info.total, maxWeight)
        const percent = info.weight === null ? "0" : info.weight.toLocaleString(i18n.resolvedLanguage, { maximumFractionDigits: 1 })
        return <span key={category} className="inline-flex items-center gap-1.5 tabular-nums">
          <span aria-hidden="true" className="inline-block size-2.5 shrink-0 rounded-full border border-primary bg-primary"
            style={{ opacity: Math.min(1, tone.fillOpacity + 0.35) }} />
          <span>{t(`categories.${category}`)}</span>
          <span>{percent}%</span>
        </span>
      })}
    </div>
    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
      <span className="font-medium text-foreground">{t("matrix.scoreTierLegend")}</span>
      {RADAR_SCORE_TIERS.map(({ tier, color }) => (
        <span key={tier} className="inline-flex items-center gap-1 tabular-nums">
          <span aria-hidden="true" className="inline-block size-2.5 shrink-0 rounded-full" style={{ backgroundColor: color }} />
          <span>{t(`scoreTiers.${tier}`)}</span>
        </span>
      ))}
    </div>
  </div>
}
