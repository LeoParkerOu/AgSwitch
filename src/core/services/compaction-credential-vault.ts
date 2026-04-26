import type * as vscode from "vscode"
import { DEFAULT_WINDOW_ID } from "../types/project"

export interface CompactionCredentialVault {
  get(windowId: string): Promise<string | null>
  set(windowId: string, credentialValue: string): Promise<void>
  delete(windowId: string): Promise<void>
}

export class SecretStorageCompactionCredentialVault implements CompactionCredentialVault {
  public constructor(
    private readonly secretStorage: vscode.SecretStorage,
    private readonly keyPrefix = "vs-plugin.compaction"
  ) {}

  public async get(windowId: string): Promise<string | null> {
    const globalValue = await this.secretStorage.get(this.buildKey(DEFAULT_WINDOW_ID))
    if (globalValue) {
      return globalValue
    }
    if (windowId && windowId !== DEFAULT_WINDOW_ID) {
      return (await this.secretStorage.get(this.buildKey(windowId))) ?? null
    }
    return null
  }

  public async set(windowId: string, credentialValue: string): Promise<void> {
    await this.secretStorage.store(this.buildKey(DEFAULT_WINDOW_ID), credentialValue)
  }

  public async delete(windowId: string): Promise<void> {
    await this.secretStorage.delete(this.buildKey(DEFAULT_WINDOW_ID))
    if (windowId && windowId !== DEFAULT_WINDOW_ID) {
      await this.secretStorage.delete(this.buildKey(windowId))
    }
  }

  private buildKey(windowId: string): string {
    return `${this.keyPrefix}.${windowId || DEFAULT_WINDOW_ID}`
  }
}

export class InMemoryCompactionCredentialVault implements CompactionCredentialVault {
  private readonly values = new Map<string, string>()

  public async get(windowId: string): Promise<string | null> {
    return (
      this.values.get(DEFAULT_WINDOW_ID) ??
      (windowId && windowId !== DEFAULT_WINDOW_ID ? this.values.get(windowId) : null) ??
      null
    )
  }

  public async set(windowId: string, credentialValue: string): Promise<void> {
    this.values.set(DEFAULT_WINDOW_ID, credentialValue)
  }

  public async delete(windowId: string): Promise<void> {
    this.values.delete(DEFAULT_WINDOW_ID)
    if (windowId && windowId !== DEFAULT_WINDOW_ID) {
      this.values.delete(windowId)
    }
  }
}
