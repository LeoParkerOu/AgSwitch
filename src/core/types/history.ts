import type { Message, MessageRange } from "./memory"

export interface ProjectBackground {
  version: number
  summary: string
  sourceMessageRanges: MessageRange[]
  createdAt: string
  updatedAt: string
}

export type HistoryEntryType = "event" | "milestone" | "progression"

export interface HistoryEntryBase {
  id: string
  type: HistoryEntryType
  windowId: string
  title: string
  summary: string
  sourceMessageRanges: MessageRange[]
  createdAt: string
  updatedAt: string
}

export type EventKind =
  | "background"
  | "goal_update"
  | "decision"
  | "progress"
  | "blocker"
  | "blocker_resolved"
  | "next_step"
  | "phase_complete"

export interface EventEntry extends HistoryEntryBase {
  type: "event"
  eventKind: EventKind
}

export interface MilestoneEntry extends HistoryEntryBase {
  type: "milestone"
  sourceRawMessageCount: number
}

export interface ProgressionEntry extends HistoryEntryBase {
  type: "progression"
  sourceMilestoneIds: string[]
}

export interface HistoryStore {
  projectBackground: ProjectBackground | null
  rawEntries: Message[]
  events: EventEntry[]
  milestones: MilestoneEntry[]
  progressions: ProgressionEntry[]
}
