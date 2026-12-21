import type { TFunction } from "i18next"
import { memo, useEffect, useMemo, useRef, useState } from "react"
import { NewRunSheet } from "@/features/runs/run-workspace"
import type { StartRunTargetCommand } from "@/features/runs/data"
import { PerformanceProfileSummary } from "@/features/quick-test/performance-profile-summary"
import type { DesktopClient } from "@/app/desktop-client"
import { useTranslation } from "react-i18next"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyTitle } from "@/components/ui/empty"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Separator } from "@/components/ui/separator"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import {
  EmptyInspector,
  InspectorHeader,
  InspectorRow,
  PageFrame,
} from "@/features/shell/page-frame"

import type {
  CatalogActions,
  CatalogChannel,
  CatalogChannelModel,
  CatalogModel,
  CatalogPlan,
  CatalogProtocol,
  CatalogSnapshot,
  CatalogSuite,
  CatalogTestCase,
} from "./data"
import { CatalogEditor, DeleteCatalogButton, type CatalogMutation } from "./catalog-editors"
import { CatalogSearch, CatalogSearchEmpty } from "./catalog-search"
import { useCatalogSearch } from "./use-catalog-search"

import { PROTOCOL_LABELS } from "./protocols"

interface CatalogWorkspaceProps {
  catalog: CatalogSnapshot
  actions: CatalogActions
  mutate: CatalogMutation
  mutationPending: boolean
  mutationError: string
}

export interface ModelChannelNavigationIntent {
  sequence: number
  tab: "models" | "channels" | "mappings" | "matrix"
}

export interface CasesNavigationIntent {
  sequence: number
  tab: "cases" | "suites"
}

export function ModelChannelWorkspace({ catalog, actions, mutate, mutationPending, mutationError, navigationIntent }: CatalogWorkspaceProps & { navigationIntent?: ModelChannelNavigationIntent }) {
  const { t: tx } = useTranslation()
  const { t } = useTranslation("catalog")
  const [tab, setTab] = useState<ModelChannelNavigationIntent["tab"]>(navigationIntent?.tab ?? "models")
  const lastNavigationSequence = useRef<number | undefined>(undefined)
  useEffect(() => {
    if (!navigationIntent || navigationIntent.sequence === lastNavigationSequence.current) return
    lastNavigationSequence.current = navigationIntent.sequence
    setTab(navigationIntent.tab)
  }, [navigationIntent])
  const [selectedModelID, setSelectedModelID] = useState("")
  const [selectedChannelID, setSelectedChannelID] = useState("")
  const [selectedMappingID, setSelectedMappingID] = useState("")
  const channelNames = useMemo(
    () => new Map(catalog.channels.map((channel) => [channel.id, channel.name])),
    [catalog.channels],
  )
  const modelNames = useMemo(
    () => new Map(catalog.models.map((model) => [model.id, model.name])),
    [catalog.models],
  )
  const modelSearch = useCatalogSearch(catalog.models, (model) => [
    model.id, model.name, ...model.protocols, ...model.protocols.map(value => PROTOCOL_LABELS[value]), ...model.capabilities,
  ])
  const channelSearch = useCatalogSearch(catalog.channels, (channel) => [
    channel.id, channel.name, channel.base_url,
    t(channel.enabled ? "common.enabled" : "common.disabled"),
  ])
  const mappingValues = (mapping: CatalogChannelModel) => [
    mapping.id, channelNames.get(mapping.channel_id) ?? "", modelNames.get(mapping.model_id) ?? "", mapping.upstream_model_name,
  ]
  const mappingSearch = useCatalogSearch(catalog.channel_models, mappingValues)
  const matrixValues = useMemo(() => {
    const values = new Map<string, string[]>()
    for (const mapping of catalog.channel_models) {
      const row = values.get(mapping.model_id) ?? []
      row.push(channelNames.get(mapping.channel_id) ?? "", mapping.upstream_model_name)
      values.set(mapping.model_id, row)
    }
    return values
  }, [catalog.channel_models, channelNames])
  // Search matrix rows; keep all channel columns so configuration stays comparable.
  const matrixSearch = useCatalogSearch(catalog.models, (model) => [
    model.name, ...model.protocols, ...model.protocols.map(value => PROTOCOL_LABELS[value]), ...(matrixValues.get(model.id) ?? []),
  ])
  const matrixModelIDs = new Set(matrixSearch.rows.map((model) => model.id))
  const visibleMappings = tab === "matrix"
    ? catalog.channel_models.filter((mapping) => matrixModelIDs.has(mapping.model_id))
    : mappingSearch.rows
  const selectedModel = modelSearch.rows.find((model) => model.id === selectedModelID) ?? modelSearch.rows[0]
  const selectedChannel = channelSearch.rows.find((channel) => channel.id === selectedChannelID) ?? channelSearch.rows[0]
  const selectedMapping = visibleMappings.find((mapping) => mapping.id === selectedMappingID) ?? visibleMappings[0]
  const search = { models: modelSearch, channels: channelSearch, mappings: mappingSearch, matrix: matrixSearch }[tab]

  const inspector =
    tab === "models" ? (
      selectedModel ? (
        <ModelInspector model={selectedModel} catalog={catalog} channelNames={channelNames} />
      ) : (
        <EmptyInspector label={t("models.noneSelectedModel")} />
      )
    ) : tab === "channels" && selectedChannel ? (
      <ChannelInspector channel={selectedChannel} catalog={catalog} modelNames={modelNames} />
    ) : (tab === "mappings" || tab === "matrix") && selectedMapping ? (
      <MappingInspector mapping={selectedMapping} channelNames={channelNames} modelNames={modelNames} />
    ) : (
      <EmptyInspector label={t("models.noneSelected")} />
    )

  const selected = tab === "models" ? selectedModel : tab === "channels" ? selectedChannel : selectedMapping
  const deleteAction = tab === "models" ? actions.deleteModel : tab === "channels" ? actions.deleteChannel : actions.deleteChannelModel
  const kind = tab === "models" ? "model" : tab === "channels" ? "channel" : "mapping"

  return (
    <PageFrame
      title={t("models.title")}
      description={t("models.description")}
      count={t("models.count", { models: catalog.models.length, channels: catalog.channels.length })}
      inspector={inspector}
      inspectorLabel={t(tab === "models" ? "models.modelDetails" : tab === "channels" ? "models.channelDetails" : "models.mappingDetails")}
      actions={<><CatalogEditor kind={kind} catalog={catalog} actions={actions} mutate={mutate} pending={mutationPending} />{selected ? <CatalogEditor key={`${kind}-${selected.id}`} kind={kind} item={selected} catalog={catalog} actions={actions} mutate={mutate} pending={mutationPending} /> : null}<DeleteCatalogButton kind={kind} item={selected} action={deleteAction} mutate={mutate} pending={mutationPending} /></>}
    >
      {mutationError ? <div role="alert" className="border-t px-4 py-2 text-xs text-destructive">{mutationError}</div> : null}
      <Tabs
        value={tab}
        onValueChange={(value) => setTab(value as "models" | "channels" | "mappings" | "matrix")}
        className="min-h-0 flex-1 gap-0"
      >
        <div className="flex shrink-0 flex-wrap items-center gap-2 px-4 py-2">
          <TabsList variant="line" className="h-8">
            <TabsTrigger value="models" className="text-xs">
              {t("models.tabs.models", { count: catalog.models.length })}
            </TabsTrigger>
            <TabsTrigger value="channels" className="text-xs">
              {t("models.tabs.channels", { count: catalog.channels.length })}
            </TabsTrigger>
            <TabsTrigger value="mappings" className="text-xs">
              {t("models.tabs.mappings", { count: catalog.channel_models.length })}
            </TabsTrigger>
            <TabsTrigger value="matrix" className="text-xs">
              {tx("desktop:catalog_matrix")}
            </TabsTrigger>
          </TabsList>
          <CatalogSearch search={search} label={t(`search.${tab}`)} placeholder={t(`search.${tab}Placeholder`)} />
        </div>
        {search.empty ? <CatalogSearchEmpty onClear={search.clear} /> : tab === "models" ? (
          <ModelTable
            models={modelSearch.rows}
            selectedID={selectedModel?.id ?? ""}
            onSelect={setSelectedModelID}
          />
        ) : tab === "channels" ? (
          <ChannelTable
            channels={channelSearch.rows}
            selectedID={selectedChannel?.id ?? ""}
            onSelect={setSelectedChannelID}
          />
        ) : tab === "mappings" ? (
          <MappingTable mappings={mappingSearch.rows} selectedID={selectedMapping?.id ?? ""} onSelect={setSelectedMappingID} channelNames={channelNames} modelNames={modelNames} />
        ) : (
          <ModelChannelMatrix
            catalog={catalog}
            actions={actions}
            mutate={mutate}
            pending={mutationPending}
            models={matrixSearch.rows}
            selectedID={selectedMapping?.id ?? ""}
            onSelect={setSelectedMappingID}
          />
        )}
      </Tabs>
    </PageFrame>
  )
}

