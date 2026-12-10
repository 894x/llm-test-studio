import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip"
import { cn } from "@/lib/utils"
import { RADAR_SCORE_RINGS, radarScoreTone, radarWeightTone } from "./radar-weight"

export type RadarAxis = {
  id: string
  name: string
  value: number | null
  valueLabel: string
  meta?: string
  weight?: number
  description: string
}

export function RadarChart({ title, ariaLabel, scaleLabel, scaleSuffix = "", scope, axes, chartClassName, compact = false }: {
  title: string
  ariaLabel: string
  scaleLabel: string
  scaleSuffix?: string
  scope: string
  axes: RadarAxis[]
  chartClassName?: string
  compact?: boolean
}) {
  if (!axes.length) return null
  const totalWeight = axes.reduce((sum, axis) => sum + (axis.weight && axis.weight > 0 ? axis.weight : 0), 0)
  const weighted = totalWeight > 0 && axes.every(axis => (axis.weight ?? 0) > 0)
  const hasMeta = !compact && axes.some(axis => Boolean(axis.meta))
  const radius = Math.max(102, axes.length * 6)
  const labelOffset = hasMeta ? 36 : 30
  const center = compact
    ? { x: radius + 3, y: radius + 3 }
    : hasMeta
      ? { x: radius + 150, y: radius + 68 }
      : { x: radius + 140, y: radius + 52 }
  const height = compact ? center.y * 2 : hasMeta ? radius * 2 + 148 : radius * 2 + 116

  if (weighted) {
    return <WeightedPolarChart title={title} ariaLabel={ariaLabel} scaleLabel={scaleLabel} scaleSuffix={scaleSuffix}
      scope={scope} axes={axes} totalWeight={totalWeight} radius={radius} labelOffset={labelOffset}
      center={center} height={height} hasMeta={hasMeta} chartClassName={chartClassName} compact={compact} />
  }

  const point = (index: number, distance: number) => {
    const angle = -Math.PI / 2 + index * Math.PI * 2 / axes.length
    return { x: center.x + Math.cos(angle) * distance, y: center.y + Math.sin(angle) * distance }
  }
  const coordinates = (distance: number) => axes.map((_, index) => {
    const p = point(index, distance)
    return `${p.x},${p.y}`
  }).join(" ")
  const values = axes.map((item, index) => item.value === null ? null : point(index, radius * item.value / 100))
  const complete = axes.length >= 3 && values.every(value => value !== null)
  return <figure aria-label={title} className="min-w-0">
    {compact ? null : <figcaption className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="text-xs font-semibold">{title}</h3>
      <span className="text-[10px] text-muted-foreground">{scaleLabel}</span>
    </figcaption>}
    <TooltipProvider delayDuration={150}>
      <svg role={compact ? "img" : "group"} aria-label={ariaLabel} viewBox={`0 0 ${center.x * 2} ${height}`}
        className={cn("mx-auto block w-full", chartClassName ?? "max-h-[360px]")}>
        <desc>{compact ? `${scope} ${axes.map(axis => axis.description).join(". ")}` : scope}</desc>
        {[25, 50, 75, 100].map(rate => axes.length >= 3
          ? <polygon key={rate} points={coordinates(radius * rate / 100)} fill="none" stroke="var(--border-strong)" strokeWidth="0.7" />
          : <circle key={rate} cx={center.x} cy={center.y} r={radius * rate / 100} fill="none" stroke="var(--border-strong)" strokeWidth="0.7" />)}
        {axes.map((item, index) => {
          const edge = point(index, radius)
          return <line key={item.id} x1={center.x} y1={center.y} x2={edge.x} y2={edge.y} stroke="var(--border-strong)" strokeWidth="0.7" />
        })}
        {complete ? <polygon data-radar-area points={values.map(value => `${value!.x},${value!.y}`).join(" ")}
          fill="var(--primary)" fillOpacity="0.16" stroke="var(--primary)" strokeWidth="1.8" strokeLinejoin="round" />
          : values.map((value, index) => {
            const next = values[(index + 1) % values.length]
            if (!value || !next || values.length < 2 || (values.length === 2 && index === 1)) return null
            return <line key={index} x1={value.x} y1={value.y} x2={next.x} y2={next.y} stroke="var(--primary)" strokeWidth="1.8" />
          })}
        {compact ? null : [25, 50, 75, 100].map(rate => <text key={rate} x={center.x + 4} y={center.y - radius * rate / 100 + 10}
          fontSize="8" fill="var(--muted-foreground)">{rate}{scaleSuffix}</text>)}
        {axes.map((item, index) => {
          const value = values[index]
          if (compact) return value ? <circle key={item.id} data-radar-point cx={value.x} cy={value.y} r="4.5"
            fill="var(--primary)" stroke="var(--background)" strokeWidth="1.3" /> : null
          const label = point(index, radius + labelOffset)
          const lines = dimensionLabelLines(item.name)
          const anchor = Math.abs(label.x - center.x) < 1 ? "middle" : label.x > center.x ? "start" : "end"
          const labelY = label.y - (lines.length - 1) * 6 - (hasMeta ? 6 : 0)
          return <Tooltip key={item.id}>
            <TooltipTrigger asChild>
              <g tabIndex={0} role="img" aria-label={item.description} className="group outline-none">
                {value ? <circle data-radar-point cx={value.x} cy={value.y} r="3.5"
                  fill="var(--primary)" stroke="var(--background)" strokeWidth="1.3"
                  className="group-focus-visible:stroke-ring group-focus-visible:stroke-[3]" /> : null}
                <text x={label.x} y={labelY} textAnchor={anchor} fontSize="12"
                  fill="var(--muted-foreground)" className="group-focus-visible:fill-foreground group-focus-visible:underline">
                  {lines.map((line, lineIndex) => <tspan key={lineIndex} x={label.x} dy={lineIndex ? 12 : 0}>{line}</tspan>)}
                  <tspan x={label.x} dy="14" fill={value ? "var(--foreground)" : "var(--muted-foreground)"} fontWeight="600">{item.valueLabel}</tspan>
                  {item.meta ? <tspan x={label.x} dy="12" fontSize="10" fill="var(--muted-foreground)">{item.meta}</tspan> : null}
                </text>
              </g>
            </TooltipTrigger>
            <TooltipContent className="max-w-80 whitespace-normal [overflow-wrap:anywhere]">{item.description}</TooltipContent>
          </Tooltip>
        })}
      </svg>
    </TooltipProvider>
  </figure>
}

