import { useTranslation } from "react-i18next"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Spinner } from "@/components/ui/spinner"
import type { FingerprintInspection } from "./data"
import { FingerprintComparisonChart, FingerprintComparisonSummary } from "./fingerprint-comparison"
import type { useFingerprintInspection } from "./use-fingerprint-inspection"

export function FingerprintReportBody({ result, pending, retry }: ReturnType<typeof useFingerprintInspection>) {
  const { t } = useTranslation("shell", { keyPrefix: "fingerprint" })

  return <ScrollArea contentWidth="viewport" className="min-h-0 flex-1">
    <div className="@container w-full max-w-5xl space-y-4 px-4 py-3">
      <Button size="sm" variant="secondary" aria-disabled={pending} onClick={retry}>
        {pending ? <Spinner /> : null}{t("recompare")}
      </Button>
      {result === "error" ? <Alert variant="destructive">
        <AlertDescription>{t("inspectError")}</AlertDescription>
      </Alert> : result ? <FingerprintReportContent inspection={result} /> :
        <p role="status" className="text-xs text-muted-foreground">{t("loadingComparison")}</p>}
    </div>
  </ScrollArea>
}

export function FingerprintReportContent({ inspection }: { inspection: FingerprintInspection }) {
  const { t } = useTranslation("shell", { keyPrefix: "fingerprint" })
  const { t: tq } = useTranslation("quickTest")
  return <>
    {inspection.note ? <dl className="min-w-0 space-y-1 text-xs">
      <dt className="font-medium">{tq("fingerprint.note")}</dt>
      <dd className="whitespace-pre-wrap [overflow-wrap:anywhere]">{inspection.note}</dd>
    </dl> : null}
    <FingerprintComparisonSummary inspection={inspection} />
    {inspection.candidates.length ? <section aria-label={t("categoryComparisonTitle")} className="space-y-2.5">
      <h2 className="text-sm font-semibold">{t("categoryComparisonTitle")}</h2>
      <ol role="list" className="grid min-w-0 grid-cols-1 gap-4 @min-[46rem]:grid-cols-2">
        {inspection.candidates.map(candidate => <li key={candidate.model} className="min-w-0">
          <FingerprintComparisonChart snapshot={inspection.reference} inspection={inspection} candidate={candidate} ranked />
        </li>)}
      </ol>
      <p className="text-xs text-muted-foreground">{t(inspection.complete ? "channelRadarScope" : "partialRadarScope")}</p>
    </section> : null}
  </>
}
