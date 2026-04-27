import { createRuntimePrefixedId } from "../../shared/ids"
import { nowIso } from "../../shared/time"
import { shouldCreateMilestone, shouldCreateProgression } from "../rules/compression-rules"
import { CompressionJobStore } from "../stores/compression-job-store"
import { ConfigStore } from "../stores/config-store"
import { HistoryStore } from "../stores/history-store"
import { DEFAULT_MEMORY_SYSTEM_CONFIG } from "../types/config"
import type { CompressionJob } from "../types/job"
import { mergeRanges } from "../rules/range-rules"
import type { ConfigService } from "./config-service"

export class CompressionSchedulerService {
  public constructor(
    private readonly historyStore: HistoryStore,
    private readonly jobStore: CompressionJobStore,
    private readonly configStore: ConfigStore,
    private readonly configService?: ConfigService
  ) {}

  public scheduleForWindow(windowId: string): CompressionJob[] {
    const jobs: CompressionJob[] = []
    const config =
      this.configService?.getWindowConfig(windowId) ??
      this.configStore.get(windowId) ??
      DEFAULT_MEMORY_SYSTEM_CONFIG
    const rawEntries = this.historyStore.listRawEntries(windowId)
    const milestones = this.historyStore.listMilestones(windowId)

    if (shouldCreateMilestone(rawEntries.length, config.historyRawBatchSize)) {
      const sourceRanges = mergeRanges(
        rawEntries.slice(0, config.historyRawBatchSize).map((message) => ({
          startMessageId: message.id,
          endMessageId: message.id,
        }))
      )

      if (
        this.jobStore.hasPendingJob(windowId, "raw_to_milestone", sourceRanges, [])
      ) {
        // Skip duplicate raw job, but still allow progression scheduling below.
      } else {
        const job: CompressionJob = {
          id: createRuntimeJobId(sourceRanges[0]?.startMessageId ?? 0),
          windowId,
          type: "raw_to_milestone",
          status: "pending",
          sourceMessageRanges: sourceRanges,
          sourceMilestoneIds: [],
          retryCount: 0,
          createdAt: nowIso(),
          updatedAt: nowIso(),
        }

        this.jobStore.create(job)
        jobs.push(job)
      }
    }

    if (shouldCreateProgression(milestones.length, config.progressionCompactionThreshold)) {
      const oldestMilestones = milestones.slice(0, config.progressionCompactionThreshold)
      const sourceRanges = mergeRanges(
        oldestMilestones.flatMap((milestone) => milestone.sourceMessageRanges)
      )
      const sourceMilestoneIds = oldestMilestones.map((milestone) => milestone.id)

      if (
        this.jobStore.hasPendingJob(
          windowId,
          "milestones_to_progression",
          sourceRanges,
          sourceMilestoneIds
        )
      ) {
        // Skip duplicate progression job.
      } else {
        const job: CompressionJob = {
          id: createRuntimeJobId(sourceRanges[0]?.startMessageId ?? 0),
          windowId,
          type: "milestones_to_progression",
          status: "pending",
          sourceMessageRanges: sourceRanges,
          sourceMilestoneIds,
          retryCount: 0,
          createdAt: nowIso(),
          updatedAt: nowIso(),
        }

        this.jobStore.create(job)
        jobs.push(job)
      }
    }

    return jobs
  }
}

function createRuntimeJobId(seed: number): string {
  void seed
  return createRuntimePrefixedId("job")
}
