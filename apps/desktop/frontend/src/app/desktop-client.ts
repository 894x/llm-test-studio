import { parseProtocolComparisonPreview, type ProtocolComparisonPreview } from "@/features/quick-test/protocol-comparison-data"
import { parseHistoryRecyclePreview, parseHistoryRecycleTarget, parseRecycledHistoryEntry, parseRecycledHistoryPage, type HistoryRecycleTarget, type HistoryRecyclePreview, type RecycledHistoryEntry, type RecycledHistoryPage } from "@/features/history-recycle/data"
import type { QuickHistoryPage } from "@/features/quick-test/history-data"
import { parseBenchmarkCatalog, parseBenchmarkRun, parseBenchmarkPage, parseBenchmarkReport, parseBenchmarkDatasetInventory, parseBenchmarkDatasetDownload, type BenchmarkClient, type BenchmarkCommand } from "@/features/benchmarks/data"
import { benchmarkPreviewClient } from "@/features/benchmarks/preview-client"
import { parseStartupProgress, READY_STARTUP, type StartupProgress } from "./startup-progress"
import { parseDatabaseRecoveryResult, type DatabaseRecoveryResult } from "./database-recovery-data"
import { DesktopDataError } from "@/app/data-error"
import {
  isFingerprintNote, isFingerprintPlanID, parseFingerprintInspection, parseFingerprintLibrary,
  type FingerprintInspection, type FingerprintLibrary,
} from "@/features/fingerprint/data"
import { parseDesktopUpdate, UNAVAILABLE_UPDATE, type DesktopUpdateClient } from "@/features/updates/data"
import { parseReportComparison, type ReportComparison } from "@/features/reports/report-comparison-data"
import {
  emptyCaseMatrix, parseCaseMatrix, parseCaseMatrixExport, type CaseMatrixRequest,
  type ReadCaseMatrix, type ReadCaseMatrixExport, type SaveCaseMatrixJSON,
} from "@/features/reports/case-matrix-data"
import { EMPTY_REMOTE_NODES, parseRemoteNodes, parseRemoteNodeUpgrade, parseNullableRemoteNodeUpgrade,
  type StartRemoteNodeUpgradeCommand, type RemoteNodeUpgradeAction, type RemoteNodeUpgradeView, type RemoteNodesSnapshot, type RemoteNodeDraft,
  type RemoteNodeAction, type RemoteNodeTaskConcurrencyCommand, type HostKeyConfirmation, type DefaultExecutionCommand } from "@/features/remote-nodes/data"
import { parseQuickTaskDetail, type QuickTaskDetail, type RememberQuickTaskCredentialCommand } from "@/features/quick-test/task-draft"
import { translateDesktop as tx } from "@/i18n/runtime"
import { EMPTY_WORKSPACE, type WorkspaceSnapshot } from "@/features/runs/data"
import {
  EMPTY_COMPARISONS,
  parseComparisonSnapshot,
  type ComparisonSnapshot,
} from "@/features/comparisons/data"
import {
  EMPTY_CATALOG,
  parseCatalogSnapshot,
  selectCatalog,
  type CatalogScope,
  type CatalogActions,
  type CatalogSnapshot,
  type CreateChannelCommand,
  type SaveQuickTestTargetCommand,
  type CreateChannelModelCommand,
  type CreateModelCommand,
  type CreatePlanCommand,
  type CreateSuiteCommand,
  type CreateTestCaseCommand,
  type DeleteCommand,
  type FileMediaType,
  type UpdateChannelCommand,
  type UpdateChannelModelCommand,
  type UpdateModelCommand,
  type UpdatePlanCommand,
  type UpdateSuiteCommand,
  type UpdateTestCaseCommand,
} from "@/features/catalog/data"
import {
  EMPTY_REPORTS,
  parseExportedReport,
  parseReportDetail,
  parseReportSnapshot,
  type ExportedReport,
  type ReportDetail,
  type ReportExportFormat,
  type ReportSnapshot,
} from "@/features/reports/data"
import { parseJobView, parseJobPage, parsePerformanceResult, parseControlView, parseControlPage,
  type LaunchCommand, type JobView, type JobPage, type PerformanceResultView,
  type ControlInput, type ControlView, type ControlPageView } from "@/features/jobs/data"
import enCommon from "@/i18n/resources/en-US/common.json"
import zhCommon from "@/i18n/resources/zh-CN/common.json"
import {
  parseReportGenerationProgress, parseReportGenerationSnapshot,
  type ReportGenerationProgress, type ReportGenerationSnapshot,
} from "@/features/reports/generation-progress"

export type DesktopErrorCode =
	| "benchmark_invalid"
	| "benchmark_unavailable"
	| "benchmark_runtime_unavailable"
	| "benchmark_busy"
	| "benchmark_not_found"
	| "benchmark_format_unsupported"
  | "history_recycle_invalid"
  | "history_recycle_not_found"
  | "history_recycle_active"
  | "history_recycle_unconfirmed"
  | "history_recycle_unavailable"
  | "desktop_not_started"
  | "desktop_startup_failed"
  | "desktop_stopped"
  | "workspace_unavailable"
  | "catalog_unavailable"
  | "reports_unavailable"
  | "run_commands_unavailable"
  | "comparison_unavailable"
  | "diagnostics_unavailable"
  | "quick_test_unavailable"
  | "invalid_identifier"
  | "operation_cancelled"
  | "operation_failed"
  | "run_invalid"
  | "run_not_runnable"
  | "run_not_active"
  | "quick_task_credential_unavailable"
  | "plan_protocol_mismatch"
  | "catalog_invalid"
  | "catalog_revision_conflict"
  | "catalog_not_found"
  | "catalog_saved_refresh_failed"
  | "comparison_invalid"
  | "comparison_not_ready"
  | "comparison_target_unmapped"
  | "comparison_channel_not_ready"
  | "remote_nodes_unavailable"
  | "remote_node_invalid"
  | "remote_node_revision_conflict"
  | "remote_node_not_found"
  | "remote_node_re_pair_required"
  | "remote_node_still_referenced"
  | "remote_node_usage_unavailable"
  | "remote_node_credential_unavailable"
  | "remote_node_busy"
  | "remote_node_commit_unconfirmed"
  | "remote_node_upgrade_required"
  | "remote_node_identity_conflict"
  | "job_submission_too_large"
  | "job_invalid"
  | "job_not_found"
  | "job_conflict"
  | "job_unavailable"
  | "job_confirmation_pending"
  | "job_commit_unconfirmed"
  | "job_query_unavailable"
  | "job_commands_unavailable"
  | "file_input_invalid"
  | "file_input_too_large"
  | "file_input_limit"
  | "file_input_busy"
  | "file_input_not_found"
  | "file_input_unavailable"

type PublicErrorMessages = Record<DesktopErrorCode, string> & {
  operationFailed: string
}

const PUBLIC_ERROR_MESSAGES = {
  "zh-CN": zhCommon.error as PublicErrorMessages,
  "en-US": enCommon.error as PublicErrorMessages,
} as const

export class DesktopClientError extends Error {
  readonly code: DesktopErrorCode

  constructor(code: DesktopErrorCode) {
    super(currentPublicErrorMessages()[code])
    this.name = "DesktopClientError"
    this.code = code
  }
}

export function publicDesktopErrorMessage(
  error: unknown,
  fallback: string,
): string {
  return error instanceof DesktopClientError
    ? currentPublicErrorMessages()[error.code]
    : fallback
}

export function publicDesktopOperationErrorMessage(
  error: unknown,
  operation: string,
  fallback: string,
): string {
  return currentPublicErrorMessages().operationFailed
    .replace("{{operation}}", operation)
    .replace("{{message}}", publicDesktopErrorMessage(error, fallback))
}

function currentPublicErrorMessages(): PublicErrorMessages {
  return typeof document !== "undefined" && document.documentElement.lang === "en-US"
    ? PUBLIC_ERROR_MESSAGES["en-US"]
    : PUBLIC_ERROR_MESSAGES["zh-CN"]
}

export function isCatalogSavedRefreshFailure(error: unknown): error is DesktopClientError {
  return error instanceof DesktopClientError && error.code === "catalog_saved_refresh_failed"
}

export interface DesktopClient extends CatalogActions, BenchmarkClient, DesktopUpdateClient {
  previewHistoryRecycle(target: HistoryRecycleTarget): Promise<HistoryRecyclePreview>
  getRecycledHistory(after: string): Promise<RecycledHistoryPage>
  recycleHistory(target: HistoryRecycleTarget): Promise<RecycledHistoryEntry>
  restoreHistory(target: HistoryRecycleTarget): Promise<RecycledHistoryEntry>
  getStartupProgress(): Promise<StartupProgress>
  backupAndCreateDatabase(): Promise<DatabaseRecoveryResult>
  openDatabaseRecoveryDirectory(): Promise<void>
  createLocalFileSelection(command: CreateLocalFileSelectionCommand): Promise<LocalFileSelection>
  releaseLocalFileSelection(selectionID: string): Promise<void>
  getRemoteNodes(): Promise<RemoteNodesSnapshot>
  saveRemoteNode(command: RemoteNodeDraft): Promise<void>
  refreshRemoteNode(command: RemoteNodeAction): Promise<void>
  setRemoteNodeTaskConcurrency(command: RemoteNodeTaskConcurrencyCommand): Promise<void>
  confirmRemoteNodeHostKey(command: HostKeyConfirmation): Promise<void>
  selectDefaultExecution(command: DefaultExecutionCommand): Promise<void>
  retryRemoteInstallation(command: RemoteNodeAction): Promise<void>
  removeRemoteNode(command: RemoteNodeAction): Promise<void>
  startRemoteNodeUpgrade(command: StartRemoteNodeUpgradeCommand): Promise<RemoteNodeUpgradeView>
  getRemoteNodeUpgrade(id: string): Promise<RemoteNodeUpgradeView | null>
  retryRemoteNodeUpgrade(command: RemoteNodeUpgradeAction): Promise<RemoteNodeUpgradeView>
  recoverRemoteNodeUpgrade(command: RemoteNodeUpgradeAction): Promise<RemoteNodeUpgradeView>
  getDiagnostics(): Promise<DesktopDiagnosticsSnapshot>
  openDiagnosticsDirectory(): Promise<void>
  getAvailableReports(ids: string[]): Promise<string[]>
  getOverview(): Promise<OverviewSnapshot>
  getRunHistory(after: string): Promise<RunHistoryPage>
  getFingerprintRunHistory(after: string): Promise<RunHistoryPage>
  getRunSummaries(ids: string[]): Promise<RunHistoryPage>
  getQuickTestHistory(after: string): Promise<QuickHistoryPage>
  getWorkspace(): Promise<WorkspaceSnapshot>
  getCatalog(scope: CatalogScope): Promise<CatalogSnapshot>
  getReports(): Promise<ReportSnapshot>
  getReportGeneration(): Promise<ReportGenerationSnapshot>
  subscribeReportGeneration(onProgress: (progress: ReportGenerationProgress) => void): () => void
  subscribeRemoteResults(onChange: () => void): () => void
  getReportDetail(reportId: string): Promise<ReportDetail>
  getModelFingerprint?(): Promise<FingerprintLibrary>
  inspectFingerprintReport?(reportID: string, record: boolean): Promise<FingerprintInspection>
  compareReports(reportIDs: string[], baselineID: string): Promise<ReportComparison>
  getCaseMatrix?: ReadCaseMatrix
  getCaseMatrixExport?: ReadCaseMatrixExport
  saveCaseMatrixJSON?: SaveCaseMatrixJSON
  exportReport(reportId: string, format: ReportExportFormat, watermark: string, locale: string): Promise<ExportedReport>
  saveReportExport(filename: string, mediaType: string, dataBase64: string, locale: string): Promise<boolean>
  copyReportPNG(dataBase64: string): Promise<void>
  getComparisons(after?: string, ids?: string[]): Promise<ComparisonSnapshot>
  launchJob(command: LaunchCommand): Promise<JobView>
  previewProtocolComparison?(planID: string, suiteID: string): Promise<ProtocolComparisonPreview>
  getJobs(after: string, limit: number): Promise<JobPage>
  getJob(jobID: string): Promise<JobView>
  getJobPerformanceResult(jobID: string): Promise<PerformanceResultView>
  controlJob(command: ControlInput): Promise<ControlView>
  getJobControls(jobID: string, after: string, limit: number): Promise<ControlPageView>
  retryJobControl(commandID: string): Promise<ControlView>
  getQuickTask(runId: string): Promise<QuickTaskDetail>
  rememberQuickTaskCredential(command: RememberQuickTaskCredentialCommand): Promise<void>
  forgetQuickTaskCredential(runId: string): Promise<void>
}

