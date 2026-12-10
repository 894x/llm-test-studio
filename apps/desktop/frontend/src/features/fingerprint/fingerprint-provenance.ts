import type { TFunction } from "i18next"
import type { FingerprintInspection, FingerprintProbe, FingerprintSnapshot } from "./data"

export type FingerprintCategoryWeight = {
  total: number
  covered: number
  weight: number | null
}

export function fingerprintCategoryWeights(
  probes: FingerprintProbe[],
  probeCounts?: Record<string, readonly number[]>,
): Map<string, FingerprintCategoryWeight> {
  const totals = new Map<string, number>()
  const covered = new Map<string, number>()
  let coveredSum = 0
  for (const probe of probes) {
    totals.set(probe.category, (totals.get(probe.category) ?? 0) + 1)
    const active = probeCounts ? (probeCounts[probe.id]?.some(count => count > 0) ?? false) : true
    if (active) {
      covered.set(probe.category, (covered.get(probe.category) ?? 0) + 1)
      coveredSum += 1
    }
  }
  const weights = new Map<string, FingerprintCategoryWeight>()
  for (const [category, total] of totals) {
    const count = covered.get(category) ?? 0
    weights.set(category, {
      total,
      covered: count,
      weight: coveredSum > 0 ? (count / coveredSum) * 100 : null,
    })
  }
  return weights
}

export function formatFingerprintCategoryWeight(
  info: FingerprintCategoryWeight | undefined,
  t: TFunction<"shell", "fingerprint">,
  locale?: string,
): { meta?: string; detail?: string } {
  if (!info || info.total <= 0) return {}
  const weight = info.weight === null
    ? undefined
    : info.weight.toLocaleString(locale, { maximumFractionDigits: 1 })
  if (info.covered < info.total) {
    if (weight === undefined) {
      return {
        meta: t("uncoveredCategoryCount", { covered: info.covered, total: info.total }),
        detail: t("uncoveredCategoryCount", { covered: info.covered, total: info.total }),
      }
    }
    return {
      meta: t("partialCategoryWeight", { covered: info.covered, total: info.total, weight }),
      detail: t("partialCategoryWeightDetail", { covered: info.covered, total: info.total, weight }),
    }
  }
  if (weight === undefined) return {}
  return {
    meta: t("categoryWeight", { count: info.total, weight }),
    detail: t("categoryWeightDetail", { count: info.total, weight }),
  }
}

export function fingerprintBaselineLabel(reference: FingerprintSnapshot, t: TFunction<"shell", "fingerprint">): string {
  const count = reference.reference_samples
  if (reference.library_version !== "4") return t("baselineSamples", { count })
  const source = reference.reference_source_version
  return t(source ? "baselineInherited" : "baselineCollected", {
    version: source ?? reference.library_version, count, target: reference.probes.length * reference.samples_per_probe,
  })
}

export function hasPreviewFingerprintBaseline({ reference, candidates }: FingerprintInspection): boolean {
  if (reference.library_version !== "4") return false
  const target = reference.probes.length * reference.samples_per_probe
  const inherited = new Set(reference.references.filter(item => item.reference_source_version).map(item => item.model))
  return candidates.some(candidate => inherited.has(candidate.model) || candidate.reference_samples < target)
}

export function isPreviewFingerprintComparison(inspection: FingerprintInspection): boolean {
  return inspection.candidates.length > 0 && (!inspection.complete || hasPreviewFingerprintBaseline(inspection))
}
