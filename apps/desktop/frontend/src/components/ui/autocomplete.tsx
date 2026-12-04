import { Autocomplete as AutocompletePrimitive } from "@base-ui/react/autocomplete"
import type { ReactNode } from "react"
import ChevronDownIcon from "lucide-react/dist/esm/icons/chevron-down.mjs"
import { useTranslation } from "react-i18next"

import { Input } from "@/components/ui/input"
import { cn } from "@/lib/utils"
import { ScrollAreaRoot, ScrollAreaViewport, ScrollBar } from "./scroll-area"
import { useFloatingPortalContainer } from "./use-floating-portal-container"
import { TransientOverlayVisibility } from "./transient-overlays"
import { useTransientOverlay, useTransientOverlayVisibility } from "./use-transient-overlay"

function Autocomplete<ItemValue>({ open, defaultOpen, onOpenChange, ...props }: Omit<AutocompletePrimitive.Root.Props<ItemValue>, "items"> & { items?: readonly ItemValue[] }) {
  const overlay = useTransientOverlay({ open, defaultOpen, onDismiss: () => {
    const details: AutocompletePrimitive.Root.ChangeEventDetails = {
      reason: "none", event: new Event("navigation"), trigger: undefined,
      isCanceled: false, isPropagationAllowed: false,
      cancel() { this.isCanceled = true },
      allowPropagation() { this.isPropagationAllowed = true },
    }
    onOpenChange?.(false, details)
  } })
  return <TransientOverlayVisibility value={overlay.visibility}>
    <AutocompletePrimitive.Root {...props} open={overlay.open} onOpenChange={(next, details) => {
      onOpenChange?.(next, details)
      if (!details.isCanceled) overlay.setOpen(next)
    }} />
  </TransientOverlayVisibility>
}

function AutocompleteInput({
  className,
  triggerLabel,
  triggerDisabled = false,
  leading,
  ...props
}: AutocompletePrimitive.Input.Props & {
  triggerLabel?: string
  triggerDisabled?: boolean
  leading?: ReactNode
}) {
  const { t } = useTranslation("common")

  return (
    <AutocompletePrimitive.InputGroup
      data-slot="autocomplete-input-group"
      className={cn(
        "group/autocomplete relative flex h-8 w-full min-w-0 items-center rounded-md border border-transparent bg-surface-control transition-colors outline-none has-[[data-slot=autocomplete-input]:focus-visible]:border-ring has-[[data-slot=autocomplete-input]:focus-visible]:ring-0 has-[[data-slot=autocomplete-input]:focus-visible]:ring-ring/50 has-[[data-slot=autocomplete-input][aria-invalid=true]]:border-destructive has-[[data-slot=autocomplete-input][aria-invalid=true]]:ring-0 has-[[data-slot=autocomplete-input][aria-invalid=true]]:ring-destructive/20 has-[[data-slot=autocomplete-input]:disabled]:bg-input/50 has-[[data-slot=autocomplete-input]:disabled]:text-text-disabled has-[[data-slot=autocomplete-input][readonly]]:bg-input/50",
        className,
      )}
    >
      {leading && <span aria-hidden="true" className="ml-2.5 flex shrink-0 items-center">{leading}</span>}
      <AutocompletePrimitive.Input
        data-slot="autocomplete-input"
        render={<Input />}
        autoComplete="off"
        className={cn("flex-1 rounded-none border-0 bg-transparent pr-1 shadow-none focus-visible:border-transparent focus-visible:ring-0 disabled:bg-transparent [&[readonly]]:bg-transparent aria-invalid:ring-0", leading && "pl-2")}
        {...props}
      />
      <AutocompletePrimitive.Trigger
        data-slot="autocomplete-trigger"
        type="button"
        aria-label={triggerLabel ?? t("actions.showOptions")}
        disabled={triggerDisabled || props.disabled}
        className="mr-0.5 flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors outline-none hover:bg-surface-hover hover:text-foreground focus-visible:outline-1 focus-visible:outline-ring data-popup-open:bg-surface-hover disabled:pointer-events-none disabled:text-text-disabled"
      >
        <ChevronDownIcon className="pointer-events-none size-4" />
      </AutocompletePrimitive.Trigger>
    </AutocompletePrimitive.InputGroup>
  )
}