export const MAX_LOCAL_FILE_BYTES = 1048576
const MAX_LOCAL_FILE_BASE64_LENGTH = 1398104
const MAX_LOCAL_FILE_DOCUMENT_BYTES = 1400000
export type CreateLocalFileSelectionCommand = { data_base64: string; media_type: FileMediaType }
export type LocalFileSelection = { selection_id: string; sha256: string; size: number; media_type: FileMediaType }

function localFileSelectionDocument(command: CreateLocalFileSelectionCommand): string {
  if (!isRecord(command) || Object.keys(command).length !== 2 ||
    (command.media_type !== "image/png" && command.media_type !== "image/jpeg") ||
    typeof command.data_base64 !== "string" || !command.data_base64.length ||
    command.data_base64.length % 4 !== 0) throw new DesktopClientError("file_input_invalid")
  if (command.data_base64.length > MAX_LOCAL_FILE_BASE64_LENGTH) throw new DesktopClientError("file_input_too_large")
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(command.data_base64)) throw new DesktopClientError("file_input_invalid")
  const size = command.data_base64.length / 4 * 3 - (command.data_base64.endsWith("==") ? 2 : command.data_base64.endsWith("=") ? 1 : 0)
  if (size > MAX_LOCAL_FILE_BYTES) throw new DesktopClientError("file_input_too_large")
  const document = JSON.stringify(command)
  if (new TextEncoder().encode(document).byteLength > MAX_LOCAL_FILE_DOCUMENT_BYTES) throw new DesktopClientError("file_input_too_large")
  return document
}

function parseLocalFileSelection(value: unknown): LocalFileSelection {
  if (!isRecord(value) || Object.keys(value).length !== 4 || !isUUID(value.selection_id) ||
    typeof value.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(value.sha256) ||
    !Number.isSafeInteger(value.size) || (value.size as number) < 1 || (value.size as number) > MAX_LOCAL_FILE_BYTES ||
    (value.media_type !== "image/png" && value.media_type !== "image/jpeg")) throw new DesktopDataError("Invalid local file selection")
  return { selection_id: value.selection_id, sha256: value.sha256, size: value.size as number, media_type: value.media_type }
}

export type DesktopDiagnosticsSnapshot = {
  schema_version: 1
  available: boolean
  format: "jsonl"
  max_file_bytes: number
  backup_files: number
  run_correlation: boolean
  request_correlation: boolean
}

type WailsDesktopBinding = {
  GetDesktopUpdate(): Promise<unknown>
  CheckDesktopUpdate(): Promise<unknown>
  DownloadDesktopUpdate(): Promise<unknown>
  CancelDesktopUpdate(): Promise<unknown>
  SetDesktopUpdatePreferences(autoCheck: boolean, skip: boolean): Promise<unknown>
  InstallDesktopUpdate(): Promise<unknown>
  OpenDesktopUpdateRelease(): Promise<unknown>
  GetBenchmarkDatasets(): Promise<unknown>
  ManageBenchmarkDataset(id: string, action: string): Promise<unknown>
  GetBenchmarkCatalog(): Promise<unknown>
  PrepareBenchmarkRuntime(): Promise<unknown>
  StartBenchmark(command: BenchmarkCommand): Promise<unknown>
  GetBenchmarks(after: string): Promise<unknown>
  GetBenchmark(id: string): Promise<unknown>
  GetBenchmarkReportOwner(reportID: string): Promise<unknown>
  CancelBenchmark(id: string): Promise<unknown>
  GetBenchmarkReport(runID: string, reportID: string, after: string): Promise<unknown>
  ExportBenchmarkReport(runID: string, reportID: string): Promise<unknown>
  PreviewHistoryRecycle(target: HistoryRecycleTarget): Promise<unknown>
  GetRecycledHistory(after: string): Promise<unknown>
  RecycleHistory(target: HistoryRecycleTarget): Promise<unknown>
  RestoreHistory(target: HistoryRecycleTarget): Promise<unknown>
  GetStartupProgress(): Promise<unknown>
  BackupAndCreateDatabase(): Promise<unknown>
  OpenDatabaseRecoveryDirectory(): Promise<void>
  CreateLocalFileSelection(document: string): Promise<unknown>
  ReleaseLocalFileSelection(selectionID: string): Promise<unknown>
  GetRemoteNodes(): Promise<unknown>
  StartRemoteNodeUpgrade(command: StartRemoteNodeUpgradeCommand): Promise<unknown>
  GetRemoteNodeUpgrade(id: string): Promise<unknown>
  RetryRemoteNodeUpgrade(command: RemoteNodeUpgradeAction): Promise<unknown>
  RecoverRemoteNodeUpgrade(command: RemoteNodeUpgradeAction): Promise<unknown>
  SaveRemoteNode(command: RemoteNodeDraft): Promise<unknown>
  RefreshRemoteNode(command: RemoteNodeAction): Promise<unknown>
  SetRemoteNodeTaskConcurrency(command: RemoteNodeTaskConcurrencyCommand): Promise<unknown>
  ConfirmRemoteNodeHostKey(command: HostKeyConfirmation): Promise<unknown>
  SelectDefaultExecution(command: DefaultExecutionCommand): Promise<unknown>
  RetryRemoteInstallation(command: RemoteNodeAction): Promise<unknown>
  RemoveRemoteNode(command: RemoteNodeAction): Promise<unknown>
  GetDiagnostics(): Promise<unknown>
  OpenDiagnosticsDirectory(): Promise<unknown>
  ReportFrontendDiagnostic(diagnostic: FrontendDiagnostic): Promise<unknown>
  GetAvailableReports(document: string): Promise<unknown>
  GetOverview(): Promise<unknown>
  GetRunHistory(after: string): Promise<unknown>
  GetFingerprintRunHistory(after: string): Promise<unknown>
  GetRunSummaries(ids: string): Promise<unknown>
  GetQuickTestHistory(after: string): Promise<unknown>
  GetWorkspace(): Promise<unknown>
  GetCatalog(scope: CatalogScope): Promise<unknown>
  GetReports(): Promise<unknown>
  GetReportGeneration(): Promise<unknown>
  GetReportDetail(reportId: string): Promise<unknown>
  GetModelFingerprint?(): Promise<unknown>
  InspectFingerprintReport?(reportID: string, record: boolean): Promise<unknown>
  CompareReports(reportIDs: string[], baselineID: string): Promise<unknown>
  GetCaseMatrix(request: CaseMatrixRequest): Promise<unknown>
  GetCaseMatrixExport(request: CaseMatrixRequest, watermark: string): Promise<unknown>
  SaveCaseMatrixJSON(request: CaseMatrixRequest, watermark: string, locale: string): Promise<unknown>
  ExportReport(reportId: string, format: ReportExportFormat, watermark: string, locale: string): Promise<unknown>
  SaveReportExport(filename: string, mediaType: string, dataBase64: string, locale: string): Promise<unknown>
  CopyReportPNG(dataBase64: string): Promise<unknown>
  GetComparisonHistory(after: string, ids: string): Promise<unknown>
  GetComparisons(): Promise<unknown>
  LaunchJob(command: LaunchCommand): Promise<unknown>
  PreviewProtocolComparison?(planID: string, suiteID: string): Promise<unknown>
  GetJobs(after: string, limit: number): Promise<unknown>
  GetJob(jobID: string): Promise<unknown>
  GetJobPerformanceResult(jobID: string): Promise<unknown>
  ControlJob(command: ControlInput): Promise<unknown>
  GetJobControls(jobID: string, after: string, limit: number): Promise<unknown>
  RetryJobControl(commandID: string): Promise<unknown>
  GetQuickTask(runId: string): Promise<unknown>
  RememberQuickTaskCredential(command: RememberQuickTaskCredentialCommand): Promise<unknown>
  ForgetQuickTaskCredential(runId: string): Promise<unknown>
  CreateModel(command: CreateModelCommand): Promise<unknown>
  UpdateModel(command: UpdateModelCommand): Promise<unknown>
  DeleteModel(command: DeleteCommand): Promise<unknown>
  SaveQuickTestTarget(command: SaveQuickTestTargetCommand): Promise<unknown>
  CreateChannel(command: CreateChannelCommand): Promise<unknown>
  UpdateChannel(command: UpdateChannelCommand): Promise<unknown>
  DeleteChannel(command: DeleteCommand): Promise<unknown>
  CreateChannelModel(command: CreateChannelModelCommand): Promise<unknown>
  UpdateChannelModel(command: UpdateChannelModelCommand): Promise<unknown>
  DeleteChannelModel(command: DeleteCommand): Promise<unknown>
  CreateTestCase(command: CreateTestCaseCommand): Promise<unknown>
  UpdateTestCase(command: UpdateTestCaseCommand): Promise<unknown>
  DeleteTestCase(command: DeleteCommand): Promise<unknown>
  CreateSuite(command: CreateSuiteCommand): Promise<unknown>
  UpdateSuite(command: UpdateSuiteCommand): Promise<unknown>
  DeleteSuite(command: DeleteCommand): Promise<unknown>
  CreatePlan(command: CreatePlanCommand): Promise<unknown>
  UpdatePlan(command: UpdatePlanCommand): Promise<unknown>
  DeletePlan(command: DeleteCommand): Promise<unknown>
}

type FrontendDiagnosticBinding = Pick<WailsDesktopBinding, "ReportFrontendDiagnostic">

type FrontendDiagnostic = {
  operation: "load_workspace" | "load_catalog" | "load_reports" | "load_comparisons"
  error_code: "frontend_data_invalid" | "frontend_operation_failed"
  detail: string
}

const REQUIRED_WAILS_BINDING_METHODS = [
  "GetDesktopUpdate", "CheckDesktopUpdate", "DownloadDesktopUpdate", "CancelDesktopUpdate", "SetDesktopUpdatePreferences", "InstallDesktopUpdate", "OpenDesktopUpdateRelease",
  "GetBenchmarkDatasets", "ManageBenchmarkDataset",
  "GetBenchmarkCatalog", "PrepareBenchmarkRuntime", "StartBenchmark", "GetBenchmarks", "GetBenchmark", "GetBenchmarkReportOwner", "CancelBenchmark", "GetBenchmarkReport", "ExportBenchmarkReport",
  "PreviewHistoryRecycle", "GetRecycledHistory", "RecycleHistory", "RestoreHistory",
  "CreateLocalFileSelection", "ReleaseLocalFileSelection",
  "GetRemoteNodes", "SaveRemoteNode", "RefreshRemoteNode", "SetRemoteNodeTaskConcurrency", "ConfirmRemoteNodeHostKey", "SelectDefaultExecution",
  "RetryRemoteInstallation", "RemoveRemoteNode",
  "StartRemoteNodeUpgrade", "GetRemoteNodeUpgrade", "RetryRemoteNodeUpgrade", "RecoverRemoteNodeUpgrade",
  "GetDiagnostics", "OpenDiagnosticsDirectory", "ReportFrontendDiagnostic",
  "GetStartupProgress", "BackupAndCreateDatabase", "OpenDatabaseRecoveryDirectory", "GetOverview", "GetAvailableReports", "GetRunHistory", "GetFingerprintRunHistory", "GetRunSummaries", "GetQuickTestHistory", "GetWorkspace", "GetCatalog", "GetReports", "GetCaseMatrix", "GetReportGeneration", "GetReportDetail", "ExportReport",
  "CompareReports", "GetCaseMatrixExport", "SaveCaseMatrixJSON", "SaveReportExport", "CopyReportPNG", "GetComparisons", "GetComparisonHistory", "LaunchJob", "GetJobs", "GetJob", "GetJobPerformanceResult", "ControlJob", "GetJobControls", "RetryJobControl", "GetQuickTask", "RememberQuickTaskCredential", "ForgetQuickTaskCredential",
  "CreateModel", "UpdateModel", "DeleteModel", "CreateChannel", "SaveQuickTestTarget",
  "UpdateChannel", "DeleteChannel", "CreateChannelModel", "UpdateChannelModel",
  "DeleteChannelModel", "CreateTestCase", "UpdateTestCase", "DeleteTestCase", "CreateSuite",
  "UpdateSuite", "DeleteSuite", "CreatePlan", "UpdatePlan", "DeletePlan",
] as const satisfies ReadonlyArray<keyof WailsDesktopBinding>

