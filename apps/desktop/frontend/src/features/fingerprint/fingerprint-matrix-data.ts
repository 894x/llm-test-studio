import type { ReportSummary } from "@/features/reports/data"
import type { FingerprintInspection } from "./data"

export const fingerprintMatrixPageSize = 8
export const fingerprintMatrixSimilarityThreshold = 75
export type InspectFingerprint = (reportID: string, record: boolean) => Promise<FingerprintInspection>
export type FingerprintMatrixRow = { report: ReportSummary; inspection?: FingerprintInspection }

export async function readFingerprintMatrixRows(
  reports: ReportSummary[], version: string, inspect: InspectFingerprint, cached: FingerprintMatrixRow[] = [],
): Promise<FingerprintMatrixRow[]> {
  const previous = new Map(cached.map(row => [row.report.id, row.inspection]))
  const rows: FingerprintMatrixRow[] = []
  for (let start = 0; start < reports.length; start += fingerprintMatrixPageSize) {
    const batch = reports.slice(start, start + fingerprintMatrixPageSize)
    const results = await Promise.allSettled(batch.map(async report => previous.get(report.id) ?? inspect(report.id, false)))
    for (const [index, result] of results.entries()) {
      const report = batch[index]
      const inspection = result.status === "fulfilled" ? result.value : undefined
      const matches = inspection?.report_id === report.id && inspection.reference.library_version === version
      rows.push({ report, inspection: matches ? inspection : undefined })
    }
  }
  return rows
}
