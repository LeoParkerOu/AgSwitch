import type { FileBridgeTaskFile, FileBridgeResultStatus } from "../../core/types/bridge"

export interface BridgeExecutionRequest {
  task: FileBridgeTaskFile
}

export interface BridgeExecutionResponse {
  status: FileBridgeResultStatus
  content: string
  errorMessage?: string
}

export interface BridgeExecutor {
  executeTask(request: BridgeExecutionRequest): Promise<BridgeExecutionResponse>
}
