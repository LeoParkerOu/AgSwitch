import { describe, expect, it } from "vitest"
import { openDatabase } from "../stores/db"
import { MessageStore } from "../stores/message-store"
import { HistoryStore } from "../stores/history-store"
import { CompressionJobStore } from "../stores/compression-job-store"
import { ConfigStore } from "../stores/config-store"
import { CompressionService } from "../services/compression-service"
import { HistoryService } from "../services/history-service"
import { CompressionWorker } from "./compression-worker"
import { MockCompressionClient } from "../../integrations/compression/mock-compression-client"
import { nowIso } from "../../shared/time"

describe("compression-worker", () => {
  it("creates a milestone from a pending raw compression job and clears raw entries", async () => {
    const database = openDatabase(":memory:")
    const messageStore = new MessageStore(database)
    const historyStore = new HistoryStore(database)
    const jobStore = new CompressionJobStore(database)
    const configStore = new ConfigStore(database)

    messageStore.insert({
      id: 1,
      windowId: "window-1",
      role: "user",
      kind: "chat",
      content: "message one",
      timestamp: nowIso(),
    })
    messageStore.insert({
      id: 2,
      windowId: "window-1",
      role: "assistant",
      kind: "chat",
      content: "message two",
      timestamp: nowIso(),
      instanceId: "claude-arch",
    })

    historyStore.addRawEntryRefs("window-1", [1, 2], nowIso())
    jobStore.create({
      id: "job_000001",
      windowId: "window-1",
      type: "raw_to_milestone",
      status: "pending",
      sourceMessageRanges: [{ startMessageId: 1, endMessageId: 2 }],
      sourceMilestoneIds: [],
      retryCount: 0,
      createdAt: nowIso(),
      updatedAt: nowIso(),
    })

    const compressionService = new CompressionService(
      new MockCompressionClient(),
      messageStore,
      historyStore,
      configStore
    )
    const historyService = new HistoryService(historyStore)
    const worker = new CompressionWorker(jobStore, compressionService, historyService)

    await worker.runPendingJobs()

    expect(historyStore.listMilestones("window-1")).toHaveLength(1)
    expect(historyStore.listRawEntries("window-1")).toHaveLength(0)
    expect(jobStore.getById("job_000001")?.status).toBe("completed")
  })
})
