import { useId } from "react"
import { useTranslation } from "react-i18next"
import DownloadIcon from "lucide-react/dist/esm/icons/download.mjs"
import { Button } from "@/components/ui/button"
import { Field, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip"
import type { ReportExportFormat } from "./data"

const reportExportFormats = ["json", "html", "png", "pdf"] as const

type ReportExportControlsProps = {
  watermark: string
  onWatermarkChange: (value: string) => void
  exporting: ReportExportFormat | "copy" | ""
  error: string
  disabled?: boolean
  formats?: readonly ReportExportFormat[]
  onExport: (format: ReportExportFormat) => Promise<void>
  onCopyPNG?: () => Promise<void>
}

export function ReportExportControls({
  watermark, onWatermarkChange, exporting, error, disabled = false,
  formats = reportExportFormats, onExport, onCopyPNG,
}: ReportExportControlsProps) {
  const { t } = useTranslation("reports")
  const watermarkID = useId()
  return <>
    <div className="grid grid-cols-2 gap-2 px-4 py-3" aria-label={t("inspector.exportAria")}>
      <Field className="col-span-2 block space-y-1">
        <FieldLabel htmlFor={watermarkID}>{t("inspector.watermark")}</FieldLabel>
        <Input id={watermarkID} value={watermark} maxLength={64} disabled={Boolean(exporting)} onChange={event => onWatermarkChange(event.target.value)} placeholder="rhzs" />
      </Field>
      {formats.map(format => <Button key={format} variant="outline" size="sm" disabled={disabled || Boolean(exporting)} onClick={() => void onExport(format)}>{exporting === format ? t("inspector.generating") : format.toUpperCase()}</Button>)}
      {onCopyPNG ? <Button className="col-span-2" variant="outline" size="sm" disabled={disabled || Boolean(exporting)} onClick={() => void onCopyPNG()}>{t(exporting === "copy" ? "inspector.copying" : "inspector.copyPng")}</Button> : null}
    </div>
    {error ? <div role="alert" className="px-4 pb-3 text-[11px] text-destructive">{error}</div> : null}
  </>
}

export function ReportExportPopover(props: ReportExportControlsProps) {
  const { t } = useTranslation("reports")
  const label = t("inspector.exportAria")
  return <Popover>
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <Button variant="secondary" size="icon-sm" aria-label={label} disabled={props.disabled}>
              <DownloadIcon aria-hidden="true" />
            </Button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent>{label}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
    <PopoverContent align="end" aria-label={label} className="w-80 max-w-[calc(100vw/var(--interface-zoom,1)-32px)]">
      <h2 className="px-4 pt-3 text-sm font-semibold">{label}</h2>
      <ReportExportControls {...props} />
    </PopoverContent>
  </Popover>
}
