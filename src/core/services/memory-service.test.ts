import { describe, expect, it } from "vitest"
import { MessageStore } from "../stores/message-store"
import { HistoryStore } from "../stores/history-store"
import { ConfigStore } from "../stores/config-store"
import { openDatabase } from "../stores/db"
import { MemoryService } from "./memory-service"
import { DEFAULT_MEMORY_SYSTEM_CONFIG } from "../types/config"
import { nowIso } from "../../shared/time"
import { HistoryService } from "./history-service"

describe("memory-service", () => {
  it("rolls older messages into history raw entries when window exceeds limit", () => {
    const database = openDatabase(":memory:")
    const messageStore = new MessageStore(database)
    const historyStore = new HistoryStore(database)
    const configStore = new ConfigStore(database)
    configStore.upsert(
      "window-1",
      { ...DEFAULT_MEMORY_SYSTEM_CONFIG, memoryActiveWindowSize: 2 },
      nowIso()
    )

    const service = new MemoryService(messageStore, historyStore, configStore)
    service.appendMessage({
      windowId: "window-1",
      message: { role: "user", kind: "chat", content: "m1", timestamp: nowIso() },
    })
    service.appendMessage({
      windowId: "window-1",
      message: { role: "user", kind: "chat", content: "m2", timestamp: nowIso() },
    })
    const result = service.appendMessage({
      windowId: "window-1",
      message: { role: "user", kind: "chat", content: "m3", timestamp: nowIso() },
    })

    expect(result.activeMessages.map((message) => message.id)).toEqual([2, 3])
    expect(historyStore.listRawEntries("window-1").map((message) => message.id)).toEqual([1])
  })

  it("does not re-add raw entries that were already compacted into a milestone", () => {
    const database = openDatabase(":memory:")
    const messageStore = new MessageStore(database)
    const historyStore = new HistoryStore(database)
    const historyService = new HistoryService(historyStore)
    const configStore = new ConfigStore(database)
    configStore.upsert(
      "window-1",
      { ...DEFAULT_MEMORY_SYSTEM_CONFIG, memoryActiveWindowSize: 2 },
      nowIso()
    )

    const service = new MemoryService(messageStore, historyStore, configStore)
    service.appendMessage({
      windowId: "window-1",
      message: { role: "user", kind: "chat", content: "m1", timestamp: nowIso() },
    })
    service.appendMessage({
      windowId: "window-1",
      message: { role: "assistant", kind: "chat", content: "m2", timestamp: nowIso() },
    })
    service.appendMessage({
      windowId: "window-1",
      message: { role: "user", kind: "chat", content: "m3", timestamp: nowIso() },
    })
    service.appendMessage({
      windowId: "window-1",
      message: { role: "assistant", kind: "chat", content: "m4", timestamp: nowIso() },
    })

    historyService.appendMilestone(
      {
        id: "ms_1",
        type: "milestone",
        windowId: "window-1",
        title: "milestone",
        summary: "summary",
        sourceMessageRanges: [{ startMessageId: 1, endMessageId: 2 }],
        sourceRawMessageCount: 2,
        createdAt: nowIso(),
        updatedAt: nowIso(),
      },
      [1, 2]
    )

    service.appendMessage({
      windowId: "window-1",
      message: { role: "user", kind: "chat", content: "m5", timestamp: nowIso() },
    })

    expect(historyStore.listRawEntries("window-1").map((message) => message.id)).toEqual([3])
  })
})
