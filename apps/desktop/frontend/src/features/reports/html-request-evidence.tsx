import { useTranslation } from "react-i18next"
import type { JSONValue } from "@/features/protocols/types"
import { archivedStreamEvents, type ReportDetail, type ReportResult } from "./data"

const summaryClass = "cursor-pointer rounded-sm py-1 text-xs [overflow-wrap:anywhere] focus-visible:outline-2 focus-visible:outline-ring"

export function HTMLRequestEvidence({ reports }: { reports: readonly ReportDetail[] }) {
  const { t } = useTranslation("reports")
  return <section className="max-w-[100vw] space-y-2 border-t p-4" aria-label={t("export.evidence.title")} data-report-request-evidence>
    <h2 className="text-sm font-semibold">{t("export.evidence.title")}</h2>
    <p className="text-xs text-muted-foreground">{t("export.evidence.archiveNote")}</p>
    {reports.map(detail => {
      if (detail.source === "quick_performance") {
        return <p key={detail.performance.report_id} className="text-xs text-muted-foreground">
          {detail.performance.model_id} · {t("export.evidence.noRequests")}
        </p>
      }
      const { report, entries, unassigned_request_results: unassigned } = detail
      return <details key={report.id}>
        <summary className={summaryClass}>{report.channel.name} · {report.model.name} · {report.protocol} · {report.id}</summary>
        <div className="space-y-2 pl-4">
          {entries.map(entry => entry.cases.map(testCase => testCase.request_results.map(result =>
            <ArchivedRequest key={result.id} result={result} label={`${entry.name} · ${testCase.name}`} />
          )))}
          {unassigned.map(result => <ArchivedRequest key={result.id} result={result} label={t("export.evidence.unassigned")} />)}
          {!detail.request_results.length ? <p className="text-xs text-muted-foreground">{t("export.evidence.noRequests")}</p> : null}
        </div>
      </details>
    })}
  </section>
}

function ArchivedRequest({ result, label }: { result: ReportResult; label: string }) {
  const { t } = useTranslation("reports")
  const observation = result.observation
  return <details>
    <summary className={summaryClass}>{label} · <code>{result.request_id ?? result.id}</code></summary>
    <div className="space-y-3 pl-4">
      {observation?.exchanges.length ? observation.exchanges.map((exchange, index) => {
        const events = exchange[archivedStreamEvents]
        return <div key={index} className="space-y-2">
          <p className="font-mono text-xs [overflow-wrap:anywhere]">
            {exchange.step} · {exchange.method} {exchange.path}
            {exchange.http_status !== undefined ? ` · HTTP ${exchange.http_status}` : ""}
          </p>
          <EvidenceBody label={t("protocolDesign.request")} value={exchange.request_body} />
          <EvidenceBody label={t(events?.length ? "export.evidence.assembledResponse" : "export.evidence.response")} value={exchange.response} />
          {events?.length ? <EvidenceBody label={t("export.evidence.streamEvents")} value={events} /> : null}
        </div>
      }) : <>
        {observation?.http_status !== undefined ? <p className="font-mono text-xs">HTTP {observation.http_status}</p> : null}
        <EvidenceBody label={t("protocolDesign.request")} />
        <EvidenceBody label={t("export.evidence.response")} value={observation?.response} />
      </>}
    </div>
  </details>
}

function EvidenceBody({ label, value }: { label: string; value?: JSONValue }) {
  const { t } = useTranslation("reports")
  if (value === undefined) {
    return <p className="text-xs text-muted-foreground">{label} · {t("export.evidence.notRecorded")}</p>
  }
  return <details>
    <summary className={summaryClass}>{label}</summary>
    <pre tabIndex={0} aria-label={label} className="max-h-80 overflow-auto whitespace-pre-wrap rounded-md bg-muted p-2 font-mono text-xs [overflow-wrap:anywhere]">
      {JSON.stringify(value, null, 2)}
    </pre>
  </details>
}
