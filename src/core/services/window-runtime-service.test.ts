import * as fs from "node:fs"
import * as os from "node:os"
import * as path from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import { openDatabase } from "../stores/db"
import { DEFAULT_MEMORY_SYSTEM_CONFIG } from "../types/config"
import { MessageStore } from "../stores/message-store"
import { HistoryStore } from "../stores/history-store"
import { AgentStore } from "../stores/agent-store"
import { BackgroundStore } from "../stores/background-store"
import { CompressionJobStore } from "../stores/compression-job-store"
import { ConfigStore } from "../stores/config-store"
import { ProjectStore } from "../stores/project-store"
import { HistoryService } from "./history-service"
import { CompressionService } from "./compression-service"
import { CompressionSchedulerService } from "./compression-scheduler-service"
import { ConfigService } from "./config-service"
import { LoadingService } from "./loading-service"
import { MemoryService } from "./memory-service"
import { ProjectService } from "./project-service"
import { AgentRuntimeService } from "./agent-runtime-service"
import { StateService } from "./state-service"
import { WindowRuntimeService } from "./window-runtime-service"
import { FileBridgeService } from "./file-bridge-service"
import { CompressionWorker } from "../workers/compression-worker"
import { MockCompressionClient } from "../../integrations/compression/mock-compression-client"
import { MockBridgeExecutor } from "../../integrations/bridge/mock-bridge-executor"
import { BridgeExecutorRegistry } from "../../integrations/bridge/bridge-executor-registry"
import { nowIso } from "../../shared/time"
import { BridgeExecutionService } from "./bridge-execution-service"

const tempDirs: string[] = []

