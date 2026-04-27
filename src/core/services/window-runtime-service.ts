import { nowIso } from "../../shared/time"
import { AccountService, type SaveAccountInput } from "./account-service"
import { CliDetectionService, type CliStatus } from "./cli-detection-service"
import { AgentRuntimeService } from "./agent-runtime-service"
import { BridgeExecutionService } from "./bridge-execution-service"
import { CompressionSchedulerService } from "./compression-scheduler-service"
import {
  ConfigService,
  type UpdateInstanceBridgeConfigInput,
  type UpdateMemorySettingsInput,
  type UpdateWindowBridgeConfigInput,
} from "./config-service"
import { FileBridgeService } from "./file-bridge-service"
import { MemoryService } from "./memory-service"
import { ProjectService } from "./project-service"
import { StateService, type WindowStateSnapshot } from "./state-service"
import { CompressionWorker } from "../workers/compression-worker"
import type { AgentSyncResult } from "./agent-runtime-service"
import type { AccountRecord } from "../types/account"
import type { Message } from "../types/memory"
import type { CreateBridgeTaskResult, IngestBridgeResultResult } from "./file-bridge-service"
import type { FileBridgeTaskRecord } from "../types/bridge"
import type { RunBridgeExecutorResult } from "./bridge-execution-service"
import type { DecideBridgeResultResult } from "./file-bridge-service"
import type { ResolvedBridgeExecutionSettings } from "../rules/bridge-config-rules"
import type { AgentState } from "../types/agent"
import type { ResumeConversationItem } from "../types/project"

export interface BootstrapWindowInput {
  windowId: string
  title?: string
  projectPath?: string
  backgroundSummary?: string
  agents?: Array<{
    provider: string
    roleLabel: string
  }>
}

export interface CreateWindowAgentInput {
  windowId: string
  name: string
  connectionKind?: "cli"
  accountId?: string
  description?: string
}

export interface UpdateWindowAgentInput {
  instanceId: string
  name: string
  description?: string
}

export interface BranchWindowConversationInput {
  sourceWindowId: string
  cutoffMessageId: number
  selectedSourceInstanceId?: string
}

export interface AppendWindowMessageInput {
  windowId: string
  role: Message["role"]
  content: string
  instanceId?: string
  kind?: Message["kind"]
  meta?: Record<string, unknown>
}

export interface AppendWindowMessageResult {
  appendedMessageId: number
  activeMessageCount: number
  overflowMessageCount: number
  scheduledJobCount: number
}

export interface CompressionDrainResult {
  iterations: number
  completedPasses: number
  finalSnapshot: WindowStateSnapshot
}

export interface IngestBridgeResultsSummary {
  ingestedCount: number
  records: IngestBridgeResultResult[]
}

export interface ApproveBridgeResultsSummary {
  approvedCount: number
  records: DecideBridgeResultResult[]
}

export interface RejectBridgeResultsSummary {
  rejectedCount: number
  records: DecideBridgeResultResult[]
}

export interface DecideSingleBridgeTaskInput {
  windowId: string
  instanceId: string
  taskId: string
  reason?: string
}

export interface SimulateBridgeResultInput {
  windowId: string
  instanceId?: string
  status?: "completed" | "failed"
  content?: string
  errorMessage?: string
}

export interface RunMockBridgeCycleInput {
  windowId: string
  instanceId: string
  title: string
  prompt: string
  resultStatus?: "completed" | "failed"
  resultContent?: string
  resultErrorMessage?: string
}

export interface RunMockBridgeCycleResult {
  createdTaskId: string
  simulatedStatus: FileBridgeTaskRecord["status"]
  ingestedCount: number
  syncedAgentCount: number
  finalSnapshot: WindowStateSnapshot
}

export interface RunBridgeExecutorCycleResult extends RunBridgeExecutorResult {
  scheduledJobCount: number
  syncedAgentCount: number
  syncedInstanceIds: string[]
}

export interface BridgeTaskInspectionRecord {
  record: FileBridgeTaskRecord
  resolvedSettings: ResolvedBridgeExecutionSettings
  requiresManualReview: boolean
  isTerminal: boolean
}

