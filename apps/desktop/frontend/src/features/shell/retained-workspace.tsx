import { Activity, memo, Suspense, useState, type ReactNode } from "react"
import { WorkspaceErrorBoundary } from "./workspace-error-boundary"

// Visit lazily, then preserve the page's state and DOM (including scroll offsets).
// Activity disconnects effects while hidden, so page observers and polls stop.
export const RetainedWorkspace = memo(function RetainedWorkspace({ active, children, fallback }: {
  active: boolean
  children: ReactNode
  fallback: ReactNode
}) {
  const [visited, setVisited] = useState(active)
  if (active && !visited) setVisited(true)
  if (!active && !visited) return null

  return <Activity mode={active ? "visible" : "hidden"}>
    <WorkspaceErrorBoundary>
      <Suspense fallback={fallback}>{children}</Suspense>
    </WorkspaceErrorBoundary>
  </Activity>
// Hidden pages receive the latest props on return. Avoid rebuilding every
// visited table for unrelated keystrokes and progress events on another page.
}, (previous, next) => !previous.active && !next.active)
