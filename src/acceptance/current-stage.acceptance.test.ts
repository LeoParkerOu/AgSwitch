import * as fs from "node:fs"
import * as os from "node:os"
import * as path from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import { openDatabase } from "../core/stores/db"
import { MessageStore } from "../core/stores/message-store"
import { HistoryStore } from "../core/stores/history-store"
import { AgentStore } from "../core/stores/agent-store"
import { BackgroundStore } from "../core/stores/background-store"
import { CompressionJobStore } from "../core/stores/compression-job-store"
import { ConfigStore } from "../core/stores/config-store"
import { HistoryService } from "../core/services/history-service"
import { CompressionService } from "../core/services/compression-service"
import { CompressionSchedulerService } from "../core/services/compression-scheduler-service"
import { ConfigService } from "../core/services/config-service"
import { LoadingService } from "../core/services/loading-service"
import { MemoryService } from "../core/services/memory-service"
import { ProjectService } from "../core/services/project-service"
import { AgentRuntimeService } from "../core/services/agent-runtime-service"
import { StateService } from "../core/services/state-service"
import { WindowRuntimeService } from "../core/services/window-runtime-service"
import { FileBridgeService } from "../core/services/file-bridge-service"
import { CompressionWorker } from "../core/workers/compression-worker"
import { MockCompressionClient } from "../integrations/compression/mock-compression-client"
import { MockBridgeExecutor } from "../integrations/bridge/mock-bridge-executor"
import { BridgeExecutorRegistry } from "../integrations/bridge/bridge-executor-registry"
import { BridgeExecutionService } from "../core/services/bridge-execution-service"
import { DEFAULT_MEMORY_SYSTEM_CONFIG } from "../core/types/config"
import { nowIso } from "../shared/time"

const tempDirs: string[] = []