export interface BridgeTaskInspectionSummary {
  windowId: string
  totalCount: number
  pendingCount: number
  manualReviewCount: number
  terminalCount: number
  byInstance: Record<
    string,
    {
      totalCount: number
      pendingCount: number
      manualReviewCount: number
      terminalCount: number
    }
  >
}

export interface BridgeReviewQueueSummary {
  windowId: string
  reviewCount: number
  byInstance: Record<string, number>
}

export interface BridgeReviewQueueGroup {
  instanceId: string
  count: number
  records: BridgeTaskInspectionRecord[]
}

export class WindowRuntimeService {
  public constructor(
    private readonly projectService: ProjectService,
    private readonly memoryService: MemoryService,
    private readonly compressionSchedulerService: CompressionSchedulerService,
    private readonly compressionWorker: CompressionWorker,
    private readonly agentRuntimeService: AgentRuntimeService,
    private readonly configService: ConfigService,
    private readonly stateService: StateService,
    private readonly fileBridgeService: FileBridgeService,
    private readonly bridgeExecutionService: BridgeExecutionService,
    private readonly accountService: AccountService | undefined = undefined
  ) {}

  public bootstrapWindow(input: BootstrapWindowInput): void {
      this.projectService.ensureWindow({
        windowId: input.windowId,
        title: input.title,
        projectPath: input.projectPath,
        backgroundSummary: input.backgroundSummary,
      })

    for (const agent of input.agents ?? []) {
      this.projectService.ensureAgent(input.windowId, agent.provider, agent.roleLabel)
    }
  }

  public appendChatMessage(input: AppendWindowMessageInput): AppendWindowMessageResult {
    const result = this.memoryService.appendMessage({
      windowId: input.windowId,
      message: {
        role: input.role,
        kind: input.kind ?? "chat",
        content: input.content,
        instanceId: input.instanceId,
        timestamp: nowIso(),
        meta: input.meta,
      },
    })
    const jobs = this.compressionSchedulerService.scheduleForWindow(input.windowId)

    return {
      appendedMessageId: result.appendedMessage.id,
      activeMessageCount: result.activeMessages.length,
      overflowMessageCount: result.overflowMessages.length,
      scheduledJobCount: jobs.length,
    }
  }

  public async drainCompression(windowId: string, maxIterations = 10): Promise<CompressionDrainResult> {
    let iterations = 0
    let completedPasses = 0

    while (iterations < maxIterations) {
      iterations += 1
      const scheduledJobs = this.compressionSchedulerService.scheduleForWindow(windowId)
      const snapshotBefore = this.stateService.snapshotWindow(windowId)

      if (scheduledJobs.length === 0 && snapshotBefore.pendingJobCount === 0) {
        break
      }

      await this.compressionWorker.runPendingJobs()
      completedPasses += 1
    }

    return {
      iterations,
      completedPasses,
      finalSnapshot: this.stateService.snapshotWindow(windowId),
    }
  }

  public syncWindowAgents(windowId: string): AgentSyncResult[] {
    return this.agentRuntimeService.syncWindow(windowId)
  }

  public createAgent(input: CreateWindowAgentInput): AgentState {
    return this.projectService.createAgent(input)
  }

  public updateAgent(input: UpdateWindowAgentInput): AgentState {
    return this.projectService.updateAgent(input)
  }

  public deleteAgent(instanceId: string): void {
    this.projectService.deleteAgent(instanceId)
  }

  public listResumeConversations(): ResumeConversationItem[] {
    return this.projectService.listResumeConversations()
  }

  public createConversation(title?: string, projectPath?: string): ResumeConversationItem {
    return this.projectService.createConversation(title, projectPath)
  }

  public branchConversation(input: BranchWindowConversationInput) {
    return this.projectService.branchConversation({
      sourceWindowId: input.sourceWindowId,
      cutoffMessageId: input.cutoffMessageId,
      selectedSourceInstanceId: input.selectedSourceInstanceId,
      configSnapshot: this.configService.getWindowConfig(input.sourceWindowId),
    })
  }

  public renameConversation(windowId: string, title: string): void {
    this.projectService.updateProjectTitle(windowId, title)
  }

  public setConversationPinned(windowId: string, pinned: boolean): void {
    this.projectService.setConversationPinned(windowId, pinned)
  }

  public getConversationProjectPath(windowId: string): string | undefined {
    return this.projectService.getProject(windowId)?.projectPath
  }

