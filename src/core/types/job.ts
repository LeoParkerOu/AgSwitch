import type { MessageRange } from "./memory"

export type CompressionJobType = "raw_to_milestone" | "milestones_to_progression"

export type CompressionJobStatus = "pending" | "running" | "completed" | "failed"

export interface CompressionJob {
  id: string
  windowId: string
  type: CompressionJobType
  status: CompressionJobStatus
  sourceMessageRanges: MessageRange[]
  sourceMilestoneIds: string[]
  outputEntryId?: string
  errorMessage?: string
  retryCount: number
  createdAt: string
  updatedAt: string
}
