import * as fs from "node:fs"
import * as path from "node:path"
import { createRuntimePrefixedId } from "../../shared/ids"
import { nowIso } from "../../shared/time"
import { HistoryService } from "./history-service"
import { LoadingService } from "./loading-service"
import { MemoryService } from "./memory-service"
import { MessageStore } from "../stores/message-store"
import type {
  FileBridgeResultFile,
  FileBridgeTaskFile,
  FileBridgeTaskPaths,
  FileBridgeTaskRecord,
  FileBridgeTaskStatus,
} from "../types/bridge"

export interface CreateBridgeTaskInput {
  windowId: string
  instanceId: string
  title: string
  prompt: string
}

export interface CreateBridgeTaskResult {
  task: FileBridgeTaskFile
  paths: FileBridgeTaskPaths
}

export interface IngestBridgeResultInput {
  windowId: string
  instanceId: string
  taskId: string
}

export interface IngestBridgeResultResult {
  result: FileBridgeResultFile
  appendedMessageId?: number
}

export interface DecideBridgeResultInput {
  windowId: string
  instanceId: string
  taskId: string
  decision: "approve" | "reject"
  reason?: string
}

export interface DecideBridgeResultResult {
  record: FileBridgeTaskRecord
  appendedMessageId?: number
}

export interface WriteBridgeResultInput {
  windowId: string
  instanceId: string
  taskId: string
  status: FileBridgeResultFile["status"]
  content: string
  errorMessage?: string
}

export class FileBridgeService {
  public constructor(
    private readonly baseDir: string,
    private readonly loadingService: LoadingService,
    private readonly memoryService: MemoryService,
    private readonly messageStore: MessageStore,
    private readonly historyService: HistoryService
  ) {}

  public createTask(input: CreateBridgeTaskInput): CreateBridgeTaskResult {
    const taskId = createRuntimeBridgeId()
    const paths = this.resolvePaths(input.windowId, input.instanceId, taskId)
    const plan = this.loadingService.buildLoadPlan({ instanceId: input.instanceId })

    fs.mkdirSync(path.dirname(paths.taskFilePath), { recursive: true })

    const task: FileBridgeTaskFile = {
      taskId,
      windowId: input.windowId,
      instanceId: input.instanceId,
      title: input.title,
      prompt: input.prompt,
      createdAt: nowIso(),
      context: plan.context,
    }

    fs.writeFileSync(paths.taskFilePath, JSON.stringify(task, null, 2), "utf8")
    this.loadingService.markPlanApplied(plan)

    this.memoryService.appendMessage({
      windowId: input.windowId,
      message: {
        role: "system",
        kind: "task",
        content: `Bridge task created for ${input.instanceId}: ${input.title}`,
        instanceId: input.instanceId,
        timestamp: nowIso(),
        meta: {
          taskId,
          taskFilePath: paths.taskFilePath,
          resultFilePath: paths.resultFilePath,
        },
      },
    })

    return {
      task,
      paths,
    }
  }

  public ingestResult(input: IngestBridgeResultInput): IngestBridgeResultResult | null {
    const paths = this.resolvePaths(input.windowId, input.instanceId, input.taskId)
    if (!fs.existsSync(paths.resultFilePath)) {
      return null
    }

    const result = JSON.parse(
      fs.readFileSync(paths.resultFilePath, "utf8")
    ) as FileBridgeResultFile

    const existing = this.findIngestedMessageId(input.windowId, input.taskId)
    if (existing !== undefined) {
      return {
        result,
        appendedMessageId: existing,
      }
    }

    const appended = this.memoryService.appendMessage({
      windowId: input.windowId,
      message: {
        role: result.status === "completed" ? "assistant" : "system",
        kind: "result",
        content:
          result.status === "completed"
            ? result.content
            : `Bridge task failed: ${result.errorMessage ?? result.content}`,
        instanceId: input.instanceId,
        timestamp: nowIso(),
        meta: {
          taskId: input.taskId,
          bridgeStatus: result.status,
        },
      },
    })

    this.historyService.appendBridgeResultEvent({
      windowId: input.windowId,
      instanceId: input.instanceId,
      taskId: input.taskId,
      status: result.status,
      title:
        result.status === "completed"
          ? `Bridge task completed: ${input.instanceId}`
          : `Bridge task failed: ${input.instanceId}`,
      summary: result.status === "completed" ? result.content : result.errorMessage ?? result.content,
      sourceMessageRanges: [
        {
          startMessageId: appended.appendedMessage.id,
          endMessageId: appended.appendedMessage.id,
        },
      ],
    })

    return {
      result,
      appendedMessageId: appended.appendedMessage.id,
    }
  }

