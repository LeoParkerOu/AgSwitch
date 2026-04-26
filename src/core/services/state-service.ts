import { FileBridgeService } from "./file-bridge-service"
import { ProjectStore } from "../stores/project-store"
import { AgentStore } from "../stores/agent-store"
import { BackgroundStore } from "../stores/background-store"
import { CompressionJobStore } from "../stores/compression-job-store"
import { HistoryStore } from "../stores/history-store"
import { MessageStore } from "../stores/message-store"
import { ConfigStore } from "../stores/config-store"
import { resolveBridgeExecutionSettings } from "../rules/bridge-config-rules"

export interface WindowStateSnapshot {
  windowId: string
  title: string
  projectPath?: string
  messageCount: number
  rawEntryCount: number
  eventCount: number
  milestoneCount: number
  progressionCount: number
  pendingJobCount: number
  runningJobCount: number
  backgroundVersion: number | null
  bridgeConfig: {
    executorId: string
    autoIngestResults: boolean
    decisionPolicy: "manual" | "auto_approve" | "auto_reject"
    instanceOverrideCount: number
  }
  bridgeTaskCount: number
  bridgePendingCount: number
  bridgeResultAvailableCount: number
  bridgeIngestedCount: number
  bridgeFailedCount: number
  bridgeRejectedCount: number
  agents: Array<{
    instanceId: string
    provider: string
    roleLabel: string
    displayName: string
    description?: string
    accountId?: string
    accountName?: string
    coverageRangeCount: number
    lastRawMessageIdLoaded?: number
    loadedProgressionCount: number
    loadedEventCount: number
    loadedMilestoneCount: number
    loadedBackgroundVersion?: number
    bridgeExecutorId: string
    bridgeAutoIngestResults: boolean
    bridgeDecisionPolicy: "manual" | "auto_approve" | "auto_reject"
    bridgeTaskCount: number
    bridgePendingCount: number
    bridgeResultAvailableCount: number
    bridgeIngestedCount: number
    bridgeRejectedCount: number
    bridgeFailedCount: number
  }>
}

export class StateService {
  public constructor(
    private readonly messageStore: MessageStore,
    private readonly historyStore: HistoryStore,
    private readonly agentStore: AgentStore,
    private readonly backgroundStore: BackgroundStore,
    private readonly jobStore: CompressionJobStore,
    private readonly fileBridgeService: FileBridgeService,
    private readonly configStore: ConfigStore,
    private readonly projectStore?: ProjectStore
  ) {}

  public snapshotWindow(windowId: string): WindowStateSnapshot {
    const background = this.backgroundStore.get(windowId)
    const agents = this.agentStore.listByWindow(windowId)
    const bridgeRecords = this.fileBridgeService.listTaskRecords(windowId)
    const config = this.configStore.get(windowId)
    const project = this.projectStore?.get(windowId)

    return {
      windowId,
      title: normalizeWindowTitle(project?.title),
      projectPath: project?.projectPath,
      messageCount: this.messageStore.listByWindow(windowId).length,
      rawEntryCount: this.historyStore.listRawEntries(windowId).length,
      eventCount: this.historyStore.listEvents(windowId).length,
      milestoneCount: this.historyStore.listMilestones(windowId).length,
      progressionCount: this.historyStore.listProgressions(windowId).length,
      pendingJobCount: this.jobStore.listByStatus("pending").filter((job) => job.windowId === windowId)
        .length,
      runningJobCount: this.jobStore.listByStatus("running").filter((job) => job.windowId === windowId)
        .length,
      backgroundVersion: background?.version ?? null,
      bridgeConfig: {
        executorId: config?.bridge.executorId ?? "mock-bridge-executor",
        autoIngestResults: config?.bridge.autoIngestResults ?? false,
        decisionPolicy: config?.bridge.decisionPolicy ?? "manual",
        instanceOverrideCount: new Set([
          ...Object.keys(config?.bridge.instanceExecutorIds ?? {}),
          ...Object.keys(config?.bridge.instanceAutoIngestResults ?? {}),
          ...Object.keys(config?.bridge.instanceDecisionPolicies ?? {}),
        ]).size,
      },
      bridgeTaskCount: bridgeRecords.length,
      bridgePendingCount: bridgeRecords.filter((record) => record.status === "pending").length,
      bridgeResultAvailableCount: bridgeRecords.filter(
        (record) =>
          record.status === "result_available" || record.status === "failed_result_available"
      ).length,
      bridgeIngestedCount: bridgeRecords.filter(
        (record) => record.status === "ingested" || record.status === "failed_ingested"
      ).length,
      bridgeFailedCount: bridgeRecords.filter(
        (record) =>
          record.status === "failed_result_available" || record.status === "failed_ingested"
      ).length,
      bridgeRejectedCount: bridgeRecords.filter(
        (record) => record.status === "rejected" || record.status === "failed_rejected"
      ).length,
      agents: agents.map((agent) => {
        const agentBridgeRecords = bridgeRecords.filter(
          (record) => record.task.instanceId === agent.instanceId
        )
        const bridgeSettings = resolveBridgeExecutionSettings(config?.bridge, agent.instanceId)

        return {
          instanceId: agent.instanceId,
          provider: agent.provider,
          roleLabel: agent.roleLabel,
          displayName: agent.displayName ?? agent.roleLabel,
          description: agent.description,
          accountId: agent.accountId,
          accountName: agent.accountName,
          coverageRangeCount: agent.coverage.length,
          lastRawMessageIdLoaded: agent.loadProgress.lastRawMessageIdLoaded,
          loadedProgressionCount: agent.loadProgress.loadedProgressionIds.length,
          loadedEventCount: agent.loadProgress.loadedEventIds.length,
          loadedMilestoneCount: agent.loadProgress.loadedMilestoneIds.length,
          loadedBackgroundVersion: agent.loadProgress.loadedBackgroundVersion,
          bridgeExecutorId: bridgeSettings.executorId,
          bridgeAutoIngestResults: bridgeSettings.autoIngestResults,
          bridgeDecisionPolicy: bridgeSettings.decisionPolicy,
          bridgeTaskCount: agentBridgeRecords.length,
          bridgePendingCount: agentBridgeRecords.filter((record) => record.status === "pending").length,
          bridgeResultAvailableCount: agentBridgeRecords.filter(
            (record) =>
              record.status === "result_available" || record.status === "failed_result_available"
          ).length,
          bridgeIngestedCount: agentBridgeRecords.filter(
            (record) => record.status === "ingested" || record.status === "failed_ingested"
          ).length,
          bridgeRejectedCount: agentBridgeRecords.filter(
            (record) => record.status === "rejected" || record.status === "failed_rejected"
          ).length,
          bridgeFailedCount: agentBridgeRecords.filter(
            (record) =>
              record.status === "failed_result_available" ||
              record.status === "failed_ingested" ||
              record.status === "failed_rejected"
          ).length,
        }
      }),
    }
  }
}

function normalizeWindowTitle(title?: string): string {
  if (!title) return "Untitled"
  return /^Untitled Conversation(?: \d+)?$/i.test(title.trim()) ? "Untitled" : title
}
