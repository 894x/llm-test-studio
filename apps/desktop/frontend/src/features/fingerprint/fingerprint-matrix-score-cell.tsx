import type { ReactNode } from "react"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

export const fingerprintMatrixRadarSize = "size-34"

export function FingerprintMatrixScoreCell({ children, score, highlighted, label, description, onFocus, onOpen }: {
  children: ReactNode
  score: string
  highlighted: boolean
  label?: string
  description?: string
  onFocus?: () => void
  onOpen?: (trigger: HTMLButtonElement) => void
}) {
  const badge = <span data-highlighted={highlighted || undefined} className={cn(
    "absolute bottom-1 left-1 inline-flex h-6 items-center whitespace-nowrap rounded-md px-2 font-semibold tabular-nums",
    highlighted ? "bg-outcome-pass/15 text-outcome-pass" : "bg-background",
  )}>{score}</span>

  return <div className="relative flex min-h-40 justify-center pt-0.5">
    {children}
    {onOpen ? <Button variant="ghost" size="xs" aria-haspopup="dialog"
      className="absolute inset-0 h-full w-full rounded-none hover:bg-transparent"
      aria-label={label} aria-description={description} onFocus={onFocus}
      onClick={event => onOpen(event.currentTarget)}>{badge}</Button> : badge}
  </div>
}
