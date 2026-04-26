import path from "path"
import { createRequire } from "module"
import type BetterSqlite3 from "better-sqlite3"

type BetterSqlite3Constructor = typeof BetterSqlite3

export interface DatabaseContext {
  db: BetterSqlite3.Database
}

function loadBetterSqlite3(): BetterSqlite3Constructor {
  const requireFromHere = createRequire(__filename)

  if (process.versions.electron) {
    const projectRoot = path.resolve(__dirname, "../../..")
    const electronRuntimePackage = path.join(
      projectRoot,
      ".vscode-runtime",
      "node_modules",
      "better-sqlite3"
    )

    try {
      return requireFromHere(electronRuntimePackage) as BetterSqlite3Constructor
    } catch (error) {
      const reason =
        error instanceof Error ? error.message : "Unknown error"
      throw new Error(
        `VS Plugin Electron runtime dependency is missing or incompatible. ` +
          `Expected better-sqlite3 under ${electronRuntimePackage}. ` +
          `Run the extension runtime setup step first. Root cause: ${reason}`
      )
    }
  }

  return requireFromHere("better-sqlite3") as BetterSqlite3Constructor
}

export function openDatabase(filename: string): DatabaseContext {
  const Database = loadBetterSqlite3()
  const db = new Database(filename)
  db.pragma("journal_mode = WAL")
  db.pragma("foreign_keys = ON")
  initializeSchema(db)
  return { db }
}

function initializeSchema(db: BetterSqlite3.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS projects (
      window_id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      pinned INTEGER NOT NULL DEFAULT 0,
      project_path TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS accounts (
      account_id TEXT PRIMARY KEY,
      provider TEXT NOT NULL,
      connection_kind TEXT NOT NULL DEFAULT 'cli',
      display_name TEXT NOT NULL,
      credential_kind TEXT NOT NULL,
      credential_value TEXT NOT NULL,
      description TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS messages (
      id INTEGER NOT NULL,
      window_id TEXT NOT NULL,
      role TEXT NOT NULL,
      kind TEXT NOT NULL,
      content TEXT NOT NULL,
      timestamp TEXT NOT NULL,
      instance_id TEXT,
      meta_json TEXT,
      PRIMARY KEY (window_id, id)
    );

    CREATE TABLE IF NOT EXISTS backgrounds (
      window_id TEXT PRIMARY KEY,
      version INTEGER NOT NULL,
      summary TEXT NOT NULL,
      source_ranges_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS history_entries (
      id TEXT PRIMARY KEY,
      window_id TEXT NOT NULL,
      type TEXT NOT NULL,
      title TEXT NOT NULL,
      summary TEXT NOT NULL,
      source_ranges_json TEXT NOT NULL,
      event_kind TEXT,
      source_raw_message_count INTEGER,
      source_milestone_ids_json TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS history_raw_entries (
      window_id TEXT NOT NULL,
      message_id INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (window_id, message_id),
      FOREIGN KEY (window_id, message_id) REFERENCES messages(window_id, id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS agent_states (
      instance_id TEXT PRIMARY KEY,
      window_id TEXT NOT NULL,
      provider TEXT NOT NULL,
      role_label TEXT NOT NULL,
      display_name TEXT,
      description TEXT,
      account_id TEXT,
      account_name TEXT,
      coverage_json TEXT NOT NULL,
      load_progress_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      last_interaction_at TEXT
    );

    CREATE TABLE IF NOT EXISTS compression_jobs (
      id TEXT PRIMARY KEY,
      window_id TEXT NOT NULL,
      type TEXT NOT NULL,
      status TEXT NOT NULL,
      source_ranges_json TEXT NOT NULL,
      source_milestone_ids_json TEXT NOT NULL,
      output_entry_id TEXT,
      error_message TEXT,
      retry_count INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS window_configs (
      window_id TEXT PRIMARY KEY,
      config_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `)

  ensureColumn(db, "agent_states", "display_name", "TEXT")
  ensureColumn(db, "agent_states", "description", "TEXT")
  ensureColumn(db, "agent_states", "account_id", "TEXT")
  ensureColumn(db, "agent_states", "account_name", "TEXT")
  ensureColumn(db, "agent_states", "connection_kind", "TEXT NOT NULL DEFAULT 'cli'")
  ensureColumn(db, "agent_states", "cli_session_id", "TEXT")
  ensureColumn(db, "accounts", "is_default", "INTEGER NOT NULL DEFAULT 0")
  ensureColumn(db, "accounts", "connection_kind", "TEXT NOT NULL DEFAULT 'cli'")
  ensureColumn(db, "projects", "pinned", "INTEGER NOT NULL DEFAULT 0")
  ensureColumn(db, "projects", "project_path", "TEXT")
}

function ensureColumn(
  db: BetterSqlite3.Database,
  tableName: string,
  columnName: string,
  definition: string
): void {
  const rows = db.prepare(`PRAGMA table_info(${tableName})`).all() as Array<{ name: string }>
  if (rows.some((row) => row.name === columnName)) {
    return
  }

  db.exec(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${definition}`)
}
