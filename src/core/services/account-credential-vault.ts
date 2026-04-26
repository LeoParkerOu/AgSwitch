import type * as vscode from "vscode"

export interface AccountCredentialVault {
  get(accountId: string): Promise<string | null>
  set(accountId: string, credentialValue: string): Promise<void>
  delete(accountId: string): Promise<void>
}

export class SecretStorageAccountCredentialVault implements AccountCredentialVault {
  public constructor(
    private readonly secretStorage: vscode.SecretStorage,
    private readonly keyPrefix = "vs-plugin.account"
  ) {}

  public async get(accountId: string): Promise<string | null> {
    return (await this.secretStorage.get(this.buildKey(accountId))) ?? null
  }

  public async set(accountId: string, credentialValue: string): Promise<void> {
    await this.secretStorage.store(this.buildKey(accountId), credentialValue)
  }

  public async delete(accountId: string): Promise<void> {
    await this.secretStorage.delete(this.buildKey(accountId))
  }

  private buildKey(accountId: string): string {
    return `${this.keyPrefix}.${accountId}`
  }
}

export class InMemoryAccountCredentialVault implements AccountCredentialVault {
  private readonly values = new Map<string, string>()

  public async get(accountId: string): Promise<string | null> {
    return this.values.get(accountId) ?? null
  }

  public async set(accountId: string, credentialValue: string): Promise<void> {
    this.values.set(accountId, credentialValue)
  }

  public async delete(accountId: string): Promise<void> {
    this.values.delete(accountId)
  }
}