  public deleteConversation(windowId: string): void {
    this.projectService.deleteWindow(windowId)
  }

  public async listAccounts(): Promise<AccountRecord[]> {
    return (await this.accountService?.listAccounts()) ?? []
  }

  public async saveAccount(input: SaveAccountInput): Promise<AccountRecord> {
    if (!this.accountService) {
      throw new Error("Account service is not configured.")
    }
    return this.accountService.saveAccount(input)
  }

  public async deleteAccount(accountId: string): Promise<void> {
    if (!this.accountService) {
      throw new Error("Account service is not configured.")
    }
    await this.accountService.deleteAccount(accountId)
  }

  public async setDefaultAccount(accountId: string): Promise<void> {
    if (!this.accountService) {
      throw new Error("Account service is not configured.")
    }
    await this.accountService.setDefaultAccount(accountId)
  }

  public getDefaultAccount(): AccountRecord | null {
    return this.accountService?.getDefaultAccount() ?? null
  }

  public checkCli(provider: string): CliStatus {
    return new CliDetectionService().check(provider)
  }

  public updateWindowBridgeConfig(input: UpdateWindowBridgeConfigInput) {
    return this.configService.updateWindowBridgeConfig(input)
  }

  public updateInstanceBridgeConfig(input: UpdateInstanceBridgeConfigInput) {
    return this.configService.updateInstanceBridgeConfig(input)
  }

  public clearInstanceBridgeConfig(windowId: string, instanceId: string) {
    return this.configService.clearInstanceBridgeConfig(windowId, instanceId)
  }

  public updateMemorySettings(input: UpdateMemorySettingsInput) {
    return this.configService.updateMemorySettings(input)
  }

  public inspectWindow(windowId: string): WindowStateSnapshot {
    return this.stateService.snapshotWindow(windowId)
  }

  public createBridgeTask(input: {
    windowId: string
    instanceId: string
    title: string
    prompt: string
  }): CreateBridgeTaskResult {
    const created = this.fileBridgeService.createTask(input)
    this.compressionSchedulerService.scheduleForWindow(input.windowId)
    return created
  }

  public listBridgeTasks(windowId: string, instanceId?: string): FileBridgeTaskRecord[] {
    return this.fileBridgeService.listTaskRecords(windowId, instanceId)
  }

  public inspectBridgeTasks(windowId: string, instanceId?: string): BridgeTaskInspectionRecord[] {
    return this.fileBridgeService.listTaskRecords(windowId, instanceId).map((record) => {
      const resolvedSettings = this.configService.getResolvedBridgeSettings(
        record.task.windowId,
        record.task.instanceId
      )
      const requiresManualReview =
        (record.status === "result_available" || record.status === "failed_result_available") &&
        resolvedSettings.decisionPolicy === "manual" &&
        resolvedSettings.autoIngestResults === false

      return {
        record,
        resolvedSettings,
        requiresManualReview,
        isTerminal: [
          "ingested",
          "failed_ingested",
          "rejected",
          "failed_rejected",
        ].includes(record.status),
      }
    })
  }

  public inspectBridgeTaskSummary(windowId: string, instanceId?: string): BridgeTaskInspectionSummary {
    const records = this.inspectBridgeTasks(windowId, instanceId)
    const byInstance: BridgeTaskInspectionSummary["byInstance"] = {}

    for (const entry of records) {
      const current =
        byInstance[entry.record.task.instanceId] ??
        (byInstance[entry.record.task.instanceId] = {
          totalCount: 0,
          pendingCount: 0,
          manualReviewCount: 0,
          terminalCount: 0,
        })

      current.totalCount += 1
      if (!entry.isTerminal) {
        current.pendingCount += 1
      }
      if (entry.requiresManualReview) {
        current.manualReviewCount += 1
      }
      if (entry.isTerminal) {
        current.terminalCount += 1
      }
    }

    return {
      windowId,
      totalCount: records.length,
      pendingCount: records.filter((entry) => !entry.isTerminal).length,
      manualReviewCount: records.filter((entry) => entry.requiresManualReview).length,
      terminalCount: records.filter((entry) => entry.isTerminal).length,
      byInstance,
    }
  }

