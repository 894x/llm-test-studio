export type RadarScoreTier = "high" | "medium" | "low" | "critical"

export const RADAR_SCORE_RINGS = [45, 60, 75, 100] as const

export const RADAR_SCORE_TIERS: readonly { tier: RadarScoreTier; color: string }[] = [
  { tier: "high", color: "var(--outcome-pass)" },
  { tier: "medium", color: "var(--primary)" },
  { tier: "low", color: "var(--outcome-review)" },
  { tier: "critical", color: "var(--outcome-fail)" },
]

export function radarScoreTone(score: number): { tier: RadarScoreTier; color: string } {
  const displayed = Math.round(score * 10) / 10
  if (displayed >= 75) return RADAR_SCORE_TIERS[0]
  if (displayed >= 60) return RADAR_SCORE_TIERS[1]
  if (displayed >= 45) return RADAR_SCORE_TIERS[2]
  return RADAR_SCORE_TIERS[3]
}

export function radarWeightTone(weight: number, maxWeight: number): { fillOpacity: number; strokeOpacity: number } {
  const ratio = maxWeight > 0 ? Math.max(0, Math.min(1, weight / maxWeight)) : 1
  return {
    fillOpacity: Number((0.14 + 0.30 * ratio).toFixed(3)),
    strokeOpacity: Number((0.55 + 0.45 * ratio).toFixed(3)),
  }
}
