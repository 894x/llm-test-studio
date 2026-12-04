import type { ReactNode } from "react"
import { cn } from "@/lib/utils"

export function ReportExportHeader({ title, children }: { title: string; children: ReactNode }) {
  return <header className="px-4 py-3">
    <h1 className="text-lg font-semibold tracking-tight">{title}</h1>
    {children}
  </header>
}

export function ReportExportWatermark({ watermark, className }: { watermark: string; className?: string }) {
  const label = watermark.trim() || "rhzs"
  return <div
    aria-hidden="true"
    data-report-watermark
    className={cn("pointer-events-none absolute inset-0 grid grid-cols-2 content-around overflow-hidden", className)}
  >
    {Array.from({ length: 8 }, (_, index) =>
      <span key={index} className="-rotate-12 text-center text-4xl font-semibold text-muted-foreground/15">
        {label}
      </span>,
    )}
  </div>
}
