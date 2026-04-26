import { createRuntimePrefixedId } from "../../shared/ids"
import { nowIso } from "../../shared/time"
import { HistoryStore } from "../stores/history-store"
import type { EventEntry, MilestoneEntry, ProgressionEntry } from "../types/history"
import type { MessageRange } from "../types/memory"

export class HistoryService {
  public constructor(private readonly historyStore: HistoryStore) {}

  public appendEvent(event: EventEntry): void {
    this.historyStore.appendEvent(event)
  }

  public appendMilestone(milestone: MilestoneEntry, consumedRawMessageIds: number[]): void {
    this.historyStore.appendMilestone(milestone)
    this.historyStore.removeRawEntryRefs(milestone.windowId, consumedRawMessageIds)
  }

  public appendProgression(
    progression: ProgressionEntry,
    consumedMilestoneIds: string[]
  ): void {
    this.historyStore.appendProgression(progression)
    this.historyStore.deleteMilestones(progression.windowId, consumedMilestoneIds)
  }

  public appendBridgeResultEvent(input: {
    windowId: string
    instanceId: string
    taskId: string
    status: "completed" | "failed"
    title: string
    summary: string
    sourceMessageRanges: MessageRange[]
  }): EventEntry {
    const event: EventEntry = {
      id: createRuntimePrefixedId("ev"),
      type: "event",
      windowId: input.windowId,
      eventKind: input.status === "completed" ? "progress" : "blocker",
      title: input.title,
      summary: input.summary,
      sourceMessageRanges: input.sourceMessageRanges,
      createdAt: nowIso(),
      updatedAt: nowIso(),
    }

    this.historyStore.appendEvent(event)
    return event
  }
}
