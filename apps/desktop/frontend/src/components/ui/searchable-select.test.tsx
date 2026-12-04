import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { expect, it, vi } from "vitest"
import { SearchableSelect } from "./searchable-select"

it("filters labels and commits only an enabled option", async () => {
  const user = userEvent.setup()
  const change = vi.fn()
  const { rerender } = render(<SearchableSelect aria-label="渠道" value="a" onValueChange={change} options={[
    { value: "a", label: "Alpha" }, { value: "b", label: "Beta" },
    { value: "c", label: "Blocked", disabled: true },
  ]} />)
  const input = screen.getByRole("combobox", { name: "渠道" })
  await user.clear(input)
  await user.type(input, "no-match")
  expect(screen.getByText("没有匹配的选项")).toBeInTheDocument()
  await user.keyboard("{Enter}")
  expect(change).not.toHaveBeenCalled()
  await user.clear(input)
  await user.type(input, "Beta")
  rerender(<SearchableSelect aria-label="渠道" value="a" onValueChange={change} options={[
    { value: "a", label: "Alpha" }, { value: "b", label: "Beta" },
  ]} />)
  expect(input).toHaveValue("Beta")
  await user.click(screen.getByRole("option", { name: "Beta" }))
  expect(change).toHaveBeenCalledExactlyOnceWith("b")
})

it("previews a highlighted option without committing it and clears the preview on filter or close", async () => {
  const user = userEvent.setup()
  const change = vi.fn()
  render(<SearchableSelect aria-label="测试任务" value="a" onValueChange={change}
    options={[{ value: "a", label: "Alpha" }, { value: "b", label: "Beta" }]}
    renderOptionPreview={value => <p>Details for {value}</p>} />)

  const input = screen.getByRole("combobox")
  await user.click(input)
  const beta = screen.getByRole("option", { name: "Beta" })
  await user.hover(beta)
  const preview = screen.getByRole("region", { name: "选项预览" })
  expect(preview).toHaveTextContent("Details for b")
  expect(beta).toHaveAttribute("aria-details", preview.id)
  await user.hover(preview)
  expect(preview).toHaveTextContent("Details for b")
  expect(input).toHaveValue("Alpha")
  expect(change).not.toHaveBeenCalled()

  await user.clear(input)
  await user.type(input, "no-match")
  expect(screen.queryByRole("region", { name: "选项预览" })).not.toBeInTheDocument()
  await user.clear(input)
  await user.type(input, "Beta")
  await user.keyboard("{ArrowDown}")
  expect(screen.getByRole("region", { name: "选项预览" })).toHaveTextContent("Details for b")
  await user.keyboard("{Escape}")
  expect(screen.queryByRole("region", { name: "选项预览" })).not.toBeInTheDocument()
  expect(input).toHaveFocus()
  expect(input).toHaveValue("Alpha")
  expect(change).not.toHaveBeenCalled()
})
