export const DESKTOP_PAGES = [
  { id: "overview", labelKey: "navigation.overview" },
  { id: "quick-test", labelKey: "navigation.quickTest" },
  { id: "catalog", labelKey: "navigation.catalog" },
  { id: "cases", labelKey: "navigation.cases" },
  { id: "datasets", labelKey: "navigation.datasets" },
  { id: "plans", labelKey: "navigation.plans" },
  { id: "runs", labelKey: "navigation.runs" },
  { id: "reports", labelKey: "navigation.reports" },
  { id: "fingerprints", labelKey: "navigation.fingerprints" },
] as const

export type DesktopPage = (typeof DESKTOP_PAGES)[number]["id"] | "recycle-bin"

export function desktopPageFromHash(hash: string): DesktopPage {
  const candidate = hash.replace(/^#\/?/, "")
  return candidate === "recycle-bin" || DESKTOP_PAGES.some((page) => page.id === candidate)
    ? (candidate as DesktopPage)
    : "quick-test"
}
