import { createRuntimePrefixedId } from "../../shared/ids"
import { nowIso } from "../../shared/time"
import { AccountStore } from "../stores/account-store"
import { AgentStore } from "../stores/agent-store"
import { BackgroundStore } from "../stores/background-store"
import { ConfigStore } from "../stores/config-store"
import { HistoryStore } from "../stores/history-store"
import { MessageStore } from "../stores/message-store"
import { ProjectStore } from "../stores/project-store"
import { DEFAULT_MEMORY_SYSTEM_CONFIG } from "../types/config"
import type { AgentState } from "../types/agent"
import type { Message } from "../types/memory"
import type { ProjectBackground } from "../types/history"
import type { ProjectRecord, ResumeConversationItem } from "../types/project"

export interface EnsureWindowInput {
  windowId: string
  backgroundSummary?: string
  title?: string
  projectPath?: string
}

export interface CreateAgentInput {
  windowId: string
  name: string
  connectionKind?: "cli"
  accountId?: string
  description?: string
}

export interface UpdateAgentInput {
  instanceId: string
  name: string
  description?: string
}

export class ProjectService {
  public constructor(
    private readonly configStore: ConfigStore,
    private readonly backgroundStore: BackgroundStore,
    private readonly agentStore: AgentStore,
    private readonly historyStore: HistoryStore,
    private readonly messageStore: MessageStore,
    private readonly projectStore?: ProjectStore,
    private readonly accountStore?: AccountStore
  ) {}

  public ensureWindow(input: EnsureWindowInput): void {
    if (this.configStore.get(input.windowId) === null) {
      this.configStore.upsert(input.windowId, DEFAULT_MEMORY_SYSTEM_CONFIG, nowIso())
    }

    if (input.backgroundSummary && this.backgroundStore.get(input.windowId) === null) {
      const background: ProjectBackground = {
        version: 1,
        summary: input.backgroundSummary,
        sourceMessageRanges: [],
        createdAt: nowIso(),
        updatedAt: nowIso(),
      }
      this.backgroundStore.upsert(input.windowId, background)
    }

    if (this.projectStore) {
      const existing = this.projectStore.get(input.windowId)
      if (existing === null) {
        this.projectStore.upsert({
          windowId: input.windowId,
          title: input.title ?? "Untitled",
          pinned: false,
          projectPath: input.projectPath,
          createdAt: nowIso(),
          updatedAt: nowIso(),
        })
      } else if (input.projectPath && existing.projectPath !== input.projectPath) {
        this.projectStore.upsert({
          ...existing,
          projectPath: input.projectPath,
          updatedAt: nowIso(),
        })
      }
    }
  }

  public ensureAgent(windowId: string, provider: string, roleLabel: string): AgentState {
    const instanceId = `${provider}-${roleLabel}`.toLowerCase().replace(/\s+/g, "-")
    const existing = this.agentStore.getByInstanceId(instanceId)
    if (existing !== null) {
      return existing
    }

    const agent: AgentState = {
      instanceId,
      windowId,
      provider,
      connectionKind: "cli",
      roleLabel,
      displayName: roleLabel,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      coverage: [],
      loadProgress: {
        lastSyncedAt: nowIso(),
        loadedProgressionIds: [],
        loadedEventIds: [],
        loadedMilestoneIds: [],
      },
    }

    this.agentStore.upsert(agent)
    return agent
  }

  public createAgent(input: CreateAgentInput): AgentState {
    this.ensureWindow({ windowId: input.windowId })

    const trimmedName = input.name.trim()
    if (!trimmedName) {
      throw new Error("Agent name is required.")
    }

    const connectionKind = input.connectionKind ?? "cli"

    let provider: string
    let accountId: string | undefined
    let accountName: string | undefined

    if (!input.accountId) {
      throw new Error("CLI account is required for agents.")
    }
    const account = this.accountStore?.get(input.accountId) ?? null
    if (account !== null) {
      provider = account.provider
      accountId = account.accountId
      accountName = account.displayName
    } else {
      // Legacy fallback: older UI paths may still pass provider id in accountId.
      provider = input.accountId
      accountId = undefined
      accountName = undefined
    }

    const instanceId = createRuntimePrefixedId(
      `${provider}-${trimmedName.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`.replace(/^-+|-+$/g, "")
    )

    const agent: AgentState = {
      instanceId,
      windowId: input.windowId,
      provider,
      connectionKind,
      roleLabel: trimmedName,
      displayName: trimmedName,
      description: input.description?.trim() || undefined,
      accountId,
      accountName,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      coverage: [],
      loadProgress: {
        lastSyncedAt: nowIso(),
        loadedProgressionIds: [],
        loadedEventIds: [],
        loadedMilestoneIds: [],
      },
    }

    this.agentStore.upsert(agent)
    return agent
  }

