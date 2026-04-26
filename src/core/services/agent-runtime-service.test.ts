import { describe, expect, it } from "vitest"
import { openDatabase } from "../stores/db"
import { AgentStore } from "../stores/agent-store"
import { BackgroundStore } from "../stores/background-store"
import { ConfigStore } from "../stores/config-store"
import { HistoryStore } from "../stores/history-store"
import { MessageStore } from "../stores/message-store"
import { LoadingService } from "./loading-service"
import { AgentRuntimeService } from "./agent-runtime-service"
import { nowIso } from "../../shared/time"
import type { AgentState } from "../types/agent"

describe("agent-runtime-service", () => {
  it("syncs an agent and records loaded progression/background/raw coverage", () => {
    const database = openDatabase(":memory:")
    const agentStore = new AgentStore(database)
    const backgroundStore = new BackgroundStore(database)
    const historyStore = new HistoryStore(database)
    const messageStore = new MessageStore(database)
    const configStore = new ConfigStore(database)

    const agent: AgentState = {
      instanceId: "codex-impl",
      windowId: "window-1",
      provider: "codex",
      connectionKind: "cli",
      roleLabel: "impl",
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
    agentStore.upsert(agent)

    backgroundStore.upsert("window-1", {
      version: 1,
      summary: "Background",
      sourceMessageRanges: [{ startMessageId: 1, endMessageId: 2 }],
      createdAt: nowIso(),
      updatedAt: nowIso(),
    })

    historyStore.appendProgression({
      id: "pr_000100",
      type: "progression",
      windowId: "window-1",
      title: "Progression",
      summary: "Summary",
      sourceMessageRanges: [{ startMessageId: 100, endMessageId: 180 }],
      sourceMilestoneIds: ["ms_1", "ms_2"],
      createdAt: nowIso(),
      updatedAt: nowIso(),
    })

    messageStore.insert({
      id: 200,
      windowId: "window-1",
      role: "user",
      kind: "chat",
      content: "recent",
      timestamp: nowIso(),
    })

    const loadingService = new LoadingService(
      agentStore,
      backgroundStore,
      historyStore,
      messageStore,
      configStore
    )
    const runtimeService = new AgentRuntimeService(agentStore, loadingService)

    const result = runtimeService.syncAgent("codex-impl")

    expect(result.loadedCounts.progressions).toBe(1)
    expect(result.loadedCounts.background).toBe(1)
    expect(result.loadedCounts.rawMessages).toBe(1)
    expect(result.updatedAgent.coverage.length).toBeGreaterThan(0)
    expect(result.updatedAgent.loadProgress.loadedProgressionIds).toContain("pr_000100")
  })
})
