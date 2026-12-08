import type { ReportSummary } from "@/features/reports/data"
import type { FingerprintInspection } from "./data"

export function fingerprintReportJSON(report: ReportSummary, inspection: FingerprintInspection, watermark: string): Blob {
  const { reference } = inspection
  const document = {
    schema_version: 1,
    kind: "fingerprint",
    watermark: watermark.trim() || "rhzs",
    report: {
      id: report.id,
      run_id: report.run_id,
      generated_at: report.generated_at,
      run_status: report.run_status,
      model_name: report.model_name,
      channel_name: report.channel_name,
      ...(inspection.note ? { note: inspection.note } : {}),
    },
    fingerprint: {
      library_version: reference.library_version,
      compatible: inspection.compatible,
      complete: inspection.complete,
      valid_samples: inspection.valid_samples,
      target_samples: reference.probes.length * reference.samples_per_probe,
      total_probes: reference.probes.length,
      covered_probes: Object.values(inspection.probe_counts).filter(counts => counts.some(count => count > 0)).length,
      candidates: inspection.candidates,
      probe_counts: inspection.probe_counts,
    },
  }
  return new Blob([JSON.stringify(document, null, 2) + "\n"], { type: "application/json" })
}
