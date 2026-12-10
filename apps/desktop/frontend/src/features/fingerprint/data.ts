import { DesktopDataError } from "@/app/data-error"
import { isUUID } from "@/features/catalog/data"

const categories = ["preferences", "wording", "instructions", "code", "boundaries", "reasoning"]
const currentCategories = [...categories, "decision_strategy"]
const archivedPlanID = "7f626c44-a953-5ba6-9a92-cdb84099d573"
const fingerprintVersions = {
  "1": {
    suiteID: "fc225780-2bd0-5b50-9d8e-a5e19ffa7f66",
    planName: "模型指纹采样 · 48 × 5", probeCount: 48, repeats: 5, categories,
  },
  "2": {
    label: "V2", planID: "2f499b73-4ead-5027-81ff-f5fc519ed2b3", suiteID: "cace24b9-e6d1-5659-aa37-8f062457de6a",
    planName: "模型指纹采样 V2 · 48 × 5", probeCount: 48, repeats: 5, categories: currentCategories,
  },
  "3": {
    label: "V3", planID: "c9cf69b1-3e14-54b8-9ede-6dc6fb10ca63", suiteID: "6675f7eb-c98c-5e92-a46a-ce854d3123b6",
    planName: "模型指纹采样 V3 · 96 × 5", probeCount: 96, repeats: 5, categories: currentCategories,
  },
  "4": {
    label: "V4", planID: "bce09561-5ba2-415a-8ed5-41f8ae9a12f1", suiteID: "0e84f4c0-549e-5c82-9f2a-c4c5beef725f",
    planName: "模型指纹采样 V4 · 96 × 10", probeCount: 96, repeats: 10, categories: currentCategories,
  },
} as const
export const FINGERPRINT_RUN_VERSIONS = [fingerprintVersions["4"], fingerprintVersions["3"], fingerprintVersions["2"]] as const
export const MODEL_FINGERPRINT_PLAN_ID = fingerprintVersions["4"].planID
export const MODEL_FINGERPRINT_SUITE_ID = fingerprintVersions["4"].suiteID

export function isFingerprintPlanID(planID: string | undefined): boolean {
  return planID === archivedPlanID || FINGERPRINT_RUN_VERSIONS.some(version => version.planID === planID)
}

export function fingerprintReportVersion(report: { source: string; plan_name: string }): string | undefined {
  if (report.source !== "run") return undefined
  return Object.entries(fingerprintVersions).find(([, version]) => version.planName === report.plan_name)?.[0]
}

export function isFingerprintReport(report: { source: string; plan_name: string }): boolean {
  return fingerprintReportVersion(report) !== undefined
}

type Counts = readonly [number, number, number, number, number]
type CategoryScore = { category: string; score: number }
export type FingerprintProbe = {
  id: string
  name: string
  category: string
  prompt: string
  counts: Counts
}

export type FingerprintSnapshot = {
  model: string
  documented_version: string
  endpoint: string
  plan_name: string
  library_version: string
  samples_per_probe: number
  reference_source_version?: "3"
  reference_samples_per_probe: number
  reference_samples: number
  reference_batches: number
  reference_consistency: CategoryScore[]
  probes: FingerprintProbe[]
}

export type FingerprintLibrary = FingerprintSnapshot & {
  references: FingerprintSnapshot[]
  builtin_pairs?: FingerprintBuiltinPair[]
  builtin_references?: FingerprintBuiltinReference[]
}

type FingerprintBuiltinReference = {
  model: string
  source_version: string
  reference_samples: number
}

export type FingerprintBuiltinPair = {
  left_model: string
  right_model: string
  similarity: number
  category_similarity: CategoryScore[]
}

export type FingerprintInspection = {
  report_id: string
  note?: string
  compatible: boolean
  official: boolean
  complete: boolean
  recorded: boolean
  recorded_model?: string
  can_record: boolean
  valid_samples: number
  probe_counts: Record<string, Counts>
  reference: FingerprintLibrary
  candidates: FingerprintCandidate[]
}

export type FingerprintCandidate = {
  model: string
  rank: number
  similarity: number
  reference_samples: number
  sampling_mode: "thinking_disabled" | "reasoning_low" | "standard"
  category_similarity: CategoryScore[]
}

const object = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

export const MAX_FINGERPRINT_NOTE_LENGTH = 2000

export function isFingerprintNote(value: unknown): value is string {
  return typeof value === "string" && value.length <= MAX_FINGERPRINT_NOTE_LENGTH * 2 &&
    [...value].length <= MAX_FINGERPRINT_NOTE_LENGTH && !value.includes("\0")
}
const whole = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0
const label = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0
const counts = (value: unknown): value is Counts =>
  Array.isArray(value) && value.length === 5 && value.every(whole)
