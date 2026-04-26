import type { DatabaseContext } from "./db"
import type { AgentConnectionKind, AgentState } from "../types/agent"

const COLS = `instance_id, window_id, provider, connection_kind, role_label, display_name,
              description, account_id, account_name, cli_session_id, coverage_json, load_progress_json,
              created_at, updated_at, last_interaction_at`

export class AgentStore {
  public constructor(private readonly database: DatabaseContext) {}

  public listAll(): AgentState[] {
    const rows = this.database.db
      .prepare(`SELECT ${COLS} FROM agent_states ORDER BY created_at ASC, instance_id ASC`)
      .all() as AgentStateRow[]
    return rows.map(mapAgentRow)
  }

  public getByInstanceId(instanceId: string): AgentState | null {
    const row = this.database.db
      .prepare(`SELECT ${COLS} FROM agent_states WHERE instance_id = ?`)
      .get(instanceId) as AgentStateRow | undefined
    return row ? mapAgentRow(row) : null
  }

  public listByWindow(windowId: string): AgentState[] {
    const rows = this.database.db
      .prepare(`SELECT ${COLS} FROM agent_states WHERE window_id = ? ORDER BY created_at ASC, instance_id ASC`)
      .all(windowId) as AgentStateRow[]
    return rows.map(mapAgentRow)
  }

  public upsert(agent: AgentState): void {
    this.database.db
      .prepare(
        `
          INSERT INTO agent_states (
            instance_id, window_id, provider, connection_kind, role_label, display_name,
            description, account_id, account_name, cli_session_id, coverage_json, load_progress_json,
            created_at, updated_at, last_interaction_at
          ) VALUES (
            @instanceId, @windowId, @provider, @connectionKind, @roleLabel, @displayName,
            @description, @accountId, @accountName, @cliSessionId, @coverageJson, @loadProgressJson,
            @createdAt, @updatedAt, @lastInteractionAt
          )
          ON CONFLICT(instance_id) DO UPDATE SET
            window_id = excluded.window_id,
            provider = excluded.provider,
            connection_kind = excluded.connection_kind,
            role_label = excluded.role_label,
            display_name = excluded.display_name,
            description = excluded.description,
            account_id = excluded.account_id,
            account_name = excluded.account_name,
            coverage_json = excluded.coverage_json,
            load_progress_json = excluded.load_progress_json,
            updated_at = excluded.updated_at,
            last_interaction_at = excluded.last_interaction_at
        `
      )
      .run({
        instanceId: agent.instanceId,
        windowId: agent.windowId,
        provider: agent.provider,
        connectionKind: agent.connectionKind,
        roleLabel: agent.roleLabel,
        displayName: agent.displayName,
        description: agent.description ?? null,
        accountId: agent.accountId ?? null,
        accountName: agent.accountName ?? null,
        cliSessionId: agent.cliSessionId ?? null,
        coverageJson: JSON.stringify(agent.coverage),
        loadProgressJson: JSON.stringify(agent.loadProgress),
        createdAt: agent.createdAt,
        updatedAt: agent.updatedAt,
        lastInteractionAt: agent.lastInteractionAt ?? null,
      })
  }

  public updateCliSessionId(instanceId: string, cliSessionId: string): void {
    this.database.db
      .prepare("UPDATE agent_states SET cli_session_id = ? WHERE instance_id = ?")
      .run(cliSessionId, instanceId)
  }

  public deleteByWindow(windowId: string): void {
    this.database.db.prepare("DELETE FROM agent_states WHERE window_id = ?").run(windowId)
  }

  public deleteByInstanceId(instanceId: string): void {
    this.database.db.prepare("DELETE FROM agent_states WHERE instance_id = ?").run(instanceId)
  }
}

interface AgentStateRow {
  instance_id: string
  window_id: string
  provider: string
  connection_kind: string | null
  role_label: string
  display_name: string | null
  description: string | null
  account_id: string | null
  account_name: string | null
  cli_session_id: string | null
  coverage_json: string
  load_progress_json: string
  created_at: string
  updated_at: string
  last_interaction_at: string | null
}

function mapAgentRow(row: AgentStateRow): AgentState {
  return {
    instanceId: row.instance_id,
    windowId: row.window_id,
    provider: row.provider,
    connectionKind: (row.connection_kind ?? "cli") as AgentConnectionKind,
    roleLabel: row.role_label,
    displayName: row.display_name ?? row.role_label,
    description: row.description ?? undefined,
    accountId: row.account_id ?? undefined,
    accountName: row.account_name ?? undefined,
    cliSessionId: row.cli_session_id ?? undefined,
    coverage: JSON.parse(row.coverage_json) as AgentState["coverage"],
    loadProgress: JSON.parse(row.load_progress_json) as AgentState["loadProgress"],
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastInteractionAt: row.last_interaction_at ?? undefined,
  }
}
