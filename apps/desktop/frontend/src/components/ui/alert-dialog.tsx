import * as React from "react"
import { AlertDialog as AlertDialogPrimitive } from "radix-ui"

import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { TransientOverlayVisibility } from "./transient-overlays"
import { useTransientOverlay, useTransientOverlayVisibility } from "./use-transient-overlay"

function AlertDialog({ open, defaultOpen, onOpenChange, ...props }: React.ComponentProps<typeof AlertDialogPrimitive.Root>) {
  const overlay = useTransientOverlay({ open, defaultOpen, onDismiss: () => onOpenChange?.(false) })
  return <TransientOverlayVisibility value={overlay.visibility}>
    <AlertDialogPrimitive.Root {...props} open={overlay.open}
      onOpenChange={next => { overlay.setOpen(next); onOpenChange?.(next) }} />
  </TransientOverlayVisibility>
}
const AlertDialogTrigger = AlertDialogPrimitive.Trigger

function AlertDialogContent({ className, onCloseAutoFocus, ...props }: React.ComponentProps<typeof AlertDialogPrimitive.Content>) {
  const { dismissed, wasDismissed } = useTransientOverlayVisibility()
  if (dismissed) return null
  return (
    <AlertDialogPrimitive.Portal>
      <AlertDialogPrimitive.Overlay data-slot="alert-overlay" className="fixed inset-0 z-50 bg-background/80" />
      <AlertDialogPrimitive.Content
        data-slot="alert-content"
        className={cn("fixed left-1/2 top-1/2 z-50 grid w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 gap-4 rounded-lg border bg-popover p-5 text-popover-foreground shadow-lg", className)}
        {...props}
        onCloseAutoFocus={event => {
          if (wasDismissed()) event.preventDefault()
          else onCloseAutoFocus?.(event)
        }}
      />
    </AlertDialogPrimitive.Portal>
  )
}

function AlertDialogHeader(props: React.ComponentProps<"div">) {
  return <div className="space-y-2" {...props} />
}
function AlertDialogFooter(props: React.ComponentProps<"div">) {
  return <div className="flex justify-end gap-2" {...props} />
}
function AlertDialogTitle(props: React.ComponentProps<typeof AlertDialogPrimitive.Title>) {
  return <AlertDialogPrimitive.Title className="text-base font-semibold" {...props} />
}
function AlertDialogDescription(props: React.ComponentProps<typeof AlertDialogPrimitive.Description>) {
  return <AlertDialogPrimitive.Description className="text-sm text-muted-foreground" {...props} />
}
function AlertDialogCancel(props: React.ComponentProps<typeof AlertDialogPrimitive.Cancel>) {
  return <AlertDialogPrimitive.Cancel asChild><Button variant="outline" {...props} /></AlertDialogPrimitive.Cancel>
}
function AlertDialogAction(props: React.ComponentProps<typeof AlertDialogPrimitive.Action>) {
  return <AlertDialogPrimitive.Action asChild><Button variant="destructive" {...props} /></AlertDialogPrimitive.Action>
}

export { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger }
