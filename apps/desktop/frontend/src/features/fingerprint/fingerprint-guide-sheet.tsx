import { useRef, type RefObject } from "react"
import { useTranslation } from "react-i18next"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import methodologyEnHTML from "./guides/fingerprint-methodology.en-US.html?raw"
import methodologyZhHTML from "./guides/fingerprint-methodology.zh-CN.html?raw"

function applyActiveTheme(html: string): string {
  if (typeof document === "undefined") return html
  const root = document.documentElement
  const dark = root.classList.contains("dark")
  const colorTheme = root.getAttribute("data-color-theme")
  const attrs = [
    `class="${dark ? "dark" : "light"}"`,
    colorTheme ? `data-color-theme="${colorTheme}"` : "",
  ].filter(Boolean).join(" ")
  return html.replace(/<html\s+lang="([^"]+)"\s*>/u, `<html lang="$1" ${attrs}>`)
}

export function FingerprintGuideSheet({ open, trigger, onClose }: {
  open: boolean
  trigger: RefObject<HTMLButtonElement | null>
  onClose: () => void
}) {
  const { t, i18n } = useTranslation("shell", { keyPrefix: "fingerprint" })
  const title = useRef<HTMLHeadingElement>(null)
  const isEnglish = (i18n.resolvedLanguage ?? i18n.language).toLowerCase().startsWith("en")
  const documentHTML = applyActiveTheme(isEnglish ? methodologyEnHTML : methodologyZhHTML)

  return <Sheet open={open} onOpenChange={next => { if (!next) onClose() }}>
    <SheetContent side="center" className="h-[min(86vh,780px)] max-w-4xl gap-0"
      onOpenAutoFocus={event => { event.preventDefault(); title.current?.focus() }}
      onCloseAutoFocus={event => {
        event.preventDefault()
        trigger.current?.focus()
      }}>
      <SheetHeader className="shrink-0 border-b border-divider pr-12 pb-3">
        <SheetTitle ref={title} tabIndex={-1} className="outline-none">{t("guide.title")}</SheetTitle>
        <SheetDescription>{t("guide.description")}</SheetDescription>
      </SheetHeader>
      <iframe
        title={t("guide.title")}
        sandbox="allow-same-origin"
        srcDoc={documentHTML}
        className="min-h-0 w-full flex-1 border-0 bg-background"
      />
    </SheetContent>
  </Sheet>
}
