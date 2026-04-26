import type { DatabaseContext } from "./db"
import type { CompressionJob, CompressionJobStatus } from "../types/job"
import type { MessageRange } from "../types/memory"

export class CompressionJobStore {
  public constructor(private readonly database: DatabaseContext) {}

  public getById(id: string): CompressionJob | null {
    const row = this.database.db
      .prepare(
        `
          SELECT id, window_id, type, status, source_ranges_json, source_milestone_ids_json,
                 output_entry_id, error_message, retry_count, created_at, updated_at
          FROM compression_jobs
          WHERE id = ?
        `
      )
      .get(id) as CompressionJobRow | undefined

    if (!row) {
      return null
    }

    return mapCompressionJobRow(row)
  }

  public create(job: CompressionJob): void {
    this.database.db
      .prepare(
        `
          INSERT INTO compression_jobs (
            id, window_id, type, status, source_ranges_json, source_milestone_ids_json,
            output_entry_id, error_message, retry_count, created_at, updated_at
          ) VALUES (
            @id, @windowId, @type, @status, @sourceRangesJson, @sourceMilestoneIdsJson,
            @outputEntryId, @errorMessage, @retryCount, @createdAt, @updatedAt
          )
        `
      )
      .run({
        id: job.id,
        windowId: job.windowId,
        type: job.type,
        status: job.status,
        sourceRangesJson: JSON.stringify(job.sourceMessageRanges),
        sourceMilestoneIdsJson: JSON.stringify(job.sourceMilestoneIds),
        outputEntryId: job.outputEntryId ?? null,
        errorMessage: job.errorMessage ?? null,
        retryCount: job.retryCount,
        createdAt: job.createdAt,
        updatedAt: job.updatedAt,
      })
  }

  public listByStatus(status: CompressionJobStatus): CompressionJob[] {
    const rows = this.database.db
      .prepare(
        `
          SELECT id, window_id, type, status, source_ranges_json, source_milestone_ids_json,
                 output_entry_id, error_message, retry_count, created_at, updated_at
          FROM compression_jobs
          WHERE status = ?
          ORDER BY created_at ASC, id ASC
        `
      )
      .all(status) as CompressionJobRow[]

    return rows.map(mapCompressionJobRow)
  }

  public updateStatus(
    id: string,
    status: CompressionJobStatus,
    updatedAt: string,
    options?: Pick<CompressionJob, "outputEntryId" | "errorMessage" | "retryCount">
  ): void {
    this.database.db
      .prepare(
        `
          UPDATE compression_jobs
          SET status = @status,
              output_entry_id = COALESCE(@outputEntryId, output_entry_id),
              error_message = @errorMessage,
              retry_count = COALESCE(@retryCount, retry_count),
              updated_at = @updatedAt
          WHERE id = @id
        `
      )
      .run({
        id,
        status,
        outputEntryId: options?.outputEntryId ?? null,
        errorMessage: options?.errorMessage ?? null,
        retryCount: options?.retryCount ?? null,
        updatedAt,
      })
  }

  public hasPendingJob(
    windowId: string,
    type: CompressionJob["type"],
    sourceMessageRanges: MessageRange[],
    sourceMilestoneIds: string[]
  ): boolean {
    const rows = this.database.db
      .prepare(
        `
          SELECT id, window_id, type, status, source_ranges_json, source_milestone_ids_json,
                 output_entry_id, error_message, retry_count, created_at, updated_at
          FROM compression_jobs
          WHERE window_id = ? AND type = ? AND status IN ('pending', 'running')
        `
      )
      .all(windowId, type) as CompressionJobRow[]

    const targetRanges = JSON.stringify(sourceMessageRanges)
    const targetMilestoneIds = JSON.stringify(sourceMilestoneIds)

    return rows.some(
      (row) =>
        row.source_ranges_json === targetRanges &&
        row.source_milestone_ids_json === targetMilestoneIds
    )
  }

  public deleteByWindow(windowId: string): void {
    this.database.db.prepare("DELETE FROM compression_jobs WHERE window_id = ?").run(windowId)
  }
}

interface CompressionJobRow {
  id: string
  window_id: string
  type: CompressionJob["type"]
  status: CompressionJob["status"]
  source_ranges_json: string
  source_milestone_ids_json: string
  output_entry_id: string | null
  error_message: string | null
  retry_count: number
  created_at: string
  updated_at: string
}

function mapCompressionJobRow(row: CompressionJobRow): CompressionJob {
  return {
    id: row.id,
    windowId: row.window_id,
    type: row.type,
    status: row.status,
    sourceMessageRanges: JSON.parse(row.source_ranges_json) as CompressionJob["sourceMessageRanges"],
    sourceMilestoneIds: JSON.parse(
      row.source_milestone_ids_json
    ) as CompressionJob["sourceMilestoneIds"],
    outputEntryId: row.output_entry_id ?? undefined,
    errorMessage: row.error_message ?? undefined,
    retryCount: row.retry_count,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}
