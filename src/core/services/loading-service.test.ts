import { describe, expect, it } from "vitest"
import { openDatabase } from "../stores/db"
import { AgentStore } from "../stores/agent-store"
import { BackgroundStore } from "../stores/background-store"
import { ConfigStore } from "../stores/config-store"
import { HistoryStore } from "../stores/history-store"
import { MessageStore } from "../stores/message-store"
import { buildLoadPlanFromResolvedData, LoadingService, type BuildLoadPlanFromResolvedDataInput } from "./loading-service"
import { ConfigService } from "./config-service"
import { DEFAULT_WINDOW_ID } from "../types/project"
import { DEFAULT_MEMORY_SYSTEM_CONFIG } from "../types/config"
import { nowIso } from "../../shared/time"

describe("loading-service legacy load plan builder", () => {
  it("loads a progression when any part of its source range is uncovered", () => {
    const input: BuildLoadPlanFromResolvedDataInput = {
      agent: {
        instanceId: "agent-1",
        windowId: "window-1",
        provider: "mock",
        connectionKind: "cli" as const,
        roleLabel: "test",
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
        coverage: [{ startMessageId: 101, endMessageId: 180, via: "progression" }],
        loadProgress: {
          lastSyncedAt: "2026-01-01T00:00:00.000Z",
          loadedProgressionIds: [],
          loadedEventIds: [],
          loadedMilestoneIds: [],
        },
      },
      progressions: [
        {
          id: "pr_000100",
          type: "progression",
          windowId: "window-1",
          title: "Progression",
          summary: "Summary",
          sourceMessageRanges: [{ startMessageId: 100, endMessageId: 180 }],
          sourceMilestoneIds: ["ms_000100"],
          createdAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-01T00:00:00.000Z",
        },
      ],
      background: null,
      events: [],
      milestones: [],
      rawMessages: [],
    }

    const plan = buildLoadPlanFromResolvedData(input)
    expect(plan.context.progressions).toHaveLength(1)
  })

  it("loads background when a newer background version is available", () => {
    const input: BuildLoadPlanFromResolvedDataInput = {
      agent: {
        instanceId: "agent-1",
        windowId: "window-1",
        provider: "mock",
        connectionKind: "cli" as const,
        roleLabel: "test",
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
        coverage: [],
        loadProgress: {
          lastSyncedAt: "2026-01-01T00:00:00.000Z",
          loadedProgressionIds: [],
          loadedEventIds: [],
          loadedMilestoneIds: [],
          loadedBackgroundVersion: 1,
        },
      },
      progressions: [],
      background: {
        version: 2,
        summary: "Updated background",
        sourceMessageRanges: [],
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
      },
      events: [],
      milestones: [],
      rawMessages: [],
    }

    const plan = buildLoadPlanFromResolvedData(input)
    expect(plan.context.background?.version).toBe(2)
  })

  it("does not inject a placeholder background with no source ranges on the first message", () => {
    const database = openDatabase(":memory:")
    const agentStore = new AgentStore(database)
    const backgroundStore = new BackgroundStore(database)
    const historyStore = new HistoryStore(database)
    const messageStore = new MessageStore(database)
    const configStore = new ConfigStore(database)

    agentStore.upsert({
      instanceId: "agent-1",
      windowId: "window-1",
      provider: "mock",
      connectionKind: "cli",
      roleLabel: "test",
      displayName: "test",
      coverage: [],
      loadProgress: {
        lastSyncedAt: "2026-01-01T00:00:00.000Z",
        loadedProgressionIds: [],
        loadedEventIds: [],
        loadedMilestoneIds: [],
      },
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    })

    backgroundStore.upsert("window-1", {
      version: 1,
      summary: "VS Code multi-agent collaboration plugin project.",
      sourceMessageRanges: [],
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    })

    messageStore.insert({
      id: 1,
      windowId: "window-1",
      role: "user",
      kind: "chat",
      content: "First real message",
      timestamp: "2026-01-01T00:00:00.000Z",
    })

    const service = new LoadingService(
      agentStore,
      backgroundStore,
      historyStore,
      messageStore,
      configStore
    )

    const plan = service.buildLoadPlan({ instanceId: "agent-1" })
    expect(plan.context.background).toBeNull()
    expect(plan.context.rawMessages).toHaveLength(1)
  })

  it("uses merged global context load limit at runtime", () => {
    const database = openDatabase(":memory:")
    const agentStore = new AgentStore(database)
    const backgroundStore = new BackgroundStore(database)
    const historyStore = new HistoryStore(database)
    const messageStore = new MessageStore(database)
    const configStore = new ConfigStore(database)
    const configService = new ConfigService(configStore)

    configStore.upsert(
      DEFAULT_WINDOW_ID,
      { ...DEFAULT_MEMORY_SYSTEM_CONFIG, defaultContextLoadLimit: 1 },
      nowIso()
    )
    configStore.upsert(
      "window-2",
      { ...DEFAULT_MEMORY_SYSTEM_CONFIG, defaultContextLoadLimit: 99 },
      nowIso()
    )

    agentStore.upsert({
      instanceId: "agent-2",
      windowId: "window-2",
      provider: "mock",
      connectionKind: "cli",
      roleLabel: "test",
      displayName: "test",
      coverage: [],
      loadProgress: {
        lastSyncedAt: nowIso(),
        loadedProgressionIds: [],
        loadedEventIds: [],
        loadedMilestoneIds: [],
      },
      createdAt: nowIso(),
      updatedAt: nowIso(),
    })

    messageStore.insert({
      id: 1,
      windowId: "window-2",
      role: "user",
      kind: "chat",
      content: "Older",
      timestamp: nowIso(),
    })
    messageStore.insert({
      id: 2,
      windowId: "window-2",
      role: "user",
      kind: "chat",
      content: "Newest",
      timestamp: nowIso(),
    })

    const service = new LoadingService(
      agentStore,
      backgroundStore,
      historyStore,
      messageStore,
      configStore,
      configService
    )

    const plan = service.buildLoadPlan({ instanceId: "agent-2" })
    expect(plan.context.rawMessages).toHaveLength(1)
    expect(plan.context.rawMessages[0]?.id).toBe(2)
  })
})
