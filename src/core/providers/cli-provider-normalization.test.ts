import { describe, expect, it } from "vitest"
import { openDatabase } from "../stores/db"
import { AccountStore } from "../stores/account-store"
import { AgentStore } from "../stores/agent-store"
import { repairStoredCliProviderBindings } from "./cli-provider-normalization"
import type { AccountRecord } from "../types/account"
import type { AgentState } from "../types/agent"

describe("cli-provider-normalization", () => {
  it("repairs legacy account providers and linked agents to canonical CLI ids", () => {
    const database = openDatabase(":memory:")
    const accountStore = new AccountStore(database)
    const agentStore = new AgentStore(database)

    const account: AccountRecord = {
      accountId: "acct-1",
      provider: "codex",
      connectionKind: "cli",
      displayName: "Codex CLI",
      credentialKind: "token",
      credentialValue: "",
      isDefault: true,
      createdAt: "2026-04-27T00:00:00.000Z",
      updatedAt: "2026-04-27T00:00:00.000Z",
    }
    accountStore.upsert(account)

    const agent: AgentState = {
      instanceId: "codex-agent-1",
      windowId: "window-1",
      provider: "codex",
      connectionKind: "cli",
      roleLabel: "Codex Agent",
      displayName: "Codex Agent",
      accountId: "acct-1",
      accountName: "Codex CLI",
      coverage: [],
      loadProgress: {
        lastSyncedAt: "2026-04-27T00:00:00.000Z",
        loadedProgressionIds: [],
        loadedEventIds: [],
        loadedMilestoneIds: [],
      },
      createdAt: "2026-04-27T00:00:00.000Z",
      updatedAt: "2026-04-27T00:00:00.000Z",
    }
    agentStore.upsert(agent)

    repairStoredCliProviderBindings(accountStore, agentStore)

    expect(accountStore.get("acct-1")?.provider).toBe("codex-cli")
    expect(agentStore.getByInstanceId("codex-agent-1")?.provider).toBe("codex-cli")
  })

  it("repairs mislabeled accounts when the display name clearly matches another provider", () => {
    const database = openDatabase(":memory:")
    const accountStore = new AccountStore(database)
    const agentStore = new AgentStore(database)

    accountStore.upsert({
      accountId: "acct-2",
      provider: "claudecode-cli",
      connectionKind: "cli",
      displayName: "Codex CLI",
      credentialKind: "token",
      credentialValue: "",
      isDefault: true,
      createdAt: "2026-04-27T00:00:00.000Z",
      updatedAt: "2026-04-27T00:00:00.000Z",
    })

    agentStore.upsert({
      instanceId: "claudecode-cli-codex_1",
      windowId: "window-1",
      provider: "claudecode-cli",
      connectionKind: "cli",
      roleLabel: "codex",
      displayName: "codex",
      accountId: "acct-2",
      accountName: "Codex CLI",
      coverage: [],
      loadProgress: {
        lastSyncedAt: "2026-04-27T00:00:00.000Z",
        loadedProgressionIds: [],
        loadedEventIds: [],
        loadedMilestoneIds: [],
      },
      createdAt: "2026-04-27T00:00:00.000Z",
      updatedAt: "2026-04-27T00:00:00.000Z",
    })

    repairStoredCliProviderBindings(accountStore, agentStore)

    expect(accountStore.get("acct-2")?.provider).toBe("codex-cli")
    expect(agentStore.getByInstanceId("claudecode-cli-codex_1")?.provider).toBe("codex-cli")
  })
})
