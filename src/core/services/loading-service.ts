import { AgentStore } from "../stores/agent-store"
import { BackgroundStore } from "../stores/background-store"
import { ConfigStore } from "../stores/config-store"
import { HistoryStore } from "../stores/history-store"
import { MessageStore } from "../stores/message-store"
import type { AgentState } from "../types/agent"
import type { LoadPlan, AgentContextBundle } from "../types/load"
import type { EventEntry, MilestoneEntry, ProgressionEntry, ProjectBackground } from "../types/history"
import type { Message, MessageRange } from "../types/memory"
import { DEFAULT_MEMORY_SYSTEM_CONFIG } from "../types/config"
import { hasUncoveredRange, mergeCoverageRanges } from "../rules/coverage-rules"
import { nowIso } from "../../shared/time"
import type { ConfigService } from "./config-service"

const DEFAULT_PLACEHOLDER_BACKGROUND_SUMMARY = "VS Code multi-agent collaboration plugin project."

export interface BuildLoadPlanInput {
  instanceId: string
}

export class LoadingService {
  public constructor(
    private readonly agentStore: AgentStore,
    private readonly backgroundStore: BackgroundStore,
    private readonly historyStore: HistoryStore,
    private readonly messageStore: MessageStore,
    private readonly configStore: ConfigStore,
    private readonly configService?: ConfigService
  ) {}

  public buildLoadPlan(input: BuildLoadPlanInput): LoadPlan {
    const agent = this.requireAgent(input.instanceId)
    const config =
      this.configService?.getWindowConfig(agent.windowId) ??
      this.configStore.get(agent.windowId) ??
      DEFAULT_MEMORY_SYSTEM_CONFIG
    const rawMessages = this.messageStore
      .listRecentByWindow(agent.windowId, config.defaultContextLoadLimit)
      .filter((message) =>
        hasUncoveredRange(
          [{ startMessageId: message.id, endMessageId: message.id }],
          agent.coverage
        )
      )

    return buildLoadPlanFromResolvedData({
      agent,
      progressions: this.historyStore.listProgressions(agent.windowId),
      background: this.getBackgroundIfNeeded(agent.windowId, agent),
      events: this.historyStore.listEvents(agent.windowId),
      milestones: this.historyStore.listMilestones(agent.windowId),
      rawMessages,
    })
  }

  public markPlanApplied(plan: LoadPlan): AgentState {
    const coverage = [...plan.agent.coverage]

    appendCoverageFromBackground(coverage, plan.context.background)
    appendCoverageFromEntries(coverage, plan.context.progressions, "progression")
    appendCoverageFromEntries(coverage, plan.context.events, "event")
    appendCoverageFromEntries(coverage, plan.context.milestones, "milestone")
    appendCoverageFromMessages(coverage, plan.context.rawMessages)

    const updatedAgent: AgentState = {
      ...plan.agent,
      coverage: mergeCoverageRanges(coverage),
      updatedAt: nowIso(),
      lastInteractionAt: nowIso(),
      loadProgress: {
        lastSyncedAt: nowIso(),
        lastRawMessageIdLoaded:
          plan.context.rawMessages.length > 0
            ? plan.context.rawMessages[plan.context.rawMessages.length - 1].id
            : plan.agent.loadProgress.lastRawMessageIdLoaded,
        loadedProgressionIds: mergeIds(
          plan.agent.loadProgress.loadedProgressionIds,
          plan.context.progressions.map((entry) => entry.id)
        ),
        loadedEventIds: mergeIds(
          plan.agent.loadProgress.loadedEventIds,
          plan.context.events.map((entry) => entry.id)
        ),
        loadedMilestoneIds: mergeIds(
          plan.agent.loadProgress.loadedMilestoneIds,
          plan.context.milestones.map((entry) => entry.id)
        ),
        loadedBackgroundVersion:
          plan.context.background?.version ?? plan.agent.loadProgress.loadedBackgroundVersion,
      },
    }

    this.agentStore.upsert(updatedAgent)
    return updatedAgent
  }

  private requireAgent(instanceId: string): AgentState {
    const agent = this.agentStore.getByInstanceId(instanceId)
    if (agent === null) {
      throw new Error(`Agent not found: ${instanceId}`)
    }

    return agent
  }

  private getBackgroundIfNeeded(
    windowId: string,
    agent: AgentState
  ): ProjectBackground | null {
    const background = this.backgroundStore.get(windowId)
    if (background === null) {
      return null
    }

    if (!isInjectableBackground(background)) {
      return null
    }

    if (background.version !== agent.loadProgress.loadedBackgroundVersion) {
      return background
    }

    if (
      background.sourceMessageRanges.length > 0 &&
      hasUncoveredRange(background.sourceMessageRanges, agent.coverage)
    ) {
      return background
    }
    return null
  }
}

function isInjectableBackground(background: ProjectBackground): boolean {
  if (background.sourceMessageRanges.length > 0) {
    return true
  }

  return background.summary.trim() !== DEFAULT_PLACEHOLDER_BACKGROUND_SUMMARY
}

export interface BuildLoadPlanFromResolvedDataInput {
  agent: AgentState
  progressions: ProgressionEntry[]
  background: ProjectBackground | null
  events: EventEntry[]
  milestones: MilestoneEntry[]
  rawMessages: Message[]
}

export function buildLoadPlanFromResolvedData(
  input: BuildLoadPlanFromResolvedDataInput
): LoadPlan {
  const progressions = filterEntriesWithUncoveredRanges(input.progressions, input.agent)
  const events = filterEntriesWithUncoveredRanges(input.events, input.agent)
  const milestones = filterEntriesWithUncoveredRanges(input.milestones, input.agent)
  const background = input.background
  const rawMessages = input.rawMessages.filter((message) =>
    hasUncoveredRange(
      [{ startMessageId: message.id, endMessageId: message.id }],
      input.agent.coverage
    )
  )

  const context: AgentContextBundle = {
    progressions,
    background,
    events,
    milestones,
    rawMessages,
  }

  return {
    agent: input.agent,
    context,
    reason: "Built load plan from current uncovered ranges.",
  }
}

function filterEntriesWithUncoveredRanges<T extends { sourceMessageRanges: MessageRange[] }>(
  entries: T[],
  agent: AgentState
): T[] {
  return entries.filter((entry) => hasUncoveredRange(entry.sourceMessageRanges, agent.coverage))
}

function appendCoverageFromBackground(
  coverage: AgentState["coverage"],
  background: ProjectBackground | null
): void {
  if (background === null) {
    return
  }

  for (const range of background.sourceMessageRanges) {
    coverage.push({
      startMessageId: range.startMessageId,
      endMessageId: range.endMessageId,
      via: "background",
      sourceId: `background_v${background.version}`,
    })
  }
}

function appendCoverageFromEntries(
  coverage: AgentState["coverage"],
  entries: Array<ProgressionEntry | EventEntry | MilestoneEntry>,
  via: "progression" | "event" | "milestone"
): void {
  for (const entry of entries) {
    for (const range of entry.sourceMessageRanges) {
      coverage.push({
        startMessageId: range.startMessageId,
        endMessageId: range.endMessageId,
        via,
        sourceId: entry.id,
      })
    }
  }
}

function appendCoverageFromMessages(coverage: AgentState["coverage"], messages: Message[]): void {
  for (const message of messages) {
    coverage.push({
      startMessageId: message.id,
      endMessageId: message.id,
      via: "raw",
      sourceId: String(message.id),
    })
  }
}

function mergeIds(existing: string[], incoming: string[]): string[] {
  return [...new Set([...existing, ...incoming])]
}
