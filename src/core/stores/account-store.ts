import type { DatabaseContext } from "./db"
import type { AccountRecord } from "../types/account"

export class AccountStore {
  public constructor(private readonly database: DatabaseContext) {}

  public get(accountId: string): AccountRecord | null {
    const row = this.database.db
      .prepare(
        `
          SELECT account_id, provider, display_name, credential_kind, credential_value,
                 connection_kind, description, is_default, created_at, updated_at
          FROM accounts
          WHERE account_id = ?
        `
      )
      .get(accountId) as AccountRow | undefined

    return row ? mapAccountRow(row) : null
  }

  public getDefault(): AccountRecord | null {
    const row = this.database.db
      .prepare(
        `
          SELECT account_id, provider, display_name, credential_kind, credential_value,
                 connection_kind, description, is_default, created_at, updated_at
          FROM accounts
          WHERE is_default = 1
          LIMIT 1
        `
      )
      .get() as AccountRow | undefined

    return row ? mapAccountRow(row) : null
  }

  public list(): AccountRecord[] {
    const rows = this.database.db
      .prepare(
        `
          SELECT account_id, provider, display_name, credential_kind, credential_value,
                 connection_kind, description, is_default, created_at, updated_at
          FROM accounts
          ORDER BY created_at ASC, account_id ASC
        `
      )
      .all() as AccountRow[]

    return rows.map(mapAccountRow)
  }

  public upsert(account: AccountRecord): void {
    this.database.db
      .prepare(
        `
          INSERT INTO accounts (
            account_id, provider, connection_kind, display_name, credential_kind, credential_value,
            description, is_default, created_at, updated_at
          ) VALUES (
            @accountId, @provider, @connectionKind, @displayName, @credentialKind, @credentialValue,
            @description, @isDefault, @createdAt, @updatedAt
          )
          ON CONFLICT(account_id) DO UPDATE SET
            provider = excluded.provider,
            connection_kind = excluded.connection_kind,
            display_name = excluded.display_name,
            credential_kind = excluded.credential_kind,
            credential_value = excluded.credential_value,
            description = excluded.description,
            updated_at = excluded.updated_at
        `
      )
      .run({
        accountId: account.accountId,
        provider: account.provider,
        connectionKind: account.connectionKind,
        displayName: account.displayName,
        credentialKind: account.credentialKind,
        credentialValue: account.credentialValue,
        description: account.description ?? null,
        isDefault: account.isDefault ? 1 : 0,
        createdAt: account.createdAt,
        updatedAt: account.updatedAt,
      })
  }

  public setDefault(accountId: string): void {
    const tx = this.database.db.transaction(() => {
      this.database.db.prepare("UPDATE accounts SET is_default = 0").run()
      this.database.db
        .prepare("UPDATE accounts SET is_default = 1 WHERE account_id = ?")
        .run(accountId)
    })
    tx()
  }

  public updateCredentialValue(accountId: string, credentialValue: string): void {
    this.database.db
      .prepare(
        `
          UPDATE accounts
          SET credential_value = ?
          WHERE account_id = ?
        `
      )
      .run(credentialValue, accountId)
  }

  public delete(accountId: string): void {
    this.database.db.prepare("DELETE FROM accounts WHERE account_id = ?").run(accountId)
  }
}

interface AccountRow {
  account_id: string
  provider: string
  connection_kind: AccountRecord["connectionKind"]
  display_name: string
  credential_kind: AccountRecord["credentialKind"]
  credential_value: string
  description: string | null
  is_default: number
  created_at: string
  updated_at: string
}

function mapAccountRow(row: AccountRow): AccountRecord {
  return {
    accountId: row.account_id,
    provider: row.provider,
    connectionKind: row.connection_kind ?? "cli",
    displayName: row.display_name,
    credentialKind: row.credential_kind,
    credentialValue: row.credential_value,
    description: row.description ?? undefined,
    isDefault: row.is_default === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}