function ModelChannelMatrix({
  catalog,
  actions,
  mutate,
  pending,
  models,
  selectedID,
  onSelect,
}: {
  catalog: CatalogSnapshot
  actions: CatalogActions
  mutate: CatalogMutation
  pending: boolean
  models: CatalogModel[]
  selectedID: string
  onSelect: (id: string) => void
}) {
  const { t: tx } = useTranslation()
  const [hovered, setHovered] = useState<{ modelID: string; channelID: string } | null>(null)
  const [focused, setFocused] = useState<{ modelID: string; channelID: string } | null>(null)
  const highlighted = hovered ?? focused
  const cellHighlight = (modelID: string, channelID: string) => ({
    "data-crosshair": (modelID !== "" && highlighted?.modelID === modelID) || (channelID !== "" && highlighted?.channelID === channelID) || undefined,
    "data-intersection": (modelID !== "" && channelID !== "" && highlighted?.modelID === modelID && highlighted?.channelID === channelID) || undefined,
    onMouseEnter: () => setHovered({ modelID, channelID }),
  })
  const mappingsByBinding = useMemo(
    () => new Map(
      catalog.channel_models.map((mapping) => [
        `${mapping.model_id}\u0000${mapping.channel_id}`,
        mapping,
      ]),
    ),
    [catalog.channel_models],
  )

  if (catalog.models.length === 0 || catalog.channels.length === 0) {
    return (
      <CatalogEmpty
        title={tx("desktop:catalog_no_matrix_available")}
        description={catalog.models.length === 0 ? tx("desktop:catalog_add_a_model_to_view_the_channel_configuration_matrix") : tx("desktop:catalog_add_a_channel_to_view_the_model_configuration_matrix")}
      />
    )
  }

  return (
    <ScrollArea className="min-h-0 flex-1 px-4">
      <Table aria-label={tx("desktop:catalog_model_and_channel_configuration_matrix")} className="catalog-matrix w-max min-w-full table-fixed" onMouseLeave={() => setHovered(null)} onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(null) }}>
        <TableHeader className="sticky top-0 z-20 bg-background">
          <TableRow className="hover:bg-transparent">
            <TableHead onMouseEnter={() => setHovered(null)} className="table-sticky-cell sticky left-0 z-30 h-12 w-[176px] min-w-[176px] bg-background pl-2 text-[11px]">
               {tx("desktop:catalog_logical_model_channel")} </TableHead>
            {catalog.channels.map((channel) => (
              <TableHead
                key={channel.id}
                {...cellHighlight("", channel.id)}
                aria-label={channel.name}
                className="h-12 w-[184px] min-w-[184px] px-3 py-1.5"
              >
                <div className="max-w-[160px] truncate text-xs font-medium" title={channel.name}>
                  {channel.name}
                </div>
                <div className="mt-0.5 text-[10px] font-normal text-muted-foreground">
                  {channel.enabled ? tx("desktop:catalog_enabled_133") : tx("desktop:catalog_disabled")}
                </div>
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {models.map((model) => (
            <TableRow key={model.id} className="hover:bg-transparent">
              <TableHead
                scope="row"
                {...cellHighlight(model.id, "")}
                className="table-sticky-cell sticky left-0 z-10 h-16 w-[176px] min-w-[176px] bg-background pl-2"
              >
                <div className="max-w-[152px] truncate text-xs font-medium" title={model.name}>
                  {model.name}
                </div>
                <div className="mt-0.5 text-[10px] font-normal text-muted-foreground">
                  {model.protocols.map(value => PROTOCOL_LABELS[value]).join(" · ")}
                </div>
              </TableHead>
              {catalog.channels.map((channel) => {
                const mapping = mappingsByBinding.get(`${model.id}\u0000${channel.id}`)
                if (!mapping) {
                  return (
                    <TableCell
                      key={channel.id}
                      {...cellHighlight(model.id, channel.id)}
                      aria-label={tx("desktop:catalog_value_is_not_configured_on_value", { value1: model.name, value2: channel.name })}
                      className="h-16 w-[184px] min-w-[184px] p-0"
                    >
                      <CatalogEditor kind="mapping" catalog={catalog} actions={actions} mutate={mutate} pending={pending}
                        initialMapping={{ model_id: model.id, channel_id: channel.id }}
                        trigger={<Button type="button" variant="ghost" disabled={pending}
                          aria-label={tx("desktop:catalog_value_is_not_configured_on_value", { value1: model.name, value2: channel.name })}
                          onFocus={() => setFocused({ modelID: model.id, channelID: channel.id })}
                          className="h-full min-h-16 w-full rounded-md px-3 py-2 text-[11px] font-normal text-muted-foreground hover:bg-transparent">
                          {tx("desktop:catalog_not_configured")}
                        </Button>} />
                    </TableCell>
                  )
                }
                return (
                  <TableCell
                    key={channel.id}
                    {...cellHighlight(model.id, channel.id)}
                    data-state={mapping.id === selectedID ? "selected" : undefined}
                    className="h-16 w-[184px] min-w-[184px] p-0"
                  >
                    <CatalogEditor kind="mapping" item={mapping} catalog={catalog} actions={actions} mutate={mutate} pending={pending} trigger={<Button
                      type="button"
                      disabled={pending}
                      variant="ghost"
                      aria-pressed={mapping.id === selectedID}
                      aria-label={tx("desktop:catalog_view_value_mapping_on_value_value", { value1: model.name, value2: channel.name, value3: mapping.upstream_model_name })}
                      onClick={() => onSelect(mapping.id)}
                      onFocus={() => setFocused({ modelID: model.id, channelID: channel.id })}
                      className="h-full w-full min-w-0 flex-col items-start gap-0.5 rounded-md hover:bg-transparent aria-pressed:bg-surface-active px-3 py-2 text-left"
                    >
                      <Badge variant="outline" className="h-4 border-success/25 bg-success-soft px-1.5 text-[10px] text-success-strong">
                         {tx("desktop:catalog_configured")} </Badge>
                      <span className="w-full text-[10px] font-normal text-muted-foreground [overflow-wrap:anywhere] whitespace-normal">
                        {mapping.protocols.map(value => PROTOCOL_LABELS[value]).join(" · ")}
                      </span>
                      <span className="flex w-full min-w-0 items-center gap-1">
                        <span className="shrink-0 text-[10px] font-normal text-muted-foreground">{tx("desktop:catalog_model")}</span>
                        <span className="text-xs font-medium [overflow-wrap:anywhere]">{model.name}</span>
                      </span>
                      <span className="flex w-full min-w-0 items-center gap-1">
                        <span className="shrink-0 text-[10px] font-normal text-muted-foreground">{tx("desktop:catalog_upstream")}</span>
                        <span className="truncate font-mono text-[10px] font-normal text-muted-foreground">
                          {mapping.upstream_model_name}
                        </span>
                      </span>
                    </Button>} />
                  </TableCell>
                )
              })}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </ScrollArea>
  )
}

function MappingTable({ mappings, selectedID, onSelect, channelNames, modelNames }: { mappings: CatalogChannelModel[]; selectedID: string; onSelect: (id: string) => void; channelNames: Map<string,string>; modelNames: Map<string,string> }) {
  const { t } = useTranslation("catalog")
  if (!mappings.length) return <CatalogEmpty title={t("models.mappingEmpty")} description={t("models.mappingEmptyDescription")} />
  return <ScrollArea className="min-h-0 flex-1 px-4"><Table aria-label={t("models.mappingAria")} className="table-fixed"><TableHeader><TableRow><TableHead className="h-8 pl-2 text-[11px]">{t("common.channel")}</TableHead><TableHead className="h-8 text-[11px]">{t("models.logicalModel")}</TableHead><TableHead className="h-8 text-[11px]">{t("models.upstreamName")}</TableHead><TableHead className="h-8 text-[11px]">{t("common.protocol")}</TableHead><TableHead className="h-8 text-[11px]">{t("common.version")}</TableHead></TableRow></TableHeader><TableBody>{mappings.map(mapping => <TableRow className="h-11" aria-selected={mapping.id === selectedID} key={mapping.id} data-state={mapping.id === selectedID ? "selected" : undefined} onClick={() => onSelect(mapping.id)}><TableCell className="py-1 pl-2 text-xs">{channelNames.get(mapping.channel_id)}</TableCell><TableCell className="py-1 text-xs">{modelNames.get(mapping.model_id)}</TableCell><TableCell className="py-1 font-mono text-xs">{mapping.upstream_model_name}</TableCell><TableCell className="py-1 text-xs">{mapping.protocols.map(value => PROTOCOL_LABELS[value]).join(" · ")}</TableCell><TableCell className="py-1 text-xs">r{mapping.revision}</TableCell></TableRow>)}</TableBody></Table></ScrollArea>
}

function MappingInspector({ mapping, channelNames, modelNames }: { mapping: CatalogChannelModel; channelNames: Map<string,string>; modelNames: Map<string,string> }) {
  const { t } = useTranslation("catalog")
  return <><InspectorHeader title={mapping.upstream_model_name} subtitle={mapping.id} /><Separator /><dl className="space-y-1 px-4 py-2"><InspectorRow label={t("common.version")} value={`r${mapping.revision}`} /><InspectorRow label={t("common.protocol")} value={mapping.protocols.map(value => PROTOCOL_LABELS[value]).join(" · ")} /><InspectorRow label={t("common.channel")} value={channelNames.get(mapping.channel_id) ?? t("common.unknownChannel")} /><InspectorRow label={t("models.logicalModel")} value={modelNames.get(mapping.model_id) ?? t("common.unknownModel")} /></dl></>
}

function ModelTable({
  models,
  selectedID,
  onSelect,
}: {
  models: CatalogModel[]
  selectedID: string
  onSelect: (id: string) => void
}) {
  const { t } = useTranslation("catalog")
  if (models.length === 0) {
    return <CatalogEmpty title={t("models.modelEmpty")} description={t("models.modelEmptyDescription")} />
  }
  return (
    <ScrollArea className="min-h-0 flex-1 px-4">
      <Table aria-label={t("models.modelAria")} className="min-w-[620px] table-fixed">
        <TableHeader className="sticky top-0 z-10 bg-background">
          <TableRow className="hover:bg-transparent">
            <TableHead className="h-8 pl-2 text-[11px]">{t("common.model")}</TableHead>
            <TableHead className="h-8 text-[11px]">{t("common.protocol")}</TableHead>
            <TableHead className="h-8 text-[11px]">{t("common.capabilities")}</TableHead>
            <TableHead className="h-8 text-right text-[11px]">{t("common.version")}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {models.map((model) => (
            <TableRow
              key={model.id}
              data-state={model.id === selectedID ? "selected" : undefined}
              aria-selected={model.id === selectedID}
              onClick={() => onSelect(model.id)}
              className="h-11"
            >
              <TableCell className="py-1 pl-2">
                <Button
                  variant="link"
                  size="sm"
                  className="h-auto w-full justify-start whitespace-normal p-0 text-left text-xs [overflow-wrap:anywhere] no-underline hover:no-underline"
                  aria-label={t("models.viewModel", { name: model.name })}
                >
                  {model.name}{model.builtin ? <span className="ml-2 text-[10px] text-muted-foreground">{t("plans.builtin")}</span> : null}
                </Button>
              </TableCell>
              <TableCell className="py-1 text-xs">{model.protocols.map(value => PROTOCOL_LABELS[value]).join(" · ")}</TableCell>
              <TableCell className="py-1 text-[11px] text-muted-foreground">
                {model.capabilities.join(" · ") || t("common.notSpecified")}
              </TableCell>
              <TableCell className="py-1 text-right text-xs tabular-nums">r{model.revision}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </ScrollArea>
  )
}

function ChannelTable({
  channels,
  selectedID,
  onSelect,
}: {
  channels: CatalogChannel[]
  selectedID: string
  onSelect: (id: string) => void
}) {
  const { t } = useTranslation("catalog")
  if (channels.length === 0) {
    return <CatalogEmpty title={t("models.channelEmpty")} description={t("models.channelEmptyDescription")} />
  }
  return (
    <ScrollArea className="min-h-0 flex-1 px-4">
      <Table aria-label={t("models.channelAria")} className="table-fixed">
        <colgroup>
          <col className="w-[28%]" />
          <col className="w-20" />
          <col />
          <col className="w-16" />
          <col className="w-24" />
        </colgroup>
        <TableHeader className="sticky top-0 z-10 bg-background">
          <TableRow className="hover:bg-transparent">
            <TableHead className="h-8 pl-2 text-[11px]">{t("common.channel")}</TableHead>
            <TableHead className="h-8 text-[11px]">{t("common.status")}</TableHead>
            <TableHead className="h-8 text-[11px]">{t("models.serviceUrl")}</TableHead>
            <TableHead className="h-8 text-[11px]">{t("common.mapping")}</TableHead>
            <TableHead className="h-8 text-[11px]">{t("models.credential")}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {channels.map((channel) => (
            <TableRow
              key={channel.id}
              data-state={channel.id === selectedID ? "selected" : undefined}
              aria-selected={channel.id === selectedID}
              onClick={() => onSelect(channel.id)}
              className="h-11"
            >
              <TableCell className="py-1 pl-2">
                <Button
                  variant="link"
                  size="sm"
                  className="h-auto w-full justify-start whitespace-normal p-0 text-left text-xs [overflow-wrap:anywhere] no-underline hover:no-underline"
                  aria-label={t("models.viewChannel", { name: channel.name })}
                >
                  {channel.name}
                </Button>
                <div className="mt-0.5 text-[10px] text-muted-foreground">
                  r{channel.revision}
                </div>
              </TableCell>
              <TableCell className="py-1">
                <StateBadge enabled={channel.enabled} />
              </TableCell>
              <TableCell className="py-1 font-mono text-[10px] text-muted-foreground">
                {channel.base_url}
              </TableCell>
              <TableCell className="py-1 text-xs tabular-nums">{channel.model_count}</TableCell>
              <TableCell className="py-1 text-xs">
                {t(channel.credential_configured ? "models.configured" : "models.notConfigured")}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </ScrollArea>
  )
}

function ModelInspector({
  model,
  catalog,
  channelNames,
}: {
  model: CatalogModel
  catalog: CatalogSnapshot
  channelNames: Map<string, string>
}) {
  const { t } = useTranslation("catalog")
  const mappings = catalog.channel_models.filter((mapping) => mapping.model_id === model.id)
  return (
    <>
      <InspectorHeader title={model.name} subtitle={model.id} />
      <Separator />
      <dl className="space-y-1 px-4 py-2">
        <InspectorRow label={t("common.version")} value={`r${model.revision}`} />
        <InspectorRow label={t("common.protocol")} value={model.protocols.map(value => PROTOCOL_LABELS[value]).join(" · ")} />
        <InspectorRow label={t("common.capabilities")} value={model.capabilities.join(" · ") || t("common.notSpecified")} />
        <InspectorRow label={t("models.channelMappings")} value={t("common.countMappings", { count: mappings.length })} />
        <InspectorRow
          label={t("models.upstreamName")}
          value={
            mappings
              .map((mapping) => `${channelNames.get(mapping.channel_id) ?? t("common.unknownChannel")} · ${mapping.upstream_model_name}`)
              .join("; ") || t("models.unboundChannels")
          }
        />
      </dl>
    </>
  )
}

function ChannelInspector({
  channel,
  catalog,
  modelNames,
}: {
  channel: CatalogChannel
  catalog: CatalogSnapshot
  modelNames: Map<string, string>
}) {
  const { t } = useTranslation("catalog")
  const mappings = catalog.channel_models.filter((mapping) => mapping.channel_id === channel.id)
  return (
    <>
      <InspectorHeader title={channel.name} subtitle={channel.id} trailing={<StateBadge enabled={channel.enabled} />} />
      <Separator />
      <dl className="space-y-1 px-4 py-2">
        <InspectorRow label={t("common.version")} value={`r${channel.revision}`} />
        <InspectorRow label="Base URL" value={channel.base_url} />
        <InspectorRow label={t("models.credential")} value={t(channel.credential_configured ? "models.credentialConfigured" : "models.credentialNotConfigured")} />
        <InspectorRow label={t("models.modelMappings")} value={t("common.countMappings", { count: mappings.length })} />
        <InspectorRow
          label={t("models.logicalModel")}
          value={mappings.map((mapping) => modelNames.get(mapping.model_id) ?? t("common.unknownModel")).join(" · ") || t("models.unboundModels")}
        />
      </dl>
    </>
  )
}

export function CasesWorkspace({ catalog, actions, mutate, mutationPending, mutationError, navigationIntent }: CatalogWorkspaceProps & { navigationIntent?: CasesNavigationIntent }) {
  const { t: tx } = useTranslation()
  const { t } = useTranslation("catalog")
  const [tab, setTab] = useState<CasesNavigationIntent["tab"]>(navigationIntent?.tab ?? "cases")
  const lastNavigationSequence = useRef<number | undefined>(undefined)
  useEffect(() => {
    if (!navigationIntent || navigationIntent.sequence === lastNavigationSequence.current) return
    lastNavigationSequence.current = navigationIntent.sequence
    setTab(navigationIntent.tab)
  }, [navigationIntent])
  const [selectedID, setSelectedID] = useState("")
  const [selectedSuiteID, setSelectedSuiteID] = useState("")
  const caseSearch = useCatalogSearch(catalog.test_cases, (testCase) => [
    testCase.key, testCase.name, testCase.description ?? "", testCase.dimension, ...Object.keys(testCase.definitions), caseProtocolLabel(testCase), t(casePolicyKey(testCase)),
  ])
  const suiteSearch = useCatalogSearch(catalog.suites, (suite) => [
    suite.key, suite.name, suite.description, suite.protocol, PROTOCOL_LABELS[suite.protocol],
  ])
  const search = tab === "cases" ? caseSearch : suiteSearch
  const selected = caseSearch.rows.find((item) => item.id === selectedID) ?? caseSearch.rows[0]
  const selectedSuite = suiteSearch.rows.find((item) => item.id === selectedSuiteID) ?? suiteSearch.rows[0]
  const selectedEntity = tab === "cases" ? selected : selectedSuite
  const kind = tab === "cases" ? "case" : "suite"
  return (
    <PageFrame
      title={t("cases.title")}
      description={t("cases.description")}
      count={t("cases.count", { cases: catalog.test_cases.length, suites: catalog.suites.length })}
      inspector={tab === "cases" ? (selected ? <CaseInspector testCase={selected} catalog={catalog} /> : <EmptyInspector label={t("cases.noneSelectedCase")} />) : (selectedSuite ? <SuiteInspector suite={selectedSuite} catalog={catalog} /> : <EmptyInspector label={t("cases.noneSelectedSuite")} />)}
      inspectorLabel={t(tab === "cases" ? "cases.caseDetails" : "cases.suiteDetails")}
      actions={<><CatalogEditor kind={kind} catalog={catalog} actions={actions} mutate={mutate} pending={mutationPending} />{selectedEntity ? <CatalogEditor key={`${kind}-${selectedEntity.id}`} kind={kind} item={selectedEntity} catalog={catalog} actions={actions} mutate={mutate} pending={mutationPending} /> : null}<DeleteCatalogButton kind={kind} item={selectedEntity} action={tab === "cases" ? actions.deleteTestCase : actions.deleteSuite} mutate={mutate} pending={mutationPending} /></>}
    >
      {mutationError ? <div role="alert" className="border-t px-4 py-2 text-xs text-destructive">{mutationError}</div> : null}
      <Tabs value={tab} onValueChange={(value) => setTab(value as "cases" | "suites")} className="min-h-0 flex-1 gap-0">
        <div className="flex shrink-0 flex-wrap items-center gap-2 px-4 py-2">
          <TabsList variant="line" className="h-8"><TabsTrigger value="cases" className="text-xs">{t("cases.tabs.cases", { count: catalog.test_cases.length })}</TabsTrigger><TabsTrigger value="suites" className="text-xs">{t("cases.tabs.suites", { count: catalog.suites.length })}</TabsTrigger></TabsList>
          <CatalogSearch search={search} label={t(`search.${tab}`)} placeholder={t(`search.${tab}Placeholder`)} />
        </div>
      {search.empty ? <CatalogSearchEmpty onClear={search.clear} /> : tab === "cases" && catalog.test_cases.length === 0 ? (
        <CatalogEmpty title={t("cases.empty")} description={t("cases.emptyDescription")} />
      ) : tab === "cases" ? (
        <ScrollArea className="min-h-0 flex-1 px-4">
          <Table aria-label={tx("desktop:catalog_test_case_catalog")} className="min-w-[820px] table-fixed">
            <TableHeader className="sticky top-0 z-10 bg-background">
              <TableRow className="hover:bg-transparent">
                <TableHead className="h-8 pl-2 text-[11px]">{tx("desktop:catalog_case")}</TableHead>
                <TableHead className="h-8 w-28 text-[11px]">{tx("desktop:catalog_dimension")}</TableHead>
                <TableHead className="h-8 text-[11px]">{tx("catalog:protocolDesign.supportedProtocols")}</TableHead>
                <TableHead className="h-8 text-[11px]">{tx("desktop:catalog_policy")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {caseSearch.rows.map(testCase => (
                <CaseRow key={testCase.id} testCase={testCase} selected={testCase.id === selected?.id} onSelect={setSelectedID} t={t} />
              ))}
            </TableBody>
          </Table>
        </ScrollArea>
      ) : <SuiteTable suites={suiteSearch.rows} selectedID={selectedSuite?.id ?? ""} onSelect={setSelectedSuiteID} />}
      </Tabs>
    </PageFrame>
  )
}

function SuiteTable({ suites, selectedID, onSelect }: { suites: CatalogSuite[]; selectedID: string; onSelect: (id:string) => void }) {
  const { t } = useTranslation("catalog")
  if (!suites.length) return <CatalogEmpty title={t("cases.suiteEmpty")} description={t("cases.suiteEmptyDescription")} />
  return <ScrollArea className="min-h-0 flex-1 px-4">
    <Table aria-label={t("cases.suiteAria")} className="table-fixed">
      <TableHeader><TableRow>
        <TableHead className="h-8 pl-2 text-[11px]">{t("common.suite")}</TableHead>
        <TableHead className="h-8 w-24 text-right text-[11px]">{t("cases.caseCount")}</TableHead>
      </TableRow></TableHeader>
      <TableBody>{suites.map(suite => <TableRow key={suite.id}
        aria-selected={suite.id === selectedID}
        data-state={suite.id === selectedID ? "selected" : undefined}
        onClick={() => onSelect(suite.id)}>
        <TableCell className="min-w-0 py-2 pl-2 text-xs">
          <Button variant="link" size="sm" className="h-auto w-full justify-start whitespace-normal p-0 text-left text-xs [overflow-wrap:anywhere] no-underline hover:no-underline" aria-label={t("cases.viewSuite", { name: suite.name })}>
            {suite.name}
          </Button>
          <p className="mt-1 whitespace-pre-wrap text-[11px] leading-4 text-muted-foreground [overflow-wrap:anywhere]">{suite.description.trim() || t("cases.noSuiteDescription")}</p>
        </TableCell>
        <TableCell className="text-right text-xs tabular-nums">{suite.case_count}</TableCell>
      </TableRow>)}</TableBody>
    </Table>
  </ScrollArea>
}

function SuiteInspector({ suite, catalog }: { suite: CatalogSuite; catalog: CatalogSnapshot }) {
  const { t: tx } = useTranslation()
  const { t } = useTranslation("catalog")
  const cases = new Map(catalog.test_cases.map(testCase => [testCase.id, testCase]))
  return <>
    <InspectorHeader title={suite.name} subtitle={suite.id} />
    <Separator />
    <dl className="space-y-1 px-4 py-2">
      <InspectorRow label={t("common.version")} value={`r${suite.revision}`} />
      <CatalogDescriptionRow description={suite.description.trim() || t("cases.noSuiteDescription")} />
      <div data-slot="inspector-definition-row" className="py-2">
        <dt className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
          <span>{t("cases.pinnedCases")}</span>
          <span className="tabular-nums">{t("common.countItems", { count: suite.cases.length })}</span>
        </dt>
        <dd className="mt-1 min-w-0">
          {suite.cases.length ? (
            <ul aria-label={t("cases.pinnedCasesAria")}>
              {suite.cases.map(ref => (
                <li key={ref.case_id} className="flex min-w-0 items-start gap-2 py-1.5">
                  <span aria-hidden="true" className="mt-1.5 size-1 shrink-0 rounded-full bg-muted-foreground" />
                  <span className="min-w-0 break-words text-xs font-medium leading-4">
                    {cases.get(ref.case_id)?.name ?? tx("desktop:catalog_unknown_case")}
                    {cases.get(ref.case_id) ? <span className="mt-0.5 block text-[10px] font-normal text-muted-foreground">{caseProtocolLabel(cases.get(ref.case_id)!)}</span> : null}
                  </span>
                </li>
              ))}
            </ul>
          ) : <span className="text-xs text-muted-foreground">{t("cases.noPinnedCases")}</span>}
        </dd>
      </div>
    </dl>
  </>
}


function CaseInspector({ testCase, catalog }: { testCase: CatalogTestCase; catalog: CatalogSnapshot }) {
  const { t: tx } = useTranslation()
  const { t } = useTranslation("catalog")
  return (
    <>
      <InspectorHeader title={testCase.name} subtitle={testCase.id} />
      <Separator />
      <dl className="space-y-1 px-4 py-2">
        <InspectorRow label={tx("desktop:catalog_source_key")} value={testCase.key} />
        <CatalogDescriptionRow description={testCase.description?.trim() || t("cases.noCaseDescription")} />
        <InspectorRow label={t("protocolDesign.supportedProtocols")} value={caseProtocolLabel(testCase)} />
        <InspectorRow label={tx("desktop:catalog_dimension")} value={testCase.dimension} />
        <InspectorRow label={tx("desktop:catalog_execution_policy")} value={t(casePolicyKey(testCase))} />
        <InspectorRow label={tx("desktop:catalog_severity")} value={testCase.severity === "critical" ? tx("desktop:catalog_critical") : tx("desktop:catalog_normal")} />
        <InspectorRow label={tx("desktop:catalog_scheduling_owner")} value={tx("desktop:catalog_scheduled_by_plan_load")} />
        <InspectorRow label={tx("desktop:catalog_suite_catalog")} value={tx("desktop:catalog_value_reusable_suites", { value1: catalog.suites.length })} />
      </dl>
    </>
  )
}

function CatalogDescriptionRow({ description }: { description: string }) {
  const { t } = useTranslation("catalog")
  return <div data-slot="inspector-definition-row" className="min-w-0 py-2 [overflow-wrap:anywhere]">
    <dt className="text-[11px] text-muted-foreground">{t("protocolDesign.description")}</dt>
    <dd className="mt-1 min-w-0 whitespace-pre-wrap text-xs font-medium">{description}</dd>
  </div>
}

// Subscribe to language changes once in the workspace. A selection change
// only needs to redraw the previously and newly selected rows.
const CaseRow = memo(function CaseRow({ testCase, selected, onSelect, t }: {
  testCase: CatalogTestCase
  selected: boolean
  onSelect: (id: string) => void
  t: TFunction<"catalog">
}) {
  return (
    <TableRow
      data-state={selected ? "selected" : undefined}
      aria-selected={selected}
      onClick={() => onSelect(testCase.id)}
      className="h-11"
    >
      <TableCell className="py-1 pl-2">
        <Button variant="link" size="sm" className="h-auto w-full justify-start whitespace-normal p-0 text-left text-xs [overflow-wrap:anywhere] no-underline hover:no-underline" aria-label={t("cases.view", { name: testCase.name })}>
          {testCase.name}
        </Button>
        <div className="mt-0.5 text-[10px] text-muted-foreground">{testCase.key}</div>
        <p className="mt-1 whitespace-pre-wrap text-[11px] leading-4 text-muted-foreground [overflow-wrap:anywhere]">{testCase.description?.trim() || t("cases.noCaseDescription")}</p>
      </TableCell>
      <TableCell className="py-1 text-[11px] [overflow-wrap:anywhere]">{testCase.dimension}</TableCell>
      <TableCell className="py-1 text-[11px]">{caseProtocolLabel(testCase)}</TableCell>
      <TableCell className="py-1">
        <CasePolicyBadge testCase={testCase} label={t(casePolicyKey(testCase))} />
      </TableCell>
    </TableRow>
  )
})

function CasePolicyBadge({ testCase, label }: { testCase: CatalogTestCase; label: string }) {
  return (
    <Badge
      variant="outline"
      className={
        !testCase.enabled
          ? "border-0 bg-transparent text-muted-foreground"
          : testCase.execution_mode === "manual"
            ? "border-warning/25 bg-warning-soft text-warning-strong"
            : "border-0 bg-transparent text-success-strong"
      }
    >
      {label}
    </Badge>
  )
}

function casePolicyKey(testCase: CatalogTestCase): string {
  if (!testCase.enabled) return "cases.policyDisabled"
  if (testCase.execution_mode === "manual") return "cases.policyManual"
  if (testCase.default) return "cases.policyDefault"
  return "cases.policyAutomatic"
}

function caseProtocolLabel(testCase: CatalogTestCase) { return Object.keys(testCase.definitions).map(value => PROTOCOL_LABELS[value as CatalogProtocol]).join(" · ") }


export function PlansWorkspace({
  catalog,
  actions,
  mutate,
  mutationPending,
  mutationError,
  commandPending,
  onStartPlan,
}: {
  catalog: CatalogSnapshot
  actions: CatalogActions
  mutate: CatalogMutation
  mutationPending: boolean
  mutationError: string
  commandPending: boolean
  onStartPlan: (command: StartRunTargetCommand) => Promise<void>
  executionClient?: DesktopClient
}) {
  const { t } = useTranslation("catalog")
  const [selectedID, setSelectedID] = useState("")
  const search = useCatalogSearch(catalog.plans, (plan) => [
    plan.id, plan.name,
    plan.protocol,
    ...plan.entries.flatMap((suite) => [
      suite.entry_id, suite.target_id, suite.target_key, suite.target_name, suite.load_mode,
      t(`plans.load${suite.load_mode === "single" ? "Single" : suite.load_mode === "fixed_concurrency" ? "Fixed" : "Open"}`),
    ]),
  ])
  const selected = search.rows.find((item) => item.id === selectedID) ?? search.rows[0]
  return (
    <PageFrame
      title={t("plans.title")}
      description={t("plans.description")}
      count={t("plans.count", { count: catalog.plans.length })}
      inspector={
        selected ? (
          <PlanInspector plan={selected} />
        ) : (
          <EmptyInspector label={t("plans.noneSelected")} />
        )
      }
      inspectorFooter={selected ? (
        <div className="px-4 py-3">
          <NewRunSheet key={`${selected.id}:${selected.revision}`} plans={[{ id: selected.id, name: selected.name, description: selected.protocol, caseCount: selected.case_count, runCount: 0 }]} catalog={catalog} commandPending={commandPending} iconOnly triggerLabel={t("plans.run")} onStartRun={onStartPlan} />
        </div>
      ) : undefined}
      inspectorLabel={t("plans.details")}
      actions={<><CatalogEditor kind="plan" catalog={catalog} actions={actions} mutate={mutate} pending={mutationPending} />{selected ? <CatalogEditor key={`plan-${selected.id}`} kind="plan" item={selected} catalog={catalog} actions={actions} mutate={mutate} pending={mutationPending} /> : null}<DeleteCatalogButton kind="plan" item={selected?.builtin ? undefined : selected} action={actions.deletePlan} mutate={mutate} pending={mutationPending} /></>}
    >
      {mutationError ? <div role="alert" className="border-t px-4 py-2 text-xs text-destructive">{mutationError}</div> : null}
      <div className="flex shrink-0 items-center px-4 py-2">
        <CatalogSearch search={search} label={t("search.plans")} placeholder={t("search.plansPlaceholder")} />
      </div>
      {search.empty ? <CatalogSearchEmpty onClear={search.clear} /> : catalog.plans.length === 0 ? (
        <CatalogEmpty title={t("plans.empty")} description={t("plans.emptyDescription")} />
      ) : (
        <ScrollArea className="min-h-0 flex-1 px-4">
          <Table aria-label={t("plans.aria")} className="min-w-[720px] table-fixed">
            <TableHeader className="sticky top-0 z-10 bg-background">
              <TableRow className="hover:bg-transparent">
                <TableHead className="h-8 pl-2 text-[11px]">{t("common.plan")}</TableHead>
                <TableHead className="h-8 text-[11px]">{t("plans.objects")}</TableHead>
                <TableHead className="h-8 text-[11px]">{t("plans.executionPolicy")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {search.rows.map((plan) => (
                <TableRow
                  key={plan.id}
                  data-state={plan.id === selected?.id ? "selected" : undefined}
                  aria-selected={plan.id === selected?.id}
                  onClick={() => setSelectedID(plan.id)}
                  className="h-11"
                >
                  <TableCell className="py-1 pl-2">
                    <Button variant="link" size="sm" className="h-auto w-full justify-start whitespace-normal p-0 text-left text-xs [overflow-wrap:anywhere] no-underline hover:no-underline" aria-label={t("plans.view", { name: plan.name })}>
                      {plan.name}{plan.builtin ? <span className="ml-2 text-[10px] text-muted-foreground">{t("plans.builtin")}</span> : null}
                    </Button>
                    <div className="mt-0.5 text-[10px] text-muted-foreground">r{plan.revision} · {PROTOCOL_LABELS[plan.protocol]}</div>
                  </TableCell>
                  <TableCell className="py-1 text-[11px] text-muted-foreground">
                    {t("protocolDesign.entryCount", { entries: plan.entry_count, cases: plan.case_count })}
                    {plan.entry_count === 1 && plan.entries[0]?.performance ? (
                      <div className="mt-1 text-xs tabular-nums text-text-secondary">
                        <PerformanceProfileSummary profile={plan.entries[0].performance} compact />
                      </div>
                    ) : null}
                  </TableCell>
                  <TableCell className="py-1 text-[11px] text-muted-foreground">{t("plans.sequentialItems")}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </ScrollArea>
      )}
    </PageFrame>
  )
}

function PlanInspector({ plan }: { plan: CatalogPlan }) {
  const { t } = useTranslation("catalog")
  return <>
    <InspectorHeader title={plan.name} subtitle={plan.id} />
    <dl className="space-y-1 px-4 py-2">
      <InspectorRow label={t("plans.fixedVersion")} value={`r${plan.revision}`} />
      <InspectorRow label={t("plans.executionItems")} value={t("protocolDesign.entryCount", { entries: plan.entry_count, cases: plan.case_count })} />
    </dl>
    <section className="min-w-0 px-4 pb-4 pt-3" aria-label={t("plans.executionOrder")}>
      <h2 className="mb-4 text-sm font-semibold">{t("plans.executionOrder")}</h2>
      <ol className="space-y-5">
        {plan.entries.map((entry, index) => {
          const name = entry.name || entry.target_name
          return (
            <li key={entry.entry_id} className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3">
              <span aria-hidden="true" className="min-w-5 pt-0.5 font-mono text-xs tabular-nums text-muted-foreground">{String(index + 1).padStart(2, "0")}</span>
              <div className="min-w-0 space-y-1 [overflow-wrap:anywhere]">
                <h3 className="text-[13px] font-medium leading-5">{name}</h3>
                <p className="text-[11px] leading-5 text-muted-foreground">
                  {t(entry.performance ? "plans.performanceEntry" : "plans.protocolEntry")} · {t(entry.on_failure === "stop" ? "plans.failureStop" : "plans.failureContinue")}
                </p>
                {entry.performance ? (
                  <div className="text-xs leading-5 tabular-nums text-text-secondary"><PerformanceProfileSummary profile={entry.performance} compact /></div>
                ) : entry.target_name !== name ? (
                  <p className="text-xs leading-5 text-text-secondary">{t(entry.target_kind === "case" ? "plans.caseTarget" : "plans.suiteTarget", { name: entry.target_name })}</p>
                ) : null}
              </div>
            </li>
          )
        })}
      </ol>
    </section>
  </>
}

function StateBadge({ enabled }: { enabled: boolean }) {
  const { t } = useTranslation("catalog")
  return (
    <Badge
      variant="outline"
      className={enabled ? "border-0 bg-transparent text-success-strong" : "border-0 bg-transparent text-muted-foreground"}
    >
      {t(enabled ? "common.enabled" : "common.disabled")}
    </Badge>
  )
}

function CatalogEmpty({ title, description }: { title: string; description: string }) {
  return (
    <ScrollArea className="min-h-0 flex-1 px-4">
      <Empty className="px-0">
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{description}</EmptyDescription>
      </Empty>
    </ScrollArea>
  )
}
