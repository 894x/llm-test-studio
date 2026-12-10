import TriangleAlertIcon from "lucide-react/dist/esm/icons/triangle-alert.mjs"
import type { ReactNode } from "react"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

export const fingerprintMatrixRadarSize = "size-[152px]"

export function FingerprintMatrixScoreCell({ children, score, highlight, label, description, onFocus, onOpen }: {
  children: ReactNode
  score: string
  highlight?: "pass" | "warning"
  label?: string
  description?: string
  onFocus?: () => void
  onOpen?: (trigger: HTMLButtonElement) => void
}) {
  const badge = <span data-highlighted={Boolean(highlight) || undefined} title={highlight === "warning" && !onOpen ? description : undefined}
    className={cn(
      "pointer-events-none absolute bottom-1 left-1 z-10 inline-flex h-5.5 items-center gap-1 whitespace-nowrap rounded-md px-1.5 text-[11px] font-semibold tabular-nums shadow-xs backdrop-blur-[2px]",
      highlight === "warning" && "bg-warning-soft/90 text-warning-strong",
      highlight === "pass" && "bg-outcome-pass/20 text-outcome-pass",
      !highlight && "bg-surface-glass/90 text-foreground",
    )}>
    {highlight === "warning" ? <TriangleAlertIcon aria-hidden="true" className="size-3" /> : null}
    {score}
  </span>

  return <div className="relative flex h-40 items-center justify-center p-1">
    {children}
    {onOpen ? <Button variant="ghost" size="xs" aria-haspopup="dialog"
      className="absolute inset-0 h-full w-full rounded-none hover:bg-transparent"
      aria-label={label} aria-description={description} onFocus={onFocus}
      onClick={event => onOpen(event.currentTarget)}>{badge}</Button> : badge}
  </div>
}
