import { cn } from "@/lib/utils"
import type { MatrixStatus } from "./case-matrix-data"

export function CaseMatrixStatusLabel({ status, label }: { status: MatrixStatus; label: string }) {
  return <span data-case-matrix-status={status} className={cn(
    "inline-grid min-h-[22px] min-w-[2.5rem] place-items-center rounded-md px-1.5 py-0.5 text-center text-[11px] font-medium leading-none",
    status === "passed" ? "bg-outcome-pass/15 text-outcome-pass" :
      status === "failed" ? "bg-outcome-fail/15 text-outcome-fail" :
      status === "indeterminate" ? "bg-outcome-review/15 text-outcome-review" : "bg-surface-control text-muted-foreground",
  )}>{label}</span>
}