const score = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100

function categoryScores(value: unknown, expected: ReadonlySet<string>, complete = true): CategoryScore[] {
  if (value === undefined) return []
  if (!Array.isArray(value) || value.length === 0 || value.length > expected.size ||
      (complete && value.length !== expected.size)) {
    throw new DesktopDataError("invalid fingerprint category scores")
  }
  const seen = new Set<string>()
  return value.map((axis: unknown) => {
    if (!object(axis) || typeof axis.category !== "string" || !expected.has(axis.category) ||
        seen.has(axis.category) || !score(axis.score)) {
      throw new DesktopDataError("invalid fingerprint category score")
    }
    seen.add(axis.category)
    return { category: axis.category, score: axis.score }
  })
}

function parseFingerprintSnapshot(value: unknown): FingerprintSnapshot {
  const libraryVersion = object(value) ? value.library_version : undefined
  if (libraryVersion !== "1" && libraryVersion !== "2" && libraryVersion !== "3" && libraryVersion !== "4") {
    throw new DesktopDataError("invalid fingerprint library version")
  }
  const expected = fingerprintVersions[libraryVersion]
  if (!object(value) || value.schema_version !== 1 || value.protocol !== "openai-chat" ||
      value.suite_id !== expected.suiteID || !label(value.model) || !label(value.documented_version) ||
      !label(value.endpoint) || value.plan_name !== expected.planName ||
      value.samples_per_probe !== expected.repeats || !whole(value.reference_samples_per_probe) ||
      !whole(value.reference_samples) || !whole(value.reference_batches) ||
      (value.reference_source_version !== undefined && (libraryVersion !== "4" || value.reference_source_version !== "3")) ||
      !Array.isArray(value.probes) || value.probes.length !== expected.probeCount) {
    throw new DesktopDataError("invalid fingerprint library")
  }
  const probes = value.probes.map((probe: unknown) => {
    if (!object(probe) || !isUUID(probe.id) || !label(probe.name) || !label(probe.prompt) ||
        !label(probe.category) || !expected.categories.includes(probe.category) || !counts(probe.counts)) {
      throw new DesktopDataError("invalid fingerprint probe")
    }
    return { id: probe.id, name: probe.name, category: probe.category, prompt: probe.prompt, counts: probe.counts }
  })
  return {
    model: value.model, documented_version: value.documented_version, endpoint: value.endpoint,
    plan_name: expected.planName, library_version: libraryVersion, samples_per_probe: expected.repeats,
    reference_samples_per_probe: value.reference_samples_per_probe, reference_samples: value.reference_samples,
    reference_batches: value.reference_batches,
    reference_source_version: value.reference_source_version,
    reference_consistency: categoryScores(value.reference_consistency, new Set(probes.map(probe => probe.category))), probes,
  }
}

export function parseFingerprintLibrary(value: unknown): FingerprintLibrary {
  const primary = parseFingerprintSnapshot(value)
  if (!object(value) || !Array.isArray(value.references) || !value.references.length) {
    throw new DesktopDataError("invalid fingerprint references")
  }
  const references = value.references.map(parseFingerprintSnapshot)
  const models = new Set(references.map(reference => reference.model))
  const sameProbes = references.every(reference => reference.library_version === primary.library_version &&
    reference.probes.every((probe, index) => probe.id === primary.probes[index].id))
  if (!sameProbes || models.size !== references.length || references[0].model !== primary.model) {
    throw new DesktopDataError("invalid fingerprint references")
  }
  const library: FingerprintLibrary = { ...primary, references }
  if (value.builtin_references !== undefined) {
    if (!Array.isArray(value.builtin_references)) throw new DesktopDataError("invalid built-in fingerprint references")
    const seenModels = new Set<string>()
    library.builtin_references = value.builtin_references.map((reference: unknown) => {
      if (!object(reference) || !label(reference.model) || !models.has(reference.model) || seenModels.has(reference.model) ||
          !whole(reference.reference_samples) || reference.reference_samples === 0 ||
          (reference.source_version !== primary.library_version &&
            !(primary.library_version === "4" && reference.source_version === "3"))) {
        throw new DesktopDataError("invalid built-in fingerprint reference")
      }
      seenModels.add(reference.model)
      return {
        model: reference.model, source_version: reference.source_version, reference_samples: reference.reference_samples,
      }
    })
  }
  const builtinPairs = value.builtin_pairs
  if (builtinPairs === undefined) return library
  if (!Array.isArray(builtinPairs)) throw new DesktopDataError("invalid built-in fingerprint pairs")

  const modelOrder = new Map(references.map((reference, index) => [reference.model, index]))
  const categories = new Set(primary.probes.map(probe => probe.category))
  const seen = new Set<string>()
  const parsed = builtinPairs.map((pair: unknown): FingerprintBuiltinPair => {
    if (!object(pair) || !label(pair.left_model) || !label(pair.right_model) || !score(pair.similarity) ||
        !Array.isArray(pair.category_similarity)) {
      throw new DesktopDataError("invalid built-in fingerprint pair")
    }
    const left = modelOrder.get(pair.left_model)
    const right = modelOrder.get(pair.right_model)
    const key = `${left}:${right}`
    if (left === undefined || right === undefined || left >= right || seen.has(key)) {
      throw new DesktopDataError("invalid built-in fingerprint pair models")
    }
    seen.add(key)
    return {
      left_model: pair.left_model, right_model: pair.right_model, similarity: pair.similarity,
      category_similarity: categoryScores(pair.category_similarity, categories),
    }
  })
  return { ...library, builtin_pairs: parsed }
}

