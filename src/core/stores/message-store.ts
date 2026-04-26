import type { DatabaseContext } from "./db"
import type { Message, MessageRange } from "../types/memory"

export class MessageStore {
  public constructor(private readonly database: DatabaseContext) {}

  public insert(message: Message): void {
    this.database.db
      .prepare(`
        INSERT INTO messages (
          id, window_id, role, kind, content, timestamp, instance_id, meta_json
        ) VALUES (
          @id, @windowId, @role, @kind, @content, @timestamp, @instanceId, @metaJson
        )
      `)
      .run({
        id: message.id,
        windowId: message.windowId,
        role: message.role,
        kind: message.kind,
        content: message.content,
        timestamp: message.timestamp,
        instanceId: message.instanceId ?? null,
        metaJson: JSON.stringify(message.meta ?? null),
      })
  }

  public listByWindow(windowId: string): Message[] {
    const rows = this.database.db
      .prepare(
        `
          SELECT id, window_id, role, kind, content, timestamp, instance_id, meta_json
          FROM messages
          WHERE window_id = ?
          ORDER BY id ASC
        `
      )
      .all(windowId) as MessageRow[]

    return rows.map(mapMessageRow)
  }

  public listRecentByWindow(windowId: string, limit: number): Message[] {
    const rows = this.database.db
      .prepare(
        `
          SELECT id, window_id, role, kind, content, timestamp, instance_id, meta_json
          FROM messages
          WHERE window_id = ?
          ORDER BY id DESC
          LIMIT ?
        `
      )
      .all(windowId, limit) as MessageRow[]

    return rows.map(mapMessageRow).reverse()
  }

  public listByRanges(windowId: string, ranges: MessageRange[]): Message[] {
    if (ranges.length === 0) {
      return []
    }

    const clauses = ranges.map(() => "(id BETWEEN ? AND ?)")
    const params: Array<number | string> = [windowId]
    for (const range of ranges) {
      params.push(range.startMessageId, range.endMessageId)
    }

    const rows = this.database.db
      .prepare(
        `
          SELECT id, window_id, role, kind, content, timestamp, instance_id, meta_json
          FROM messages
          WHERE window_id = ?
            AND (${clauses.join(" OR ")})
          ORDER BY id ASC
        `
      )
      .all(...params) as MessageRow[]

    return rows.map(mapMessageRow)
  }

  public getMaxMessageId(windowId: string): number {
    const row = this.database.db
      .prepare("SELECT MAX(id) AS max_id FROM messages WHERE window_id = ?")
      .get(windowId) as { max_id: number | null }

    return row.max_id ?? 0
  }

  public findByTaskId(windowId: string, taskId: string): Message[] {
    return this.listByWindow(windowId).filter((message) => message.meta?.taskId === taskId)
  }

  public getLatestByWindow(windowId: string): Message | null {
    const row = this.database.db
      .prepare(
        `
          SELECT id, window_id, role, kind, content, timestamp, instance_id, meta_json
          FROM messages
          WHERE window_id = ?
          ORDER BY id DESC
          LIMIT 1
        `
      )
      .get(windowId) as MessageRow | undefined

    return row ? mapMessageRow(row) : null
  }

  public deleteByWindow(windowId: string): void {
    this.database.db.prepare("DELETE FROM messages WHERE window_id = ?").run(windowId)
  }
}

interface MessageRow {
  id: number
  window_id: string
  role: Message["role"]
  kind: Message["kind"]
  content: string
  timestamp: string
  instance_id: string | null
  meta_json: string | null
}

function mapMessageRow(row: MessageRow): Message {
  return {
    id: row.id,
    windowId: row.window_id,
    role: row.role,
    kind: row.kind,
    content: row.content,
    timestamp: row.timestamp,
    instanceId: row.instance_id ?? undefined,
    meta: row.meta_json ? (JSON.parse(row.meta_json) as Record<string, unknown>) : undefined,
  }
}
