import { useEffect, useState } from "react"
import CheckIcon from "lucide-react/dist/esm/icons/check.mjs"
import CopyIcon from "lucide-react/dist/esm/icons/copy.mjs"
import TriangleAlertIcon from "lucide-react/dist/esm/icons/triangle-alert.mjs"
import { Spinner } from "./spinner"

// The status text stays available after the button returns to its usual icon.
export function CopyFeedbackIcon({ state }: { state: "idle" | "copying" | "copied" | "error" }) {
  if (state === "copying") return <Spinner />
  if (state === "copied" || state === "error") return <CopyResult key={state} failed={state === "error"} />
  return <CopyIcon />
}

function CopyResult({ failed }: { failed: boolean }) {
  const [visible, setVisible] = useState(true)
  useEffect(() => {
    const timeout = window.setTimeout(() => setVisible(false), 1800)
    return () => window.clearTimeout(timeout)
  }, [])
  if (!visible) return <CopyIcon />
  return failed ? <TriangleAlertIcon className="motion-reveal text-destructive" />
    : <CheckIcon className="motion-check text-success-strong" />
}