const WAILS_BINDING_WAIT_TIMEOUT_MS = 1_500
const WAILS_BINDING_POLL_INTERVAL_MS = 25

class WailsBindingUnavailableError extends DesktopClientError {
  readonly diagnosticDetail: string

  constructor(diagnosticDetail: string) {
    super("workspace_unavailable")
    this.name = "WailsBindingUnavailableError"
    this.diagnosticDetail = diagnosticDetail
  }
}

export function createDesktopClient(): DesktopClient {
  const candidate = readWailsBindingCandidate()
  const binding = readWailsBinding(candidate)
  if (binding) return wailsClient(binding)
  if (import.meta.env.DEV && !candidate) return createLazyFixtureClient()
  return wailsClient(deferredWailsBinding(candidate))
}

export function createFixtureClient(
  initial: WorkspaceSnapshot,
  catalog: CatalogSnapshot = EMPTY_CATALOG,
  reports: ReportSnapshot = EMPTY_REPORTS,
	comparisons: ComparisonSnapshot = EMPTY_COMPARISONS,
): DesktopClient {
  const workspace = cloneSnapshot(initial)
  let catalogState = structuredClone(catalog)
	const comparisonState = structuredClone(comparisons)
  const nextID = () => crypto.randomUUID()
  const quickTasks = new Map<string, QuickTaskDetail>()
  const rememberedTaskCredentials = new Set<string>()
  const refreshChannelCounts = () => {
    catalogState.channels = catalogState.channels.map((channel) => ({
      ...channel,
      model_count: catalogState.channel_models.filter((mapping) => mapping.channel_id === channel.id).length,
    }))
  }
  return {
    ...benchmarkPreviewClient(),
    async previewHistoryRecycle() { throw new DesktopClientError("history_recycle_unavailable") },
    async getRecycledHistory() { return { schema_version: 1, entries: [], next_cursor: "", has_more: false } },
    async recycleHistory() { throw new DesktopClientError("history_recycle_unavailable") },
    async restoreHistory() { throw new DesktopClientError("history_recycle_unavailable") },
    async createLocalFileSelection() { throw new DesktopClientError("file_input_unavailable") },
    async releaseLocalFileSelection() { throw new DesktopClientError("file_input_unavailable") },
    async getDesktopUpdate() { return { ...UNAVAILABLE_UPDATE } },
    async checkDesktopUpdate() { return { ...UNAVAILABLE_UPDATE } },
    async downloadDesktopUpdate() { return { ...UNAVAILABLE_UPDATE } },
    async cancelDesktopUpdate() { return { ...UNAVAILABLE_UPDATE } },
    async setDesktopUpdatePreferences() { return { ...UNAVAILABLE_UPDATE } },
    async installDesktopUpdate() { return { ...UNAVAILABLE_UPDATE } },
    async openDesktopUpdateRelease() {},
    async getDiagnostics() {
      return fixtureDiagnosticsSnapshot()
    },
    async getRemoteNodes() { return structuredClone(EMPTY_REMOTE_NODES) },
    async saveRemoteNode() { throw new DesktopClientError("remote_nodes_unavailable") },
    async refreshRemoteNode() { throw new DesktopClientError("remote_nodes_unavailable") },
    async setRemoteNodeTaskConcurrency() { throw new DesktopClientError("remote_nodes_unavailable") },
    async confirmRemoteNodeHostKey() { throw new DesktopClientError("remote_nodes_unavailable") },
    async selectDefaultExecution() { throw new DesktopClientError("remote_nodes_unavailable") },
    async retryRemoteInstallation() { throw new DesktopClientError("remote_nodes_unavailable") },
    async removeRemoteNode() { throw new DesktopClientError("remote_nodes_unavailable") },
    async startRemoteNodeUpgrade() { throw new DesktopClientError("remote_nodes_unavailable") },
    async getRemoteNodeUpgrade() { return null },
    async retryRemoteNodeUpgrade() { throw new DesktopClientError("remote_nodes_unavailable") },
    async recoverRemoteNodeUpgrade() { throw new DesktopClientError("remote_nodes_unavailable") },
    async openDiagnosticsDirectory() {},
    async getReportGeneration() { return { schema_version: 1, runs: [] } },
    subscribeReportGeneration() { return () => {} },
    subscribeRemoteResults() { return () => {} },
    async getStartupProgress() { return { ...READY_STARTUP } },
    async backupAndCreateDatabase() { throw new DesktopClientError("operation_failed") },
    async openDatabaseRecoveryDirectory() { throw new DesktopClientError("operation_failed") },
    async getAvailableReports(ids) { return reports.reports.filter(report => ids.includes(report.id)).map(report => report.id) },
    async getOverview() { return createOverviewSnapshot(workspace, catalogState, reports) },
    async getRunHistory(after) {
      const runs = workspace.runs.filter(run => !run.job_id).sort((a,b) => b.started_at.localeCompare(a.started_at) || b.id.localeCompare(a.id))
      const offset = after ? runs.findIndex(run => run.id === after) + 1 : 0
      return structuredClone({ schema_version: 1, runs: runs.slice(offset, offset + 25), next_cursor: offset + 25 < runs.length ? runs[offset + 24].id : "" })
    },
    async getFingerprintRunHistory(after) {
      const runs = workspace.runs.filter(run => isFingerprintPlanID(run.plan_id))
        .sort((a, b) => b.started_at.localeCompare(a.started_at) || b.id.localeCompare(a.id))
      const offset = after ? runs.findIndex(run => run.id === after) + 1 : 0
      return structuredClone({ schema_version: 1, runs: runs.slice(offset, offset + 25), next_cursor: offset + 25 < runs.length ? runs[offset + 24].id : "" })
    },
    async getRunSummaries(ids) { return structuredClone({ schema_version: 1, runs: workspace.runs.filter(run => ids.includes(run.id)), next_cursor: "" }) },
    async getQuickTestHistory(after) {
      const items = [
        ...workspace.runs.filter(run => run.source === "quick_task").map(run => ({ key: `${run.started_at}|run|${run.id}`, run })),
        ...reports.reports.filter(report => report.source === "quick_performance").map(report => ({ key: `${report.generated_at}|performance|${report.id}`, report })),
      ].sort((a,b) => b.key.localeCompare(a.key)).filter(item => !after || item.key < after)
      const page = items.slice(0,25)
      return structuredClone({ schema_version: 1, runs: page.flatMap(item => "run" in item ? [item.run] : []),
        reports: page.flatMap(item => "report" in item ? [item.report] : []), next_cursor: items.length > 25 ? page[24].key : "" })
    },
    async getWorkspace() {
      return cloneSnapshot(workspace)
    },
    async getCatalog(scope) {
      return structuredClone(selectCatalog(catalogState, scope))
    },
    async getReports() {
      return structuredClone(reports)
    },
		async compareReports() { throw new DesktopClientError("reports_unavailable") },
    async getCaseMatrix() { return emptyCaseMatrix },
		async getReportDetail(reportId) {
			const summary = reports.reports.find((report) => report.id === reportId)
			if (!summary) throw new DesktopClientError("invalid_identifier")
			return fixtureReportDetail(summary)
		},
		async exportReport(reportId, format, watermark) {
			const summary = reports.reports.find((report) => report.id === reportId)
			if (!summary) throw new DesktopClientError("invalid_identifier")
			const detail = fixtureReportDetail(summary)
			const mediaTypes: Record<ReportExportFormat, string> = { json: "application/json", html: "text/html; charset=utf-8", png: "image/png", pdf: "application/pdf" }
			const payload = format === "json" ? JSON.stringify({ watermark: watermark.trim() || "rhzs", ...detail }, null, 2) : `LLM Test Studio ${format.toUpperCase()} report ${reportId} watermark ${watermark.trim() || "rhzs"}`
			return { filename: `llm-test-studio-report-${reportId}.${format}`, media_type: mediaTypes[format], data_base64: bytesToBase64(new TextEncoder().encode(payload)) }
		},
		async saveReportExport() {
			return true
		},
		async copyReportPNG() {},
		async getComparisons() {
			return structuredClone(comparisonState)
		},

    async launchJob() { throw new DesktopClientError("job_commands_unavailable") },
    async getJobs() { return { schema_version: 1, jobs: [], next_cursor: "", has_more: false } },
    async getJob() { throw new DesktopClientError("job_not_found") },
    async getJobPerformanceResult() { throw new DesktopClientError("job_not_found") },
    async controlJob() { throw new DesktopClientError("job_commands_unavailable") },
    async getJobControls(jobID) { return { schema_version: 1, job_id: jobID, commands: [], next_cursor: "", has_more: false } },
    async retryJobControl() { throw new DesktopClientError("job_commands_unavailable") },
    async getQuickTask(runId) {
      const detail = quickTasks.get(runId)
      if (!detail) throw new DesktopClientError("run_not_runnable")
      const credentialRunID = rememberedTaskCredentials.has(runId) ? runId : detail.credential_run_id && rememberedTaskCredentials.has(detail.credential_run_id) ? detail.credential_run_id : undefined
      return { ...structuredClone(detail), credential_run_id: credentialRunID }
    },
    async rememberQuickTaskCredential(command) {
      const source = quickTasks.get(command.run_id)
      if (!source || source.channel_id || !command.api_key || source.base_url !== command.base_url || source.suite.protocol !== command.protocol) throw new DesktopClientError("run_not_runnable")
      rememberedTaskCredentials.add(command.run_id)
    },
    async forgetQuickTaskCredential(runId) { rememberedTaskCredentials.delete(runId) },
    async createModel(command) {
      catalogState.models.push({ id: nextID(), revision: 1, ...structuredClone(command) })
      return structuredClone(catalogState)
    },
    async updateModel(command) {
      catalogState.models = replaceByID(catalogState.models, command.id, {
        id: command.id,
        revision: command.expected_revision + 1,
        name: command.name,
        protocols: [...command.protocols],
        capabilities: [...command.capabilities],
      })
      return structuredClone(catalogState)
    },
    async deleteModel(command) {
      catalogState.models = removeByID(catalogState.models, command.id)
      return structuredClone(catalogState)
    },
    async saveQuickTestTarget(command) {
      const namedModels = catalogState.models.filter(model => model.name === command.model_name)
      const userModels = namedModels.filter(model => !model.builtin)
      const matches = userModels.length > 0 ? userModels : namedModels
      if (matches.length > 1) throw new DesktopClientError("catalog_revision_conflict")
      let model = matches[0]
      if (!model) {
        model = { id: nextID(), revision: 1, name: command.model_name, protocols: [command.protocol], capabilities: [] }
        catalogState.models.push(model)
      } else if (!model.protocols.includes(command.protocol)) {
        model.protocols.push(command.protocol)
        model.revision += 1
        delete model.builtin
      }
      const channelID = nextID()
      catalogState.channels.push({ id: channelID, revision: 1, name: command.name, base_url: command.base_url, enabled: true, credential_configured: true, model_count: 1 })
      catalogState.channel_models.push({ id: nextID(), revision: 1, channel_id: channelID, model_id: model.id, upstream_model_name: command.model_name, protocols: [command.protocol] })
      return { catalog: structuredClone(catalogState), channel_id: channelID }
    },
    async createChannel(command) {
      catalogState.channels.push({ id: nextID(), revision: 1, name: command.name, base_url: command.base_url, enabled: command.enabled, credential_configured: true, model_count: 0 })
      return structuredClone(catalogState)
    },
    async updateChannel(command) {
      const current = catalogState.channels.find((channel) => channel.id === command.id)
      if (!current) throw new DesktopClientError("invalid_identifier")
      catalogState.channels = replaceByID(catalogState.channels, command.id, {
        id: command.id,
        revision: command.expected_revision + 1,
        name: command.name,
        base_url: command.base_url,
        enabled: command.enabled,
        credential_configured: true,
        model_count: current.model_count,
      })
      return structuredClone(catalogState)
    },
    async deleteChannel(command) {
      catalogState.channels = removeByID(catalogState.channels, command.id)
      return structuredClone(catalogState)
    },
    async createChannelModel(command) {
      catalogState.channel_models.push({ id: nextID(), revision: 1, ...structuredClone(command) })
      refreshChannelCounts()
      return structuredClone(catalogState)
    },
    async updateChannelModel(command) {
      const current = catalogState.channel_models.find((mapping) => mapping.id === command.id)
      if (!current) throw new DesktopClientError("invalid_identifier")
      catalogState.channel_models = replaceByID(catalogState.channel_models, command.id, {
        ...current,
        revision: command.expected_revision + 1,
        upstream_model_name: command.upstream_model_name,
        protocols: [...command.protocols],
      })
      return structuredClone(catalogState)
    },
    async deleteChannelModel(command) {
      catalogState.channel_models = removeByID(catalogState.channel_models, command.id)
      refreshChannelCounts()
      return structuredClone(catalogState)
    },
    async createTestCase(command) {
      catalogState.test_cases.push({ id: nextID(), revision: 1, ...structuredClone(command) })
      return structuredClone(catalogState)
    },
    async updateTestCase(command) {
      const { id, expected_revision, ...editable } = command
      catalogState.test_cases = replaceByID(catalogState.test_cases, command.id, {
        id,
        revision: expected_revision + 1,
        ...structuredClone(editable),
      })
      return structuredClone(catalogState)
    },
    async deleteTestCase(command) {
      catalogState.test_cases = removeByID(catalogState.test_cases, command.id)
      return structuredClone(catalogState)
    },
    async createSuite(command) {
      catalogState.suites.push({ id: nextID(), revision: 1, ...structuredClone(command), case_count: command.cases.length })
      return structuredClone(catalogState)
    },
    async updateSuite(command) {
      const { id, expected_revision, ...editable } = command
      catalogState.suites = replaceByID(catalogState.suites, command.id, {
        id,
        revision: expected_revision + 1,
        ...structuredClone(editable),
        case_count: command.cases.length,
      })
      return structuredClone(catalogState)
    },
    async deleteSuite(command) {
      catalogState.suites = removeByID(catalogState.suites, command.id)
      return structuredClone(catalogState)
    },
    async createPlan(command) {
      catalogState.plans.push(planFromCommand(nextID(), 1, command, catalogState))
      return structuredClone(catalogState)
    },
    async updatePlan(command) {
      catalogState.plans = replaceByID(catalogState.plans, command.id, planFromCommand(command.id, command.expected_revision + 1, command, catalogState))
      return structuredClone(catalogState)
    },
    async deletePlan(command) {
      catalogState.plans = removeByID(catalogState.plans, command.id)
      return structuredClone(catalogState)
    },
  }
}

