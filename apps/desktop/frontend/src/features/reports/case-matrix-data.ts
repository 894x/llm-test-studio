import { DesktopDataError } from "@/app/data-error"
import { isUUID } from "@/features/catalog/data"
import { isProtocol, type ProtocolID } from "@/features/catalog/protocols"

export const matrixStatuses = ["passed", "failed", "indeterminate", "observed", "not_run", "not_covered", "no_record"] as const
const changes = ["", "changed", "regressed", "recovered", "conditions_changed", "coverage_changed"] as const
export type MatrixStatus = typeof matrixStatuses[number]
export type MatrixChange = typeof changes[number]
export type MatrixMode = "channels" | "history"
export type MatrixSubject = { id: string; name: string }
export type MatrixScope = { model: MatrixSubject; protocol: ProtocolID }
export type MatrixColumn = MatrixSubject & { channel_id: string; at?: string; tested: number; total: number }
export type MatrixCell = {
  status: MatrixStatus; change: MatrixChange; at?: string; report_id?: string; run_id?: string
  entry_id?: string; entry_name?: string; upstream_model?: string; revision?: number
}
export type MatrixRow = { id: string; key: string; name: string; dimension: string; cells: MatrixCell[] }
export type CaseMatrix = {
  schema_version: 1
  scopes: MatrixScope[]
  channels: MatrixSubject[]
  suites: MatrixSubject[]
  columns: MatrixColumn[]
  rows: MatrixRow[]
  history: MatrixCell[]
  model_id: string
  protocol: ProtocolID | ""
  channel_id: string
  baseline_id: string
  total_rows: number
  more_rows: boolean
  more_runs: boolean
}
export type CaseMatrixRequest = {
  mode: MatrixMode
  model_id: string
  protocol: ProtocolID | ""
  channel_id: string
  suite_id: string
  period_days: number
  search: string
  differences: boolean
  page: number
  run_page: number
  baseline_id: string
  case_id: string
}
export type ReadCaseMatrix = (request: CaseMatrixRequest) => Promise<CaseMatrix>
export type CaseMatrixExportSnapshot = {
  schema_version: 1
  exported_at: string
  watermark: string
  filters: {
    mode: MatrixMode
    model?: MatrixSubject
    protocol: ProtocolID | ""
    channel?: MatrixSubject
    suite?: MatrixSubject
    period_days: number
    search: string
    differences: boolean
    baseline_id?: string
  }
  columns: MatrixColumn[]
  rows: MatrixRow[]
}
export type ReadCaseMatrixExport = (request: CaseMatrixRequest, watermark: string) => Promise<CaseMatrixExportSnapshot>
export type SaveCaseMatrixJSON = (request: CaseMatrixRequest, watermark: string, locale: string) => Promise<boolean>
export const emptyCaseMatrix: CaseMatrix = {
  schema_version: 1, scopes: [], channels: [], suites: [], columns: [], rows: [], history: [],
  model_id: "", protocol: "", channel_id: "", baseline_id: "", total_rows: 0, more_rows: false, more_runs: false,
}

export function parseCaseMatrix(value: unknown): CaseMatrix {
  const data = record(value)
  if (data.schema_version !== 1 || (data.protocol !== "" && !isProtocol(data.protocol)) ||
      !optionalID(data.model_id) || !optionalID(data.channel_id) || !optionalID(data.baseline_id) ||
      !count(data.total_rows) || typeof data.more_rows !== "boolean" || typeof data.more_runs !== "boolean") throw invalid()

  const scopes = list(data.scopes).map((item): MatrixScope => {
    const scope = record(item)
    if (!isProtocol(scope.protocol)) throw invalid()
    return { model: subject(scope.model), protocol: scope.protocol }
  })
  const columns = matrixColumns(data.columns)
  return {
    schema_version: 1, scopes, columns, rows: matrixRows(data.rows, columns.length),
    channels: list(data.channels).map(subject),
    suites: list(data.suites).map(subject), history: list(data.history).map(cell),
    model_id: data.model_id, protocol: data.protocol, channel_id: data.channel_id, baseline_id: data.baseline_id,
    total_rows: data.total_rows, more_rows: data.more_rows, more_runs: data.more_runs,
  }
}

