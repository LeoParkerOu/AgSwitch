import { createRuntimePrefixedId } from "../../shared/ids"
import { nowIso } from "../../shared/time"
import { AccountStore } from "../stores/account-store"
import { AgentStore } from "../stores/agent-store"
import { type AccountCredentialVault } from "./account-credential-vault"
import type { AccountConnectionKind, AccountCredentialKind, AccountRecord } from "../types/account"
import { isCliProvider } from "../providers/cli-provider-registry"
import { normalizeCliProviderForAccount } from "../providers/cli-provider-normalization"

export interface SaveAccountInput {
  accountId?: string
  provider: string
  connectionKind?: AccountConnectionKind
  displayName: string
  credentialKind?: AccountCredentialKind
  credentialValue?: string
  description?: string
}

export class AccountService {
  public constructor(
    private readonly accountStore: AccountStore,
    private readonly credentialVault: AccountCredentialVault,
    private readonly agentStore?: AgentStore
  ) {}

  public async listAccounts(): Promise<AccountRecord[]> {
    const accounts = this.accountStore.list()
    return Promise.all(accounts.map((account) => this.hydrateAccount(account)))
  }

  public async getAccount(accountId: string): Promise<AccountRecord | null> {
    const account = this.accountStore.get(accountId)
    if (account === null) {
      return null
    }
    return this.hydrateAccount(account)
  }

  public async saveAccount(input: SaveAccountInput): Promise<AccountRecord> {
    const displayName = input.displayName.trim()
    const provider = normalizeCliProviderForAccount(input.provider, displayName)
    if (!isSupportedProvider(provider)) {
      throw new Error("Account provider is invalid.")
    }
    const existing = input.accountId ? this.accountStore.get(input.accountId) : null
    const connectionKind = input.connectionKind ?? existing?.connectionKind ?? "cli"
    if (!isConnectionKind(connectionKind)) {
      throw new Error("Account connection kind is invalid.")
    }
    if (!displayName) {
      throw new Error("Account name is required.")
    }
    const credentialKind =
      input.credentialKind ??
      existing?.credentialKind ??
      inferCredentialKind(provider, connectionKind)
    if (!isCredentialKind(credentialKind)) {
      throw new Error("Credential type is invalid.")
    }
    const existingCredential = existing
      ? await this.credentialVault.get(existing.accountId)
      : null
    const nextCredentialValue =
      input.credentialValue?.trim() ||
      existingCredential ||
      existing?.credentialValue ||
      ""

    const isFirstAccount = !existing && this.accountStore.list().length === 0
    const account: AccountRecord = {
      accountId: existing?.accountId ?? createRuntimePrefixedId("acct"),
      provider,
      connectionKind,
      displayName,
      credentialKind,
      credentialValue: "",
      isDefault: existing?.isDefault ?? isFirstAccount,
      description: input.description?.trim() || undefined,
      createdAt: existing?.createdAt ?? nowIso(),
      updatedAt: nowIso(),
    }

    this.accountStore.upsert(account)
    if (isFirstAccount) {
      this.accountStore.setDefault(account.accountId)
    }
    await this.credentialVault.set(account.accountId, nextCredentialValue)
    return {
      ...account,
      credentialValue: nextCredentialValue,
    }
  }

  public async setDefaultAccount(accountId: string): Promise<void> {
    const account = this.accountStore.get(accountId)
    if (!account) {
      throw new Error("Account not found.")
    }
    this.accountStore.setDefault(accountId)
  }

  public getDefaultAccount(): AccountRecord | null {
    return this.accountStore.getDefault()
  }

  public async deleteAccount(accountId: string): Promise<void> {
    const linkedAgent = this.agentStore?.listAll().find((agent) => agent.accountId === accountId)
    if (linkedAgent) {
      throw new Error(
        `Account is still used by agent "${linkedAgent.displayName ?? linkedAgent.roleLabel}".`
      )
    }
    this.accountStore.delete(accountId)
    await this.credentialVault.delete(accountId)
  }

  private async hydrateAccount(account: AccountRecord): Promise<AccountRecord> {
    let credentialValue = await this.credentialVault.get(account.accountId)
    if (credentialValue === null && account.credentialValue) {
      credentialValue = account.credentialValue
      await this.credentialVault.set(account.accountId, credentialValue)
      this.accountStore.updateCredentialValue(account.accountId, "")
    }

    return {
      ...account,
      credentialValue: credentialValue ?? "",
    }
  }
}

function isSupportedProvider(value: string): boolean {
  return isCliProvider(value)
}

function isCredentialKind(value: string): value is AccountCredentialKind {
  return value === "token"
}

function isConnectionKind(value: string): value is AccountConnectionKind {
  return value === "cli"
}

function inferCredentialKind(
  _provider: string,
  connectionKind: AccountConnectionKind
): AccountCredentialKind {
  if (connectionKind === "cli") {
    return "token"
  }
  return "token"
}