function createLazyFixtureClient(): DesktopClient {
  const client = import("@/features/catalog/builtin-catalog.fixture").then(
    ({ BUILTIN_CATALOG }) => createFixtureClient(EMPTY_WORKSPACE, BUILTIN_CATALOG, EMPTY_REPORTS),
  )
  return {
    getBenchmarkDatasets: async () => (await client).getBenchmarkDatasets(),
    manageBenchmarkDataset: async (id, action) => (await client).manageBenchmarkDataset(id, action),
    getBenchmarkCatalog: async () => (await client).getBenchmarkCatalog(),
    prepareBenchmarkRuntime: async () => (await client).prepareBenchmarkRuntime(),
    startBenchmark: async command => (await client).startBenchmark(command),
    getBenchmarks: async after => (await client).getBenchmarks(after),
    getBenchmark: async id => (await client).getBenchmark(id),
    getBenchmarkReportOwner: async id => (await client).getBenchmarkReportOwner(id),
    cancelBenchmark: async id => (await client).cancelBenchmark(id),
    getBenchmarkReport: async (runID, reportID, after) => (await client).getBenchmarkReport(runID, reportID, after),
    exportBenchmarkReport: async (runID, reportID) => (await client).exportBenchmarkReport(runID, reportID),
    previewHistoryRecycle: async target => (await client).previewHistoryRecycle(target),
    getRecycledHistory: async after => (await client).getRecycledHistory(after),
    recycleHistory: async target => (await client).recycleHistory(target),
    restoreHistory: async target => (await client).restoreHistory(target),
    createLocalFileSelection: async command => (await client).createLocalFileSelection(command),
    releaseLocalFileSelection: async id => (await client).releaseLocalFileSelection(id),
    getDesktopUpdate: async () => (await client).getDesktopUpdate(),
    checkDesktopUpdate: async () => (await client).checkDesktopUpdate(),
    downloadDesktopUpdate: async () => (await client).downloadDesktopUpdate(),
    cancelDesktopUpdate: async () => (await client).cancelDesktopUpdate(),
    setDesktopUpdatePreferences: async (autoCheck, skip) => (await client).setDesktopUpdatePreferences(autoCheck, skip),
    installDesktopUpdate: async () => (await client).installDesktopUpdate(),
    openDesktopUpdateRelease: async () => (await client).openDesktopUpdateRelease(),
    getDiagnostics: async () => (await client).getDiagnostics(),
    getRemoteNodes: async () => (await client).getRemoteNodes(),
    saveRemoteNode: async command => (await client).saveRemoteNode(command),
    refreshRemoteNode: async command => (await client).refreshRemoteNode(command),
    setRemoteNodeTaskConcurrency: async command => (await client).setRemoteNodeTaskConcurrency(command),
    confirmRemoteNodeHostKey: async command => (await client).confirmRemoteNodeHostKey(command),
    selectDefaultExecution: async command => (await client).selectDefaultExecution(command),
    retryRemoteInstallation: async command => (await client).retryRemoteInstallation(command),
    removeRemoteNode: async command => (await client).removeRemoteNode(command),
    startRemoteNodeUpgrade: async command => (await client).startRemoteNodeUpgrade(command),
    getRemoteNodeUpgrade: async id => (await client).getRemoteNodeUpgrade(id),
    retryRemoteNodeUpgrade: async command => (await client).retryRemoteNodeUpgrade(command),
    recoverRemoteNodeUpgrade: async command => (await client).recoverRemoteNodeUpgrade(command),
    openDiagnosticsDirectory: async () =>
      (await client).openDiagnosticsDirectory(),
    getStartupProgress: async () => (await client).getStartupProgress(),
    backupAndCreateDatabase: async () => (await client).backupAndCreateDatabase(),
    openDatabaseRecoveryDirectory: async () => (await client).openDatabaseRecoveryDirectory(),
    getAvailableReports: async ids => (await client).getAvailableReports(ids),
    getOverview: async () => (await client).getOverview(),
    getRunHistory: async after => (await client).getRunHistory(after),
    getFingerprintRunHistory: async after => (await client).getFingerprintRunHistory(after),
    getRunSummaries: async ids => (await client).getRunSummaries(ids),
    getQuickTestHistory: async after => (await client).getQuickTestHistory(after),
    getWorkspace: async () => (await client).getWorkspace(),
    getCatalog: async (scope) => (await client).getCatalog(scope),
    getReports: async () => (await client).getReports(),
    getReportGeneration: async () => (await client).getReportGeneration(),
    subscribeRemoteResults: (onChange) => {
      let active = true
      let unsubscribe = () => {}
      void client.then(ready => {
        if (active) unsubscribe = ready.subscribeRemoteResults(onChange)
      })
      return () => { active = false; unsubscribe() }
    },
    subscribeReportGeneration: (onProgress) => {
      let active = true
      let unsubscribe = () => {}
      void client.then((ready) => {
        if (active) unsubscribe = ready.subscribeReportGeneration(onProgress)
      })
      return () => { active = false; unsubscribe() }
    },
		getReportDetail: async (reportId) => (await client).getReportDetail(reportId),
    compareReports: async (reportIDs, baselineID) => (await client).compareReports(reportIDs, baselineID),
    getCaseMatrix: async request => (await client).getCaseMatrix?.(request) ?? emptyCaseMatrix,
		exportReport: async (reportId, format, watermark, locale) => (await client).exportReport(reportId, format, watermark, locale),
		saveReportExport: async (filename, mediaType, dataBase64, locale) => (await client).saveReportExport(filename, mediaType, dataBase64, locale),
		copyReportPNG: async (dataBase64) => (await client).copyReportPNG(dataBase64),
		getComparisons: async (after, ids) => (await client).getComparisons(after, ids),
    launchJob: async command => (await client).launchJob(command),
    previewProtocolComparison: async (planID, suiteID) => {
      const preview = (await client).previewProtocolComparison
      if (!preview) throw new DesktopClientError("job_commands_unavailable")
      return preview(planID, suiteID)
    },
    getJobs: async (after, limit) => (await client).getJobs(after, limit),
    getJob: async jobID => (await client).getJob(jobID),
    getJobPerformanceResult: async jobID => (await client).getJobPerformanceResult(jobID),
    controlJob: async command => (await client).controlJob(command),
    getJobControls: async (jobID, after, limit) => (await client).getJobControls(jobID, after, limit),
    retryJobControl: async commandID => (await client).retryJobControl(commandID),
		getQuickTask: async (runId) => (await client).getQuickTask(runId),
    rememberQuickTaskCredential: async (command) => (await client).rememberQuickTaskCredential(command),
    forgetQuickTaskCredential: async (runId) => (await client).forgetQuickTaskCredential(runId),
    createModel: async (command) => (await client).createModel(command),
    updateModel: async (command) => (await client).updateModel(command),
    deleteModel: async (command) => (await client).deleteModel(command),
    saveQuickTestTarget: async (command) => (await client).saveQuickTestTarget(command),
    createChannel: async (command) => (await client).createChannel(command),
    updateChannel: async (command) => (await client).updateChannel(command),
    deleteChannel: async (command) => (await client).deleteChannel(command),
    createChannelModel: async (command) => (await client).createChannelModel(command),
    updateChannelModel: async (command) => (await client).updateChannelModel(command),
    deleteChannelModel: async (command) => (await client).deleteChannelModel(command),
    createTestCase: async (command) => (await client).createTestCase(command),
    updateTestCase: async (command) => (await client).updateTestCase(command),
    deleteTestCase: async (command) => (await client).deleteTestCase(command),
    createSuite: async (command) => (await client).createSuite(command),
    updateSuite: async (command) => (await client).updateSuite(command),
    deleteSuite: async (command) => (await client).deleteSuite(command),
    createPlan: async (command) => (await client).createPlan(command),
    updatePlan: async (command) => (await client).updatePlan(command),
    deletePlan: async (command) => (await client).deletePlan(command),
  }
}