export function parseCaseMatrixExport(value: unknown): CaseMatrixExportSnapshot {
  const data = record(value)
  const filters = record(data.filters)
  if (data.schema_version !== 1 || !timestamp(data.exported_at) || typeof data.watermark !== "string" ||
      (filters.mode !== "channels" && filters.mode !== "history") ||
      (filters.protocol !== "" && !isProtocol(filters.protocol)) ||
      !count(filters.period_days) || typeof filters.search !== "string" || typeof filters.differences !== "boolean" ||
      (filters.baseline_id !== undefined && !isUUID(filters.baseline_id))) throw invalid()
  const columns = matrixColumns(data.columns)
  return {
    schema_version: 1, exported_at: data.exported_at, watermark: data.watermark,
    filters: {
      mode: filters.mode, protocol: filters.protocol, period_days: filters.period_days,
      model: exportSubject(filters.model), channel: exportSubject(filters.channel), suite: exportSubject(filters.suite),
      search: filters.search, differences: filters.differences, baseline_id: filters.baseline_id,
    },
    columns, rows: matrixRows(data.rows, columns.length),
  }
}

function matrixColumns(value: unknown): MatrixColumn[] {
  return list(value).map((value): MatrixColumn => {
    const item = record(value)
    if (!isUUID(item.channel_id) || !count(item.tested) || !count(item.total) || item.tested > item.total ||
        (item.at !== undefined && !timestamp(item.at))) throw invalid()
    return { ...subject(item), channel_id: item.channel_id, at: item.at, tested: item.tested, total: item.total }
  })
}

function matrixRows(value: unknown, columnCount: number): MatrixRow[] {
  return list(value).map((value): MatrixRow => {
    const row = record(value)
    const cells = list(row.cells).map(cell)
    if (!isUUID(row.id) || typeof row.key !== "string" || typeof row.name !== "string" ||
        typeof row.dimension !== "string" || cells.length !== columnCount) throw invalid()
    return { id: row.id, key: row.key, name: row.name, dimension: row.dimension, cells }
  })
}

function exportSubject(value: unknown): MatrixSubject | undefined {
  if (value === undefined) return undefined
  const item = record(value)
  if (!isUUID(item.id) || typeof item.name !== "string") throw invalid()
  return { id: item.id, name: item.name || item.id }
}

function cell(value: unknown): MatrixCell {
  const item = record(value)
  const status = matrixStatuses.find(status => status === item.status)
  const change = changes.find(change => change === item.change)
  if (!status || change === undefined) throw invalid()
  if (status === "no_record" || status === "not_covered") return { status, change }
  if (!isUUID(item.report_id) || !isUUID(item.run_id) || !isUUID(item.entry_id) || !timestamp(item.at) ||
      typeof item.entry_name !== "string" || typeof item.upstream_model !== "string" ||
      !count(item.revision) || item.revision < 1) throw invalid()
  return {
    status, change, at: item.at, report_id: item.report_id, run_id: item.run_id,
    entry_id: item.entry_id, entry_name: item.entry_name, upstream_model: item.upstream_model, revision: item.revision,
  }
}

function subject(value: unknown): MatrixSubject {
  const item = record(value)
  if (!isUUID(item.id) || typeof item.name !== "string" || !item.name.trim()) throw invalid()
  return { id: item.id, name: item.name }
}
function list(value: unknown): unknown[] {
  if (!Array.isArray(value)) throw invalid()
  return value
}
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw invalid()
  return value as Record<string, unknown>
}
function count(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0
}
function optionalID(value: unknown): value is string {
  return value === "" || isUUID(value)
}
function timestamp(value: unknown): value is string {
  return typeof value === "string" && value.endsWith("Z") && Number.isFinite(Date.parse(value))
}
function invalid() {
  return new DesktopDataError("Invalid case matrix")
}
