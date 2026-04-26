import { nowIso } from "../../shared/time"
import { CompressionJobStore } from "../stores/compression-job-store"
import { HistoryService } from "../services/history-service"
import { CompressionService } from "../services/compression-service"

export class CompressionWorker {
  public constructor(
    private readonly jobStore: CompressionJobStore,
    private readonly compressionService: CompressionService,
    private readonly historyService: HistoryService
  ) {}

  public async runPendingJobs(): Promise<void> {
    const jobs = this.jobStore.listByStatus("pending")

    for (const job of jobs) {
      await this.runJob(job.id)
    }
  }

  public async runJob(jobId: string): Promise<void> {
    const job = this.jobStore.getById(jobId)
    if (!job || job.status !== "pending") {
      return
    }

    this.jobStore.updateStatus(job.id, "running", nowIso(), {
      retryCount: job.retryCount,
      errorMessage: undefined,
    })

    try {
      const output = await this.compressionService.runJob(job)

      if (output.type === "milestone") {
        const consumedRawMessageIds = job.sourceMessageRanges.flatMap((range) =>
          expandRange(range.startMessageId, range.endMessageId)
        )
        this.historyService.appendMilestone(output.entry, consumedRawMessageIds)
      } else {
        this.historyService.appendProgression(output.entry, job.sourceMilestoneIds)
      }

      this.jobStore.updateStatus(job.id, "completed", nowIso(), {
        outputEntryId: output.entry.id,
        retryCount: job.retryCount,
      })
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown compression error"
      this.jobStore.updateStatus(job.id, "failed", nowIso(), {
        errorMessage: message,
        retryCount: job.retryCount + 1,
      })
    }
  }
}

function expandRange(start: number, end: number): number[] {
  const result: number[] = []
  for (let value = start; value <= end; value += 1) {
    result.push(value)
  }
  return result
}
