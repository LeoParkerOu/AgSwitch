import type { AgentState } from "./agent"
import type { MemorySystemConfig } from "./config"
import type { HistoryStore } from "./history"
import type { MemoryStore } from "./memory"

export interface WindowProjectState {
  windowId: string
  projectId: string
  createdAt: string
  updatedAt: string
  config: MemorySystemConfig
  memory: MemoryStore
  history: HistoryStore
  agents: Record<string, AgentState>
}
