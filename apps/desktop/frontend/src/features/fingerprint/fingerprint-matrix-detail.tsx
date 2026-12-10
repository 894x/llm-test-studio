import { useRef, type RefObject } from "react"
import { useTranslation } from "react-i18next"
import { Button } from "@/components/ui/button"
import { RadarChart } from "@/components/ui/radar-chart"
import { radarScoreTone } from "@/components/ui/radar-weight"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet"

export function FingerprintMatrixDetail({ active, detail, trigger, onClose }: {
  active: boolean
  detail?: {
    title: string
    similarity: number
    scoreLabel: string
    baseline?: string
    scope: string
    scores: { category: string; score: number | null; weight?: number; meta?: string; weightDetail?: string }[]
    onShowReport?: () => void
  }
  trigger: RefObject<HTMLButtonElement | null>
  onClose: () => void
}) {
  const { t, i18n } = useTranslation("shell", { keyPrefix: "fingerprint" })
  const title = useRef<HTMLHeadingElement>(null)
  const afterClose = useRef<(() => void) | undefined>(undefined)
  const formatScore = (value: number) => value.toLocaleString(i18n.resolvedLanguage, { maximumFractionDigits: 1 })
  const axes = detail?.scores.map(({ category, score, weight, meta, weightDetail }) => {
    const name = t(`categories.${category}`)
    const meaning = t(`categoryMeanings.${category}`)
    const valueLabel = score === null ? "—" : formatScore(score)
    const scoreText = score === null ? t("noCategoryResponses") : `${valueLabel} / 100`
    const description = [name, weightDetail, scoreText, meaning].filter(Boolean).join(" · ")
    const scoreTone = score === null ? undefined : radarScoreTone(score)
    return { id: category, name, value: score, valueLabel, weight, meta, scoreTone, meaning, scoreText, description }
  }) ?? []

  return <Sheet open={active && Boolean(detail)} onOpenChange={open => { if (!open) onClose() }}>
    <SheetContent side="center" className="max-w-4xl gap-0"
      onOpenAutoFocus={event => { event.preventDefault(); title.current?.focus() }}
      onCloseAutoFocus={event => {
        event.preventDefault()
        const action = afterClose.current
        afterClose.current = undefined
        if (active && action) action()
        else if (active) trigger.current?.focus()
      }}>
      {detail ? <>
        <SheetHeader className="shrink-0 pr-12">
          <SheetTitle ref={title} tabIndex={-1} className="outline-none [overflow-wrap:anywhere]">{detail.title}</SheetTitle>
          <SheetDescription className="tabular-nums">
            {detail.scoreLabel} · {formatScore(detail.similarity)} / 100
            {detail.baseline ? <span className="block">{detail.baseline}</span> : null}
          </SheetDescription>
        </SheetHeader>
        <ScrollArea contentWidth="viewport" className="min-h-0 flex-1">
          <div className="grid items-start gap-5 px-4 pb-4 md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <div className="min-w-0 space-y-2">
              <RadarChart title={t("matrix.pairRadar")} ariaLabel={t("matrix.pairRadar")} scope={detail.scope}
                scaleLabel={t("radarScale")} axes={axes} chartClassName="max-h-[380px]" />
              <p className="text-xs text-muted-foreground">{detail.scope}</p>
            </div>
            <section aria-label={t("matrix.dimensionMeanings")} className="min-w-0 space-y-2">
              <h3 className="text-xs font-semibold">{t("matrix.dimensionMeanings")}</h3>
              <dl className="space-y-2 text-xs">
                {axes.map(axis => <div key={axis.id}>
                  <dt className="flex flex-wrap items-baseline justify-between gap-x-2 font-medium">
                    <span className="inline-flex flex-wrap items-baseline gap-x-1.5">
                      <span>{axis.name}</span>
                      {axis.meta ? <span className="font-normal tabular-nums text-muted-foreground">{axis.meta}</span> : null}
                    </span>
                    <span className="inline-flex items-center gap-1.5 tabular-nums text-muted-foreground">
                      {axis.scoreTone ? <span aria-hidden="true" className="inline-block size-2 shrink-0 rounded-full"
                        style={{ backgroundColor: axis.scoreTone.color }} /> : null}
                      <span>{axis.scoreText}</span>
                    </span>
                  </dt>
                  <dd className="text-muted-foreground">{axis.meaning}</dd>
                </div>)}
              </dl>
            </section>
          </div>
        </ScrollArea>
        {detail.onShowReport ? <SheetFooter className="shrink-0 items-end pt-0">
          <Button type="button" variant="secondary" size="sm" onClick={() => {
            afterClose.current = detail.onShowReport
            onClose()
          }}>{t("matrix.openProbeDetails")}</Button>
        </SheetFooter> : null}
      </> : null}
    </SheetContent>
  </Sheet>
}