function WeightedPolarChart({
  title, ariaLabel, scaleLabel, scaleSuffix, scope, axes, totalWeight, radius, labelOffset, center, height, hasMeta, chartClassName, compact,
}: {
  title: string
  ariaLabel: string
  scaleLabel: string
  scaleSuffix: string
  scope: string
  axes: RadarAxis[]
  totalWeight: number
  radius: number
  labelOffset: number
  center: { x: number; y: number }
  height: number
  hasMeta: boolean
  chartClassName?: string
  compact: boolean
}) {
  const maxWeight = Math.max(...axes.map(axis => axis.weight ?? 0))
  const polar = (angle: number, distance: number) => ({
    x: center.x + Math.cos(angle) * distance,
    y: center.y + Math.sin(angle) * distance,
  })
  const sectorPath = (startAngle: number, endAngle: number, distance: number) => {
    const start = polar(startAngle, distance)
    const end = polar(endAngle, distance)
    const largeArc = endAngle - startAngle > Math.PI ? 1 : 0
    return `M ${center.x} ${center.y} L ${start.x} ${start.y} A ${distance} ${distance} 0 ${largeArc} 1 ${end.x} ${end.y} Z`
  }

  const sectors = buildWeightedSectors(axes, totalWeight, radius, maxWeight)
  const hasAnyValue = sectors.some(sector => sector.valueRadius !== null)

  return <figure aria-label={title} className="min-w-0">
    {compact ? null : <figcaption className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="text-xs font-semibold">{title}</h3>
      <span className="text-[10px] text-muted-foreground">{scaleLabel}</span>
    </figcaption>}
    <TooltipProvider delayDuration={150}>
      <svg role={compact ? "img" : "group"} aria-label={ariaLabel} viewBox={`0 0 ${center.x * 2} ${height}`}
        className={cn("mx-auto block w-full", chartClassName ?? "max-h-[360px]")}>
        <desc>{compact ? `${scope} ${axes.map(axis => axis.description).join(". ")}` : scope}</desc>
        {RADAR_SCORE_RINGS.map(rate => (
          <circle key={rate} data-radar-ring={rate} cx={center.x} cy={center.y} r={radius * rate / 100}
            fill="none" stroke="var(--border-strong)" strokeWidth="0.7" />
        ))}
        {axes.length > 1 ? sectors.map(({ axis, startAngle }) => {
          const edge = polar(startAngle, radius)
          return <line key={`div-${axis.id}`} x1={center.x} y1={center.y} x2={edge.x} y2={edge.y}
            stroke="var(--border-strong)" strokeWidth="0.7" />
        }) : null}
        {hasAnyValue ? <g data-radar-area>
          {sectors.map(({ axis, startAngle, endAngle, sweep, valueRadius, tone, scoreTone }) => {
            if (valueRadius === null || valueRadius <= 0 || !scoreTone) return null
            const fullCircle = sweep >= Math.PI * 2 - 1e-4
            return fullCircle
              ? <circle key={axis.id} data-radar-sector={axis.id} data-radar-tier={scoreTone.tier}
                  cx={center.x} cy={center.y} r={valueRadius}
                  fill={scoreTone.color} fillOpacity={tone.fillOpacity} stroke={scoreTone.color}
                  strokeOpacity={tone.strokeOpacity} strokeWidth={compact ? 1.2 : 1.4} />
              : <path key={axis.id} data-radar-sector={axis.id} data-radar-tier={scoreTone.tier}
                  d={sectorPath(startAngle, endAngle, valueRadius)}
                  fill={scoreTone.color} fillOpacity={tone.fillOpacity} stroke={scoreTone.color}
                  strokeOpacity={tone.strokeOpacity} strokeWidth={compact ? 1.1 : 1.4} strokeLinejoin="round" />
          })}
        </g> : null}
        {compact ? null : RADAR_SCORE_RINGS.map(rate => (
          <text key={rate} x={center.x + 4} y={center.y - radius * rate / 100 + 10}
            fontSize="8" fill="var(--muted-foreground)">{rate}{scaleSuffix}</text>
        ))}
        {compact ? null : sectors.map(({ axis, startAngle, endAngle, midAngle, sweep, valueRadius, tone, scoreTone }) => {
          const tickStart = polar(midAngle, radius + 3)
          const tickEnd = polar(midAngle, radius + 8)
          const label = polar(midAngle, radius + labelOffset)
          const lines = dimensionLabelLines(axis.name)
          const cos = Math.cos(midAngle)
          const anchor = Math.abs(cos) < 0.25 ? "middle" : cos > 0 ? "start" : "end"
          const labelY = label.y - (lines.length - 1) * 6 - (hasMeta ? 6 : 0)
          const marker = valueRadius === null ? null : polar(midAngle, valueRadius)
          const fullCircle = sweep >= Math.PI * 2 - 1e-4
          const accent = scoreTone?.color ?? "var(--border-strong)"
          return <Tooltip key={axis.id}>
            <TooltipTrigger asChild>
              <g tabIndex={0} role="img" aria-label={axis.description} className="group outline-none">
                {fullCircle
                  ? <circle cx={center.x} cy={center.y} r={radius} fill="transparent" />
                  : <path d={sectorPath(startAngle, endAngle, radius)} fill="transparent"
                      className="group-hover:fill-primary/[0.06] group-focus-visible:stroke-ring group-focus-visible:stroke-[2]" />}
                <line x1={tickStart.x} y1={tickStart.y} x2={tickEnd.x} y2={tickEnd.y}
                  stroke={accent} strokeOpacity={scoreTone ? tone.strokeOpacity : 0.8} strokeWidth="1" />
                {marker && scoreTone ? <circle data-radar-point cx={marker.x} cy={marker.y} r="3"
                  fill={scoreTone.color} fillOpacity={tone.strokeOpacity} stroke="var(--background)" strokeWidth="1.2"
                  className="group-focus-visible:stroke-ring group-focus-visible:stroke-[2.5]" /> : null}
                <text x={label.x} y={labelY} textAnchor={anchor} fontSize="12"
                  fill="var(--muted-foreground)" className="group-focus-visible:fill-foreground group-focus-visible:underline">
                  {lines.map((line, lineIndex) => <tspan key={lineIndex} x={label.x} dy={lineIndex ? 12 : 0}>{line}</tspan>)}
                  <tspan x={label.x} dy="14" fill={marker ? "var(--foreground)" : "var(--muted-foreground)"} fontWeight="600">{axis.valueLabel}</tspan>
                  {axis.meta ? <tspan x={label.x} dy="12" fontSize="10" fill="var(--muted-foreground)">{axis.meta}</tspan> : null}
                </text>
              </g>
            </TooltipTrigger>
            <TooltipContent className="max-w-80 whitespace-normal [overflow-wrap:anywhere]">{axis.description}</TooltipContent>
          </Tooltip>
        })}
      </svg>
    </TooltipProvider>
  </figure>
}


