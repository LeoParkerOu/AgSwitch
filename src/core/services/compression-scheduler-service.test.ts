import { describe, expect, it } from "vitest"
import { openDatabase } from "../stores/db"
import { MessageStore } from "../stores/message-store"
import { HistoryStore } from "../stores/history-store"
import { ConfigStore } from "../stores/config-store"
import { CompressionJobStore } from "../stores/compression-job-store"
import { CompressionSchedulerService } from "./compression-scheduler-service"
import { DEFAULT_MEMORY_SYSTEM_CONFIG } from "../types/config"
import { nowIso } from "../../shared/time"
import type { Message } from "../types/memory"
import { ConfigService } from "./config-service"
import { DEFAULT_WINDOW_ID } from "../types/project"

describe("compression-scheduler-service", () => {
  it("does not create duplicate pending raw_to_milestone jobs", () => {
    const database = openDatabase(":memory:")
    const messageStore = new MessageStore(database)
    const historyStore = new HistoryStore(database)
    const configStore = new ConfigStore(database)
    const jobStore = new CompressionJobStore(database)

    configStore.upsert(
      "window-1",
      { ...DEFAULT_MEMORY_SYSTEM_CONFIG, historyRawBatchSize: 2 },
      nowIso()
    )

    const messages: Message[] = [
      {
        id: 1,
        windowId: "window-1",
        role: "user",
        kind: "chat",
        content: "a",
        timestamp: nowIso(),
      },
      {
        id: 2,
        windowId: "window-1",
        role: "user",
        kind: "chat",
        content: "b",
        timestamp: nowIso(),
      },
    ]

    messages.forEach((message) => messageStore.insert(message))
    historyStore.addRawEntryRefs("window-1", [1, 2], nowIso())

    const scheduler = new CompressionSchedulerService(historyStore, jobStore, configStore)
    expect(scheduler.scheduleForWindow("window-1")).toHaveLength(1)
    expect(scheduler.scheduleForWindow("window-1")).toHaveLength(0)
  })

  it("still schedules progression even if raw job is already pending", () => {
    const database = openDatabase(":memory:")
    const historyStore = new HistoryStore(database)
    const configStore = new ConfigStore(database)
    const jobStore = new CompressionJobStore(database)

    configStore.upsert(
      "window-2",
      {
        ...DEFAULT_MEMORY_SYSTEM_CONFIG,
        historyRawBatchSize: 2,
        progressionCompactionThreshold: 2,
      },
      nowIso()
    )

    // Seed raw refs so raw_to_milestone duplicate check hits.
    const messageStore = new MessageStore(database)
    ;[
      { id: 1, content: "a" },
      { id: 2, content: "b" },
    ].forEach((item) =>
      messageStore.insert({
        id: item.id,
        windowId: "window-2",
        role: "user",
        kind: "chat",
        content: item.content,
        timestamp: nowIso(),
      })
    )
    historyStore.addRawEntryRefs("window-2", [1, 2], nowIso())

    jobStore.create({
      id: "job_existing",
      windowId: "window-2",
      type: "raw_to_milestone",
      status: "pending",
      sourceMessageRanges: [{ startMessageId: 1, endMessageId: 2 }],
      sourceMilestoneIds: [],
      retryCount: 0,
      createdAt: nowIso(),
      updatedAt: nowIso(),
    })

    historyStore.appendMilestone({
      id: "ms_1",
      type: "milestone",
      windowId: "window-2",
      title: "m1",
      summary: "m1",
      sourceMessageRanges: [{ startMessageId: 1, endMessageId: 2 }],
      sourceRawMessageCount: 2,
      createdAt: nowIso(),
      updatedAt: nowIso(),
    })
    historyStore.appendMilestone({
      id: "ms_2",
      type: "milestone",
      windowId: "window-2",
      title: "m2",
      summary: "m2",
      sourceMessageRanges: [{ startMessageId: 3, endMessageId: 4 }],
      sourceRawMessageCount: 2,
      createdAt: nowIso(),
      updatedAt: nowIso(),
    })
    historyStore.appendMilestone({
      id: "ms_3",
      type: "milestone",
      windowId: "window-2",
      title: "m3",
      summary: "m3",
      sourceMessageRanges: [{ startMessageId: 5, endMessageId: 6 }],
      sourceRawMessageCount: 2,
      createdAt: nowIso(),
      updatedAt: nowIso(),
    })
    historyStore.appendMilestone({
      id: "ms_4",
      type: "milestone",
      windowId: "window-2",
      title: "m4",
      summary: "m4",
      sourceMessageRanges: [{ startMessageId: 7, endMessageId: 8 }],
      sourceRawMessageCount: 2,
      createdAt: nowIso(),
      updatedAt: nowIso(),
    })

    const scheduler = new CompressionSchedulerService(historyStore, jobStore, configStore)
    const jobs = scheduler.scheduleForWindow("window-2")
    expect(jobs.some((job) => job.type === "milestones_to_progression")).toBe(true)
  })

  it("uses merged global memory thresholds at runtime", () => {
    const database = openDatabase(":memory:")
    const historyStore = new HistoryStore(database)
    const configStore = new ConfigStore(database)
    const jobStore = new CompressionJobStore(database)
    const configService = new ConfigService(configStore)
    const messageStore = new MessageStore(database)

    configStore.upsert(
      DEFAULT_WINDOW_ID,
      { ...DEFAULT_MEMORY_SYSTEM_CONFIG, historyRawBatchSize: 1 },
      nowIso()
    )
    configStore.upsert(
      "window-3",
      { ...DEFAULT_MEMORY_SYSTEM_CONFIG, historyRawBatchSize: 99 },
      nowIso()
    )

    messageStore.insert({
      id: 1,
      windowId: "window-3",
      role: "user",
      kind: "chat",
      content: "a",
      timestamp: nowIso(),
    })
    historyStore.addRawEntryRefs("window-3", [1], nowIso())

    const scheduler = new CompressionSchedulerService(
      historyStore,
      jobStore,
      configStore,
      configService
    )
    const jobs = scheduler.scheduleForWindow("window-3")

    expect(jobs).toHaveLength(1)
    expect(jobs[0]?.sourceMessageRanges).toEqual([{ startMessageId: 1, endMessageId: 1 }])
  })
})
