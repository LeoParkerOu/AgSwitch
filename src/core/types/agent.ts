export type CoverageVia = "raw" | "milestone" | "progression" | "event" | "background"

export interface CoverageRange {
  startMessageId: number
  endMessageId: number
  via: CoverageVia
  sourceId?: string
}

export interface AgentLoadProgress {
  lastSyncedAt: string
  lastRawMessageIdLoaded?: number
  loadedProgressionIds: string[]
  loadedEventIds: string[]
  loadedMilestoneIds: string[]
  loadedBackgroundVersion?: number
}

export type AgentConnectionKind = "cli"

export interface AgentState {
  instanceId: string
  windowId: string
  provider: string
  connectionKind: AgentConnectionKind
  roleLabel: string
  displayName?: string
  description?: string
  accountId?: string
  accountName?: string
  cliSessionId?: string
  createdAt: string
  updatedAt: string
  coverage: CoverageRange[]
  loadProgress: AgentLoadProgress
  lastInteractionAt?: string
}
