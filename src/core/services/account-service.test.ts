import { describe, expect, it } from "vitest"
import { openDatabase } from "../stores/db"
import { AccountStore } from "../stores/account-store"
import { AgentStore } from "../stores/agent-store"
import { AccountService } from "./account-service"
import { InMemoryAccountCredentialVault } from "./account-credential-vault"
import { ProjectService } from "./project-service"
import { ConfigStore } from "../stores/config-store"
import { BackgroundStore } from "../stores/background-store"
import { HistoryStore } from "../stores/history-store"
import { MessageStore } from "../stores/message-store"
import { ProjectStore } from "../stores/project-store"

describe("account-service", () => {
  it("creates, lists, updates, and deletes accounts", async () => {
    const database = openDatabase(":memory:")
    const accountStore = new AccountStore(database)
    const service = new AccountService(accountStore, new InMemoryAccountCredentialVault())

    const created = await service.saveAccount({
      provider: "claude",
      displayName: "Claude 主号",
      credentialKind: "token",
      credentialValue: "secret-1",
      description: "Primary account",
    })

    expect((await service.listAccounts())).toHaveLength(1)
    expect(created.accountId).toMatch(/^acct_/)

    const updated = await service.saveAccount({
      accountId: created.accountId,
      provider: "claude",
      displayName: "Claude 工作号",
      credentialKind: "token",
      credentialValue: "secret-2",
      description: "Updated account",
    })

    expect(updated.displayName).toBe("Claude 工作号")
    expect((await service.getAccount(created.accountId))?.credentialValue).toBe("secret-2")

    const updatedWithoutCredentialChange = await service.saveAccount({
      accountId: created.accountId,
      provider: "claude",
      displayName: "Claude 保持凭证",
      credentialKind: "token",
      description: "Updated without changing secret",
    })

    expect(updatedWithoutCredentialChange.displayName).toBe("Claude 保持凭证")
    expect((await service.getAccount(created.accountId))?.credentialValue).toBe("secret-2")

    await service.deleteAccount(created.accountId)
    expect((await service.listAccounts())).toHaveLength(0)
  })

  it("prevents deleting an account that is still used by an agent", async () => {
    const database = openDatabase(":memory:")
    const accountStore = new AccountStore(database)
    const agentStore = new AgentStore(database)
    const service = new AccountService(accountStore, new InMemoryAccountCredentialVault(), agentStore)
    const projectService = new ProjectService(
      new ConfigStore(database),
      new BackgroundStore(database),
      agentStore,
      new HistoryStore(database),
      new MessageStore(database),
      new ProjectStore(database),
      accountStore
    )

    const account = await service.saveAccount({
      provider: "claude",
      displayName: "Claude 主号",
      credentialKind: "token",
      credentialValue: "secret-1",
    })

    projectService.createAgent({
      windowId: "window-1",
      name: "claude-impl",
      accountId: account.accountId,
    })

    await expect(service.deleteAccount(account.accountId)).rejects.toThrow(/still used by agent/i)
  })

  it("requires a non-empty account name", async () => {
    const database = openDatabase(":memory:")
    const accountStore = new AccountStore(database)
    const service = new AccountService(accountStore, new InMemoryAccountCredentialVault())

    await expect(
      service.saveAccount({
        provider: "claude",
        displayName: "   ",
        credentialKind: "token",
        credentialValue: "secret-1",
      })
    ).rejects.toThrow("Account name is required.")
  })

  it("rejects invalid provider and credential kind", async () => {
    const database = openDatabase(":memory:")
    const accountStore = new AccountStore(database)
    const service = new AccountService(accountStore, new InMemoryAccountCredentialVault())

    await expect(
      service.saveAccount({
        provider: "unknown",
        displayName: "Claude 主号",
        credentialKind: "token",
        credentialValue: "secret-1",
      })
    ).rejects.toThrow("Account provider is invalid.")

    await expect(
      service.saveAccount({
        provider: "claude",
        displayName: "Claude 主号",
        credentialKind: "bad" as never,
        credentialValue: "secret-1",
      })
    ).rejects.toThrow("Credential type is invalid.")
  })

  it("creates CLI accounts without requiring a credential", async () => {
    const database = openDatabase(":memory:")
    const accountStore = new AccountStore(database)
    const service = new AccountService(accountStore, new InMemoryAccountCredentialVault())

    const created = await service.saveAccount({
      provider: "claude",
      connectionKind: "cli",
      displayName: "Claude CLI",
    })

    expect(created.connectionKind).toBe("cli")
    expect(created.credentialValue).toBe("")
    expect((await service.getAccount(created.accountId))?.connectionKind).toBe("cli")
  })

  it("accepts canonical CLI provider ids for new accounts", async () => {
    const database = openDatabase(":memory:")
    const accountStore = new AccountStore(database)
    const service = new AccountService(accountStore, new InMemoryAccountCredentialVault())

    const created = await service.saveAccount({
      provider: "copilot-cli",
      connectionKind: "cli",
      displayName: "GitHub Copilot CLI",
    })

    expect(created.provider).toBe("copilot-cli")
    expect(created.connectionKind).toBe("cli")
  })

  it("canonicalizes legacy CLI provider aliases when saving accounts", async () => {
    const database = openDatabase(":memory:")
    const accountStore = new AccountStore(database)
    const service = new AccountService(accountStore, new InMemoryAccountCredentialVault())

    const created = await service.saveAccount({
      provider: "codex",
      connectionKind: "cli",
      displayName: "Codex CLI",
    })

    expect(created.provider).toBe("codex-cli")
    expect((await service.getAccount(created.accountId))?.provider).toBe("codex-cli")
  })
})
