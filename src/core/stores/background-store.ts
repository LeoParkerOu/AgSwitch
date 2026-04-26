import type { DatabaseContext } from "./db"
import type { ProjectBackground } from "../types/history"

export class BackgroundStore {
  public constructor(private readonly database: DatabaseContext) {}

  public get(windowId: string): ProjectBackground | null {
    const row = this.database.db
      .prepare(
        `
          SELECT version, summary, source_ranges_json, created_at, updated_at
          FROM backgrounds
          WHERE window_id = ?
        `
      )
      .get(windowId) as BackgroundRow | undefined

    if (!row) {
      return null
    }

    return {
      version: row.version,
      summary: row.summary,
      sourceMessageRanges: JSON.parse(row.source_ranges_json) as ProjectBackground["sourceMessageRanges"],
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }
  }

  public upsert(windowId: string, background: ProjectBackground): void {
    this.database.db
      .prepare(
        `
          INSERT INTO backgrounds (
            window_id, version, summary, source_ranges_json, created_at, updated_at
          ) VALUES (
            @windowId, @version, @summary, @sourceRangesJson, @createdAt, @updatedAt
          )
          ON CONFLICT(window_id) DO UPDATE SET
            version = excluded.version,
            summary = excluded.summary,
            source_ranges_json = excluded.source_ranges_json,
            updated_at = excluded.updated_at
        `
      )
      .run({
        windowId,
        version: background.version,
        summary: background.summary,
        sourceRangesJson: JSON.stringify(background.sourceMessageRanges),
        createdAt: background.createdAt,
        updatedAt: background.updatedAt,
      })
  }

  public delete(windowId: string): void {
    this.database.db.prepare("DELETE FROM backgrounds WHERE window_id = ?").run(windowId)
  }
}

interface BackgroundRow {
  version: number
  summary: string
  source_ranges_json: string
  created_at: string
  updated_at: string
}
