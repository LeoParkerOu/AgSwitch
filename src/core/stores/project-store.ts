import type { DatabaseContext } from "./db"
import type { ProjectRecord } from "../types/project"

export class ProjectStore {
  public constructor(private readonly database: DatabaseContext) {}

  public get(windowId: string): ProjectRecord | null {
    const row = this.database.db
      .prepare(
        `
          SELECT window_id, title, pinned, project_path, created_at, updated_at
          FROM projects
          WHERE window_id = ?
        `
      )
      .get(windowId) as ProjectRow | undefined

    return row ? mapProjectRow(row) : null
  }

  public list(): ProjectRecord[] {
    const rows = this.database.db
      .prepare(
        `
          SELECT window_id, title, pinned, project_path, created_at, updated_at
          FROM projects
          ORDER BY pinned DESC, updated_at DESC, created_at DESC
        `
      )
      .all() as ProjectRow[]

    return rows.map(mapProjectRow)
  }

  public upsert(project: ProjectRecord): void {
    const normalizedTitle = normalizeProjectTitle(project.title)
    this.database.db
      .prepare(
        `
          INSERT INTO projects (
            window_id, title, pinned, project_path, created_at, updated_at
          ) VALUES (
            @windowId, @title, @pinned, @projectPath, @createdAt, @updatedAt
          )
          ON CONFLICT(window_id) DO UPDATE SET
            title = excluded.title,
            pinned = excluded.pinned,
            project_path = excluded.project_path,
            updated_at = excluded.updated_at
        `
      )
      .run({
        windowId: project.windowId,
        title: normalizedTitle,
        pinned: project.pinned ? 1 : 0,
        projectPath: project.projectPath ?? null,
        createdAt: project.createdAt,
        updatedAt: project.updatedAt,
      })
  }

  public delete(windowId: string): void {
    this.database.db.prepare("DELETE FROM projects WHERE window_id = ?").run(windowId)
  }
}

interface ProjectRow {
  window_id: string
  title: string
  pinned: number
  project_path: string | null
  created_at: string
  updated_at: string
}

function mapProjectRow(row: ProjectRow): ProjectRecord {
  return {
    windowId: row.window_id,
    title: normalizeProjectTitle(row.title),
    pinned: row.pinned === 1,
    projectPath: row.project_path ?? undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function normalizeProjectTitle(title: string): string {
  return /^Untitled Conversation(?: \d+)?$/i.test(title.trim()) ? "Untitled" : title
}
