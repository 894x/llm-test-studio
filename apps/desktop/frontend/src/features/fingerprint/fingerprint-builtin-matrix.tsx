import { useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { RadarChart } from "@/components/ui/radar-chart"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import type { FingerprintBuiltinPair, FingerprintLibrary } from "./data"
import { FingerprintWeightLegend } from "./fingerprint-comparison"
import { FingerprintMatrixDetail } from "./fingerprint-matrix-detail"
import { FingerprintMatrixScoreCell, fingerprintMatrixRadarSize } from "./fingerprint-matrix-score-cell"
import { fingerprintCategoryWeights, formatFingerprintCategoryWeight } from "./fingerprint-provenance"

const pairKey = (left: string, right: string) => JSON.stringify([left, right])

export function FingerprintBuiltinMatrix({ active, library }: { active: boolean; library: FingerprintLibrary }) {
  const { t, i18n } = useTranslation("shell", { keyPrefix: "fingerprint" })
  const [selection, setSelection] = useState<string>()
  const [hovered, setHovered] = useState<{ left?: string; right?: string }>()
  const [focused, setFocused] = useState<{ left: string; right: string }>()
  const trigger = useRef<HTMLButtonElement>(null)
  const pairs = new Map<string, FingerprintBuiltinPair>()
  const highestByModel = new Map<string, number>()
  for (const pair of library.builtin_pairs ?? []) {
    const { left_model: left, right_model: right } = pair
    pairs.set(pairKey(left, right), pair)
    pairs.set(pairKey(right, left), { ...pair, left_model: right, right_model: left })
    const rounded = Math.round(pair.similarity * 10)
    highestByModel.set(left, Math.max(highestByModel.get(left) ?? -1, rounded))
    highestByModel.set(right, Math.max(highestByModel.get(right) ?? -1, rounded))
  }
  const references = library.references.filter(reference => highestByModel.has(reference.model))
  const bundled = new Map(library.builtin_references?.map(reference => [reference.model, reference]))
  const selected = selection === undefined ? undefined : pairs.get(selection)
  const highlighted = hovered ?? focused
  const weights = fingerprintCategoryWeights(library.probes)
  const score = (value: number) => value.toLocaleString(i18n.resolvedLanguage, { maximumFractionDigits: 1 })

  function highlight(left?: string, right?: string) {
    const row = left !== undefined && left === highlighted?.left
    const column = right !== undefined && right === highlighted?.right
    return {
      "data-crosshair": row || column || undefined,
      "data-intersection": (row && column) || undefined,
      onMouseEnter: () => setHovered({ left, right }),
    }
  }

  function radar(pair: FingerprintBuiltinPair) {
    const title = t("matrix.pairTitle", { left: pair.left_model, right: pair.right_model })
    const axes = pair.category_similarity.map(({ category, score: value }) => {
      const name = t(`categories.${category}`)
      const valueLabel = score(value)
      const weightInfo = weights.get(category)
      const { detail } = formatFingerprintCategoryWeight(weightInfo, t, i18n.resolvedLanguage)
      return {
        id: category, name, value, valueLabel, weight: weightInfo?.total,
        description: [name, detail, `${valueLabel} / 100`].filter(Boolean).join(" · "),
      }
    })
    return <RadarChart title={title} ariaLabel={title}
      scope={t("matrix.pairScope")} scaleLabel={t("radarScale")} axes={axes}
      compact chartClassName={fingerprintMatrixRadarSize} />
  }

  return <>
    <FingerprintWeightLegend probes={library.probes} />
    {references.length < 2 ? <p role="status" className="text-xs text-muted-foreground">{t("matrix.noBuiltinPairs")}</p>
      : <ScrollArea className="flex-1">
        <Table aria-label={t("matrix.builtinMode")} className="fingerprint-matrix w-max min-w-full text-xs"
          onMouseLeave={() => setHovered(undefined)}
          onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(undefined) }}>
          <TableHeader><TableRow>
            <TableHead scope="col" className="sticky left-0 z-10 min-w-32" onMouseEnter={() => setHovered(undefined)}>
              {t("referenceModel")}
            </TableHead>
            {references.map(({ model }) => {
              const baseline = bundled.get(model)
              return <TableHead key={model} scope="col" {...highlight(undefined, model)}
                className="w-40 min-w-40 max-w-40 text-center whitespace-normal [overflow-wrap:anywhere]">
                {model}
                {baseline ? <span className="block font-normal tabular-nums text-muted-foreground">
                  {t("matrix.builtinBaseline", { version: baseline.source_version, count: baseline.reference_samples })}
                </span> : null}
              </TableHead>
            })}
          </TableRow></TableHeader>
          <TableBody>{references.map(({ model: left }) => <TableRow key={left}>
            <TableHead scope="row" {...highlight(left)} className="sticky left-0 z-10 h-auto bg-background text-xs
              whitespace-normal [overflow-wrap:anywhere]">{left}</TableHead>
            {references.map(({ model: right }) => {
              const key = pairKey(left, right)
              const pair = pairs.get(key)
              if (!pair) return <TableCell key={right} {...highlight(left, right)}
                className="h-40 text-center text-muted-foreground">—</TableCell>
              const formattedScore = score(pair.similarity)
              const rounded = Math.round(pair.similarity * 10)
              const highest = rounded === highestByModel.get(left)
              const pairHighlighted = highest || rounded === highestByModel.get(right)
              return <TableCell key={right} {...highlight(left, right)} data-row-winner={highest || undefined}
                data-pair-highlighted={pairHighlighted || undefined}
                className="h-40 p-0 data-[pair-highlighted=true]:[&>div]:bg-outcome-pass/10">
                <FingerprintMatrixScoreCell score={`${formattedScore} / 100`} highlight={pairHighlighted ? "pass" : undefined}
                  label={t("matrix.openPair", { left, right, score: formattedScore })}
                  description={pairHighlighted ? t(highest ? "matrix.rowHighest" : "matrix.mirroredHighest", { model: right }) : undefined}
                  onFocus={() => setFocused({ left, right })} onOpen={element => {
                    trigger.current = element
                    setSelection(key)
                  }}>
                  {radar(pair)}
                </FingerprintMatrixScoreCell>
              </TableCell>
            })}
          </TableRow>)}</TableBody>
        </Table>
      </ScrollArea>}
    <FingerprintMatrixDetail active={active} trigger={trigger} onClose={() => setSelection(undefined)}
      detail={selected ? {
        title: t("matrix.pairTitle", { left: selected.left_model, right: selected.right_model }),
        scoreLabel: t("similarityLabel"), similarity: selected.similarity,
        scope: t("matrix.pairScope"),
        scores: selected.category_similarity.map(({ category, score: value }) => {
          const weightInfo = weights.get(category)
          const { meta, detail: weightDetail } = formatFingerprintCategoryWeight(weightInfo, t, i18n.resolvedLanguage)
          return { category, score: value, weight: weightInfo?.total, meta, weightDetail }
        }),
      } : undefined} />
  </>
}
