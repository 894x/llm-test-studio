import { DesktopDataError } from "@/app/data-error"
import type { ProtocolID } from "@/features/catalog/protocols"

export const COMPARISON_PROTOCOLS = ["openai-chat", "openai-responses", "anthropic-messages"] as const
export type ComparisonProtocol = typeof COMPARISON_PROTOCOLS[number]

export function isComparisonProtocol(value: unknown): value is ComparisonProtocol {
  return COMPARISON_PROTOCOLS.some(protocol => protocol === value)
}

export function canCompareProtocols(protocol: ProtocolID) {
  return isComparisonProtocol(protocol)
}

export interface ProtocolPreviewTarget {
  protocol: ComparisonProtocol
  cases: number
  skipped_cases?: number
  requests: number | null
  available: boolean
  skipped?: boolean
  missing_item?: string
}

export interface ProtocolComparisonPreview {
  targets: ProtocolPreviewTarget[]
}

export function runnableComparisonProtocols(preview: ProtocolComparisonPreview | undefined): ComparisonProtocol[] {
  return preview?.targets.filter(target => target.available).map(target => target.protocol) ?? []
}

export function canStartProtocolComparison(preview: ProtocolComparisonPreview | undefined): boolean {
  return Boolean(preview?.targets.every(target => target.available || target.skipped) && runnableComparisonProtocols(preview).length >= 2)
}

export function parseProtocolComparisonPreview(value: unknown): ProtocolComparisonPreview {
  const invalid = () => new DesktopDataError("Invalid protocol comparison preview")
  if (!isRecord(value) || !Array.isArray(value.targets) || value.targets.length !== COMPARISON_PROTOCOLS.length) throw invalid()
  const targets = value.targets.map((target, index): ProtocolPreviewTarget => {
    if (!isRecord(target) || target.protocol !== COMPARISON_PROTOCOLS[index] ||
      !isCount(target.cases) || (target.requests !== null && !isCount(target.requests)) ||
      (target.skipped_cases !== undefined && !isCount(target.skipped_cases)) ||
      (target.skipped !== undefined && typeof target.skipped !== "boolean") ||
      (target.skipped === true && (target.available || target.cases !== 0 || target.requests !== null || target.missing_item !== undefined)) ||
      typeof target.available !== "boolean" || (target.missing_item !== undefined && typeof target.missing_item !== "string")) throw invalid()
    return { protocol: COMPARISON_PROTOCOLS[index], cases: target.cases, requests: target.requests, available: target.available,
      ...(target.skipped_cases === undefined ? {} : { skipped_cases: target.skipped_cases }),
      ...(target.skipped === true ? { skipped: true } : {}),
      ...(target.missing_item ? { missing_item: target.missing_item } : {}) }
  })
  return { targets }
}

export function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}