export function singleFlightRead<T>(read: () => Promise<T>): (() => Promise<T>) & { invalidate(): void } {
  let pending: Promise<T> | undefined
  let queued: Promise<T> | undefined
  let invalidated = false
  const get = (): Promise<T> => {
    if (pending && invalidated) {
      queued ??= pending.then(() => undefined, () => undefined).then(() => {
        queued = undefined
        return get()
      })
      return queued
    }
    if (!pending) invalidated = false
    pending ??= Promise.resolve(read()).finally(() => { pending = undefined })
    return pending
  }
  get.invalidate = () => { if (pending) invalidated = true }
  return get
}

function wailsClient(binding: WailsDesktopBinding): DesktopClient {
  const comparisonReads = new Map<string, Promise<ComparisonSnapshot>>()
  const readComparisons = (after = "", ids: string[] = []) => {
    const document = JSON.stringify(ids)
    const key = `${after}:${document}`
    let request = comparisonReads.get(key)
    if (!request) {
      request = callBinding(() => binding.GetComparisonHistory(after, document), parseComparisonSnapshot,
        reportFrontendFailure(binding, "load_comparisons"), "comparison_unavailable")
        .finally(() => { comparisonReads.delete(key) })
      comparisonReads.set(key, request)
    }
    return request
  }
  const catalogRead = (scope: CatalogScope) => singleFlightRead(() => callBinding(
    () => binding.GetCatalog(scope), parseCatalogSnapshot,
    reportFrontendFailure(binding, "load_catalog"), "catalog_unavailable",
  ))
  const catalogReads = {
    all: catalogRead("all"), connections: catalogRead("connections"),
    definitions: catalogRead("definitions"), quick_test: catalogRead("quick_test"),
    quick_options: catalogRead("quick_options"),
  }
  return {
    getBenchmarkDatasets: () => callBinding(() => binding.GetBenchmarkDatasets(), parseBenchmarkDatasetInventory),
    manageBenchmarkDataset: (id, action) => callBinding(() => binding.ManageBenchmarkDataset(id, action), parseBenchmarkDatasetDownload),
    getBenchmarkCatalog: () => callBinding(() => binding.GetBenchmarkCatalog(), parseBenchmarkCatalog),
    prepareBenchmarkRuntime: () => callBinding(() => binding.PrepareBenchmarkRuntime(), parseVoid),
    startBenchmark: command => callBinding(() => binding.StartBenchmark(command), parseBenchmarkRun),
    getBenchmarks: after => callBinding(() => binding.GetBenchmarks(after), parseBenchmarkPage),
    getBenchmark: id => callBinding(() => binding.GetBenchmark(id), value => {
      const run = parseBenchmarkRun(value)
      if (run.id !== id) throw new DesktopDataError("Benchmark identity mismatch")
      return run
    }),
    cancelBenchmark: id => callBinding(() => binding.CancelBenchmark(id), parseVoid),
    getBenchmarkReportOwner: reportID => callBinding(() => binding.GetBenchmarkReportOwner(reportID), value => {
      const run = parseBenchmarkRun(value)
      if (!run.datasets.some(dataset => dataset.report_id === reportID)) throw new DesktopDataError("Benchmark report owner mismatch")
      return run
    }),
    getBenchmarkReport: (runID, reportID, after) => callBinding(() => binding.GetBenchmarkReport(runID, reportID, after), value => {
      const report = parseBenchmarkReport(value)
      if (report.run_id !== runID || report.result.report_id !== reportID) throw new DesktopDataError("Benchmark report identity mismatch")
      return report
    }),
    exportBenchmarkReport: (runID, reportID) => callBinding(() => binding.ExportBenchmarkReport(runID, reportID), parseExportedReport),
    previewHistoryRecycle: async target => callBinding(() => binding.PreviewHistoryRecycle(parseHistoryRecycleTarget(target)), value => {
      const preview = parseHistoryRecyclePreview(value)
      validateHistoryTarget(preview.entry, target)
      return preview
    }),
    getRecycledHistory: async after => callBinding(() => binding.GetRecycledHistory(after), parseRecycledHistoryPage),
    recycleHistory: async target => callBinding(() => binding.RecycleHistory(parseHistoryRecycleTarget(target)), value => {
      const entry = parseRecycledHistoryEntry(value)
      validateHistoryTarget(entry, target)
      if (!entry.removed_at) throw new DesktopDataError("Missing history removal timestamp")
      return entry
    }),
    restoreHistory: async target => callBinding(() => binding.RestoreHistory(parseHistoryRecycleTarget(target)), value => {
      const entry = parseRecycledHistoryEntry(value)
      if (entry.kind !== target.kind || entry.id !== target.id || entry.removed_at) throw new DesktopDataError("History restore identity mismatch")
      return entry
    }),
    createLocalFileSelection: async command => {
      const document = localFileSelectionDocument(command)
      return callBinding(() => binding.CreateLocalFileSelection(document), value => {
        const selection = parseLocalFileSelection(value)
        if (selection.media_type !== command.media_type) throw new DesktopDataError("Invalid local file selection media type")
        return selection
      })
    },
    releaseLocalFileSelection: async id => {
      if (!isUUID(id)) throw new DesktopClientError("file_input_invalid")
      return callBinding(() => binding.ReleaseLocalFileSelection(id), parseVoid)
    },
    getRemoteNodes: singleFlightRead(() => callBinding(() => binding.GetRemoteNodes(), parseRemoteNodes)),
    saveRemoteNode: async command => callBinding(() => binding.SaveRemoteNode(command), parseVoid),
    refreshRemoteNode: async command => callBinding(() => binding.RefreshRemoteNode(command), parseVoid),
    setRemoteNodeTaskConcurrency: async command => callBinding(() => binding.SetRemoteNodeTaskConcurrency(command), parseVoid),
    confirmRemoteNodeHostKey: async command => callBinding(() => binding.ConfirmRemoteNodeHostKey(command), parseVoid),
    selectDefaultExecution: async command => callBinding(() => binding.SelectDefaultExecution(command), parseVoid),
    retryRemoteInstallation: async command => callBinding(() => binding.RetryRemoteInstallation(command), parseVoid),
    removeRemoteNode: async command => callBinding(() => binding.RemoveRemoteNode(command), parseVoid),
    startRemoteNodeUpgrade: async command => callBinding(() => binding.StartRemoteNodeUpgrade(command), value => {
      const view = parseRemoteNodeUpgrade(value)
      if (view.configuration_id !== command.id || view.operation_id !== command.operation_id || view.expected_build_id !== command.expected_build_id) throw new DesktopDataError("Remote upgrade identity mismatch")
      return view
    }),
    getRemoteNodeUpgrade: async id => callBinding(() => binding.GetRemoteNodeUpgrade(id), value => {
      const view = parseNullableRemoteNodeUpgrade(value)
      if (view && view.configuration_id !== id) throw new DesktopDataError("Remote upgrade identity mismatch")
      return view
    }),
    retryRemoteNodeUpgrade: async command => callBinding(() => binding.RetryRemoteNodeUpgrade(command), value => {
      const view = parseRemoteNodeUpgrade(value)
      if (view.configuration_id !== command.id || view.operation_id !== command.operation_id) throw new DesktopDataError("Remote upgrade identity mismatch")
      return view
    }),
    recoverRemoteNodeUpgrade: async command => callBinding(() => binding.RecoverRemoteNodeUpgrade(command), value => {
      const view = parseRemoteNodeUpgrade(value)
      if (view.configuration_id !== command.id || view.operation_id !== command.operation_id) throw new DesktopDataError("Remote upgrade identity mismatch")
      return view
    }),
    getStartupProgress: async () => callBinding(() => binding.GetStartupProgress(), parseStartupProgress),
    backupAndCreateDatabase: async () => callBinding(() => binding.BackupAndCreateDatabase(), parseDatabaseRecoveryResult),
    openDatabaseRecoveryDirectory: async () => { await callBinding(() => binding.OpenDatabaseRecoveryDirectory(), parseVoid) },
    getReportGeneration: async () => callBinding(() => binding.GetReportGeneration(), parseReportGenerationSnapshot),
    subscribeRemoteResults: (onChange) => {
      const runtime = (window as typeof window & {
        runtime?: { EventsOn?: (name: string, callback: () => void) => () => void }
      }).runtime
      return runtime?.EventsOn?.("remote-results-changed", onChange) ?? (() => {})
    },
    subscribeReportGeneration: (onProgress) => {
      const runtime = (window as typeof window & {
        runtime?: { EventsOn?: (name: string, callback: (payload: unknown) => void) => () => void }
      }).runtime
      return runtime?.EventsOn?.("report-generation-progress", (payload) => {
        try { onProgress(parseReportGenerationProgress(payload)) }
        catch { /* Reject malformed progress at the boundary. */ }
      }) ?? (() => {})
    },
    getDesktopUpdate: () => callBinding(() => binding.GetDesktopUpdate(), parseDesktopUpdate),
    checkDesktopUpdate: () => callBinding(() => binding.CheckDesktopUpdate(), parseDesktopUpdate),
    downloadDesktopUpdate: () => callBinding(() => binding.DownloadDesktopUpdate(), parseDesktopUpdate),
    cancelDesktopUpdate: () => callBinding(() => binding.CancelDesktopUpdate(), parseDesktopUpdate),
    setDesktopUpdatePreferences: (autoCheck, skip) => callBinding(() => binding.SetDesktopUpdatePreferences(autoCheck, skip), parseDesktopUpdate),
    installDesktopUpdate: () => callBinding(() => binding.InstallDesktopUpdate(), parseDesktopUpdate),
    openDesktopUpdateRelease: () => callBinding(() => binding.OpenDesktopUpdateRelease(), parseVoid),
    getDiagnostics: async () =>
      callBinding(() => binding.GetDiagnostics(), parseDiagnosticsSnapshot),
    openDiagnosticsDirectory: async () =>
      callBinding(() => binding.OpenDiagnosticsDirectory(), parseVoid),
    getAvailableReports: ids => callBinding(() => binding.GetAvailableReports(JSON.stringify(ids)), value => {
      if (!Array.isArray(value) || value.some(id => typeof id !== "string" || !ids.includes(id)) || new Set(value).size !== value.length)
        throw new DesktopDataError("Invalid available report IDs")
      return value as string[]
    }),
    getOverview: singleFlightRead(() => callBinding(() => binding.GetOverview(), parseOverview)),
    getRunHistory: after => callBinding(() => binding.GetRunHistory(after), value => parseRunHistoryPage(value, 25)),
    getFingerprintRunHistory: after => callBinding(() => binding.GetFingerprintRunHistory(after), value => parseRunHistoryPage(value, 25)),
    getRunSummaries: ids => callBinding(() => binding.GetRunSummaries(JSON.stringify(ids)), value => parseRunHistoryPage(value, 100)),
    getQuickTestHistory: after => callBinding(() => binding.GetQuickTestHistory(after), parseQuickHistoryPage),
    getWorkspace: singleFlightRead(() =>
      callBinding(
        () => binding.GetWorkspace(),
        parseSnapshot,
        reportFrontendFailure(binding, "load_workspace"),
        "workspace_unavailable",
      )),
    getCatalog: scope => {
      if (!Object.hasOwn(catalogReads, scope)) return Promise.reject(new DesktopClientError("catalog_invalid"))
      return catalogReads[scope]()
    },
    getReports: singleFlightRead(() =>
      callBinding(
        () => binding.GetReports(),
        parseReportSnapshot,
        reportFrontendFailure(binding, "load_reports"),
        "reports_unavailable",
      )),
		getReportDetail: async (reportId) =>
			callBinding(() => binding.GetReportDetail(reportId), parseReportDetail),
    compareReports: async (reportIDs, baselineID) => callBinding(() => binding.CompareReports(reportIDs, baselineID), parseReportComparison),
    getModelFingerprint: async () => callBinding(async () => {
      if (!binding.GetModelFingerprint) throw new DesktopClientError("reports_unavailable")
      return binding.GetModelFingerprint()
    }, parseFingerprintLibrary),
    inspectFingerprintReport: async (reportID, record) => callBinding(async () => {
      if (!binding.InspectFingerprintReport) throw new DesktopClientError("reports_unavailable")
      return binding.InspectFingerprintReport(reportID, record)
    }, value => {
      const parsed = parseFingerprintInspection(value)
      if (parsed.report_id !== reportID) throw new DesktopDataError("fingerprint report mismatch")
      return parsed
    }),
    getCaseMatrix: async request => callBinding(() => binding.GetCaseMatrix(request), parseCaseMatrix),
    getCaseMatrixExport: async (request, watermark) =>
      callBinding(() => binding.GetCaseMatrixExport(request, watermark), parseCaseMatrixExport),
    saveCaseMatrixJSON: async (request, watermark, locale) =>
      callBinding(() => binding.SaveCaseMatrixJSON(request, watermark, locale), parseBoolean),
		exportReport: async (reportId, format, watermark, locale) =>
			callBinding(() => binding.ExportReport(reportId, format, watermark, locale), parseExportedReport),
		saveReportExport: async (filename, mediaType, dataBase64, locale) =>
			callBinding(() => binding.SaveReportExport(filename, mediaType, dataBase64, locale), parseBoolean),
		copyReportPNG: async (dataBase64) =>
			callBinding(() => binding.CopyReportPNG(dataBase64), parseVoid),
    getComparisons: readComparisons,
    previewProtocolComparison: async (planID, suiteID) => callBinding(async () => {
      if (!binding.PreviewProtocolComparison) throw new DesktopClientError("job_commands_unavailable")
      return binding.PreviewProtocolComparison(planID, suiteID)
    }, parseProtocolComparisonPreview),
    launchJob: async command => callBinding(() => binding.LaunchJob(command), value => {
      const job = parseJobView(value)
      const kind = command.kind === "plan" || command.kind === "quick_task" ? "run" : command.kind
      if (!job.submission || job.kind !== kind || job.location.kind !== command.location.kind || job.location.configuration_id !== command.location.configuration_id) throw new DesktopDataError("Invalid launch identity")
      return job
    }),
    getJobs: async (after, limit) => callBinding(() => binding.GetJobs(after, limit), parseJobPage),
    getJob: async jobID => callBinding(() => binding.GetJob(jobID), value => {
      const job = parseJobView(value)
      if (job.job_id !== jobID) throw new DesktopDataError("Invalid job identity")
      return job
    }),
    getJobPerformanceResult: async jobID => callBinding(() => binding.GetJobPerformanceResult(jobID), value => {
      const result = parsePerformanceResult(value)
      if (result.job_id !== jobID) throw new DesktopDataError("Invalid job identity")
      return result
    }),
    controlJob: async command => callBinding(() => binding.ControlJob(command), value => {
      const result = parseControlView(value)
      if (result.job_id !== command.job_id || result.kind !== command.kind || result.expected_revision !== command.expected_revision) throw new DesktopDataError("Invalid control identity")
      return result
    }),
    getJobControls: async (jobID, after, limit) => callBinding(() => binding.GetJobControls(jobID, after, limit), value => {
      const page = parseControlPage(value)
      if (page.job_id !== jobID) throw new DesktopDataError("Invalid job identity")
      return page
    }),
    retryJobControl: async commandID => callBinding(() => binding.RetryJobControl(commandID), value => {
      const command = parseControlView(value)
      if (command.command_id !== commandID) throw new DesktopDataError("Invalid control identity")
      return command
    }),
		getQuickTask: async (runId) => callBinding(() => binding.GetQuickTask(runId), (value) => {
      const detail = parseQuickTaskDetail(value)
      if (detail.run_id !== runId) throw new DesktopDataError(tx("quickTest:task.invalidHistory"))
      return detail
    }),
    rememberQuickTaskCredential: async (command) => callBinding(() => binding.RememberQuickTaskCredential(command), () => undefined),
    forgetQuickTaskCredential: async (runId) => callBinding(() => binding.ForgetQuickTaskCredential(runId), () => undefined),
    createModel: async (command) => callCatalogMutation(binding, () => binding.CreateModel(command)),
    updateModel: async (command) => callCatalogMutation(binding, () => binding.UpdateModel(command)),
    deleteModel: async (command) => callCatalogMutation(binding, () => binding.DeleteModel(command)),
    saveQuickTestTarget: async (command) => {
      const payload = await callBinding(() => binding.SaveQuickTestTarget(command), value => value)
      try {
        if (!isRecord(payload) || typeof payload.channel_id !== "string") throw new Error("invalid saved channel")
        const catalog = parseCatalogSnapshot(payload.catalog)
        if (!catalog.channels.some(channel => channel.id === payload.channel_id)) throw new Error("saved channel missing")
        return { catalog, channel_id: payload.channel_id }
      } catch (error) {
        await reportFrontendFailure(binding, "load_catalog")(error)
        throw new DesktopClientError("catalog_saved_refresh_failed")
      }
    },
    createChannel: async (command) => callCatalogMutation(binding, () => binding.CreateChannel(command)),
    updateChannel: async (command) => callCatalogMutation(binding, () => binding.UpdateChannel(command)),
    deleteChannel: async (command) => callCatalogMutation(binding, () => binding.DeleteChannel(command)),
    createChannelModel: async (command) => callCatalogMutation(binding, () => binding.CreateChannelModel(command)),
    updateChannelModel: async (command) => callCatalogMutation(binding, () => binding.UpdateChannelModel(command)),
    deleteChannelModel: async (command) => callCatalogMutation(binding, () => binding.DeleteChannelModel(command)),
    createTestCase: async (command) => callCatalogMutation(binding, () => binding.CreateTestCase(command)),
    updateTestCase: async (command) => callCatalogMutation(binding, () => binding.UpdateTestCase(command)),
    deleteTestCase: async (command) => callCatalogMutation(binding, () => binding.DeleteTestCase(command)),
    createSuite: async (command) => callCatalogMutation(binding, () => binding.CreateSuite(command)),
    updateSuite: async (command) => callCatalogMutation(binding, () => binding.UpdateSuite(command)),
    deleteSuite: async (command) => callCatalogMutation(binding, () => binding.DeleteSuite(command)),
    createPlan: async (command) => callCatalogMutation(binding, () => binding.CreatePlan(command)),
    updatePlan: async (command) => callCatalogMutation(binding, () => binding.UpdatePlan(command)),
    deletePlan: async (command) => callCatalogMutation(binding, () => binding.DeletePlan(command)),
  }
}

