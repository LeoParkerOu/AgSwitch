import type { DatabaseContext } from "./db"
import type {
  EventEntry,
  HistoryStore as HistoryState,
  MilestoneEntry,
  ProgressionEntry,
  ProjectBackground,
} from "../types/history"
import type { Message, MessageRange } from "../types/memory"

export class HistoryStore {
  public constructor(private readonly database: DatabaseContext) {}

  public getBackground(windowId: string): ProjectBackground | null {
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
      sourceMessageRanges: parseJson<MessageRange[]>(row.source_ranges_json),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }
  }

  public upsertBackground(windowId: string, background: ProjectBackground): void {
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

  public listRawEntries(windowId: string): Message[] {
    const rows = this.database.db
      .prepare(
        `
          SELECT m.id, m.window_id, m.role, m.kind, m.content, m.timestamp, m.instance_id, m.meta_json
          FROM history_raw_entries hre
          JOIN messages m
            ON m.window_id = hre.window_id
           AND m.id = hre.message_id
          WHERE hre.window_id = ?
          ORDER BY hre.message_id ASC
        `
      )
      .all(windowId) as MessageRow[]

    return rows.map(mapMessageRow)
  }

  public addRawEntryRefs(windowId: string, messageIds: number[], createdAt: string): void {
    const statement = this.database.db.prepare(
      `
        INSERT OR IGNORE INTO history_raw_entries (
          window_id, message_id, created_at
        ) VALUES (
          @windowId, @messageId, @createdAt
        )
      `
    )

    const transaction = this.database.db.transaction((ids: number[]) => {
      for (const messageId of ids) {
        statement.run({ windowId, messageId, createdAt })
      }
    })

    transaction(messageIds)
  }

  public removeRawEntryRefs(windowId: string, messageIds: number[]): void {
    if (messageIds.length === 0) {
      return
    }

    const statement = this.database.db.prepare(
      "DELETE FROM history_raw_entries WHERE window_id = ? AND message_id = ?"
    )
    const transaction = this.database.db.transaction((ids: number[]) => {
      for (const messageId of ids) {
        statement.run(windowId, messageId)
      }
    })

    transaction(messageIds)
  }

  public appendEvent(event: EventEntry): void {
    this.insertHistoryEntry(event)
  }

  public appendMilestone(milestone: MilestoneEntry): void {
    this.insertHistoryEntry(milestone)
  }

  public appendProgression(progression: ProgressionEntry): void {
    this.insertHistoryEntry(progression)
  }

  public deleteMilestones(windowId: string, milestoneIds: string[]): void {
    if (milestoneIds.length === 0) {
      return
    }

    const statement = this.database.db.prepare(
      "DELETE FROM history_entries WHERE window_id = ? AND type = 'milestone' AND id = ?"
    )
    const transaction = this.database.db.transaction((ids: string[]) => {
      for (const id of ids) {
        statement.run(windowId, id)
      }
    })

    transaction(milestoneIds)
  }

  public listEvents(windowId: string): EventEntry[] {
    return this.listHistoryEntriesByType(windowId, "event") as EventEntry[]
  }

  public listMilestones(windowId: string): MilestoneEntry[] {
    return this.listHistoryEntriesByType(windowId, "milestone") as MilestoneEntry[]
  }

  public listProgressions(windowId: string): ProgressionEntry[] {
    return this.listHistoryEntriesByType(windowId, "progression") as ProgressionEntry[]
  }

  public getHistoryState(windowId: string): HistoryState {
    return {
      projectBackground: this.getBackground(windowId),
      rawEntries: this.listRawEntries(windowId),
      events: this.listEvents(windowId),
      milestones: this.listMilestones(windowId),
      progressions: this.listProgressions(windowId),
    }
  }

  public deleteByWindow(windowId: string): void {
    this.database.db.prepare("DELETE FROM history_entries WHERE window_id = ?").run(windowId)
    this.database.db.prepare("DELETE FROM history_raw_entries WHERE window_id = ?").run(windowId)
    this.database.db.prepare("DELETE FROM backgrounds WHERE window_id = ?").run(windowId)
  }

  private listHistoryEntriesByType(
    windowId: string,
    type: "event" | "milestone" | "progression"
  ): Array<EventEntry | MilestoneEntry | ProgressionEntry> {
    const rows = this.database.db
      .prepare(
        `
          SELECT id, window_id, type, title, summary, source_ranges_json, event_kind,
                 source_raw_message_count, source_milestone_ids_json, created_at, updated_at
          FROM history_entries
          WHERE window_id = ? AND type = ?
          ORDER BY created_at ASC, id ASC
        `
      )
      .all(windowId, type) as HistoryEntryRow[]

    return rows.map(mapHistoryEntryRow)
  }

  private insertHistoryEntry(entry: EventEntry | MilestoneEntry | ProgressionEntry): void {
    this.database.db
      .prepare(
        `
          INSERT INTO history_entries (
            id, window_id, type, title, summary, source_ranges_json, event_kind,
            source_raw_message_count, source_milestone_ids_json, created_at, updated_at
          ) VALUES (
            @id, @windowId, @type, @title, @summary, @sourceRangesJson, @eventKind,
            @sourceRawMessageCount, @sourceMilestoneIdsJson, @createdAt, @updatedAt
          )
        `
      )
      .run({
        id: entry.id,
        windowId: entry.windowId,
        type: entry.type,
        title: entry.title,
        summary: entry.summary,
        sourceRangesJson: JSON.stringify(entry.sourceMessageRanges),
        eventKind: entry.type === "event" ? entry.eventKind : null,
        sourceRawMessageCount: entry.type === "milestone" ? entry.sourceRawMessageCount : null,
        sourceMilestoneIdsJson:
          entry.type === "progression" ? JSON.stringify(entry.sourceMilestoneIds) : null,
        createdAt: entry.createdAt,
        updatedAt: entry.updatedAt,
      })
  }
}

interface BackgroundRow {
  version: number
  summary: string
  source_ranges_json: string
  created_at: string
  updated_at: string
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

interface HistoryEntryRow {
  id: string
  window_id: string
  type: "event" | "milestone" | "progression"
  title: string
  summary: string
  source_ranges_json: string
  event_kind: EventEntry["eventKind"] | null
  source_raw_message_count: number | null
  source_milestone_ids_json: string | null
  created_at: string
  updated_at: string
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

function mapHistoryEntryRow(
  row: HistoryEntryRow
): EventEntry | MilestoneEntry | ProgressionEntry {
  const base = {
    id: row.id,
    type: row.type,
    windowId: row.window_id,
    title: row.title,
    summary: row.summary,
    sourceMessageRanges: parseJson<MessageRange[]>(row.source_ranges_json),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }

  if (row.type === "event") {
    return {
      ...base,
      type: "event",
      eventKind: row.event_kind ?? "progress",
    }
  }

  if (row.type === "milestone") {
    return {
      ...base,
      type: "milestone",
      sourceRawMessageCount: row.source_raw_message_count ?? 0,
    }
  }

  return {
    ...base,
    type: "progression",
    sourceMilestoneIds: parseJson(row.source_milestone_ids_json ?? "[]"),
  }
}

function parseJson<T>(value: string): T {
  return JSON.parse(value) as T
}
