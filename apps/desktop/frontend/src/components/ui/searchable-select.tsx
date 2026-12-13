import { useCallback, useId, useMemo, useRef, useState, type AriaAttributes, type ReactNode } from "react"
import { Combobox } from "@base-ui/react/combobox"
import CheckIcon from "lucide-react/dist/esm/icons/check.mjs"
import ChevronDownIcon from "lucide-react/dist/esm/icons/chevron-down.mjs"
import { useTranslation } from "react-i18next"
import { cn } from "@/lib/utils"
import { ScrollAreaRoot, ScrollAreaViewport, ScrollBar } from "./scroll-area"
import { useFloatingPortalContainer } from "./use-floating-portal-container"
import { useTransientOverlay } from "./use-transient-overlay"

export type SelectOption = { value: string; label: string; disabled?: boolean; icon?: ReactNode }

export function SearchableSelect({ value, onValueChange, options, disabled, id, className, placeholder, showSelectedTitle, trailing, renderOptionPreview, ...aria }: AriaAttributes & {
  value: string
  onValueChange: (value: string) => void
  options: SelectOption[]
  disabled?: boolean
  id?: string
  className?: string
  placeholder?: string
  showSelectedTitle?: boolean
  trailing?: ReactNode
  renderOptionPreview?: (value: string) => ReactNode
}) {
  const { t } = useTranslation("common")
  const container = useRef<HTMLDivElement>(null)
  const portalContainer = useFloatingPortalContainer(container)
  const selectedOption = options.find(option => option.value === value)
  const selected = selectedOption ? value : null
  const [highlighted, setHighlighted] = useState<string>()
  const previewID = useId()
  const overlay = useTransientOverlay({ onDismiss: () => setHighlighted(undefined) })
  const preview = overlay.open && highlighted !== undefined ? renderOptionPreview?.(highlighted) : null
  const items = useMemo(() => options.map(option => option.value), [options])
  const itemToStringLabel = useCallback((id: string) => options.find(option => option.value === id)?.label ?? "", [options])
  return <div ref={container} className={cn("min-w-0 w-full", className)}>
    <Combobox.Root items={items} value={selected} disabled={disabled} openOnInputClick
      open={overlay.open} onOpenChange={open => { if (!open) setHighlighted(undefined); overlay.setOpen(open) }}
      onItemHighlighted={renderOptionPreview ? (next, { reason }) => {
        // Keep the preview visible as the pointer moves from the option to the preview pane.
        if (next !== undefined || reason !== "pointer") setHighlighted(next)
      } : undefined}
      onInputValueChange={renderOptionPreview ? () => setHighlighted(undefined) : undefined}
      itemToStringLabel={itemToStringLabel}
      onValueChange={(next) => { if (next !== null && options.some(option => option.value === next && !option.disabled)) onValueChange(next) }}>
      <Combobox.InputGroup className="flex h-8 min-w-0 items-center rounded-md border border-transparent bg-surface-control transition-colors focus-within:border-ring focus-within:ring-0 focus-within:ring-ring/50 has-[input:disabled]:bg-input/50 has-[input:disabled]:text-text-disabled has-[input[aria-invalid=true]]:border-destructive">
        {selectedOption?.icon && <span aria-hidden="true" className="ml-2.5 flex shrink-0 items-center">{selectedOption.icon}</span>}
        <Combobox.Input id={id} {...aria} placeholder={placeholder ?? t("select.search")} title={showSelectedTitle ? selectedOption?.label : undefined}
          className={cn("h-full min-w-0 flex-1 bg-transparent px-2.5 text-xs outline-none disabled:cursor-not-allowed disabled:text-text-disabled disabled:placeholder:text-text-disabled", selectedOption?.icon && "pl-2")} />
        {trailing ?? <Combobox.Trigger data-slot="select-trigger" aria-label={t("actions.showOptions")} className="mr-0.5 flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-ring disabled:pointer-events-none">
          <ChevronDownIcon className="size-4" />
        </Combobox.Trigger>}
      </Combobox.InputGroup>
      {!overlay.visibility.dismissed && <Combobox.Portal container={portalContainer}>
        <Combobox.Positioner data-slot="select-positioner" positionMethod="fixed" sideOffset={4} align="start" className="z-50 isolate">
          <Combobox.Popup data-slot="select-content" className={cn(
            "w-[calc(var(--anchor-width)/var(--interface-zoom,1))] max-w-[calc(var(--available-width)/var(--interface-zoom,1))] max-h-[calc(var(--available-height)/var(--interface-zoom,1))] overflow-hidden rounded-lg bg-popover text-popover-foreground shadow-md ring-1 ring-foreground/10",
            renderOptionPreview && "flex backdrop-blur-sm",
          )} render={renderOptionPreview ? (props, { empty }) => <div {...props}>
            <ScrollAreaRoot className="flex-1">{props.children}</ScrollAreaRoot>
            {!empty && <ScrollAreaRoot key={highlighted} className="h-[min(15rem,calc(var(--available-height)/var(--interface-zoom,1)))] w-[clamp(50%,calc(100%_-_14rem),55%)] shrink-0 border-l border-divider bg-surface-subtle">
              <ScrollAreaViewport id={previewID} role="region" aria-label={t("select.preview")} contentWidth="viewport"
                className="overscroll-contain px-3 py-2.5 text-xs">
                {preview ?? <p className="text-muted-foreground">{t("select.previewHint")}</p>}
              </ScrollAreaViewport>
              <ScrollBar />
            </ScrollAreaRoot>}
          </div> : <ScrollAreaRoot />}>
            <Combobox.Empty className="px-3 py-2 text-xs text-muted-foreground empty:hidden">{t("select.empty")}</Combobox.Empty>
            <Combobox.List render={<ScrollAreaViewport contentWidth="viewport" />} data-slot="select-list" className="max-h-[min(15rem,calc(var(--available-height)/var(--interface-zoom,1)))] scroll-py-1 overscroll-contain p-1 data-empty:p-0">
              {(id: string) => { const option = options.find(option => option.value === id)!; return <Combobox.Item key={id} value={id} disabled={option.disabled}
                aria-details={preview && highlighted === id ? previewID : undefined}
                data-previewed={preview && highlighted === id ? "" : undefined}
                className="flex min-w-0 items-center gap-2 rounded-md px-2 py-1.5 text-xs outline-none data-highlighted:bg-surface-hover data-previewed:bg-surface-hover data-selected:bg-surface-active data-disabled:opacity-50">
                {option.icon && <span aria-hidden="true" className="flex shrink-0 items-center">{option.icon}</span>}
                <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{option.label}</span>
                <Combobox.ItemIndicator><CheckIcon className="size-3.5" /></Combobox.ItemIndicator>
              </Combobox.Item> }}
            </Combobox.List>
            <ScrollBar />
          </Combobox.Popup>
        </Combobox.Positioner>
      </Combobox.Portal>}
    </Combobox.Root>
  </div>
}