export function parseFingerprintInspection(value: unknown): FingerprintInspection {
  if (!object(value) || value.schema_version !== 1 || !isUUID(value.report_id) ||
      (value.note !== undefined && !isFingerprintNote(value.note)) ||
      typeof value.compatible !== "boolean" || typeof value.official !== "boolean" ||
      typeof value.complete !== "boolean" || typeof value.recorded !== "boolean" ||
      typeof value.can_record !== "boolean" || !whole(value.valid_samples) || !object(value.probe_counts)) {
    throw new DesktopDataError("invalid fingerprint inspection")
  }
  const reference = parseFingerprintLibrary(value.reference)
  const recordedModel = value.recorded_model
  const invalidRecordedModel = recordedModel !== undefined && (!value.recorded ||
    typeof recordedModel !== "string" || !reference.references.some(item => item.model === recordedModel))
  if (invalidRecordedModel || (value.recorded && reference.library_version === "4" && recordedModel === undefined)) {
    throw new DesktopDataError("invalid recorded fingerprint model")
  }
  const probeCounts: Record<string, Counts> = {}
  for (const [id, valueCounts] of Object.entries(value.probe_counts)) {
    if (!reference.probes.some(probe => probe.id === id) || !counts(valueCounts)) {
      throw new DesktopDataError("invalid fingerprint sample counts")
    }
    probeCounts[id] = valueCounts
  }
  if (!Array.isArray(value.candidates)) {
    throw new DesktopDataError("invalid fingerprint candidates")
  }
  const complete = value.complete
  const expectedCategories = new Set(reference.probes.map(probe => probe.category))
  const models = new Set<string>()
  const candidates: FingerprintCandidate[] = value.candidates.map((candidate: unknown, index) => {
    if (!object(candidate) || !label(candidate.model) || models.has(candidate.model) ||
        !whole(candidate.rank) || candidate.rank < 1 || candidate.rank > index + 1 || !score(candidate.similarity) ||
        !whole(candidate.reference_samples) || candidate.reference_samples === 0 || !Array.isArray(candidate.category_similarity) ||
        (candidate.sampling_mode !== "thinking_disabled" && candidate.sampling_mode !== "reasoning_low" &&
          candidate.sampling_mode !== "standard") ||
        candidate.model === recordedModel ||
        !reference.references.some(item => item.model === candidate.model && item.reference_samples === candidate.reference_samples)) {
      throw new DesktopDataError("invalid fingerprint candidate")
    }
    models.add(candidate.model)
    return {
      model: candidate.model, rank: candidate.rank, similarity: candidate.similarity,
      reference_samples: candidate.reference_samples, sampling_mode: candidate.sampling_mode,
      category_similarity: categoryScores(candidate.category_similarity, expectedCategories, complete),
    }
  })
  return {
    report_id: value.report_id, compatible: value.compatible, official: value.official,
    ...(typeof value.note === "string" ? { note: value.note } : {}),
    complete: value.complete, recorded: value.recorded, can_record: value.can_record,
    // Released V1–V3 payloads could only record the primary model.
    ...(value.recorded ? { recorded_model: typeof recordedModel === "string" ? recordedModel : reference.model } : {}),
    valid_samples: value.valid_samples, probe_counts: probeCounts, candidates, reference,
  }
}