  public decideResult(input: DecideBridgeResultInput): DecideBridgeResultResult | null {
    const existingRecord = this.findTaskRecord(input.windowId, input.instanceId, input.taskId)
    if (!existingRecord?.result) {
      return null
    }

    if (input.decision === "approve") {
      const ingested = this.ingestResult(input)
      if (!ingested) {
        return null
      }

      const updatedRecord = this.findTaskRecord(input.windowId, input.instanceId, input.taskId)
      if (!updatedRecord) {
        return null
      }

      return {
        record: updatedRecord,
        appendedMessageId: ingested.appendedMessageId,
      }
    }

    const existingDecisionId = this.findDecisionMessageId(input.windowId, input.taskId)
    if (existingDecisionId !== undefined) {
      const updatedRecord = this.findTaskRecord(input.windowId, input.instanceId, input.taskId)
      if (!updatedRecord) {
        return null
      }

      return {
        record: updatedRecord,
        appendedMessageId: existingDecisionId,
      }
    }

    const decisionMessage = this.memoryService.appendMessage({
      windowId: input.windowId,
      message: {
        role: "system",
        kind: "query_response",
        content: input.reason
          ? `Bridge result rejected: ${input.reason}`
          : "Bridge result rejected.",
        instanceId: input.instanceId,
        timestamp: nowIso(),
        meta: {
          taskId: input.taskId,
          bridgeDecision: "rejected",
          bridgeDecisionReason: input.reason,
        },
      },
    })

    this.historyService.appendEvent({
      id: createRuntimePrefixedId("ev"),
      type: "event",
      windowId: input.windowId,
      eventKind: "decision",
      title: `Bridge result rejected: ${input.instanceId}`,
      summary: input.reason ?? "Bridge result rejected by reviewer.",
      sourceMessageRanges: [
        {
          startMessageId: decisionMessage.appendedMessage.id,
          endMessageId: decisionMessage.appendedMessage.id,
        },
      ],
      createdAt: nowIso(),
      updatedAt: nowIso(),
    })

    const updatedRecord = this.findTaskRecord(input.windowId, input.instanceId, input.taskId)
    if (!updatedRecord) {
      return null
    }

    return {
      record: updatedRecord,
      appendedMessageId: decisionMessage.appendedMessage.id,
    }
  }

  public writeResult(input: WriteBridgeResultInput): FileBridgeResultFile {
    const paths = this.resolvePaths(input.windowId, input.instanceId, input.taskId)
    const result: FileBridgeResultFile = {
      taskId: input.taskId,
      windowId: input.windowId,
      instanceId: input.instanceId,
      status: input.status,
      content: input.content,
      createdAt: nowIso(),
      errorMessage: input.errorMessage,
    }

    fs.mkdirSync(path.dirname(paths.resultFilePath), { recursive: true })
    fs.writeFileSync(paths.resultFilePath, JSON.stringify(result, null, 2), "utf8")
    return result
  }