function buildWeightedSectors(axes: RadarAxis[], totalWeight: number, radius: number, maxWeight: number) {
  let cursor = -Math.PI / 2
  return axes.map(axis => {
    const weight = axis.weight ?? 0
    const sweep = (weight / totalWeight) * Math.PI * 2
    const startAngle = cursor
    const endAngle = cursor + sweep
    const midAngle = (startAngle + endAngle) / 2
    cursor = endAngle
    const valueRadius = axis.value === null ? null : Math.max(0, Math.min(100, axis.value)) * radius / 100
    const tone = radarWeightTone(weight, maxWeight)
    const scoreTone = axis.value === null ? undefined : radarScoreTone(axis.value)
    return { axis, weight, startAngle, endAngle, midAngle, sweep, valueRadius, tone, scoreTone }
  })
}

function dimensionLabelLines(value: string): string[] {
  const lineLength = 14
  const words = value.split(/(?<=[-_ ])/u)
  const lines: string[] = []
  for (const word of words) {
    const last = lines.length - 1
    if (last >= 0 && lines[last].length + word.length <= lineLength) lines[last] += word
    else lines.push(word)
  }
  const wrapped = lines.flatMap(line => Array.from(line).reduce<string[]>((parts, character, index) => {
    if (index % lineLength === 0) parts.push("")
    parts[parts.length - 1] += character
    return parts
  }, []))
  return wrapped.length > 3 ? [...wrapped.slice(0, 2), `${wrapped[2].slice(0, lineLength - 1)}…`] : wrapped
}
