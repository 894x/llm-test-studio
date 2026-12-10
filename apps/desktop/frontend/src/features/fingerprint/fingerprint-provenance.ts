import type { TFunction } from "i18next"
import type { FingerprintInspection, FingerprintSnapshot } from "./data"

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