describe("window-runtime-service", () => {
  afterEach(() => {
    for (const dir of tempDirs.splice(0, tempDirs.length)) {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  it("runs the full backend cycle from memory rollover to progression and agent sync", async () => {
    const database = openDatabase(":memory:")
    const messageStore = new MessageStore(database)
    const historyStore = new HistoryStore(database)
    const agentStore = new AgentStore(database)
    const backgroundStore = new BackgroundStore(database)
    const jobStore = new CompressionJobStore(database)
    const configStore = new ConfigStore(database)

    const historyService = new HistoryService(historyStore)
    const compressionService = new CompressionService(
      new MockCompressionClient(),
      messageStore,
      historyStore,
      configStore
    )
    const loadingService = new LoadingService(
      agentStore,
      backgroundStore,
      historyStore,
      messageStore,
      configStore
    )
    const memoryService = new MemoryService(messageStore, historyStore, configStore)
    const projectService = new ProjectService(
      configStore,
      backgroundStore,
      agentStore,
      historyStore,
      messageStore
    )
    const agentRuntimeService = new AgentRuntimeService(agentStore, loadingService)
    const bridgeDir = fs.mkdtempSync(path.join(os.tmpdir(), "vs-plugin-runtime-"))
    tempDirs.push(bridgeDir)
    const fileBridgeService = new FileBridgeService(
      bridgeDir,
      loadingService,
      memoryService,
      messageStore,
      historyService
    )
    const stateService = new StateService(
      messageStore,
      historyStore,
      agentStore,
      backgroundStore,
      jobStore,
      fileBridgeService,
      configStore
    )
    const bridgeExecutionService = new BridgeExecutionService(
      fileBridgeService,
      configStore,
      createRegistry()
    )
    const configService = new ConfigService(configStore)
    const worker = new CompressionWorker(jobStore, compressionService, historyService)
    const scheduler = new CompressionSchedulerService(historyStore, jobStore, configStore)
    const runtime = new WindowRuntimeService(
      projectService,
      memoryService,
      scheduler,
      worker,
      agentRuntimeService,
      configService,
      stateService,
      fileBridgeService,
      bridgeExecutionService
    )

    configStore.upsert(
      "window-1",
      {
        ...DEFAULT_MEMORY_SYSTEM_CONFIG,
        memoryActiveWindowSize: 2,
        historyRawBatchSize: 2,
        progressionCompactionThreshold: 2,
        defaultContextLoadLimit: 2,
        compression: {
          enabled: true,
          model: "cheap-test-model",
          skillId: "test-skill",
        },
        compressionProfiles: [
          {
            profileId: "primary-test",
            name: "Primary Test",
            model: "cheap-test-model",
            skillId: "test-skill",
          },
        ],
        primaryCompressionProfileId: "primary-test",
        bridge: {
          executorId: "mock-bridge-executor",
          autoIngestResults: false,
          decisionPolicy: "manual",
        },
      },
      nowIso()
    )

    runtime.bootstrapWindow({
      windowId: "window-1",
      backgroundSummary: "Project background for integration test.",
      agents: [
        { provider: "claude", roleLabel: "arch" },
        { provider: "codex", roleLabel: "impl" },
      ],
    })

    for (let index = 1; index <= 10; index += 1) {
      runtime.appendChatMessage({
        windowId: "window-1",
        role: index % 2 === 0 ? "assistant" : "user",
        instanceId: index % 2 === 0 ? "claude-arch" : undefined,
        content: `message-${index}`,
      })
    }

    const drainResult = await runtime.drainCompression("window-1")
    const syncResults = runtime.syncWindowAgents("window-1")
    const snapshot = runtime.inspectWindow("window-1")

    expect(drainResult.completedPasses).toBeGreaterThanOrEqual(5)
    expect(snapshot.rawEntryCount).toBe(0)
    expect(snapshot.progressionCount).toBe(1)
    expect(snapshot.milestoneCount).toBe(2)
    expect(syncResults).toHaveLength(2)
    expect(syncResults[0]?.loadedCounts.background).toBe(1)
    expect(syncResults[0]?.loadedCounts.progressions).toBe(1)
    expect(syncResults[0]?.loadedCounts.milestones).toBe(2)
    expect(syncResults[0]?.loadedCounts.rawMessages).toBe(2)
    expect(snapshot.agents.every((agent) => agent.loadedBackgroundVersion === 1)).toBe(true)
    expect(snapshot.agents.every((agent) => agent.loadedProgressionCount === 1)).toBe(true)
  })

  it("matches the N=3 / M=3 memory plan across two agents", async () => {
    const database = openDatabase(":memory:")
    const messageStore = new MessageStore(database)
    const historyStore = new HistoryStore(database)
    const agentStore = new AgentStore(database)
    const backgroundStore = new BackgroundStore(database)
    const jobStore = new CompressionJobStore(database)
    const configStore = new ConfigStore(database)

    const historyService = new HistoryService(historyStore)
    const compressionService = new CompressionService(
      new MockCompressionClient(),
      messageStore,
      historyStore,
      configStore
    )
    const loadingService = new LoadingService(
      agentStore,
      backgroundStore,
      historyStore,
      messageStore,
      configStore
    )
    const memoryService = new MemoryService(messageStore, historyStore, configStore)
    const projectService = new ProjectService(
      configStore,
      backgroundStore,
      agentStore,
      historyStore,
      messageStore
    )
    const agentRuntimeService = new AgentRuntimeService(agentStore, loadingService)
    const bridgeDir = fs.mkdtempSync(path.join(os.tmpdir(), "vs-plugin-runtime-"))
    tempDirs.push(bridgeDir)
    const fileBridgeService = new FileBridgeService(
      bridgeDir,
      loadingService,
      memoryService,
      messageStore,
      historyService
    )
    const stateService = new StateService(
      messageStore,
      historyStore,
      agentStore,
      backgroundStore,
      jobStore,
      fileBridgeService,
      configStore
    )
    const bridgeExecutionService = new BridgeExecutionService(
      fileBridgeService,
      configStore,
      createRegistry()
    )
    const configService = new ConfigService(configStore)
    const worker = new CompressionWorker(jobStore, compressionService, historyService)
    const scheduler = new CompressionSchedulerService(historyStore, jobStore, configStore)
    const runtime = new WindowRuntimeService(
      projectService,
      memoryService,
      scheduler,
      worker,
      agentRuntimeService,
      configService,
      stateService,
      fileBridgeService,
      bridgeExecutionService
    )

    configStore.upsert(
      "window-1",
      {
        ...DEFAULT_MEMORY_SYSTEM_CONFIG,
        memoryActiveWindowSize: 3,
        historyRawBatchSize: 3,
        progressionCompactionThreshold: 3,
        defaultContextLoadLimit: 3,
      },
      nowIso()
    )

    runtime.bootstrapWindow({
      windowId: "window-1",
      backgroundSummary: "Shared project background.",
      agents: [
        { provider: "claude", roleLabel: "claude" },
        { provider: "codex", roleLabel: "codex" },
      ],
    })

    for (let index = 1; index <= 6; index += 1) {
      runtime.appendChatMessage({
        windowId: "window-1",
        role: index % 2 === 0 ? "assistant" : "user",
        instanceId: index % 2 === 0 ? (index % 4 === 0 ? "codex-codex" : "claude-claude") : undefined,
        content: `phase-one-${index}`,
      })
    }

    await runtime.drainCompression("window-1")
    const firstSnapshot = runtime.inspectWindow("window-1")
    const firstSyncResults = runtime.syncWindowAgents("window-1")

    expect(firstSnapshot.rawEntryCount).toBe(0)
    expect(firstSnapshot.milestoneCount).toBe(1)
    expect(firstSnapshot.progressionCount).toBe(0)
    expect(firstSyncResults).toHaveLength(2)
    expect(firstSyncResults[0]?.loadedCounts.milestones).toBe(1)
    expect(firstSyncResults[0]?.loadedCounts.rawMessages).toBe(3)
    expect(firstSyncResults[1]?.loadedCounts.milestones).toBe(1)
    expect(firstSyncResults[1]?.loadedCounts.rawMessages).toBe(3)

    for (let index = 7; index <= 21; index += 1) {
      runtime.appendChatMessage({
        windowId: "window-1",
        role: index % 2 === 0 ? "assistant" : "user",
        instanceId: index % 2 === 0 ? (index % 4 === 0 ? "codex-codex" : "claude-claude") : undefined,
        content: `phase-two-${index}`,
      })
    }

    await runtime.drainCompression("window-1")
    const secondSnapshot = runtime.inspectWindow("window-1")
    const secondSyncResults = runtime.syncWindowAgents("window-1")

    expect(secondSnapshot.rawEntryCount).toBe(0)
    expect(secondSnapshot.progressionCount).toBe(1)
    expect(secondSnapshot.milestoneCount).toBe(3)
    expect(secondSyncResults[0]?.loadedCounts.progressions).toBe(1)
    expect(secondSyncResults[0]?.loadedCounts.milestones).toBe(3)
    expect(secondSyncResults[0]?.loadedCounts.rawMessages).toBe(3)
    expect(secondSyncResults[1]?.loadedCounts.progressions).toBe(1)
    expect(secondSyncResults[1]?.loadedCounts.milestones).toBe(3)
    expect(secondSyncResults[1]?.loadedCounts.rawMessages).toBe(3)
  })

  it("creates conversations through window runtime service", () => {
    const database = openDatabase(":memory:")
    const messageStore = new MessageStore(database)
    const historyStore = new HistoryStore(database)
    const agentStore = new AgentStore(database)
    const backgroundStore = new BackgroundStore(database)
    const jobStore = new CompressionJobStore(database)
    const configStore = new ConfigStore(database)

    const historyService = new HistoryService(historyStore)
    const loadingService = new LoadingService(
      agentStore,
      backgroundStore,
      historyStore,
      messageStore,
      configStore
    )
    const memoryService = new MemoryService(messageStore, historyStore, configStore)
    const projectService = new ProjectService(
      configStore,
      backgroundStore,
      agentStore,
      historyStore,
      messageStore,
      new ProjectStore(database)
    )
    const agentRuntimeService = new AgentRuntimeService(agentStore, loadingService)
    const bridgeDir = fs.mkdtempSync(path.join(os.tmpdir(), "vs-plugin-runtime-"))
    tempDirs.push(bridgeDir)
    const fileBridgeService = new FileBridgeService(
      bridgeDir,
      loadingService,
      memoryService,
      messageStore,
      historyService
    )
    const stateService = new StateService(
      messageStore,
      historyStore,
      agentStore,
      backgroundStore,
      jobStore,
      fileBridgeService,
      configStore
    )
    const bridgeExecutionService = new BridgeExecutionService(
      fileBridgeService,
      configStore,
      createRegistry()
    )
    const configService = new ConfigService(configStore)
    const worker = new CompressionWorker(
      jobStore,
      new CompressionService(new MockCompressionClient(), messageStore, historyStore, configStore),
      historyService
    )
    const scheduler = new CompressionSchedulerService(historyStore, jobStore, configStore)
    const runtime = new WindowRuntimeService(
      projectService,
      memoryService,
      scheduler,
      worker,
      agentRuntimeService,
      configService,
      stateService,
      fileBridgeService,
      bridgeExecutionService
    )

    const first = runtime.createConversation()
    const second = runtime.createConversation()
    const conversations = runtime.listResumeConversations()

    expect(first.title).toBe("Untitled")
    expect(second.title).toBe("Untitled")
    expect(conversations).toEqual([])
  })

  it("creates and ingests bridge tasks through window runtime service", () => {
    const database = openDatabase(":memory:")
    const messageStore = new MessageStore(database)
    const historyStore = new HistoryStore(database)
    const agentStore = new AgentStore(database)
    const backgroundStore = new BackgroundStore(database)
    const jobStore = new CompressionJobStore(database)
    const configStore = new ConfigStore(database)

    const historyService = new HistoryService(historyStore)
    const compressionService = new CompressionService(
      new MockCompressionClient(),
      messageStore,
      historyStore,
      configStore
    )
    const loadingService = new LoadingService(
      agentStore,
      backgroundStore,
      historyStore,
      messageStore,
      configStore
    )
    const memoryService = new MemoryService(messageStore, historyStore, configStore)
    const projectService = new ProjectService(
      configStore,
      backgroundStore,
      agentStore,
      historyStore,
      messageStore
    )
    const agentRuntimeService = new AgentRuntimeService(agentStore, loadingService)
    const bridgeDir = fs.mkdtempSync(path.join(os.tmpdir(), "vs-plugin-runtime-"))
    tempDirs.push(bridgeDir)
    const fileBridgeService = new FileBridgeService(
      bridgeDir,
      loadingService,
      memoryService,
      messageStore,
      historyService
    )
    const stateService = new StateService(
      messageStore,
      historyStore,
      agentStore,
      backgroundStore,
      jobStore,
      fileBridgeService,
      configStore
    )
    const bridgeExecutionService = new BridgeExecutionService(
      fileBridgeService,
      configStore,
      createRegistry()
    )
    const configService = new ConfigService(configStore)
    const worker = new CompressionWorker(jobStore, compressionService, historyService)
    const scheduler = new CompressionSchedulerService(historyStore, jobStore, configStore)
    const runtime = new WindowRuntimeService(
      projectService,
      memoryService,
      scheduler,
      worker,
      agentRuntimeService,
      configService,
      stateService,
      fileBridgeService,
      bridgeExecutionService
    )

    configStore.upsert(
      "window-1",
      {
        ...DEFAULT_MEMORY_SYSTEM_CONFIG,
        memoryActiveWindowSize: 1,
        historyRawBatchSize: 1,
        progressionCompactionThreshold: 2,
        defaultContextLoadLimit: 1,
        compression: {
          enabled: true,
          model: "cheap-test-model",
          skillId: "test-skill",
        },
        compressionProfiles: [
          {
            profileId: "primary-test",
            name: "Primary Test",
            model: "cheap-test-model",
            skillId: "test-skill",
          },
        ],
        primaryCompressionProfileId: "primary-test",
        bridge: {
          executorId: "mock-bridge-executor",
          autoIngestResults: false,
          decisionPolicy: "manual",
        },
      },
      nowIso()
    )

    runtime.bootstrapWindow({
      windowId: "window-1",
      backgroundSummary: "Runtime bridge background.",
      agents: [{ provider: "copilot", roleLabel: "longrun" }],
    })
    runtime.appendChatMessage({
      windowId: "window-1",
      role: "user",
      content: "Please produce a plan externally.",
    })

    const created = runtime.createBridgeTask({
      windowId: "window-1",
      instanceId: "copilot-longrun",
      title: "Bridge task",
      prompt: "Produce a plan.",
    })

    expect(runtime.listBridgeTasks("window-1")).toHaveLength(1)
    const beforeResultSnapshot = runtime.inspectWindow("window-1")
    expect(beforeResultSnapshot.pendingJobCount).toBe(1)
    expect(beforeResultSnapshot.bridgeTaskCount).toBe(1)
    expect(beforeResultSnapshot.bridgePendingCount).toBe(1)

    const simulated = runtime.simulateBridgeResult({
      windowId: "window-1",
    })
    expect(simulated?.status).toBe("result_available")

    const ingested = runtime.ingestAvailableBridgeResults("window-1")
    expect(ingested.ingestedCount).toBe(1)
    expect(runtime.listBridgeTasks("window-1")[0]?.status).toBe("ingested")
    const afterIngestSnapshot = runtime.inspectWindow("window-1")
    expect(afterIngestSnapshot.pendingJobCount).toBeGreaterThanOrEqual(1)
    expect(afterIngestSnapshot.bridgeIngestedCount).toBe(1)
    expect(afterIngestSnapshot.bridgeResultAvailableCount).toBe(0)
    expect(afterIngestSnapshot.agents[0]?.bridgeTaskCount).toBe(1)
    expect(afterIngestSnapshot.agents[0]?.bridgeIngestedCount).toBe(1)
    expect(afterIngestSnapshot.agents[0]?.bridgePendingCount).toBe(0)
    expect(afterIngestSnapshot.agents[0]?.bridgeExecutorId).toBe("mock-bridge-executor")
    expect(afterIngestSnapshot.agents[0]?.bridgeDecisionPolicy).toBe("manual")
    expect(afterIngestSnapshot.agents[0]?.bridgeAutoIngestResults).toBe(false)
    expect(afterIngestSnapshot.bridgeConfig).toMatchObject({
      executorId: "mock-bridge-executor",
      autoIngestResults: false,
      decisionPolicy: "manual",
      instanceOverrideCount: 0,
    })

    const inspected = runtime.inspectBridgeTasks("window-1")
    expect(inspected[0]?.resolvedSettings).toMatchObject({
      executorId: "mock-bridge-executor",
      decisionPolicy: "manual",
      autoIngestResults: false,
    })
    expect(inspected[0]?.requiresManualReview).toBe(false)
    expect(inspected[0]?.isTerminal).toBe(true)
    expect(runtime.inspectBridgeTaskSummary("window-1")).toMatchObject({
      totalCount: 1,
      pendingCount: 0,
      manualReviewCount: 0,
      terminalCount: 1,
      byInstance: {
        "copilot-longrun": {
          totalCount: 1,
          pendingCount: 0,
          manualReviewCount: 0,
          terminalCount: 1,
        },
      },
    })
  })

  it("rejects available bridge results through window runtime service", () => {
    const database = openDatabase(":memory:")
    const messageStore = new MessageStore(database)
    const historyStore = new HistoryStore(database)
    const agentStore = new AgentStore(database)
    const backgroundStore = new BackgroundStore(database)
    const jobStore = new CompressionJobStore(database)
    const configStore = new ConfigStore(database)

    const historyService = new HistoryService(historyStore)
    const compressionService = new CompressionService(
      new MockCompressionClient(),
      messageStore,
      historyStore,
      configStore
    )
    const loadingService = new LoadingService(
      agentStore,
      backgroundStore,
      historyStore,
      messageStore,
      configStore
    )
    const memoryService = new MemoryService(messageStore, historyStore, configStore)
    const projectService = new ProjectService(
      configStore,
      backgroundStore,
      agentStore,
      historyStore,
      messageStore
    )
    const agentRuntimeService = new AgentRuntimeService(agentStore, loadingService)
    const bridgeDir = fs.mkdtempSync(path.join(os.tmpdir(), "vs-plugin-runtime-"))
    tempDirs.push(bridgeDir)
    const fileBridgeService = new FileBridgeService(
      bridgeDir,
      loadingService,
      memoryService,
      messageStore,
      historyService
    )
    const stateService = new StateService(
      messageStore,
      historyStore,
      agentStore,
      backgroundStore,
      jobStore,
      fileBridgeService,
      configStore
    )
    const bridgeExecutionService = new BridgeExecutionService(
      fileBridgeService,
      configStore,
      createRegistry()
    )
    const configService = new ConfigService(configStore)
    const worker = new CompressionWorker(jobStore, compressionService, historyService)
    const scheduler = new CompressionSchedulerService(historyStore, jobStore, configStore)
    const runtime = new WindowRuntimeService(
      projectService,
      memoryService,
      scheduler,
      worker,
      agentRuntimeService,
      configService,
      stateService,
      fileBridgeService,
      bridgeExecutionService
    )

    runtime.bootstrapWindow({
      windowId: "window-1",
      backgroundSummary: "Reject bridge background.",
      agents: [{ provider: "copilot", roleLabel: "longrun" }],
    })
    runtime.appendChatMessage({
      windowId: "window-1",
      role: "user",
      content: "Please produce a result we can reject.",
    })

    const created = runtime.createBridgeTask({
      windowId: "window-1",
      instanceId: "copilot-longrun",
      title: "Reject bridge task",
      prompt: "Produce a result.",
    })

    fileBridgeService.writeResult({
      windowId: "window-1",
      instanceId: "copilot-longrun",
      taskId: created.task.taskId,
      status: "completed",
      content: "Result to reject.",
    })

    const rejected = runtime.rejectAvailableBridgeResults(
      "window-1",
      "copilot-longrun",
      "Rejected by runtime test."
    )

    expect(rejected.rejectedCount).toBe(1)
    expect(runtime.listBridgeTasks("window-1")[0]?.status).toBe("rejected")
    expect(runtime.inspectWindow("window-1").bridgeRejectedCount).toBe(1)
  })

  it("approves available bridge results through window runtime service", () => {
    const database = openDatabase(":memory:")
    const messageStore = new MessageStore(database)
    const historyStore = new HistoryStore(database)
    const agentStore = new AgentStore(database)
    const backgroundStore = new BackgroundStore(database)
    const jobStore = new CompressionJobStore(database)
    const configStore = new ConfigStore(database)

    const historyService = new HistoryService(historyStore)
    const compressionService = new CompressionService(
      new MockCompressionClient(),
      messageStore,
      historyStore,
      configStore
    )
    const loadingService = new LoadingService(
      agentStore,
      backgroundStore,
      historyStore,
      messageStore,
      configStore
    )
    const memoryService = new MemoryService(messageStore, historyStore, configStore)
    const projectService = new ProjectService(
      configStore,
      backgroundStore,
      agentStore,
      historyStore,
      messageStore
    )
    const agentRuntimeService = new AgentRuntimeService(agentStore, loadingService)
    const bridgeDir = fs.mkdtempSync(path.join(os.tmpdir(), "vs-plugin-runtime-"))
    tempDirs.push(bridgeDir)
    const fileBridgeService = new FileBridgeService(
      bridgeDir,
      loadingService,
      memoryService,
      messageStore,
      historyService
    )
    const stateService = new StateService(
      messageStore,
      historyStore,
      agentStore,
      backgroundStore,
      jobStore,
      fileBridgeService,
      configStore
    )
    const bridgeExecutionService = new BridgeExecutionService(
      fileBridgeService,
      configStore,
      createRegistry()
    )
    const configService = new ConfigService(configStore)
    const worker = new CompressionWorker(jobStore, compressionService, historyService)
    const scheduler = new CompressionSchedulerService(historyStore, jobStore, configStore)
    const runtime = new WindowRuntimeService(
      projectService,
      memoryService,
      scheduler,
      worker,
      agentRuntimeService,
      configService,
      stateService,
      fileBridgeService,
      bridgeExecutionService
    )

    runtime.bootstrapWindow({
      windowId: "window-1",
      backgroundSummary: "Approve bridge background.",
      agents: [{ provider: "copilot", roleLabel: "longrun" }],
    })
    runtime.appendChatMessage({
      windowId: "window-1",
      role: "user",
      content: "Please produce a result we can approve.",
    })

    const created = runtime.createBridgeTask({
      windowId: "window-1",
      instanceId: "copilot-longrun",
      title: "Approve bridge task",
      prompt: "Produce a result.",
    })

    fileBridgeService.writeResult({
      windowId: "window-1",
      instanceId: "copilot-longrun",
      taskId: created.task.taskId,
      status: "completed",
      content: "Result to approve.",
    })

    const approved = runtime.approveAvailableBridgeResults("window-1", "copilot-longrun")

    expect(approved.approvedCount).toBe(1)
    expect(runtime.listBridgeTasks("window-1")[0]?.status).toBe("ingested")
    expect(runtime.inspectWindow("window-1").bridgeIngestedCount).toBe(1)
  })

  it("approves and rejects single bridge tasks through window runtime service", () => {
    const database = openDatabase(":memory:")
    const messageStore = new MessageStore(database)
    const historyStore = new HistoryStore(database)
    const agentStore = new AgentStore(database)
    const backgroundStore = new BackgroundStore(database)
    const jobStore = new CompressionJobStore(database)
    const configStore = new ConfigStore(database)

    const historyService = new HistoryService(historyStore)
    const compressionService = new CompressionService(
      new MockCompressionClient(),
      messageStore,
      historyStore,
      configStore
    )
    const loadingService = new LoadingService(
      agentStore,
      backgroundStore,
      historyStore,
      messageStore,
      configStore
    )
    const memoryService = new MemoryService(messageStore, historyStore, configStore)
    const projectService = new ProjectService(
      configStore,
      backgroundStore,
      agentStore,
      historyStore,
      messageStore
    )
    const agentRuntimeService = new AgentRuntimeService(agentStore, loadingService)
    const bridgeDir = fs.mkdtempSync(path.join(os.tmpdir(), "vs-plugin-runtime-"))
    tempDirs.push(bridgeDir)
    const fileBridgeService = new FileBridgeService(
      bridgeDir,
      loadingService,
      memoryService,
      messageStore,
      historyService
    )
    const stateService = new StateService(
      messageStore,
      historyStore,
      agentStore,
      backgroundStore,
      jobStore,
      fileBridgeService,
      configStore
    )
    const bridgeExecutionService = new BridgeExecutionService(
      fileBridgeService,
      configStore,
      createRegistry()
    )
    const configService = new ConfigService(configStore)
    const worker = new CompressionWorker(jobStore, compressionService, historyService)
    const scheduler = new CompressionSchedulerService(historyStore, jobStore, configStore)
    const runtime = new WindowRuntimeService(
      projectService,
      memoryService,
      scheduler,
      worker,
      agentRuntimeService,
      configService,
      stateService,
      fileBridgeService,
      bridgeExecutionService
    )

    runtime.bootstrapWindow({
      windowId: "window-1",
      backgroundSummary: "Bridge task decision background.",
      agents: [{ provider: "copilot", roleLabel: "longrun" }],
    })

    const approveTask = runtime.createBridgeTask({
      windowId: "window-1",
      instanceId: "copilot-longrun",
      title: "Approve me",
      prompt: "Provide an answer.",
    })
    fileBridgeService.writeResult({
      windowId: "window-1",
      instanceId: "copilot-longrun",
      taskId: approveTask.task.taskId,
      status: "completed",
      content: "Approved result.",
    })

    const approved = runtime.approveBridgeTask({
      windowId: "window-1",
      instanceId: "copilot-longrun",
      taskId: approveTask.task.taskId,
    })
    expect(approved?.record.status).toBe("ingested")

    const rejectTask = runtime.createBridgeTask({
      windowId: "window-1",
      instanceId: "copilot-longrun",
      title: "Reject me",
      prompt: "Provide another answer.",
    })
    fileBridgeService.writeResult({
      windowId: "window-1",
      instanceId: "copilot-longrun",
      taskId: rejectTask.task.taskId,
      status: "completed",
      content: "Rejected result.",
    })

    const rejected = runtime.rejectBridgeTask({
      windowId: "window-1",
      instanceId: "copilot-longrun",
      taskId: rejectTask.task.taskId,
      reason: "Not needed.",
    })
    expect(rejected?.record.status).toBe("rejected")
  })

  it("runs a full mock bridge cycle and syncs agents", async () => {
    const database = openDatabase(":memory:")
    const messageStore = new MessageStore(database)
    const historyStore = new HistoryStore(database)
    const agentStore = new AgentStore(database)
    const backgroundStore = new BackgroundStore(database)
    const jobStore = new CompressionJobStore(database)
    const configStore = new ConfigStore(database)

    const historyService = new HistoryService(historyStore)
    const compressionService = new CompressionService(
      new MockCompressionClient(),
      messageStore,
      historyStore,
      configStore
    )
    const loadingService = new LoadingService(
      agentStore,
      backgroundStore,
      historyStore,
      messageStore,
      configStore
    )
    const memoryService = new MemoryService(messageStore, historyStore, configStore)
    const projectService = new ProjectService(
      configStore,
      backgroundStore,
      agentStore,
      historyStore,
      messageStore
    )
    const agentRuntimeService = new AgentRuntimeService(agentStore, loadingService)
    const bridgeDir = fs.mkdtempSync(path.join(os.tmpdir(), "vs-plugin-runtime-"))
    tempDirs.push(bridgeDir)
    const fileBridgeService = new FileBridgeService(
      bridgeDir,
      loadingService,
      memoryService,
      messageStore,
      historyService
    )
    const stateService = new StateService(
      messageStore,
      historyStore,
      agentStore,
      backgroundStore,
      jobStore,
      fileBridgeService,
      configStore
    )
    const bridgeExecutionService = new BridgeExecutionService(
      fileBridgeService,
      configStore,
      createRegistry()
    )
    const configService = new ConfigService(configStore)
    const worker = new CompressionWorker(jobStore, compressionService, historyService)
    const scheduler = new CompressionSchedulerService(historyStore, jobStore, configStore)
    const runtime = new WindowRuntimeService(
      projectService,
      memoryService,
      scheduler,
      worker,
      agentRuntimeService,
      configService,
      stateService,
      fileBridgeService,
      bridgeExecutionService
    )

    runtime.bootstrapWindow({
      windowId: "window-1",
      backgroundSummary: "Mock cycle background.",
      agents: [{ provider: "copilot", roleLabel: "longrun" }],
    })
    runtime.appendChatMessage({
      windowId: "window-1",
      role: "user",
      content: "Please run the external cycle.",
    })

    const result = await runtime.runMockBridgeCycle({
      windowId: "window-1",
      instanceId: "copilot-longrun",
      title: "Mock cycle task",
      prompt: "Return a concise result.",
    })

    expect(result).not.toBeNull()
    expect(result?.simulatedStatus).toBe("result_available")
    expect(result?.ingestedCount).toBe(1)
    expect(result?.syncedAgentCount).toBe(1)
    expect(result?.finalSnapshot.bridgeIngestedCount).toBe(1)
  })

  it("runs bridge executor and follows up with scheduling and agent sync for auto-approved results", async () => {
    const database = openDatabase(":memory:")
    const messageStore = new MessageStore(database)
    const historyStore = new HistoryStore(database)
    const agentStore = new AgentStore(database)
    const backgroundStore = new BackgroundStore(database)
    const jobStore = new CompressionJobStore(database)
    const configStore = new ConfigStore(database)

    const historyService = new HistoryService(historyStore)
    const compressionService = new CompressionService(
      new MockCompressionClient(),
      messageStore,
      historyStore,
      configStore
    )
    const loadingService = new LoadingService(
      agentStore,
      backgroundStore,
      historyStore,
      messageStore,
      configStore
    )
    const memoryService = new MemoryService(messageStore, historyStore, configStore)
    const projectService = new ProjectService(
      configStore,
      backgroundStore,
      agentStore,
      historyStore,
      messageStore
    )
    const agentRuntimeService = new AgentRuntimeService(agentStore, loadingService)
    const bridgeDir = fs.mkdtempSync(path.join(os.tmpdir(), "vs-plugin-runtime-"))
    tempDirs.push(bridgeDir)
    const fileBridgeService = new FileBridgeService(
      bridgeDir,
      loadingService,
      memoryService,
      messageStore,
      historyService
    )
    const stateService = new StateService(
      messageStore,
      historyStore,
      agentStore,
      backgroundStore,
      jobStore,
      fileBridgeService,
      configStore
    )
    const bridgeExecutionService = new BridgeExecutionService(
      fileBridgeService,
      configStore,
      createRegistry()
    )
    const configService = new ConfigService(configStore)
    const worker = new CompressionWorker(jobStore, compressionService, historyService)
    const scheduler = new CompressionSchedulerService(historyStore, jobStore, configStore)
    const runtime = new WindowRuntimeService(
      projectService,
      memoryService,
      scheduler,
      worker,
      agentRuntimeService,
      configService,
      stateService,
      fileBridgeService,
      bridgeExecutionService
    )

    configStore.upsert(
      "window-1",
      {
        ...DEFAULT_MEMORY_SYSTEM_CONFIG,
        memoryActiveWindowSize: 1,
        historyRawBatchSize: 1,
        bridge: {
          executorId: "mock-bridge-executor",
          autoIngestResults: true,
          decisionPolicy: "auto_approve",
          instanceExecutorIds: {},
          instanceAutoIngestResults: {},
          instanceDecisionPolicies: {},
        },
      },
      nowIso()
    )

    runtime.bootstrapWindow({
      windowId: "window-1",
      backgroundSummary: "Executor follow-up background.",
      agents: [{ provider: "copilot", roleLabel: "longrun" }],
    })
    runtime.appendChatMessage({
      windowId: "window-1",
      role: "user",
      content: "Run the executor and auto approve.",
    })
    runtime.createBridgeTask({
      windowId: "window-1",
      instanceId: "copilot-longrun",
      title: "Executor task",
      prompt: "Produce a result automatically.",
    })

    const result = await runtime.runBridgeExecutor("window-1", "copilot-longrun")

    expect(result.executedCount).toBe(1)
    expect(result.succeededCount).toBe(1)
    expect(result.failedCount).toBe(0)
    expect(result.manualReviewCount).toBe(0)
    expect(result.autoApprovedCount).toBe(1)
    expect(result.autoRejectedCount).toBe(0)
    expect(result.executorUsage["mock-bridge-executor"]).toBe(1)
    expect(result.instanceSummaries["copilot-longrun"]).toMatchObject({
      executedCount: 1,
      succeededCount: 1,
      failedCount: 0,
      manualReviewCount: 0,
      autoApprovedCount: 1,
      autoRejectedCount: 0,
    })
    expect(result.records[0]?.status).toBe("ingested")
    expect(runtime.inspectWindow("window-1").pendingJobCount).toBeGreaterThanOrEqual(1)
    expect(result.syncedAgentCount).toBe(1)
    expect(result.syncedInstanceIds).toContain("copilot-longrun")
    expect(runtime.inspectWindow("window-1").agents[0]).toMatchObject({
      bridgeExecutorId: "mock-bridge-executor",
      bridgeDecisionPolicy: "auto_approve",
      bridgeAutoIngestResults: true,
    })
  })

  it("updates bridge config through window runtime service", () => {
    const database = openDatabase(":memory:")
    const messageStore = new MessageStore(database)
    const historyStore = new HistoryStore(database)
    const agentStore = new AgentStore(database)
    const backgroundStore = new BackgroundStore(database)
    const jobStore = new CompressionJobStore(database)
    const configStore = new ConfigStore(database)

    const historyService = new HistoryService(historyStore)
    const compressionService = new CompressionService(
      new MockCompressionClient(),
      messageStore,
      historyStore,
      configStore
    )
    const loadingService = new LoadingService(
      agentStore,
      backgroundStore,
      historyStore,
      messageStore,
      configStore
    )
    const memoryService = new MemoryService(messageStore, historyStore, configStore)
    const projectService = new ProjectService(
      configStore,
      backgroundStore,
      agentStore,
      historyStore,
      messageStore
    )
    const agentRuntimeService = new AgentRuntimeService(agentStore, loadingService)
    const bridgeDir = fs.mkdtempSync(path.join(os.tmpdir(), "vs-plugin-runtime-"))
    tempDirs.push(bridgeDir)
    const fileBridgeService = new FileBridgeService(
      bridgeDir,
      loadingService,
      memoryService,
      messageStore,
      historyService
    )
    const stateService = new StateService(
      messageStore,
      historyStore,
      agentStore,
      backgroundStore,
      jobStore,
      fileBridgeService,
      configStore
    )
    const bridgeExecutionService = new BridgeExecutionService(
      fileBridgeService,
      configStore,
      createRegistry()
    )
    const configService = new ConfigService(configStore)
    const worker = new CompressionWorker(jobStore, compressionService, historyService)
    const scheduler = new CompressionSchedulerService(historyStore, jobStore, configStore)
    const runtime = new WindowRuntimeService(
      projectService,
      memoryService,
      scheduler,
      worker,
      agentRuntimeService,
      configService,
      stateService,
      fileBridgeService,
      bridgeExecutionService
    )

    runtime.bootstrapWindow({
      windowId: "window-1",
      backgroundSummary: "Config update background.",
      agents: [{ provider: "copilot", roleLabel: "longrun" }],
    })

    runtime.updateWindowBridgeConfig({
      windowId: "window-1",
      executorId: "default-executor",
      autoIngestResults: false,
      decisionPolicy: "manual",
    })
    runtime.updateInstanceBridgeConfig({
      windowId: "window-1",
      instanceId: "copilot-longrun",
      executorId: "custom-executor",
      autoIngestResults: true,
      decisionPolicy: "auto_reject",
    })

    expect(runtime.inspectWindow("window-1").agents[0]).toMatchObject({
      bridgeExecutorId: "custom-executor",
      bridgeDecisionPolicy: "auto_reject",
      bridgeAutoIngestResults: true,
    })
    expect(runtime.inspectWindow("window-1").bridgeConfig).toMatchObject({
      executorId: "default-executor",
      autoIngestResults: false,
      decisionPolicy: "manual",
      instanceOverrideCount: 1,
    })

    runtime.clearInstanceBridgeConfig("window-1", "copilot-longrun")

    expect(runtime.inspectWindow("window-1").agents[0]).toMatchObject({
      bridgeExecutorId: "default-executor",
      bridgeDecisionPolicy: "manual",
      bridgeAutoIngestResults: false,
    })
    expect(runtime.inspectWindow("window-1").bridgeConfig).toMatchObject({
      executorId: "default-executor",
      autoIngestResults: false,
      decisionPolicy: "manual",
      instanceOverrideCount: 0,
    })
  })

  it("inspects bridge tasks with resolved policy details", () => {
    const database = openDatabase(":memory:")
    const messageStore = new MessageStore(database)
    const historyStore = new HistoryStore(database)
    const agentStore = new AgentStore(database)
    const backgroundStore = new BackgroundStore(database)
    const jobStore = new CompressionJobStore(database)
    const configStore = new ConfigStore(database)

    const historyService = new HistoryService(historyStore)
    const compressionService = new CompressionService(
      new MockCompressionClient(),
      messageStore,
      historyStore,
      configStore
    )
    const loadingService = new LoadingService(
      agentStore,
      backgroundStore,
      historyStore,
      messageStore,
      configStore
    )
    const memoryService = new MemoryService(messageStore, historyStore, configStore)
    const projectService = new ProjectService(
      configStore,
      backgroundStore,
      agentStore,
      historyStore,
      messageStore
    )
    const agentRuntimeService = new AgentRuntimeService(agentStore, loadingService)
    const bridgeDir = fs.mkdtempSync(path.join(os.tmpdir(), "vs-plugin-runtime-"))
    tempDirs.push(bridgeDir)
    const fileBridgeService = new FileBridgeService(
      bridgeDir,
      loadingService,
      memoryService,
      messageStore,
      historyService
    )
    const stateService = new StateService(
      messageStore,
      historyStore,
      agentStore,
      backgroundStore,
      jobStore,
      fileBridgeService,
      configStore
    )
    const bridgeExecutionService = new BridgeExecutionService(
      fileBridgeService,
      configStore,
      createRegistry()
    )
    const configService = new ConfigService(configStore)
    const worker = new CompressionWorker(jobStore, compressionService, historyService)
    const scheduler = new CompressionSchedulerService(historyStore, jobStore, configStore)
    const runtime = new WindowRuntimeService(
      projectService,
      memoryService,
      scheduler,
      worker,
      agentRuntimeService,
      configService,
      stateService,
      fileBridgeService,
      bridgeExecutionService
    )

    runtime.bootstrapWindow({
      windowId: "window-1",
      backgroundSummary: "Inspection background.",
      agents: [
        { provider: "copilot", roleLabel: "longrun" },
        { provider: "copilot", roleLabel: "review" },
      ],
    })
    runtime.updateWindowBridgeConfig({
      windowId: "window-1",
      executorId: "default-executor",
      autoIngestResults: false,
      decisionPolicy: "manual",
    })
    runtime.updateInstanceBridgeConfig({
      windowId: "window-1",
      instanceId: "copilot-longrun",
      executorId: "custom-executor",
      autoIngestResults: false,
      decisionPolicy: "manual",
    })
    runtime.updateInstanceBridgeConfig({
      windowId: "window-1",
      instanceId: "copilot-review",
      executorId: "review-executor",
      autoIngestResults: false,
      decisionPolicy: "manual",
    })
    runtime.appendChatMessage({
      windowId: "window-1",
      role: "user",
      content: "Please create a manually reviewed bridge task.",
    })

    const created = runtime.createBridgeTask({
      windowId: "window-1",
      instanceId: "copilot-longrun",
      title: "Inspection task",
      prompt: "Produce a result for review.",
    })
    fileBridgeService.writeResult({
      windowId: "window-1",
      instanceId: "copilot-longrun",
      taskId: created.task.taskId,
      status: "completed",
      content: "Result waiting for review.",
    })
    const secondCreated = runtime.createBridgeTask({
      windowId: "window-1",
      instanceId: "copilot-review",
      title: "Second inspection task",
      prompt: "Produce another result for review.",
    })
    fileBridgeService.writeResult({
      windowId: "window-1",
      instanceId: "copilot-review",
      taskId: secondCreated.task.taskId,
      status: "completed",
      content: "Second result waiting for review.",
    })

    const inspected = runtime.inspectBridgeTasks("window-1")

    expect(inspected[0]?.resolvedSettings).toMatchObject({
      executorId: "custom-executor",
      decisionPolicy: "manual",
      autoIngestResults: false,
    })
    expect(inspected[0]?.requiresManualReview).toBe(true)
    expect(inspected[0]?.isTerminal).toBe(false)
    expect(runtime.inspectBridgeTaskSummary("window-1")).toMatchObject({
      totalCount: 2,
      pendingCount: 2,
      manualReviewCount: 2,
      terminalCount: 0,
      byInstance: {
        "copilot-longrun": {
          totalCount: 1,
          pendingCount: 1,
          manualReviewCount: 1,
          terminalCount: 0,
        },
        "copilot-review": {
          totalCount: 1,
          pendingCount: 1,
          manualReviewCount: 1,
          terminalCount: 0,
        },
      },
    })
    const reviewQueue = runtime.inspectBridgeReviewQueue("window-1")
    expect(reviewQueue).toHaveLength(2)
    expect(reviewQueue.map((entry) => entry.record.task.instanceId).sort()).toEqual([
      "copilot-longrun",
      "copilot-review",
    ])
    expect(runtime.inspectBridgeReviewQueueSummary("window-1")).toEqual({
      windowId: "window-1",
      reviewCount: 2,
      byInstance: {
        "copilot-longrun": 1,
        "copilot-review": 1,
      },
    })
    expect(
      runtime
        .inspectBridgeReviewQueueGroups("window-1")
        .map((group) => ({ instanceId: group.instanceId, count: group.count }))
        .sort((left, right) => left.instanceId.localeCompare(right.instanceId))
    ).toEqual([
      {
        instanceId: "copilot-longrun",
        count: 1,
      },
      {
        instanceId: "copilot-review",
        count: 1,
      },
    ])
  })
})

function createRegistry(): BridgeExecutorRegistry {
  const registry = new BridgeExecutorRegistry()
  registry.register("mock-bridge-executor", new MockBridgeExecutor())
  return registry
}
