import { AgentStore } from "../stores/agent-store"
import { LoadingService } from "./loading-service"
import type { AgentState } from "../types/agent"
import type { LoadPlan } from "../types/load"

export interface AgentSyncResult {
  agent: AgentState
  plan: LoadPlan
  updatedAgent: AgentState
  loadedCounts: {
    progressions: number
    events: number
    milestones: number
    rawMessages: number
    background: 0 | 1
  }
}

export class AgentRuntimeService {
  public constructor(
    private readonly agentStore: AgentStore,
    private readonly loadingService: LoadingService
  ) {}

  public syncAgent(instanceId: string): AgentSyncResult {
    const agent = this.requireAgent(instanceId)
    const plan = this.loadingService.buildLoadPlan({ instanceId })
    const updatedAgent = this.loadingService.markPlanApplied(plan)

    return {
      agent,
      plan,
      updatedAgent,
      loadedCounts: {
        progressions: plan.context.progressions.length,
        events: plan.context.events.length,
        milestones: plan.context.milestones.length,
        rawMessages: plan.context.rawMessages.length,
        background: plan.context.background ? 1 : 0,
      },
    }
  }

  public syncWindow(windowId: string): AgentSyncResult[] {
    return this.agentStore
      .listByWindow(windowId)
      .map((agent) => this.syncAgent(agent.instanceId))
  }

  private requireAgent(instanceId: string): AgentState {
    const agent = this.agentStore.getByInstanceId(instanceId)
    if (agent === null) {
      throw new Error(`Agent not found: ${instanceId}`)
    }

    return agent
  }
}
