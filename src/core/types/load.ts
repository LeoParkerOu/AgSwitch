import type { AgentState } from "./agent"
import type { EventEntry, MilestoneEntry, ProgressionEntry, ProjectBackground } from "./history"
import type { Message } from "./memory"

export interface AgentContextBundle {
  progressions: ProgressionEntry[]
  background: ProjectBackground | null
  events: EventEntry[]
  milestones: MilestoneEntry[]
  rawMessages: Message[]
}

export interface LoadPlan {
  agent: AgentState
  context: AgentContextBundle
  reason: string
}

export interface LoadExecutionResult {
  plan: LoadPlan
  loadedAt: string
}