function deferredWailsBinding(
	initialCandidate?: Partial<WailsDesktopBinding>,
): WailsDesktopBinding {
	let resolution: Promise<WailsDesktopBinding> | undefined
	const resolve = () => {
		resolution ??= waitForWailsBinding(initialCandidate)
		return resolution
	}
	return new Proxy({} as WailsDesktopBinding, {
		get(_target, property) {
			if (property === "ReportFrontendDiagnostic") {
				return async (diagnostic: FrontendDiagnostic) => {
					const candidate = readWailsBindingCandidate() ?? initialCandidate
					const reporter = candidate && readFrontendDiagnosticBinding(candidate)
					if (reporter) return reporter.ReportFrontendDiagnostic(diagnostic)
					return (await resolve()).ReportFrontendDiagnostic(diagnostic)
				}
			}
			return async (...args: unknown[]) => {
				const binding = await resolve()
				const method = Reflect.get(binding, property)
				if (typeof method !== "function") {
					throw new WailsBindingUnavailableError(bindingAvailabilityDetail(binding))
				}
				return Reflect.apply(method, binding, args)
			}
		},
	})
}

async function waitForWailsBinding(
	initialCandidate?: Partial<WailsDesktopBinding>,
): Promise<WailsDesktopBinding> {
	const deadline = Date.now() + WAILS_BINDING_WAIT_TIMEOUT_MS
	for (;;) {
		const candidate = readWailsBindingCandidate() ?? initialCandidate
		const binding = readWailsBinding(candidate)
		if (binding) return binding
		if (Date.now() >= deadline) {
			throw new WailsBindingUnavailableError(bindingAvailabilityDetail(candidate))
		}
		await new Promise((resolve) => window.setTimeout(resolve, WAILS_BINDING_POLL_INTERVAL_MS))
	}
}

function bindingAvailabilityDetail(candidate?: Partial<WailsDesktopBinding>): string {
	if (!candidate) {
		return "Wails desktop binding did not become ready before startup timeout"
	}
	const missing = REQUIRED_WAILS_BINDING_METHODS.filter(
		(method) => typeof candidate[method] !== "function",
	)
	return missing.length > 0
		? `Wails desktop binding is incomplete; missing methods: ${missing.join(", ")}`
		: "Wails desktop binding did not become callable before startup timeout"
}

function readWailsBindingCandidate(): Partial<WailsDesktopBinding> | undefined {
  const root = window as typeof window & {
    go?: { bridge?: { DesktopApp?: Partial<WailsDesktopBinding> } }
  }
  return root.go?.bridge?.DesktopApp
}

function readFrontendDiagnosticBinding(
	candidate: Partial<WailsDesktopBinding>,
): FrontendDiagnosticBinding | undefined {
	return typeof candidate.ReportFrontendDiagnostic === "function"
		? candidate as FrontendDiagnosticBinding
		: undefined
}

function readWailsBinding(
	candidate: Partial<WailsDesktopBinding> | undefined = readWailsBindingCandidate(),
): WailsDesktopBinding | undefined {
	if (!candidate || REQUIRED_WAILS_BINDING_METHODS.some(
		(method) => typeof candidate[method] !== "function",
	)) {
    return undefined
  }
  return candidate as WailsDesktopBinding
}

function fixtureDiagnosticsSnapshot(): DesktopDiagnosticsSnapshot {
  return {
    schema_version: 1,
    available: true,
    format: "jsonl",
    max_file_bytes: 10 * 1024 * 1024,
    backup_files: 5,
    run_correlation: true,
    request_correlation: true,
  }
}

function fixtureReportDetail(summary: ReportSnapshot["reports"][number]): ReportDetail {
 const verification = {status:summary.passed ? "passed" as const : "failed" as const,passed:summary.passed_case_count,failed:summary.failed_case_count,observed:summary.observed_case_count,indeterminate:0}
 const entryID = "10000000-0000-4000-8000-000000000003"
 const results = [
  {id:"10000000-0000-4000-8000-000000000011",request_id:"fixture-critical-request",entry_id:entryID,case_id:"10000000-0000-4000-8000-000000000005",execution_status:"completed" as const,verification:{status:"passed" as const,assertions:[]},metrics:{e2e_ms:120},observation:{protocol:"openai-chat" as const,http_status:200,response:{},metrics:{e2e_ms:120},artifacts:[],exchanges:[],issues:[]}},
  {id:"10000000-0000-4000-8000-000000000012",request_id:"fixture-normal-request",entry_id:entryID,case_id:"10000000-0000-4000-8000-000000000006",execution_status:"completed" as const,verification:{status:summary.passed ? "passed" as const : "failed" as const,assertions:[]},metrics:{e2e_ms:180},observation:{protocol:"openai-chat" as const,http_status:200,response:{},metrics:{e2e_ms:180},artifacts:[],exchanges:[],issues:[]}},
 ]
 const cases = [
  {case_id:results[0].case_id,revision:1,key:"fixture-critical",name:"核心协议契约",dimension:"protocol",protocol:"openai-chat" as const,severity:"critical" as const,verification:{status:"passed" as const,passed:1,failed:0,observed:0,indeterminate:0},metrics:{e2e_ms:{value:120,samples:1,unit:"ms"}},summary_result:results[0],request_results:[results[0]]},
  {case_id:results[1].case_id,revision:1,key:"fixture-normal",name:"输出稳定性观察",dimension:"parameters",protocol:"openai-chat" as const,severity:"normal" as const,verification:{status:summary.passed ? "passed" as const : "failed" as const,passed:summary.passed ? 1 : 0,failed:summary.passed ? 0 : 1,observed:0,indeterminate:0},metrics:{e2e_ms:{value:180,samples:1,unit:"ms"}},summary_result:results[1],request_results:[results[1]]},
 ]
 return {
  schema_version:1,source:"run",summary,
  dimension_statistics:[
   {dimension:"parameters",case_count:1,passed_case_count:summary.passed ? 1 : 0,failed_case_count:summary.passed ? 0 : 1,observed_case_count:0,indeterminate_case_count:0,not_run_case_count:0,pass_rate_percent:summary.passed ? 100 : 0},
   {dimension:"protocol",case_count:1,passed_case_count:1,failed_case_count:0,observed_case_count:0,indeterminate_case_count:0,not_run_case_count:0,pass_rate_percent:100},
  ],
  report:{id:summary.id,run_id:summary.run_id!,run_status:summary.run_status,generated_at:summary.generated_at,protocol:"openai-chat",
   model:{id:"10000000-0000-4000-8000-000000000001",name:summary.model_name},channel:{id:"10000000-0000-4000-8000-000000000002",name:summary.channel_name},
   execution_origin:null,environment:{os:"windows",arch:"amd64",region:"local",network_egress:"direct",app_version:"fixture",engine_version:"go-core"},
   conclusion:{passed:summary.passed,verdict:summary.verdict,issues:[]},sla:{},metrics:{},case_results:results},
  request_results:results,entries:[{entry_id:entryID,target_kind:"suite",target_id:"10000000-0000-4000-8000-000000000004",key:"fixture-suite",name:"Fixture suite",protocol:"openai-chat",parameters:{},seed:1,warmup_count:0,settings:{},
   load:{mode:"single",concurrency:1,request_count:1,rate_per_second:0,duration_ms:0,request_timeout_ms:60000},status:summary.run_status,
   conclusion:{passed:summary.passed,verdict:summary.verdict,issues:[]},verification,sla:{},metrics:{},timeline:[],distributions:[],cases}],unassigned_request_results:[]}
}