  public inspectBridgeReviewQueue(
    windowId: string,
    instanceId?: string
  ): BridgeTaskInspectionRecord[] {
    return this.inspectBridgeTasks(windowId, instanceId)
      .filter((entry) => entry.requiresManualReview)
      .sort((left, right) => left.record.task.createdAt.localeCompare(right.record.task.createdAt))
  }

  public inspectBridgeReviewQueueSummary(
    windowId: string,
    instanceId?: string
  ): BridgeReviewQueueSummary {
    const records = this.inspectBridgeReviewQueue(windowId, instanceId)
    const byInstance: Record<string, number> = {}

    for (const entry of records) {
      byInstance[entry.record.task.instanceId] =
        (byInstance[entry.record.task.instanceId] ?? 0) + 1
    }

    return {
      windowId,
      reviewCount: records.length,
      byInstance,
    }
  }

  public inspectBridgeReviewQueueGroups(
    windowId: string,
    instanceId?: string
  ): BridgeReviewQueueGroup[] {
    const records = this.inspectBridgeReviewQueue(windowId, instanceId)
    const grouped = new Map<string, BridgeTaskInspectionRecord[]>()

    for (const entry of records) {
      const current = grouped.get(entry.record.task.instanceId) ?? []
      current.push(entry)
      grouped.set(entry.record.task.instanceId, current)
    }

    return [...grouped.entries()]
      .map(([currentInstanceId, currentRecords]) => ({
        instanceId: currentInstanceId,
        count: currentRecords.length,
        records: currentRecords,
      }))
      .sort((left, right) => {
        const leftCreatedAt = left.records[0]?.record.task.createdAt ?? ""
        const rightCreatedAt = right.records[0]?.record.task.createdAt ?? ""
        return leftCreatedAt.localeCompare(rightCreatedAt)
      })
  }

  public ingestAvailableBridgeResults(windowId: string, instanceId?: string): IngestBridgeResultsSummary {
    const records = this.fileBridgeService
      .listTaskRecords(windowId, instanceId)
      .filter(
        (record) =>
          record.status === "result_available" || record.status === "failed_result_available"
      )

    const ingestedResults: IngestBridgeResultResult[] = []
    for (const record of records) {
      const ingested = this.fileBridgeService.ingestResult({
        windowId: record.task.windowId,
        instanceId: record.task.instanceId,
        taskId: record.task.taskId,
      })
      if (ingested !== null) {
        ingestedResults.push(ingested)
      }
    }

    if (ingestedResults.length > 0) {
      this.compressionSchedulerService.scheduleForWindow(windowId)
    }

    return {
      ingestedCount: ingestedResults.length,
      records: ingestedResults,
    }
  }

  public approveAvailableBridgeResults(
    windowId: string,
    instanceId?: string
  ): ApproveBridgeResultsSummary {
    const records = this.fileBridgeService
      .listTaskRecords(windowId, instanceId)
      .filter(
        (record) =>
          record.status === "result_available" || record.status === "failed_result_available"
      )

    const approvedRecords: DecideBridgeResultResult[] = []
    for (const record of records) {
      const approved = this.fileBridgeService.decideResult({
        windowId: record.task.windowId,
        instanceId: record.task.instanceId,
        taskId: record.task.taskId,
        decision: "approve",
      })

      if (approved !== null) {
        approvedRecords.push(approved)
      }
    }

    if (approvedRecords.length > 0) {
      this.compressionSchedulerService.scheduleForWindow(windowId)
    }

    return {
      approvedCount: approvedRecords.length,
      records: approvedRecords,
    }
  }

  public rejectAvailableBridgeResults(
    windowId: string,
    instanceId?: string,
    reason?: string
  ): RejectBridgeResultsSummary {
    const records = this.fileBridgeService
      .listTaskRecords(windowId, instanceId)
      .filter(
        (record) =>
          record.status === "result_available" || record.status === "failed_result_available"
      )

    const rejectedRecords: DecideBridgeResultResult[] = []
    for (const record of records) {
      const rejected = this.fileBridgeService.decideResult({
        windowId: record.task.windowId,
        instanceId: record.task.instanceId,
        taskId: record.task.taskId,
        decision: "reject",
        reason,
      })

      if (rejected !== null) {
        rejectedRecords.push(rejected)
      }
    }

    if (rejectedRecords.length > 0) {
      this.compressionSchedulerService.scheduleForWindow(windowId)
    }

    return {
      rejectedCount: rejectedRecords.length,
      records: rejectedRecords,
    }
  }

