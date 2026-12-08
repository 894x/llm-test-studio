import { useState } from "react"
import { useTranslation } from "react-i18next"
import {
  Autocomplete, AutocompleteContent, AutocompleteEmpty, AutocompleteInput, AutocompleteItem, AutocompleteList,
} from "@/components/ui/autocomplete"
import { ModelIcon } from "./model-icon"

export function ModelSelector({ id, models, value, onChange, ready, disabled, error }: {
  id: string
  models: string[]
  value: string
  onChange: (value: string) => void
  ready: boolean
  disabled: boolean
  error?: string
}) {
  const { t } = useTranslation("quickTest")
  const [showAll, setShowAll] = useState(false)

  return <Autocomplete modal={false} openOnInputClick items={models} filter={showAll ? null : undefined}
    value={value} onOpenChange={(open, { reason }) => {
      if (open) setShowAll(reason === "trigger-press" || reason === "list-navigation")
    }}
    onValueChange={(next, { reason }) => {
      if (reason === "input-change") setShowAll(false)
      onChange(next ?? "")
    }}>
    <AutocompleteInput id={id} aria-label={t("model.label")} leading={<ModelIcon model={value} />}
      value={value} disabled={disabled} aria-invalid={!!error || undefined}
      aria-describedby={error ? `${id}-error` : undefined}
      placeholder={t("model.placeholder")} onChange={event => onChange(event.target.value)} />
    <AutocompleteContent expandToContent>
      <AutocompleteEmpty>{t(ready ? "model.empty" : "catalog.connectionsLoading")}</AutocompleteEmpty>
      <AutocompleteList>{model => <AutocompleteItem key={model} value={model} className="gap-2">
        <ModelIcon model={model} />
        <span className="min-w-0 [overflow-wrap:anywhere]">{model}</span>
      </AutocompleteItem>}</AutocompleteList>
    </AutocompleteContent>
  </Autocomplete>
}
