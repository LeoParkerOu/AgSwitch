import type { AgentContextBundle } from "./load"

export interface FileBridgeTaskFile {
  taskId: string
  windowId: string
  instanceId: string
  title: string
  prompt: string
  createdAt: string
  context: AgentContextBundle
}

export type FileBridgeResultStatus = "completed" | "failed"

export type FileBridgeTaskStatus =
  | "pending"
  | "result_available"
  | "ingested"
  | "rejected"
  | "failed_result_available"
  | "failed_ingested"
  | "failed_rejected"

export interface FileBridgeResultFile {
  taskId: string
  windowId: string
  instanceId: string
  status: FileBridgeResultStatus
  content: string
  createdAt: string
  errorMessage?: string
}

export interface FileBridgeTaskPaths {
  taskFilePath: string
  resultFilePath: string
}

export interface FileBridgeTaskRecord {
  task: FileBridgeTaskFile
  paths: FileBridgeTaskPaths
  status: FileBridgeTaskStatus
  result?: FileBridgeResultFile
  ingestedMessageId?: number
  decisionMessageId?: number
}