function AutocompleteContent({
  className,
  children,
  side = "bottom",
  sideOffset = 4,
  align = "start",
  expandToContent = false,
  container,
  ...props
}: AutocompletePrimitive.Popup.Props &
  Pick<AutocompletePrimitive.Positioner.Props, "side" | "align" | "sideOffset"> &
  Pick<AutocompletePrimitive.Portal.Props, "container"> & {
    expandToContent?: boolean
  }) {
  const portalContainer = useFloatingPortalContainer(container)
  const { dismissed } = useTransientOverlayVisibility()
  if (dismissed) return null
  return (
    <AutocompletePrimitive.Portal container={portalContainer}>
      <AutocompletePrimitive.Positioner
        data-slot="autocomplete-positioner"
        positionMethod="fixed"
        side={side}
        sideOffset={sideOffset}
        align={align}
        collisionAvoidance={expandToContent ? { align: "none" } : undefined}
        className="isolate z-50"
      >
        <AutocompletePrimitive.Popup
          render={<ScrollAreaRoot />}
          data-slot="autocomplete-content"
          className={cn(
            "relative max-h-[calc(var(--available-height)/var(--interface-zoom,1))] w-[calc(var(--anchor-width)/var(--interface-zoom,1))] max-w-[calc(var(--available-width)/var(--interface-zoom,1))] origin-[var(--transform-origin)] overflow-hidden rounded-lg bg-popover text-popover-foreground shadow-md ring-1 ring-foreground/10 duration-100 data-[side=bottom]:slide-in-from-top-2 data-[side=top]:slide-in-from-bottom-2 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95",
            expandToContent && "w-max min-w-[calc(var(--anchor-width)/var(--interface-zoom,1))]",
            className,
          )}
          {...props}
        >
          {children}
          <ScrollBar />
        </AutocompletePrimitive.Popup>
      </AutocompletePrimitive.Positioner>
    </AutocompletePrimitive.Portal>
  )
}

function AutocompleteList({ className, ...props }: AutocompletePrimitive.List.Props) {
  return (
    <AutocompletePrimitive.List
      render={<ScrollAreaViewport contentWidth="viewport" />}
      data-slot="autocomplete-list"
      className={cn(
        "max-h-[min(15rem,calc(var(--available-height)/var(--interface-zoom,1)))] scroll-py-1 overscroll-contain p-1 data-empty:p-0",
        className,
      )}
      {...props}
    />
  )
}

function AutocompleteItem({
  className,
  ...props
}: AutocompletePrimitive.Item.Props) {
  return (
    <AutocompletePrimitive.Item
      data-slot="autocomplete-item"
      className={cn(
        "relative flex w-full cursor-default items-center rounded-md px-2 py-1.5 text-sm outline-hidden select-none data-highlighted:bg-accent data-highlighted:text-accent-foreground data-disabled:pointer-events-none data-disabled:opacity-50",
        className,
      )}
      {...props}
    />
  )
}

function AutocompleteEmpty({
  className,
  ...props
}: AutocompletePrimitive.Empty.Props) {
  return (
    <AutocompletePrimitive.Empty
      data-slot="autocomplete-empty"
      className={cn(
        "px-2 py-2 text-sm text-muted-foreground empty:hidden",
        className,
      )}
      {...props}
    />
  )
}

export {
  Autocomplete,
  AutocompleteContent,
  AutocompleteEmpty,
  AutocompleteInput,
  AutocompleteItem,
  AutocompleteList,
}