  public updateAgent(input: UpdateAgentInput): AgentState {
    const existing = this.agentStore.getByInstanceId(input.instanceId)
    if (existing === null) {
      throw new Error(`Agent not found: ${input.instanceId}`)
    }
    const nextName = input.name.trim()
    if (!nextName) {
      throw new Error("Agent name is required.")
    }

    const next: AgentState = {
      ...existing,
      roleLabel: nextName,
      displayName: nextName,
      description: input.description?.trim() || undefined,
      updatedAt: nowIso(),
    }

    this.agentStore.upsert(next)
    return next
  }

  public deleteAgent(instanceId: string): void {
    const existing = this.agentStore.getByInstanceId(instanceId)
    if (existing === null) {
      throw new Error(`Agent not found: ${instanceId}`)
    }

    this.agentStore.deleteByInstanceId(instanceId)
  }

  public listAgents(windowId: string): AgentState[] {
    return this.agentStore.listByWindow(windowId)
  }

  public createConversation(title = "Untitled", projectPath?: string): ResumeConversationItem {
    if (!this.projectStore) {
      throw new Error("Project store is not configured.")
    }

    const windowId = createRuntimePrefixedId("window")
    const timestamp = nowIso()
    const nextTitle = this.resolveConversationTitle(title)

    this.ensureWindow({
      windowId,
      title: nextTitle,
      projectPath,
    })

    return {
      windowId,
      title: nextTitle,
      pinned: false,
      updatedAt: timestamp,
    }
  }

  public updateProjectTitle(windowId: string, title: string): void {
    if (!this.projectStore) {
      throw new Error("Project store is not configured.")
    }
    const nextTitle = title.trim()
    if (!nextTitle) {
      throw new Error("Conversation title is required.")
    }
    const project = this.requireProject(windowId)
    this.projectStore.upsert({
      ...project,
      title: nextTitle,
      updatedAt: nowIso(),
    })
  }

  public getProject(windowId: string): ProjectRecord | null {
    return this.projectStore?.get(windowId) ?? null
  }

  public listResumeConversations(): ResumeConversationItem[] {
    if (!this.projectStore) {
      return []
    }
    const items: ResumeConversationItem[] = []
    for (const project of this.projectStore.list()) {
      const latestMessage = this.messageStore.getLatestByWindow(project.windowId)
      if (!latestMessage) {
        continue
      }
      items.push({
        windowId: project.windowId,
        title: project.title,
        pinned: project.pinned,
        lastMessagePreview: latestMessage.content,
        lastMessageAt: latestMessage.timestamp,
        updatedAt: latestMessage.timestamp ?? project.updatedAt,
      })
    }

    return items.sort((left, right) => {
        if (left.pinned !== right.pinned) {
          return left.pinned ? -1 : 1
        }
        return right.updatedAt.localeCompare(left.updatedAt)
      })
  }

  public setConversationPinned(windowId: string, pinned: boolean): void {
    const project = this.requireProject(windowId)
    this.projectStore?.upsert({
      ...project,
      pinned,
      updatedAt: nowIso(),
    })
  }

  public deleteWindow(windowId: string): void {
    this.agentStore.deleteByWindow(windowId)
    this.historyStore.deleteByWindow(windowId)
    this.backgroundStore.delete(windowId)
    this.messageStore.deleteByWindow(windowId)
    this.configStore.delete(windowId)
    this.projectStore?.delete(windowId)
  }

  public seedDemoConversation(windowId: string): Message[] {
    if (this.messageStore.listByWindow(windowId).length > 0) {
      return this.messageStore.listByWindow(windowId)
    }

    const baseTimestamp = nowIso()
    const demoMessages: Message[] = [
      {
        id: 1,
        windowId,
        role: "user",
        kind: "chat",
        content: "We are building a VS Code multi-agent collaboration plugin.",
        timestamp: baseTimestamp,
      },
      {
        id: 2,
        windowId,
        role: "assistant",
        kind: "chat",
        instanceId: "claude-arch",
        content: "We should treat one window as one project context.",
        timestamp: baseTimestamp,
      },
      {
        id: 3,
        windowId,
        role: "user",
        kind: "chat",
        content: "Let's keep full memory and compressed history.",
        timestamp: baseTimestamp,
      },
    ]

    for (const message of demoMessages) {
      this.messageStore.insert(message)
    }

    return this.messageStore.listByWindow(windowId)
  }

  public inspectWindow(windowId: string): {
    messageCount: number
    rawEntryCount: number
    eventCount: number
    milestoneCount: number
    progressionCount: number
    agentCount: number
  } {
    return {
      messageCount: this.messageStore.listByWindow(windowId).length,
      rawEntryCount: this.historyStore.listRawEntries(windowId).length,
      eventCount: this.historyStore.listEvents(windowId).length,
      milestoneCount: this.historyStore.listMilestones(windowId).length,
      progressionCount: this.historyStore.listProgressions(windowId).length,
      agentCount: this.agentStore.listByWindow(windowId).length,
    }
  }

  private requireProject(windowId: string) {
    if (!this.projectStore) {
      throw new Error("Project store is not configured.")
    }
    const project = this.projectStore.get(windowId)
    if (project === null) {
      throw new Error(`Project not found: ${windowId}`)
    }

    return project
  }

  private resolveConversationTitle(title: string): string {
    return title.trim() || "Untitled"
  }
}