function bytesToBase64(bytes: Uint8Array): string {
	let binary = ""
	for (const byte of bytes) binary += String.fromCharCode(byte)
	return btoa(binary)
}

function parseDiagnosticsSnapshot(value: unknown): DesktopDiagnosticsSnapshot {
  if (
    !isRecord(value) ||
    value.schema_version !== 1 ||
    typeof value.available !== "boolean" ||
    value.format !== "jsonl" ||
    !isPositiveSafeInteger(value.max_file_bytes) ||
    (value.max_file_bytes as number) > 1024 * 1024 * 1024 ||
    !isNonNegativeSafeInteger(value.backup_files) ||
    (value.backup_files as number) > 100 ||
    typeof value.run_correlation !== "boolean" ||
    typeof value.request_correlation !== "boolean"
  ) {
    throw new DesktopDataError(tx("desktop:app_invalid_desktop_diagnostics"))
  }
  return {
    schema_version: 1,
    available: value.available,
    format: "jsonl",
    max_file_bytes: value.max_file_bytes as number,
    backup_files: value.backup_files as number,
    run_correlation: value.run_correlation,
    request_correlation: value.request_correlation,
  }
}

function parseVoid(value: unknown): void {
  if (value !== undefined && value !== null) {
		throw new DesktopDataError(tx("desktop:app_invalid_desktop_command_response"))
  }
}

function parseBoolean(value: unknown): boolean {
	if (typeof value !== "boolean") {
		throw new DesktopDataError(tx("desktop:app_invalid_desktop_command_response"))
	}
	return value
}

function parseSnapshot(value: unknown): WorkspaceSnapshot {
  if (!isRecord(value) || value.schema_version !== 1) {
    throw new DesktopDataError(tx("desktop:app_unsupported_desktop_data_protocol_version"))
  }
  if (!Array.isArray(value.plans) || !Array.isArray(value.runs)) {
    throw new DesktopDataError(tx("desktop:app_invalid_desktop_data_structure"))
  }
  const plans = value.plans.map(parsePlan)
  const runs = value.runs.map(parseRun)
  const planIDs = new Set(plans.map((plan) => plan.id))
  const runIDs = new Set(runs.map((run) => run.id))
  if (planIDs.size !== plans.length) throw new DesktopDataError(tx("desktop:app_invalid_desktop_test_plan_data"))
  if (runIDs.size !== runs.length) {
    throw new DesktopDataError(tx("desktop:app_invalid_desktop_run_data"))
  }
  if (
    value.active_run_id !== undefined &&
    (!isUUID(value.active_run_id) ||
      !runIDs.has(value.active_run_id))
  ) {
    throw new DesktopDataError(tx("desktop:app_invalid_active_desktop_run_reference"))
  }
  return {
    schema_version: 1,
    plans,
    runs,
    ...(value.active_run_id === undefined
      ? {}
      : { active_run_id: value.active_run_id }),
  }
}

async function callBinding<T>(
  invoke: () => Promise<unknown>,
  parse: (value: unknown) => T,
  reportFailure?: (error: unknown) => Promise<void>,
  operationFallbackCode?: DesktopErrorCode,
): Promise<T> {
  try {
    return parse(await invoke())
  } catch (error) {
    if (reportFailure) await reportFailure(error)
    if (isProtocolError(error)) throw error
    const normalized = normalizeBindingError(error)
    if (normalized.code === "operation_failed" && operationFallbackCode) {
      throw new DesktopClientError(operationFallbackCode)
    }
    throw normalized
  }
}

async function callCatalogMutation(
  binding: FrontendDiagnosticBinding,
  invoke: () => Promise<unknown>,
): Promise<CatalogSnapshot> {
  const payload = await callBinding(invoke, (value) => value)
  try {
    return parseCatalogSnapshot(payload)
  } catch (error) {
    await reportFrontendFailure(binding, "load_catalog")(error)
    throw new DesktopClientError("catalog_saved_refresh_failed")
  }
}

function reportFrontendFailure(
  binding: FrontendDiagnosticBinding | undefined,
  operation: FrontendDiagnostic["operation"],
): (error: unknown) => Promise<void> {
  return async (error) => {
    const diagnostic: FrontendDiagnostic = {
      operation,
      error_code: isProtocolError(error) ? "frontend_data_invalid" : "frontend_operation_failed",
      detail: frontendDiagnosticDetail(error),
    }
    try {
		if (!binding) throw new Error("frontend diagnostic binding unavailable")
      await binding.ReportFrontendDiagnostic(diagnostic)
    } catch {
		reportWailsRuntimeFailure(diagnostic)
    }
  }
}

export function reportWorkspaceRenderFailure(error: unknown): void {
  reportWailsRuntimeFailure({
    operation: "load_workspace",
    error_code: "frontend_operation_failed",
    detail: `render workspace: ${frontendDiagnosticDetail(error)}`.slice(0, 2048),
  })
}

function reportWailsRuntimeFailure(diagnostic: FrontendDiagnostic): void {
	const runtime = (window as typeof window & {
		runtime?: { LogError?: (message: string) => void }
	}).runtime
	if (typeof runtime?.LogError !== "function") return
	try {
		runtime.LogError(JSON.stringify({
			component: "frontend",
			operation: diagnostic.operation,
			error_code: diagnostic.error_code,
			detail: diagnostic.detail,
		}))
	} catch {
		// Preserve the original desktop failure if the Wails runtime is unavailable.
	}
}

function frontendDiagnosticDetail(error: unknown): string {
  const detail = error instanceof WailsBindingUnavailableError
    ? error.diagnosticDetail
    : error instanceof Error
    ? error.message.trim()
    : typeof error === "string"
      ? error.trim()
      : isRecord(error) && typeof error.code === "string"
        ? `desktop binding error: ${error.code.trim()}`
        : "unknown frontend desktop error"
  return (detail || "unknown frontend desktop error").slice(0, 2048)
}

function normalizeBindingError(error: unknown): DesktopClientError {
  if (error instanceof DesktopClientError) return error
  const candidate =
    isRecord(error) && typeof error.code === "string"
      ? error.code
      : error instanceof Error
        ? error.message.trim()
        : typeof error === "string"
          ? error.trim()
          : ""
  return new DesktopClientError(
    isDesktopErrorCode(candidate) ? candidate : "operation_failed",
  )
}

function isProtocolError(error: unknown): boolean {
  return error instanceof DesktopDataError
}

function isDesktopErrorCode(value: string): value is DesktopErrorCode {
  return Object.hasOwn(PUBLIC_ERROR_MESSAGES["zh-CN"], value)
}

function cloneSnapshot(snapshot: WorkspaceSnapshot): WorkspaceSnapshot {
  return structuredClone(snapshot)
}

function replaceByID<T extends { id: string }>(items: T[], id: string, replacement: T): T[] {
  if (!items.some((item) => item.id === id)) throw new DesktopClientError("invalid_identifier")
  return items.map((item) => (item.id === id ? replacement : item))
}

function removeByID<T extends { id: string }>(items: T[], id: string): T[] {
  if (!items.some((item) => item.id === id)) throw new DesktopClientError("invalid_identifier")
  return items.filter((item) => item.id !== id)
}

function planFromCommand(id: string, revision: number, command: CreatePlanCommand, catalog: CatalogSnapshot): CatalogSnapshot["plans"][number] {
  const entries = command.entries.map(entry => {
    const entryID = entry.entry_id ?? crypto.randomUUID()
    if (entry.performance) {
      const profile = entry.performance
      return { ...structuredClone(entry), entry_id: entryID, target_id: entryID,
        target_name: entry.name ?? command.name, target_key: "performance", case_count: 0,
        load_mode: profile.load_mode ?? "fixed_concurrency", concurrency: Math.max(1, profile.concurrency),
        request_count: profile.request_count, duration_ms: profile.duration_ms ?? 0,
        rate_per_second: profile.rate_per_second ?? 0, request_timeout_ms: profile.timeout_ms }
    }
    const target = entry.target_kind === "suite" ? catalog.suites.find(item => item.id === entry.target_id) : catalog.test_cases.find(item => item.id === entry.target_id)
    return { ...structuredClone(entry), entry_id: entryID, target_name: entry.name || target?.name || entry.target_id,
      target_key: target?.key ?? entry.target_id, case_count: target ? ("case_count" in target ? target.case_count : 1) : 0 }
  })
  return { id, revision, name: command.name, protocol: command.protocol, seed: command.seed, entry_count: entries.length,
    case_count: entries.reduce((sum, entry) => sum + entry.case_count, 0), entries,
    ...(entries.length === 1 && entries[0].performance ? { performance: entries[0].performance } : {}) }

}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null
}

function validateHistoryTarget(entry: RecycledHistoryEntry, target: HistoryRecycleTarget): void {
  const ids = target.kind === "job" ? entry.job_ids : target.kind === "comparison" ? entry.comparison_ids : target.kind === "run" ? entry.run_ids : entry.report_ids
  if (!ids.includes(target.id)) throw new DesktopDataError("History recycle identity mismatch")
}

function isWorkspacePlan(value: unknown): boolean {
  return (
    isRecord(value) &&
    isUUID(value.id) &&
    isPositiveSafeInteger(value.revision) &&
    isNonBlankString(value.name) &&
    isNonNegativeSafeInteger(value.case_count) &&
    isNonNegativeSafeInteger(value.run_count) &&
    isLoadMode(value.load_mode) &&
    isPositiveSafeInteger(value.concurrency) &&
    isNonNegativeSafeInteger(value.request_count) &&
    isNonNegativeFinite(value.rate_per_second) &&
    isNonNegativeSafeInteger(value.duration_ms) &&
    ((value.request_count as number) > 0 || (value.duration_ms as number) > 0) &&
    isPositiveSafeInteger(value.request_timeout_ms)
  )
}

function parsePlan(value: unknown) {
  if (!isWorkspacePlan(value)) throw new DesktopDataError(tx("desktop:app_invalid_desktop_test_plan_data"))
  const record = value as Record<string, unknown>
  return {
    id: record.id as string,
    revision: record.revision as number,
    name: record.name as string,
    protocol:record.protocol as CatalogSnapshot["plans"][number]["protocol"],
    case_count: record.case_count as number,
    run_count: record.run_count as number,
    load_mode: record.load_mode as "single" | "fixed_concurrency" | "open_loop",
    concurrency: record.concurrency as number,
    request_count: record.request_count as number,
    rate_per_second: record.rate_per_second as number,
    duration_ms: record.duration_ms as number,
    request_timeout_ms: record.request_timeout_ms as number,
  }
}