  public approveBridgeTask(input: DecideSingleBridgeTaskInput): DecideBridgeResultResult | null {
    const approved = this.fileBridgeService.decideResult({
      windowId: input.windowId,
      instanceId: input.instanceId,
      taskId: input.taskId,
      decision: "approve",
    })

    if (approved !== null) {
      this.compressionSchedulerService.scheduleForWindow(input.windowId)
    }

    return approved
  }

  public rejectBridgeTask(input: DecideSingleBridgeTaskInput): DecideBridgeResultResult | null {
    const rejected = this.fileBridgeService.decideResult({
      windowId: input.windowId,
      instanceId: input.instanceId,
      taskId: input.taskId,
      decision: "reject",
      reason: input.reason,
    })

    if (rejected !== null) {
      this.compressionSchedulerService.scheduleForWindow(input.windowId)
    }

    return rejected
  }

  public simulateBridgeResult(input: SimulateBridgeResultInput): FileBridgeTaskRecord | null {
    const target = this.fileBridgeService
      .listTaskRecords(input.windowId, input.instanceId)
      .filter((record) => record.status === "pending")
      .sort((left, right) => right.task.createdAt.localeCompare(left.task.createdAt))[0]

    if (!target) {
      return null
    }

    this.fileBridgeService.writeResult({
      windowId: target.task.windowId,
      instanceId: target.task.instanceId,
      taskId: target.task.taskId,
      status: input.status ?? "completed",
      content:
        input.content ??
        (input.status === "failed"
          ? "Simulated bridge failure."
          : "Simulated bridge completion result."),
      errorMessage: input.errorMessage,
    })

    return this.fileBridgeService
      .listTaskRecords(target.task.windowId, target.task.instanceId)
      .find((record) => record.task.taskId === target.task.taskId) ?? null
  }

  public async runBridgeExecutor(
    windowId: string,
    instanceId?: string
  ): Promise<RunBridgeExecutorCycleResult> {
    const result = await this.bridgeExecutionService.runPendingTasks(windowId, instanceId)
    const recordsNeedingFollowUp = result.records.filter((record) =>
      [
        "ingested",
        "failed_ingested",
        "rejected",
        "failed_rejected",
      ].includes(record.status)
    )

    const scheduledJobs =
      recordsNeedingFollowUp.length > 0
        ? this.compressionSchedulerService.scheduleForWindow(windowId)
        : []

    const syncedInstanceIds = [...new Set(recordsNeedingFollowUp.map((record) => record.task.instanceId))]
    const syncedResults = syncedInstanceIds.map((targetInstanceId) =>
      this.agentRuntimeService.syncAgent(targetInstanceId)
    )

    return {
      ...result,
      scheduledJobCount: scheduledJobs.length,
      syncedAgentCount: syncedResults.length,
      syncedInstanceIds,
    }
  }

  public async runMockBridgeCycle(
    input: RunMockBridgeCycleInput
  ): Promise<RunMockBridgeCycleResult | null> {
    const created = this.createBridgeTask({
      windowId: input.windowId,
      instanceId: input.instanceId,
      title: input.title,
      prompt: input.prompt,
    })

    let simulated: FileBridgeTaskRecord | null
    if (
      input.resultStatus !== undefined ||
      input.resultContent !== undefined ||
      input.resultErrorMessage !== undefined
    ) {
      simulated = this.simulateBridgeResult({
        windowId: input.windowId,
        instanceId: input.instanceId,
        status: input.resultStatus,
        content: input.resultContent,
        errorMessage: input.resultErrorMessage,
      })
    } else {
      const execution = await this.runBridgeExecutor(input.windowId, input.instanceId)
      simulated = execution.records[0] ?? null
    }

    if (simulated === null) {
      return null
    }

    const ingested = this.ingestAvailableBridgeResults(input.windowId, input.instanceId)
    const synced = this.syncWindowAgents(input.windowId)

    return {
      createdTaskId: created.task.taskId,
      simulatedStatus: simulated.status,
      ingestedCount: ingested.ingestedCount,
      syncedAgentCount: synced.length,
      finalSnapshot: this.inspectWindow(input.windowId),
    }
  }
}
