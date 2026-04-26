import * as fs from "node:fs"
import * as os from "node:os"
import * as path from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import { openDatabase } from "../stores/db"
import { AgentStore } from "../stores/agent-store"
import { BackgroundStore } from "../stores/background-store"
import { ConfigStore } from "../stores/config-store"
import { HistoryStore } from "../stores/history-store"
import { MessageStore } from "../stores/message-store"
import { FileBridgeService } from "./file-bridge-service"
import { HistoryService } from "./history-service"
import { LoadingService } from "./loading-service"
import { MemoryService } from "./memory-service"
import { BridgeExecutionService } from "./bridge-execution-service"
import { MockBridgeExecutor } from "../../integrations/bridge/mock-bridge-executor"
import { BridgeExecutorRegistry } from "../../integrations/bridge/bridge-executor-registry"
import { nowIso } from "../../shared/time"
import { DEFAULT_MEMORY_SYSTEM_CONFIG } from "../types/config"

const tempDirs: string[] = []

describe("bridge-execution-service", () => {
  afterEach(() => {
    for (const dir of tempDirs.splice(0, tempDirs.length)) {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  it("executes pending bridge tasks and writes result files", async () => {
    const database = openDatabase(":memory:")
    const agentStore = new AgentStore(database)
    const backgroundStore = new BackgroundStore(database)
    const historyStore = new HistoryStore(database)
    const messageStore = new MessageStore(database)
    const configStore = new ConfigStore(database)
    const loadingService = new LoadingService(
      agentStore,
      backgroundStore,
      historyStore,
      messageStore,
      configStore
    )
    const memoryService = new MemoryService(messageStore, historyStore, configStore)
    const historyService = new HistoryService(historyStore)
    const bridgeDir = fs.mkdtempSync(path.join(os.tmpdir(), "vs-plugin-bridge-exec-"))
    tempDirs.push(bridgeDir)

    agentStore.upsert({
      instanceId: "copilot-longrun",
      windowId: "window-1",
      provider: "copilot",
      connectionKind: "cli" as const,
      roleLabel: "longrun",
      createdAt: nowIso(),
      updatedAt: nowIso(),
      coverage: [],
      loadProgress: {
        lastSyncedAt: nowIso(),
        loadedProgressionIds: [],
        loadedEventIds: [],
        loadedMilestoneIds: [],
      },
    })

    messageStore.insert({
      id: 1,
      windowId: "window-1",
      role: "user",
      kind: "chat",
      content: "Need external work.",
      timestamp: nowIso(),
    })

    const bridgeService = new FileBridgeService(
      bridgeDir,
      loadingService,
      memoryService,
      messageStore,
      historyService
    )
    const created = bridgeService.createTask({
      windowId: "window-1",
      instanceId: "copilot-longrun",
      title: "Execute externally",
      prompt: "Do the external work.",
    })

    const executionService = new BridgeExecutionService(
      bridgeService,
      configStore,
      createRegistry()
    )
    const result = await executionService.runPendingTasks("window-1")

    expect(result.executedCount).toBe(1)
    expect(result.manualReviewCount).toBe(1)
    expect(result.autoApprovedCount).toBe(0)
    expect(result.autoRejectedCount).toBe(0)
    expect(result.executorUsage["mock-bridge-executor"]).toBe(1)
    expect(result.instanceSummaries["copilot-longrun"]).toMatchObject({
      executedCount: 1,
      succeededCount: 1,
      failedCount: 0,
      manualReviewCount: 1,
      autoApprovedCount: 0,
      autoRejectedCount: 0,
    })
    expect(result.records[0]?.status).toBe("result_available")
    expect(fs.existsSync(created.paths.resultFilePath)).toBe(true)
  })

  it("selects executor by config and can auto-ingest results", async () => {
    const database = openDatabase(":memory:")
    const agentStore = new AgentStore(database)
    const backgroundStore = new BackgroundStore(database)
    const historyStore = new HistoryStore(database)
    const messageStore = new MessageStore(database)
    const configStore = new ConfigStore(database)
    const loadingService = new LoadingService(
      agentStore,
      backgroundStore,
      historyStore,
      messageStore,
      configStore
    )
    const memoryService = new MemoryService(messageStore, historyStore, configStore)
    const historyService = new HistoryService(historyStore)
    const bridgeDir = fs.mkdtempSync(path.join(os.tmpdir(), "vs-plugin-bridge-exec-"))
    tempDirs.push(bridgeDir)

    configStore.upsert(
      "window-2",
      {
        ...DEFAULT_MEMORY_SYSTEM_CONFIG,
        bridge: {
          executorId: "custom-executor",
          autoIngestResults: true,
          decisionPolicy: "manual",
        },
      },
      nowIso()
    )

    agentStore.upsert({
      instanceId: "copilot-longrun",
      windowId: "window-2",
      provider: "copilot",
      connectionKind: "cli" as const,
      roleLabel: "longrun",
      createdAt: nowIso(),
      updatedAt: nowIso(),
      coverage: [],
      loadProgress: {
        lastSyncedAt: nowIso(),
        loadedProgressionIds: [],
        loadedEventIds: [],
        loadedMilestoneIds: [],
      },
    })

    messageStore.insert({
      id: 1,
      windowId: "window-2",
      role: "user",
      kind: "chat",
      content: "Need custom external work.",
      timestamp: nowIso(),
    })

    const bridgeService = new FileBridgeService(
      bridgeDir,
      loadingService,
      memoryService,
      messageStore,
      historyService
    )
    bridgeService.createTask({
      windowId: "window-2",
      instanceId: "copilot-longrun",
      title: "Custom executor task",
      prompt: "Use custom executor.",
    })

    const registry = new BridgeExecutorRegistry()
    registry.register("custom-executor", {
      async executeTask() {
        return {
          status: "completed" as const,
          content: "Custom executor result.",
        }
      },
    })

    const executionService = new BridgeExecutionService(
      bridgeService,
      configStore,
      registry
    )
    const result = await executionService.runPendingTasks("window-2")

    expect(result.executedCount).toBe(1)
    expect(result.manualReviewCount).toBe(0)
    expect(result.autoApprovedCount).toBe(1)
    expect(result.autoRejectedCount).toBe(0)
    expect(result.executorUsage["custom-executor"]).toBe(1)
    expect(result.instanceSummaries["copilot-longrun"]).toMatchObject({
      executedCount: 1,
      succeededCount: 1,
      failedCount: 0,
      manualReviewCount: 0,
      autoApprovedCount: 1,
      autoRejectedCount: 0,
    })
    expect(result.records[0]?.status).toBe("ingested")
    expect(messageStore.listByWindow("window-2").at(-1)?.content).toContain("Custom executor result")
  })

  it("supports per-instance executor and auto-ingest overrides", async () => {
    const database = openDatabase(":memory:")
    const agentStore = new AgentStore(database)
    const backgroundStore = new BackgroundStore(database)
    const historyStore = new HistoryStore(database)
    const messageStore = new MessageStore(database)
    const configStore = new ConfigStore(database)
    const loadingService = new LoadingService(
      agentStore,
      backgroundStore,
      historyStore,
      messageStore,
      configStore
    )
    const memoryService = new MemoryService(messageStore, historyStore, configStore)
    const historyService = new HistoryService(historyStore)
    const bridgeDir = fs.mkdtempSync(path.join(os.tmpdir(), "vs-plugin-bridge-exec-"))
    tempDirs.push(bridgeDir)

    configStore.upsert(
      "window-3",
      {
        ...DEFAULT_MEMORY_SYSTEM_CONFIG,
        bridge: {
          executorId: "mock-bridge-executor",
          autoIngestResults: false,
          decisionPolicy: "manual",
          instanceExecutorIds: {
            "copilot-longrun": "custom-executor",
          },
          instanceAutoIngestResults: {
            "copilot-longrun": true,
          },
        },
      },
      nowIso()
    )

    for (const instanceId of ["copilot-longrun", "copilot-review"]) {
      agentStore.upsert({
        instanceId,
        windowId: "window-3",
        provider: "copilot",
      connectionKind: "cli" as const,
        roleLabel: instanceId === "copilot-longrun" ? "longrun" : "review",
        createdAt: nowIso(),
        updatedAt: nowIso(),
        coverage: [],
        loadProgress: {
          lastSyncedAt: nowIso(),
          loadedProgressionIds: [],
          loadedEventIds: [],
          loadedMilestoneIds: [],
        },
      })
    }

    messageStore.insert({
      id: 1,
      windowId: "window-3",
      role: "user",
      kind: "chat",
      content: "Need two external tasks.",
      timestamp: nowIso(),
    })

    const bridgeService = new FileBridgeService(
      bridgeDir,
      loadingService,
      memoryService,
      messageStore,
      historyService
    )
    bridgeService.createTask({
      windowId: "window-3",
      instanceId: "copilot-longrun",
      title: "Longrun task",
      prompt: "Use the custom executor.",
    })
    bridgeService.createTask({
      windowId: "window-3",
      instanceId: "copilot-review",
      title: "Review task",
      prompt: "Use the default executor.",
    })

    const registry = new BridgeExecutorRegistry()
    registry.register("mock-bridge-executor", new MockBridgeExecutor())
    registry.register("custom-executor", {
      async executeTask() {
        return {
          status: "completed" as const,
          content: "Custom instance executor result.",
        }
      },
    })

    const executionService = new BridgeExecutionService(
      bridgeService,
      configStore,
      registry
    )
    const result = await executionService.runPendingTasks("window-3")

    expect(result.executedCount).toBe(2)
    expect(result.manualReviewCount).toBe(1)
    expect(result.autoApprovedCount).toBe(1)
    expect(result.autoRejectedCount).toBe(0)
    expect(result.executorUsage["custom-executor"]).toBe(1)
    expect(result.executorUsage["mock-bridge-executor"]).toBe(1)
    expect(result.instanceSummaries["copilot-longrun"]).toMatchObject({
      executedCount: 1,
      succeededCount: 1,
      failedCount: 0,
      manualReviewCount: 0,
      autoApprovedCount: 1,
      autoRejectedCount: 0,
    })
    expect(result.instanceSummaries["copilot-review"]).toMatchObject({
      executedCount: 1,
      succeededCount: 1,
      failedCount: 0,
      manualReviewCount: 1,
      autoApprovedCount: 0,
      autoRejectedCount: 0,
    })
    expect(
      result.records.find((record) => record.task.instanceId === "copilot-longrun")?.status
    ).toBe("ingested")
    expect(
      result.records.find((record) => record.task.instanceId === "copilot-review")?.status
    ).toBe("result_available")
    expect(messageStore.listByWindow("window-3").some((message) => message.content.includes("Custom instance executor result."))).toBe(true)
  })

  it("converts executor exceptions into failed bridge results without aborting the batch", async () => {
    const database = openDatabase(":memory:")
    const agentStore = new AgentStore(database)
    const backgroundStore = new BackgroundStore(database)
    const historyStore = new HistoryStore(database)
    const messageStore = new MessageStore(database)
    const configStore = new ConfigStore(database)
    const loadingService = new LoadingService(
      agentStore,
      backgroundStore,
      historyStore,
      messageStore,
      configStore
    )
    const memoryService = new MemoryService(messageStore, historyStore, configStore)
    const historyService = new HistoryService(historyStore)
    const bridgeDir = fs.mkdtempSync(path.join(os.tmpdir(), "vs-plugin-bridge-exec-"))
    tempDirs.push(bridgeDir)

    configStore.upsert(
      "window-4",
      {
        ...DEFAULT_MEMORY_SYSTEM_CONFIG,
        bridge: {
          executorId: "fail-executor",
          autoIngestResults: true,
          decisionPolicy: "manual",
        },
      },
      nowIso()
    )

    for (const instanceId of ["copilot-longrun", "copilot-review"]) {
      agentStore.upsert({
        instanceId,
        windowId: "window-4",
        provider: "copilot",
      connectionKind: "cli" as const,
        roleLabel: instanceId === "copilot-longrun" ? "longrun" : "review",
        createdAt: nowIso(),
        updatedAt: nowIso(),
        coverage: [],
        loadProgress: {
          lastSyncedAt: nowIso(),
          loadedProgressionIds: [],
          loadedEventIds: [],
          loadedMilestoneIds: [],
        },
      })
    }

    messageStore.insert({
      id: 1,
      windowId: "window-4",
      role: "user",
      kind: "chat",
      content: "Need risky external work.",
      timestamp: nowIso(),
    })

    const bridgeService = new FileBridgeService(
      bridgeDir,
      loadingService,
      memoryService,
      messageStore,
      historyService
    )
    bridgeService.createTask({
      windowId: "window-4",
      instanceId: "copilot-longrun",
      title: "Failing task",
      prompt: "This task will fail.",
    })
    bridgeService.createTask({
      windowId: "window-4",
      instanceId: "copilot-review",
      title: "Also failing task",
      prompt: "This task will also fail.",
    })

    const registry = new BridgeExecutorRegistry()
    registry.register("fail-executor", {
      async executeTask() {
        throw new Error("Executor unavailable")
      },
    })

    const executionService = new BridgeExecutionService(
      bridgeService,
      configStore,
      registry
    )
    const result = await executionService.runPendingTasks("window-4")

    expect(result.executedCount).toBe(2)
    expect(result.succeededCount).toBe(0)
    expect(result.failedCount).toBe(2)
    expect(result.autoApprovedCount).toBe(2)
    expect(result.manualReviewCount).toBe(0)
    expect(result.executorUsage["fail-executor"]).toBe(2)
    expect(result.instanceSummaries["copilot-longrun"]).toMatchObject({
      executedCount: 1,
      succeededCount: 0,
      failedCount: 1,
      autoApprovedCount: 1,
    })
    expect(result.instanceSummaries["copilot-review"]).toMatchObject({
      executedCount: 1,
      succeededCount: 0,
      failedCount: 1,
      autoApprovedCount: 1,
    })
    expect(result.records.every((record) => record.status === "failed_ingested")).toBe(true)
    expect(messageStore.listByWindow("window-4").some((message) => message.content.includes("Executor unavailable"))).toBe(true)
    expect(historyStore.listEvents("window-4").every((event) => event.eventKind === "blocker")).toBe(true)
  })

  it("can auto-reject results by decision policy", async () => {
    const database = openDatabase(":memory:")
    const agentStore = new AgentStore(database)
    const backgroundStore = new BackgroundStore(database)
    const historyStore = new HistoryStore(database)
    const messageStore = new MessageStore(database)
    const configStore = new ConfigStore(database)
    const loadingService = new LoadingService(
      agentStore,
      backgroundStore,
      historyStore,
      messageStore,
      configStore
    )
    const memoryService = new MemoryService(messageStore, historyStore, configStore)
    const historyService = new HistoryService(historyStore)
    const bridgeDir = fs.mkdtempSync(path.join(os.tmpdir(), "vs-plugin-bridge-exec-"))
    tempDirs.push(bridgeDir)

    configStore.upsert(
      "window-5",
      {
        ...DEFAULT_MEMORY_SYSTEM_CONFIG,
        bridge: {
          executorId: "mock-bridge-executor",
          autoIngestResults: false,
          decisionPolicy: "auto_reject",
        },
      },
      nowIso()
    )

    agentStore.upsert({
      instanceId: "copilot-longrun",
      windowId: "window-5",
      provider: "copilot",
      connectionKind: "cli" as const,
      roleLabel: "longrun",
      createdAt: nowIso(),
      updatedAt: nowIso(),
      coverage: [],
      loadProgress: {
        lastSyncedAt: nowIso(),
        loadedProgressionIds: [],
        loadedEventIds: [],
        loadedMilestoneIds: [],
      },
    })

    messageStore.insert({
      id: 1,
      windowId: "window-5",
      role: "user",
      kind: "chat",
      content: "Need a result to auto reject.",
      timestamp: nowIso(),
    })

    const bridgeService = new FileBridgeService(
      bridgeDir,
      loadingService,
      memoryService,
      messageStore,
      historyService
    )
    bridgeService.createTask({
      windowId: "window-5",
      instanceId: "copilot-longrun",
      title: "Auto reject task",
      prompt: "Produce a result that should be rejected.",
    })

    const executionService = new BridgeExecutionService(
      bridgeService,
      configStore,
      createRegistry()
    )
    const result = await executionService.runPendingTasks("window-5")

    expect(result.executedCount).toBe(1)
    expect(result.manualReviewCount).toBe(0)
    expect(result.autoApprovedCount).toBe(0)
    expect(result.autoRejectedCount).toBe(1)
    expect(result.executorUsage["mock-bridge-executor"]).toBe(1)
    expect(result.instanceSummaries["copilot-longrun"]).toMatchObject({
      executedCount: 1,
      succeededCount: 1,
      failedCount: 0,
      manualReviewCount: 0,
      autoApprovedCount: 0,
      autoRejectedCount: 1,
    })
    expect(result.records[0]?.status).toBe("rejected")
    expect(historyStore.listEvents("window-5").some((event) => event.eventKind === "decision")).toBe(true)
  })
})

function createRegistry(): BridgeExecutorRegistry {
  const registry = new BridgeExecutorRegistry()
  registry.register("mock-bridge-executor", new MockBridgeExecutor())
  return registry
}
