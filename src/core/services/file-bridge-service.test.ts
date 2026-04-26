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
import { LoadingService } from "./loading-service"
import { MemoryService } from "./memory-service"
import { FileBridgeService } from "./file-bridge-service"
import { HistoryService } from "./history-service"
import { nowIso } from "../../shared/time"
import type { AgentState } from "../types/agent"

const tempDirs: string[] = []

describe("file-bridge-service", () => {
  afterEach(() => {
    for (const dir of tempDirs.splice(0, tempDirs.length)) {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  it("creates bridge task files and ingests bridge result files back into memory", () => {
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
    const bridgeDir = fs.mkdtempSync(path.join(os.tmpdir(), "vs-plugin-bridge-"))
    tempDirs.push(bridgeDir)

    const agent: AgentState = {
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
    }
    agentStore.upsert(agent)

    backgroundStore.upsert("window-1", {
      version: 1,
      summary: "Bridge background",
      sourceMessageRanges: [],
      createdAt: nowIso(),
      updatedAt: nowIso(),
    })

    messageStore.insert({
      id: 1,
      windowId: "window-1",
      role: "user",
      kind: "chat",
      content: "Need a long-running refactor plan.",
      timestamp: nowIso(),
    })

    const serviceWithStore = new FileBridgeService(
      bridgeDir,
      loadingService,
      memoryService,
      messageStore,
      historyService
    )
    const created = serviceWithStore.createTask({
      windowId: "window-1",
      instanceId: "copilot-longrun",
      title: "Refactor plan",
      prompt: "Read the task and produce a staged refactor plan.",
    })

    expect(fs.existsSync(created.paths.taskFilePath)).toBe(true)
    expect(created.task.context.background?.summary).toBe("Bridge background")
    expect(created.task.context.rawMessages).toHaveLength(1)
    const syncedAgent = agentStore.getByInstanceId("copilot-longrun")
    expect(syncedAgent?.loadProgress.loadedBackgroundVersion).toBe(1)
    expect(syncedAgent?.coverage.length).toBeGreaterThan(0)

    const secondTask = serviceWithStore.createTask({
      windowId: "window-1",
      instanceId: "copilot-longrun",
      title: "Follow-up refactor plan",
      prompt: "Read the updated task and refine the plan.",
    })
    expect(secondTask.task.context.background).toBeNull()

    fs.writeFileSync(
      created.paths.resultFilePath,
      JSON.stringify(
        {
          taskId: created.task.taskId,
          windowId: "window-1",
          instanceId: "copilot-longrun",
          status: "completed",
          content: "Refactor completed in three phases.",
          createdAt: nowIso(),
        },
        null,
        2
      ),
      "utf8"
    )

    const ingested = serviceWithStore.ingestResult({
      windowId: "window-1",
      instanceId: "copilot-longrun",
      taskId: created.task.taskId,
    })

    expect(ingested?.appendedMessageId).toBeDefined()
    const ingestedAgain = serviceWithStore.ingestResult({
      windowId: "window-1",
      instanceId: "copilot-longrun",
      taskId: created.task.taskId,
    })
    expect(ingestedAgain?.appendedMessageId).toBe(ingested?.appendedMessageId)
    const messages = messageStore.listByWindow("window-1")
    expect(messages.at(-1)?.kind).toBe("result")
    expect(messages.at(-1)?.content).toContain("three phases")
    expect(messages.filter((message) => message.kind === "result")).toHaveLength(1)
    expect(historyStore.listEvents("window-1")).toHaveLength(1)
    expect(historyStore.listEvents("window-1")[0]?.eventKind).toBe("progress")

    const records = serviceWithStore.listTaskRecords("window-1", "copilot-longrun")
    expect(records).toHaveLength(2)
    expect(records.find((record) => record.task.taskId === created.task.taskId)?.status).toBe(
      "ingested"
    )
    expect(
      records.find((record) => record.task.taskId === secondTask.task.taskId)?.status
    ).toBe("pending")
  })

  it("tracks failed bridge results and ingests them once as system results", () => {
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
    const bridgeDir = fs.mkdtempSync(path.join(os.tmpdir(), "vs-plugin-bridge-"))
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

    const service = new FileBridgeService(
      bridgeDir,
      loadingService,
      memoryService,
      messageStore,
      historyService
    )
    const created = service.createTask({
      windowId: "window-1",
      instanceId: "copilot-longrun",
      title: "Failing task",
      prompt: "Do something impossible.",
    })

    fs.writeFileSync(
      created.paths.resultFilePath,
      JSON.stringify(
        {
          taskId: created.task.taskId,
          windowId: "window-1",
          instanceId: "copilot-longrun",
          status: "failed",
          content: "Execution failed.",
          errorMessage: "Timeout",
          createdAt: nowIso(),
        },
        null,
        2
      ),
      "utf8"
    )

    const ingested = service.ingestResult({
      windowId: "window-1",
      instanceId: "copilot-longrun",
      taskId: created.task.taskId,
    })

    expect(ingested?.appendedMessageId).toBeDefined()
    const records = service.listTaskRecords("window-1", "copilot-longrun")
    expect(records[0]?.status).toBe("failed_ingested")
    const resultMessage = messageStore.listByWindow("window-1").at(-1)
    expect(resultMessage?.role).toBe("system")
    expect(resultMessage?.content).toContain("Timeout")
    expect(historyStore.listEvents("window-1")).toHaveLength(1)
    expect(historyStore.listEvents("window-1")[0]?.eventKind).toBe("blocker")
  })

  it("can reject an available bridge result and record a decision event", () => {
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
    const bridgeDir = fs.mkdtempSync(path.join(os.tmpdir(), "vs-plugin-bridge-"))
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

    const service = new FileBridgeService(
      bridgeDir,
      loadingService,
      memoryService,
      messageStore,
      historyService
    )
    const created = service.createTask({
      windowId: "window-1",
      instanceId: "copilot-longrun",
      title: "Rejectable task",
      prompt: "This result should be rejected.",
    })

    service.writeResult({
      windowId: "window-1",
      instanceId: "copilot-longrun",
      taskId: created.task.taskId,
      status: "completed",
      content: "Result that will be rejected.",
    })

    const rejected = service.decideResult({
      windowId: "window-1",
      instanceId: "copilot-longrun",
      taskId: created.task.taskId,
      decision: "reject",
      reason: "Not acceptable.",
    })

    expect(rejected?.record.status).toBe("rejected")
    expect(messageStore.listByWindow("window-1").at(-1)?.content).toContain("Not acceptable")
    expect(historyStore.listEvents("window-1").at(-1)?.eventKind).toBe("decision")
  })

  it("can approve an available bridge result through decision API", () => {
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
    const bridgeDir = fs.mkdtempSync(path.join(os.tmpdir(), "vs-plugin-bridge-"))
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

    const service = new FileBridgeService(
      bridgeDir,
      loadingService,
      memoryService,
      messageStore,
      historyService
    )
    const created = service.createTask({
      windowId: "window-1",
      instanceId: "copilot-longrun",
      title: "Approvable task",
      prompt: "This result should be approved.",
    })

    service.writeResult({
      windowId: "window-1",
      instanceId: "copilot-longrun",
      taskId: created.task.taskId,
      status: "completed",
      content: "Result that will be approved.",
    })

    const approved = service.decideResult({
      windowId: "window-1",
      instanceId: "copilot-longrun",
      taskId: created.task.taskId,
      decision: "approve",
    })

    expect(approved?.record.status).toBe("ingested")
    expect(messageStore.listByWindow("window-1").some((message) => message.kind === "result")).toBe(
      true
    )
    expect(historyStore.listEvents("window-1").some((event) => event.eventKind === "progress")).toBe(
      true
    )
  })
})