function isWorkspaceRun(value: unknown): boolean {
  const hasFailure =
    isRecord(value) &&
    (value.failure_phase !== undefined || value.error_code !== undefined)
  return (
    isRecord(value) &&
    (value.job_id === undefined || isUUID(value.job_id)) &&
    (value.protocol_comparison_id === undefined || isUUID(value.protocol_comparison_id)) &&
    (value.report_id === undefined || isUUID(value.report_id)) &&
    (value.fingerprint_note === undefined || isFingerprintNote(value.fingerprint_note)) &&
    (value.suite_id === undefined || (value.source === "quick_task" && isUUID(value.suite_id))) &&
    isCaseProgress(value) &&
    isUUID(value.id) &&
    isPositiveSafeInteger(value.revision) &&
    isUUID(value.plan_id) &&
    isPositiveSafeInteger(value.plan_revision) &&
    isNonBlankString(value.plan_name) &&
    isRunStatus(value.status) &&
    isUUID(value.model_id) &&
    isPositiveSafeInteger(value.model_revision) &&
    isNonBlankString(value.model_name) &&
    isUUID(value.channel_id) &&
    isPositiveSafeInteger(value.channel_revision) &&
    isNonBlankString(value.channel_name) &&
    isLoadMode(value.load_mode) &&
    isPositiveSafeInteger(value.concurrency) &&
    isNonNegativeFinite(value.rate_per_second) &&
    isNonNegativeSafeInteger(value.planned) &&
    isNonNegativeSafeInteger(value.duration_ms) &&
    (value.source === undefined || value.source === "quick_task") &&
    (value.source !== "quick_task" || (value.load_mode === "single" && value.planned === value.case_count && value.duration_ms === 0)) &&
    ((value.planned as number) > 0 || (value.duration_ms as number) > 0 || (value.case_count as number) > 0) &&
    isConclusion(value.conclusion) &&
    (!hasFailure ||
      (value.status === "failed" &&
        isStableErrorCode(value.failure_phase) &&
        isStableErrorCode(value.error_code))) &&
    isNonNegativeSafeInteger(value.completed) &&
    isNonNegativeSafeInteger(value.passed) &&
    isNonNegativeSafeInteger(value.failed) && isNonNegativeSafeInteger(value.observed) && isNonNegativeSafeInteger(value.indeterminate) &&
    value.completed === value.passed + value.failed + value.observed + value.indeterminate &&
    (value.planned === 0 || value.completed <= value.planned) &&
    isNonNegativeSafeInteger(value.artifact_count) &&
    isTimestamp(value.started_at) &&
    isTimestamp(value.updated_at)
  )
}

function parseRun(value: unknown) {
  if (!isWorkspaceRun(value)) throw new DesktopDataError(tx("desktop:app_invalid_desktop_run_data"))
  const record = value as Record<string, unknown>
  return {
    case_count: record.case_count as number,
    observed_case_count: record.observed_case_count as number,
    entry_progress: (record.entry_progress as Record<string, unknown>[]).map((suite) => ({
      entry_id: suite.entry_id as string,
      name: suite.name as string,
      case_count: suite.case_count as number,
      observed_case_count: suite.observed_case_count as number,
      status: suite.status as "not_started" | "queued" | "running" | "completed" | "failed" | "cancelled",
    })),
    ...(record.source === "quick_task" ? { source: "quick_task" as const } : {}),
    ...(record.suite_id === undefined ? {} : { suite_id: record.suite_id as string }),
    id: record.id as string,
    ...(record.job_id === undefined ? {} : { job_id: record.job_id as string }),
    ...(record.protocol_comparison_id === undefined ? {} : { protocol_comparison_id: record.protocol_comparison_id as string }),
    ...(typeof record.fingerprint_note === "string" ? { fingerprint_note: record.fingerprint_note } : {}),
    ...(record.report_id === undefined ? {} : { report_id: record.report_id as string }),
    revision: record.revision as number,
    plan_id: record.plan_id as string,
    plan_revision: record.plan_revision as number,
    plan_name: record.plan_name as string,
    status: record.status as
      | "queued"
      | "starting"
      | "running"
      | "draining"
      | "completed"
      | "failed"
      | "cancelled",
    conclusion: record.conclusion as "none" | "passed" | "failed",
    ...(record.failure_phase === undefined
      ? {}
      : {
          failure_phase: record.failure_phase as string,
          error_code: record.error_code as string,
        }),
    model_id: record.model_id as string,
    model_revision: record.model_revision as number,
    model_name: record.model_name as string,
    channel_id: record.channel_id as string,
    channel_revision: record.channel_revision as number,
    channel_name: record.channel_name as string,
    load_mode: record.load_mode as "single" | "fixed_concurrency" | "open_loop",
    concurrency: record.concurrency as number,
    rate_per_second: record.rate_per_second as number,
    planned: record.planned as number,
    duration_ms: record.duration_ms as number,
    completed: record.completed as number,
    passed: record.passed as number,
    failed: record.failed as number,observed:record.observed as number,indeterminate:record.indeterminate as number,
    artifact_count: record.artifact_count as number,
    started_at: record.started_at as string,
    updated_at: record.updated_at as string,
  }
}

function isCaseProgress(value: Record<string, unknown>): boolean {
  if (!isNonNegativeSafeInteger(value.case_count) || !isNonNegativeSafeInteger(value.observed_case_count) ||
      !Array.isArray(value.entry_progress) || value.entry_progress.length === 0) return false
  const ids = new Set<string>()
  let total = 0
  let observed = 0
  for (const suite of value.entry_progress) {
    if (!isRecord(suite) || !isUUID(suite.entry_id) || ids.has(suite.entry_id) || !isNonBlankString(suite.name) ||
        !isPositiveSafeInteger(suite.case_count) || !isNonNegativeSafeInteger(suite.observed_case_count) ||
        (suite.observed_case_count as number) > (suite.case_count as number) ||
        !["not_started", "queued", "running", "completed", "failed", "cancelled"].includes(suite.status as string)) return false
    ids.add(suite.entry_id)
    total += suite.case_count as number
    observed += suite.observed_case_count as number
  }
  return total === value.case_count && observed === value.observed_case_count
}

function isConclusion(value: unknown): boolean {
  return value === "none" || value === "passed" || value === "failed"
}

function isRunStatus(value: unknown): boolean {
  return (
    value === "queued" ||
    value === "starting" ||
    value === "running" ||
    value === "draining" ||
    value === "completed" ||
    value === "failed" ||
    value === "cancelled"
  )
}

function isStableErrorCode(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= 64 &&
    /^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/.test(value)
  )
}

function isLoadMode(value: unknown): boolean {
  return value === "single" || value === "fixed_concurrency" || value === "open_loop"
}

function isUUID(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(
      value,
    ) &&
    value !== "00000000-0000-0000-0000-000000000000"
  )
}

function isNonBlankString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0
}

function isPositiveSafeInteger(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) > 0
}

function isNonNegativeSafeInteger(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 0
}

function isNonNegativeFinite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
}

function isTimestamp(value: unknown): value is string {
  return (
    typeof value === "string" &&
    (value.endsWith("Z") || /[+-]00:00$/.test(value)) &&
    Number.isFinite(Date.parse(value))
  )
}

export function parseQuickHistoryPage(value: unknown): QuickHistoryPage {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new DesktopDataError("Invalid quick history page")
  const page = value as Record<string, unknown>
  const keys = ["schema_version", "runs", "reports", "next_cursor"]
  if (Object.keys(page).some(key => !keys.includes(key)) || page.schema_version !== 1 || typeof page.next_cursor !== "string") {
    throw new DesktopDataError("Invalid quick history fields")
  }
  if (page.next_cursor && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{9}Z\|(run|performance)\|[0-9a-f-]{36}$/.test(page.next_cursor)) {
    throw new DesktopDataError("Invalid quick history cursor")
  }
  const runs = parseSnapshot({ schema_version: 1, plans: [], runs: page.runs }).runs
  const reports = parseReportSnapshot({ schema_version: 1, reports: page.reports }).reports
  if (runs.length + reports.length > 25 || runs.some(run => run.source !== "quick_task") || reports.some(report => report.source !== "quick_performance")) {
    throw new DesktopDataError("Invalid quick history window")
  }
  return { schema_version: 1, runs, reports, next_cursor: page.next_cursor }
}

export type RunHistoryPage = { schema_version: 1; runs: WorkspaceSnapshot["runs"]; next_cursor: string }
function parseRunHistoryPage(value: unknown, limit: number): RunHistoryPage {
  if (!isRecord(value) || value.schema_version !== 1 || typeof value.next_cursor !== "string" ||
    Object.keys(value).some(key => !["schema_version", "runs", "next_cursor"].includes(key))) throw new DesktopDataError("Invalid run history page")
  const runs = parseSnapshot({ schema_version: 1, plans: [], runs: value.runs }).runs
  if (runs.length > limit || (value.next_cursor && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{9}Z\|run\|[0-9a-f-]{36}$/.test(value.next_cursor))) throw new DesktopDataError("Invalid run history window")
  return { schema_version: 1, runs, next_cursor: value.next_cursor }
}

export type OverviewCounts = { models: number; channels: number; enabled_channels: number; configured_channels: number;
  channel_models: number; test_cases: number; suites: number; plans: number }
export type OverviewSnapshot = { schema_version: 1; catalog: OverviewCounts; run_count: number; report_count: number;
  workspace: WorkspaceSnapshot; reports: ReportSnapshot }
export function createOverviewSnapshot(workspace: WorkspaceSnapshot, catalog: CatalogSnapshot, reports: ReportSnapshot): OverviewSnapshot {
  return { schema_version: 1, catalog: { models: catalog.models.length, channels: catalog.channels.length,
    enabled_channels: catalog.channels.filter(item => item.enabled).length,
    configured_channels: catalog.channels.filter(item => item.credential_configured).length,
    channel_models: catalog.channel_models.length, test_cases: catalog.test_cases.length, suites: catalog.suites.length, plans: catalog.plans.length },
    run_count: workspace.runs.length, report_count: reports.reports.length,
    workspace: { ...workspace, plans: [], runs: workspace.runs.filter(run => run.id === workspace.active_run_id).slice(0, 1) },
    reports: { ...reports, reports: [...reports.reports].sort((a,b) => b.generated_at.localeCompare(a.generated_at) || b.id.localeCompare(a.id)).slice(0,4) } }
}
function parseOverview(value: unknown): OverviewSnapshot {
  if (!isRecord(value) || value.schema_version !== 1 || !isRecord(value.catalog) ||
    Object.keys(value).some(key => !["schema_version","catalog","run_count","report_count","workspace","reports"].includes(key)))
    throw new DesktopDataError("Invalid overview snapshot")
  const counts = value.catalog
  const keys = ["models","channels","enabled_channels","configured_channels","channel_models","test_cases","suites","plans"]
  if (Object.keys(counts).length !== keys.length || keys.some(key => !Number.isSafeInteger(counts[key]) || (counts[key] as number) < 0) ||
    !Number.isSafeInteger(value.run_count) || (value.run_count as number) < 0 || !Number.isSafeInteger(value.report_count) || (value.report_count as number) < 0)
    throw new DesktopDataError("Invalid overview counts")
  const workspace = parseSnapshot(value.workspace), reports = parseReportSnapshot(value.reports)
  if (workspace.runs.length > 1 || workspace.plans.length || reports.reports.length > 4) throw new DesktopDataError("Unbounded overview")
  return { schema_version: 1, catalog: value.catalog as OverviewCounts, run_count: value.run_count as number, report_count: value.report_count as number, workspace, reports }
}
