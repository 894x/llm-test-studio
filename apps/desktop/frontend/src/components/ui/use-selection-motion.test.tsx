import { StrictMode, useRef } from "react"
import { render, screen } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"
import { useSelectionMotion } from "./use-selection-motion"

function Choices({ value, remount = false }: { value: string; remount?: boolean }) {
  const previous = useRef<string>(undefined)
  return <Group key={remount ? value : "stable"} value={value} previous={previous} />
}

function Group({ value, previous }: { value: string; previous: React.RefObject<string | undefined> }) {
  const group = useRef<HTMLElement>(null)
  useSelectionMotion(group, value, previous)
  return <nav ref={group}>
    {["A", "B"].map(id => <button key={id} data-motion-value={id} aria-current={value === id ? "page" : undefined}>{id}</button>)}
  </nav>
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

it.each([false, true])("moves only the highlight between unequal buttons (remount %s)", remount => {
  vi.useFakeTimers()
  vi.spyOn(HTMLElement.prototype, "offsetLeft", "get").mockImplementation(function (this: HTMLElement) {
    return this.dataset.motionValue === "A" ? 4 : 44
  })
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(function (this: HTMLElement) {
    return this.dataset.motionValue === "A" ? 40 : 80
  })
  const view = (value: string) => <StrictMode><Choices value={value} remount={remount} /></StrictMode>
  const { rerender } = render(view("A"))
  expect(screen.getByText("A")).not.toHaveAttribute("data-sliding")
  vi.advanceTimersToNextFrame()
  rerender(view("B"))
  const target = screen.getByText("B")
  expect(target).toHaveAttribute("aria-current", "page")
  expect(target.style.getPropertyValue("--selection-dx")).toBe("-40px")
  expect(target.style.getPropertyValue("--selection-ratio")).toBe("0.5")
  vi.advanceTimersToNextFrame()
  rerender(view("A"))
  expect(target).not.toHaveAttribute("data-sliding")
  expect(screen.getByText("A").style.getPropertyValue("--selection-dx")).toBe("40px")
})

it("skips layout measurement when motion is reduced", () => {
  vi.useFakeTimers()
  vi.spyOn(window, "matchMedia").mockReturnValue({ matches: true } as MediaQueryList)
  const measure = vi.spyOn(HTMLElement.prototype, "offsetWidth", "get")
  const { rerender } = render(<Choices value="A" />)
  vi.advanceTimersToNextFrame()
  rerender(<Choices value="B" />)
  expect(screen.getByText("B")).toHaveAttribute("aria-current", "page")
  expect(measure).not.toHaveBeenCalled()
})
