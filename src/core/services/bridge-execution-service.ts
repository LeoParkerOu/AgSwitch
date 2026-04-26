import { FileBridgeService } from "./file-bridge-service"
import { ConfigStore } from "../stores/config-store"
import type { FileBridgeTaskRecord } from "../types/bridge"
import type { BridgeExecutionResponse, BridgeExecutor } from "../../integrations/bridge/bridge-executor"
import { BridgeExecutorRegistry } from "../../integrations/bridge/bridge-executor-registry"
import { resolveBridgeExecutionSettings } from "../rules/bridge-config-rules"

export interface RunBridgeExecutorResult {
  executedCount: number
  succeededCount: number
  failedCount: number
  manualReviewCount: number
  autoApprovedCount: number
  autoRejectedCount: number
  executorUsage: Record<string, number>
  instanceSummaries: Record<
    string,
    {
      executedCount: number
      succeededCount: number
      failedCount: number
      manualReviewCount: number
      autoApprovedCount: number
      autoRejectedCount: number
    }
  >
  records: FileBridgeTaskRecord[]
}

export class BridgeExecutionService {
  public constructor(
    private readonly fileBridgeService: FileBridgeService,
    private readonly configStore: ConfigStore,
    private readonly bridgeExecutorRegistry: BridgeExecutorRegistry
  ) {}

  public async runPendingTasks(
    windowId: string,
    instanceId?: string
  ): Promise<RunBridgeExecutorResult> {
    const pendingRecords = this.fileBridgeService
      .listTaskRecords(windowId, instanceId)
      .filter((record) => record.status === "pending")

    const executedRecords: FileBridgeTaskRecord[] = []
    let succeededCount = 0
    let failedCount = 0
    let manualReviewCount = 0
    let autoApprovedCount = 0
    let autoRejectedCount = 0
    const executorUsage: Record<string, number> = {}
    const instanceSummaries: RunBridgeExecutorResult["instanceSummaries"] = {}
    for (const record of pendingRecords) {
      const instanceSummary =
        instanceSummaries[record.task.instanceId] ??
        (instanceSummaries[record.task.instanceId] = {
          executedCount: 0,
          succeededCount: 0,
          failedCount: 0,
          manualReviewCount: 0,
          autoApprovedCount: 0,
          autoRejectedCount: 0,
        })
      instanceSummary.executedCount += 1

      const config = this.configStore.get(record.task.windowId)
      const resolvedSettings = resolveBridgeExecutionSettings(
        config?.bridge,
        record.task.instanceId
      )
      const executorId = resolvedSettings.executorId
      executorUsage[executorId] = (executorUsage[executorId] ?? 0) + 1
      const executor = this.bridgeExecutorRegistry.get(executorId)
      const response = await this.executeSafely(executor, record)

      this.fileBridgeService.writeResult({
        windowId: record.task.windowId,
        instanceId: record.task.instanceId,
        taskId: record.task.taskId,
        status: response.status,
        content: response.content,
        errorMessage: response.errorMessage,
      })

      if (response.status === "completed") {
        succeededCount += 1
        instanceSummary.succeededCount += 1
      } else {
        failedCount += 1
        instanceSummary.failedCount += 1
      }

      if (
        resolvedSettings.decisionPolicy === "auto_approve" ||
        resolvedSettings.autoIngestResults
      ) {
        autoApprovedCount += 1
        instanceSummary.autoApprovedCount += 1
        this.fileBridgeService.decideResult({
          windowId: record.task.windowId,
          instanceId: record.task.instanceId,
          taskId: record.task.taskId,
          decision: "approve",
        })
      } else if (resolvedSettings.decisionPolicy === "auto_reject") {
        autoRejectedCount += 1
        instanceSummary.autoRejectedCount += 1
        this.fileBridgeService.decideResult({
          windowId: record.task.windowId,
          instanceId: record.task.instanceId,
          taskId: record.task.taskId,
          decision: "reject",
          reason: "Rejected by bridge decision policy.",
        })
      } else {
        manualReviewCount += 1
        instanceSummary.manualReviewCount += 1
      }

      const updatedRecord = this.fileBridgeService
        .listTaskRecords(record.task.windowId, record.task.instanceId)
        .find((current) => current.task.taskId === record.task.taskId)

      if (updatedRecord) {
        executedRecords.push(updatedRecord)
      }
    }

    return {
      executedCount: executedRecords.length,
      succeededCount,
      failedCount,
      manualReviewCount,
      autoApprovedCount,
      autoRejectedCount,
      executorUsage,
      instanceSummaries,
      records: executedRecords,
    }
  }

  private async executeSafely(
    executor: BridgeExecutor,
    record: FileBridgeTaskRecord
  ): Promise<BridgeExecutionResponse> {
    try {
      return await executor.executeTask({
        task: record.task,
      })
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown bridge execution error"
      return {
        status: "failed",
        content: "Bridge executor failed.",
        errorMessage: message,
      }
    }
  }
}
