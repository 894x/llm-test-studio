import { useLayoutEffect, useRef, type RefObject } from "react"

// Measure siblings in the same coordinate system, even inside a scrolled or
// zoomed toolbar. Only the highlight moves. Text and hit targets stay put.
export function useSelectionMotion(
  group: RefObject<HTMLElement | null>,
  value: string | undefined,
  sharedPrevious?: RefObject<string | undefined>,
) {
  const localPrevious = useRef<string>(undefined)
  const previous = sharedPrevious ?? localPrevious
  useLayoutEffect(() => {
    const from = previous.current
    if (!group.current || !from || from === value || !value ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches) return

    const items = Array.from(group.current.querySelectorAll<HTMLElement>("[data-motion-value]"))
    const start = items.find(item => item.dataset.motionValue === from)
    const end = items.find(item => item.dataset.motionValue === value)
    if (!start || !end || !start.offsetWidth || !end.offsetWidth) return

    end.style.setProperty("--selection-dx", `${start.offsetLeft - end.offsetLeft}px`)
    end.style.setProperty("--selection-ratio", String(start.offsetWidth / end.offsetWidth))
    end.dataset.sliding = ""
    return () => {
      delete end.dataset.sliding
      end.style.removeProperty("--selection-dx")
      end.style.removeProperty("--selection-ratio")
    }
  }, [group, previous, value])

  // Only a choice that survives until paint can be the next starting point.
  // Activity and StrictMode can reconnect a layout effect before that frame.
  useLayoutEffect(() => {
    const frame = requestAnimationFrame(() => { previous.current = value })
    return () => cancelAnimationFrame(frame)
  }, [previous, value])
}