  public listTaskRecords(windowId: string, instanceId?: string): FileBridgeTaskRecord[] {
    const instances = instanceId ? [instanceId] : this.listInstanceDirectories(windowId)
    const records: FileBridgeTaskRecord[] = []

    for (const currentInstanceId of instances) {
      const bridgeDir = this.resolveBridgeDir(windowId, currentInstanceId)
      if (!fs.existsSync(bridgeDir)) {
        continue
      }

      const taskFiles = fs
        .readdirSync(bridgeDir)
        .filter((name) => name.endsWith(".task.json"))
        .sort()

      for (const taskFileName of taskFiles) {
        const taskFilePath = path.join(bridgeDir, taskFileName)
        const task = JSON.parse(fs.readFileSync(taskFilePath, "utf8")) as FileBridgeTaskFile
        const paths = this.resolvePaths(task.windowId, task.instanceId, task.taskId)
        const result = fs.existsSync(paths.resultFilePath)
          ? (JSON.parse(fs.readFileSync(paths.resultFilePath, "utf8")) as FileBridgeResultFile)
          : undefined
        const ingestedMessageId = this.findIngestedMessageId(task.windowId, task.taskId)
        const decisionMessageId = this.findDecisionMessageId(task.windowId, task.taskId)

        records.push({
          task,
          paths,
          result,
          ingestedMessageId,
          decisionMessageId,
          status: deriveTaskStatus(result, ingestedMessageId, decisionMessageId),
        })
      }
    }

    return records.sort((left, right) => left.task.createdAt.localeCompare(right.task.createdAt))
  }

  public resolvePaths(windowId: string, instanceId: string, taskId: string): FileBridgeTaskPaths {
    const bridgeDir = this.resolveBridgeDir(windowId, instanceId)
    return {
      taskFilePath: path.join(bridgeDir, `${taskId}.task.json`),
      resultFilePath: path.join(bridgeDir, `${taskId}.result.json`),
    }
  }

  private resolveBridgeDir(windowId: string, instanceId: string): string {
    return path.join(this.baseDir, sanitizeSegment(windowId), sanitizeSegment(instanceId))
  }

  private listInstanceDirectories(windowId: string): string[] {
    const windowDir = path.join(this.baseDir, sanitizeSegment(windowId))
    if (!fs.existsSync(windowDir)) {
      return []
    }

    return fs
      .readdirSync(windowDir)
      .filter((entry) => fs.statSync(path.join(windowDir, entry)).isDirectory())
      .map((entry) => entry)
  }

  private findIngestedMessageId(windowId: string, taskId: string): number | undefined {
    return this.messageStore.findByTaskId(windowId, taskId).find((message) => message.kind === "result")?.id
  }

  private findDecisionMessageId(windowId: string, taskId: string): number | undefined {
    return this.messageStore
      .findByTaskId(windowId, taskId)
      .find((message) => getBridgeDecision(message.meta) === "rejected")?.id
  }

  private findTaskRecord(
    windowId: string,
    instanceId: string,
    taskId: string
  ): FileBridgeTaskRecord | undefined {
    return this.listTaskRecords(windowId, instanceId).find((record) => record.task.taskId === taskId)
  }
}

function createRuntimeBridgeId(): string {
  return createRuntimePrefixedId("bridge")
}

function sanitizeSegment(value: string): string {
  return value.replace(/[^a-zA-Z0-9_-]/g, "_")
}

function deriveTaskStatus(
  result: FileBridgeResultFile | undefined,
  ingestedMessageId: number | undefined,
  decisionMessageId: number | undefined
): FileBridgeTaskStatus {
  if (!result) {
    return "pending"
  }

  if (decisionMessageId !== undefined) {
    return result.status === "failed" ? "failed_rejected" : "rejected"
  }

  if (result.status === "failed") {
    return ingestedMessageId === undefined ? "failed_result_available" : "failed_ingested"
  }

  return ingestedMessageId === undefined ? "result_available" : "ingested"
}

function getBridgeDecision(meta: Record<string, unknown> | undefined): string | undefined {
  const decision = meta?.bridgeDecision
  return typeof decision === "string" ? decision : undefined
}