describe("current-stage acceptance", () => {
  afterEach(() => {
    for (const dir of tempDirs.splice(0, tempDirs.length)) {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  it("accepts conversation bootstrap, memory/history compression, and agent sync", async () => {
    const harness = createHarness()

    harness.configStore.upsert(
      "window-1",
      {
        ...DEFAULT_MEMORY_SYSTEM_CONFIG,
        memoryActiveWindowSize: 2,
        historyRawBatchSize: 2,
        progressionCompactionThreshold: 2,
        defaultContextLoadLimit: 2,
      },
      nowIso()
    )

    harness.runtime.bootstrapWindow({
      windowId: "window-1",
      backgroundSummary: "Acceptance background.",
      agents: [
        { provider: "claude", roleLabel: "arch" },
        { provider: "codex", roleLabel: "impl" },
      ],
    })

    for (let index = 1; index <= 10; index += 1) {
      harness.runtime.appendChatMessage({
        windowId: "window-1",
        role: index % 2 === 0 ? "assistant" : "user",
        instanceId: index % 2 === 0 ? "claude-arch" : undefined,
        content: `acceptance-message-${index}`,
      })
    }

    const drain = await harness.runtime.drainCompression("window-1")
    const syncResults = harness.runtime.syncWindowAgents("window-1")
    const snapshot = harness.runtime.inspectWindow("window-1")

    expect(drain.completedPasses).toBeGreaterThanOrEqual(5)
    expect(snapshot.progressionCount).toBe(1)
    expect(snapshot.milestoneCount).toBe(2)
    expect(snapshot.rawEntryCount).toBe(0)
    expect(syncResults).toHaveLength(2)
    expect(syncResults.every((result) => result.loadedCounts.background === 1)).toBe(true)
    expect(syncResults.every((result) => result.loadedCounts.progressions === 1)).toBe(true)
  })

  it("accepts bridge lifecycle across manual review, approval, rejection, and auto decisions", async () => {
    const harness = createHarness()

    harness.runtime.bootstrapWindow({
      windowId: "window-1",
      backgroundSummary: "Bridge acceptance background.",
      agents: [
        { provider: "copilot", roleLabel: "longrun" },
        { provider: "copilot", roleLabel: "review" },
        { provider: "copilot", roleLabel: "autoapprove" },
        { provider: "copilot", roleLabel: "autoreject" },
      ],
    })

    harness.runtime.updateWindowBridgeConfig({
      windowId: "window-1",
      executorId: "mock-bridge-executor",
      autoIngestResults: false,
      decisionPolicy: "manual",
    })
    harness.runtime.updateInstanceBridgeConfig({
      windowId: "window-1",
      instanceId: "copilot-autoapprove",
      autoIngestResults: true,
      decisionPolicy: "auto_approve",
    })
    harness.runtime.updateInstanceBridgeConfig({
      windowId: "window-1",
      instanceId: "copilot-autoreject",
      autoIngestResults: false,
      decisionPolicy: "auto_reject",
    })

    harness.runtime.appendChatMessage({
      windowId: "window-1",
      role: "user",
      content: "Acceptance bridge request.",
    })

    const manualApproveTask = harness.runtime.createBridgeTask({
      windowId: "window-1",
      instanceId: "copilot-longrun",
      title: "Manual approve task",
      prompt: "Return a reviewable result.",
    })
    harness.fileBridgeService.writeResult({
      windowId: "window-1",
      instanceId: "copilot-longrun",
      taskId: manualApproveTask.task.taskId,
      status: "completed",
      content: "Manual review result A.",
    })

    const manualRejectTask = harness.runtime.createBridgeTask({
      windowId: "window-1",
      instanceId: "copilot-review",
      title: "Manual reject task",
      prompt: "Return another reviewable result.",
    })
    harness.fileBridgeService.writeResult({
      windowId: "window-1",
      instanceId: "copilot-review",
      taskId: manualRejectTask.task.taskId,
      status: "completed",
      content: "Manual review result B.",
    })

    expect(harness.runtime.inspectBridgeReviewQueueSummary("window-1")).toEqual({
      windowId: "window-1",
      reviewCount: 2,
      byInstance: {
        "copilot-longrun": 1,
        "copilot-review": 1,
      },
    })

    const approved = harness.runtime.approveAvailableBridgeResults("window-1", "copilot-longrun")
    const rejected = harness.runtime.rejectAvailableBridgeResults(
      "window-1",
      "copilot-review",
      "Rejected during acceptance."
    )

    expect(approved.approvedCount).toBe(1)
    expect(rejected.rejectedCount).toBe(1)

    harness.runtime.createBridgeTask({
      windowId: "window-1",
      instanceId: "copilot-autoapprove",
      title: "Auto approve task",
      prompt: "Auto approve this result.",
    })
    harness.runtime.createBridgeTask({
      windowId: "window-1",
      instanceId: "copilot-autoreject",
      title: "Auto reject task",
      prompt: "Auto reject this result.",
    })

    const execution = await harness.runtime.runBridgeExecutor("window-1")
    const records = harness.runtime.listBridgeTasks("window-1")

    expect(execution.executedCount).toBe(2)
    expect(
      records.find((record) => record.task.instanceId === "copilot-autoapprove")?.status
    ).toBe("ingested")
    expect(
      records.find((record) => record.task.instanceId === "copilot-autoreject")?.status
    ).toBe("rejected")
    expect(harness.runtime.inspectBridgeReviewQueue("window-1")).toHaveLength(0)
  })

  it("accepts bridge inspection, grouped review queue, and config observability", () => {
    const harness = createHarness()

    harness.runtime.bootstrapWindow({
      windowId: "window-1",
      backgroundSummary: "Inspection acceptance background.",
      agents: [
        { provider: "copilot", roleLabel: "longrun" },
        { provider: "copilot", roleLabel: "review" },
      ],
    })

    harness.runtime.updateWindowBridgeConfig({
      windowId: "window-1",
      executorId: "default-executor",
      autoIngestResults: false,
      decisionPolicy: "manual",
    })
    harness.runtime.updateInstanceBridgeConfig({
      windowId: "window-1",
      instanceId: "copilot-longrun",
      executorId: "custom-executor",
      autoIngestResults: false,
      decisionPolicy: "manual",
    })

    harness.runtime.appendChatMessage({
      windowId: "window-1",
      role: "user",
      content: "Inspection acceptance message.",
    })

    const taskA = harness.runtime.createBridgeTask({
      windowId: "window-1",
      instanceId: "copilot-longrun",
      title: "Grouped task A",
      prompt: "Create grouped result A.",
    })
    harness.fileBridgeService.writeResult({
      windowId: "window-1",
      instanceId: "copilot-longrun",
      taskId: taskA.task.taskId,
      status: "completed",
      content: "Grouped result A.",
    })

    const taskB = harness.runtime.createBridgeTask({
      windowId: "window-1",
      instanceId: "copilot-review",
      title: "Grouped task B",
      prompt: "Create grouped result B.",
    })
    harness.fileBridgeService.writeResult({
      windowId: "window-1",
      instanceId: "copilot-review",
      taskId: taskB.task.taskId,
      status: "completed",
      content: "Grouped result B.",
    })

    const inspection = harness.runtime.inspectBridgeTasks("window-1")
    const grouped = harness.runtime.inspectBridgeReviewQueueGroups("window-1")
    const snapshot = harness.runtime.inspectWindow("window-1")

    expect(inspection).toHaveLength(2)
    expect(grouped.map((group) => group.instanceId).sort()).toEqual([
      "copilot-longrun",
      "copilot-review",
    ])
    expect(snapshot.bridgeConfig).toMatchObject({
      executorId: "default-executor",
      autoIngestResults: false,
      decisionPolicy: "manual",
      instanceOverrideCount: 1,
    })
    expect(
      snapshot.agents.find((agent) => agent.instanceId === "copilot-longrun")
    ).toMatchObject({
      bridgeExecutorId: "custom-executor",
      bridgeDecisionPolicy: "manual",
    })
    expect(
      snapshot.agents.find((agent) => agent.instanceId === "copilot-review")
    ).toMatchObject({
      bridgeExecutorId: "default-executor",
      bridgeDecisionPolicy: "manual",
    })
  })
})

function createHarness() {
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
  const bridgeDir = fs.mkdtempSync(path.join(os.tmpdir(), "vs-plugin-acceptance-"))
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

  return {
    runtime,
    fileBridgeService,
    configStore,
  }
}

function createRegistry(): BridgeExecutorRegistry {
  const registry = new BridgeExecutorRegistry()
  registry.register("mock-bridge-executor", new MockBridgeExecutor())
  return registry
}
