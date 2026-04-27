import { describe, expect, it } from "vitest"
import { openDatabase } from "../stores/db"
import { AgentStore } from "../stores/agent-store"
import { BackgroundStore } from "../stores/background-store"
import { ConfigStore } from "../stores/config-store"
import { HistoryStore } from "../stores/history-store"
import { MessageStore } from "../stores/message-store"
import { ProjectStore } from "../stores/project-store"
import { AccountStore } from "../stores/account-store"
import { ProjectService } from "./project-service"
import { AccountService } from "./account-service"
import { InMemoryAccountCredentialVault } from "./account-credential-vault"
import type { MemorySystemConfig } from "../types/config"

describe("project-service", () => {
  it("lists resume conversations and deletes a conversation", () => {
    const database = openDatabase(":memory:")
    const configStore = new ConfigStore(database)
    const backgroundStore = new BackgroundStore(database)
    const agentStore = new AgentStore(database)
    const historyStore = new HistoryStore(database)
    const messageStore = new MessageStore(database)
    const projectStore = new ProjectStore(database)
    const accountStore = new AccountStore(database)
    const service = new ProjectService(
      configStore,
      backgroundStore,
      agentStore,
      historyStore,
      messageStore,
      projectStore,
      accountStore
    )

    service.ensureWindow({ windowId: "window-1", title: "Alpha" })
    service.ensureWindow({ windowId: "window-2", title: "Beta" })
    messageStore.insert({
      id: 1,
      windowId: "window-1",
      role: "user",
      kind: "chat",
      content: "older message",
      timestamp: "2026-04-19T10:00:00.000Z",
    })
    messageStore.insert({
      id: 1,
      windowId: "window-2",
      role: "user",
      kind: "chat",
      content: "newer message",
      timestamp: "2026-04-19T11:00:00.000Z",
    })

    const resume = service.listResumeConversations()
    expect(resume.map((item) => item.title)).toEqual(["Beta", "Alpha"])
    expect(resume[0]?.lastMessagePreview).toBe("newer message")

    service.deleteWindow("window-2")
    expect(service.listResumeConversations().map((item) => item.windowId)).toEqual(["window-1"])
  })

  it("stores project paths on conversations and preserves them on lookup", () => {
    const database = openDatabase(":memory:")
    const service = new ProjectService(
      new ConfigStore(database),
      new BackgroundStore(database),
      new AgentStore(database),
      new HistoryStore(database),
      new MessageStore(database),
      new ProjectStore(database)
    )

    service.ensureWindow({
      windowId: "window-1",
      title: "Alpha",
      projectPath: "/workspace/project-a",
    })

    expect(service.getProject("window-1")).toEqual(
      expect.objectContaining({
        windowId: "window-1",
        title: "Alpha",
        projectPath: "/workspace/project-a",
      })
    )

    const created = service.createConversation("Beta", "/workspace/project-b")
    expect(created.title).toBe("Beta")
    expect(service.getProject(created.windowId)).toEqual(
      expect.objectContaining({
        windowId: created.windowId,
        title: "Beta",
        projectPath: "/workspace/project-b",
      })
    )
  })

  it("creates agents from account-backed inputs", async () => {
    const database = openDatabase(":memory:")
    const configStore = new ConfigStore(database)
    const backgroundStore = new BackgroundStore(database)
    const agentStore = new AgentStore(database)
    const historyStore = new HistoryStore(database)
    const messageStore = new MessageStore(database)
    const projectStore = new ProjectStore(database)
    const accountStore = new AccountStore(database)
    const accountService = new AccountService(accountStore, new InMemoryAccountCredentialVault())
    const service = new ProjectService(
      configStore,
      backgroundStore,
      agentStore,
      historyStore,
      messageStore,
      projectStore,
      accountStore
    )

    const account = await accountService.saveAccount({
      provider: "claude",
      displayName: "Claude 主号",
      credentialKind: "token",
      credentialValue: "secret",
    })

    const agent = service.createAgent({
      windowId: "window-1",
      name: "claude-arch",
      accountId: account.accountId,
      description: "Architecture work",
    })

    expect(agent.provider).toBe("claudecode-cli")
    expect(agent.accountName).toBe("Claude 主号")
    expect(agent.description).toBe("Architecture work")
    expect(agent.displayName).toBe("claude-arch")
  })

  it("creates CLI agents from CLI accounts without using legacy provider fallback", async () => {
    const database = openDatabase(":memory:")
    const configStore = new ConfigStore(database)
    const backgroundStore = new BackgroundStore(database)
    const agentStore = new AgentStore(database)
    const historyStore = new HistoryStore(database)
    const messageStore = new MessageStore(database)
    const projectStore = new ProjectStore(database)
    const accountStore = new AccountStore(database)
    const accountService = new AccountService(accountStore, new InMemoryAccountCredentialVault())
    const service = new ProjectService(
      configStore,
      backgroundStore,
      agentStore,
      historyStore,
      messageStore,
      projectStore,
      accountStore
    )

    const account = await accountService.saveAccount({
      provider: "claude",
      connectionKind: "cli",
      displayName: "Claude CLI",
    })

    const agent = service.createAgent({
      windowId: "window-1",
      name: "claude-cli-arch",
      connectionKind: "cli",
      accountId: account.accountId,
    })

    expect(agent.provider).toBe("claudecode-cli")
    expect(agent.connectionKind).toBe("cli")
    expect(agent.accountId).toBe(account.accountId)
    expect(agent.accountName).toBe("Claude CLI")
  })

  it("rejects creating agents without a name or account", () => {
    const database = openDatabase(":memory:")
    const service = new ProjectService(
      new ConfigStore(database),
      new BackgroundStore(database),
      new AgentStore(database),
      new HistoryStore(database),
      new MessageStore(database),
      new ProjectStore(database)
    )

    expect(() =>
      service.createAgent({
        windowId: "window-1",
        name: "   ",
        accountId: "missing",
      })
    ).toThrow("Agent name is required.")

    expect(() =>
      service.createAgent({
        windowId: "window-1",
        name: "claude-arch",
      })
    ).toThrow("CLI account is required for agents.")
  })

  it("updates agent name and description", () => {
    const database = openDatabase(":memory:")
    const accountStore = new AccountStore(database)
    const accountService = new AccountService(accountStore, new InMemoryAccountCredentialVault())
    const service = new ProjectService(
      new ConfigStore(database),
      new BackgroundStore(database),
      new AgentStore(database),
      new HistoryStore(database),
      new MessageStore(database),
      new ProjectStore(database),
      accountStore
    )

    return accountService
      .saveAccount({
        provider: "claude",
        displayName: "Claude Main",
        credentialKind: "token",
        credentialValue: "secret",
      })
      .then((account) => {
        const agent = service.createAgent({
          windowId: "window-1",
          name: "claude-impl",
          accountId: account.accountId,
          description: "Initial",
        })

        const updated = service.updateAgent({
          instanceId: agent.instanceId,
          name: "claude-refactor",
          description: "Updated",
        })

        expect(updated.displayName).toBe("claude-refactor")
        expect(updated.roleLabel).toBe("claude-refactor")
        expect(updated.description).toBe("Updated")
      })
  })

  it("rejects empty agent names on update", () => {
    const database = openDatabase(":memory:")
    const accountStore = new AccountStore(database)
    const accountService = new AccountService(accountStore, new InMemoryAccountCredentialVault())
    const service = new ProjectService(
      new ConfigStore(database),
      new BackgroundStore(database),
      new AgentStore(database),
      new HistoryStore(database),
      new MessageStore(database),
      new ProjectStore(database),
      accountStore
    )

    return accountService
      .saveAccount({
        provider: "claude",
        displayName: "Claude Main",
        credentialKind: "token",
        credentialValue: "secret",
      })
      .then((account) => {
        const agent = service.createAgent({
          windowId: "window-1",
          name: "claude-impl",
          accountId: account.accountId,
        })

        expect(() =>
          service.updateAgent({
            instanceId: agent.instanceId,
            name: "   ",
          })
        ).toThrow("Agent name is required.")
      })
  })

  it("creates a new conversation with a generated window id", () => {
    const database = openDatabase(":memory:")
    const service = new ProjectService(
      new ConfigStore(database),
      new BackgroundStore(database),
      new AgentStore(database),
      new HistoryStore(database),
      new MessageStore(database),
      new ProjectStore(database)
    )

    const created = service.createConversation("Fresh Project")

    expect(created.title).toBe("Fresh Project")
    expect(created.windowId).toMatch(/^window_/)
    expect(service.listResumeConversations().map((item) => item.windowId)).not.toContain(created.windowId)
  })

  it("rejects empty conversation titles on rename", () => {
    const database = openDatabase(":memory:")
    const service = new ProjectService(
      new ConfigStore(database),
      new BackgroundStore(database),
      new AgentStore(database),
      new HistoryStore(database),
      new MessageStore(database),
      new ProjectStore(database)
    )

    service.ensureWindow({ windowId: "window-1", title: "Alpha" })

    expect(() => service.updateProjectTitle("window-1", "   ")).toThrow(
      "Conversation title is required."
    )
  })

  it("keeps default untitled conversation names unnumbered", () => {
    const database = openDatabase(":memory:")
    const service = new ProjectService(
      new ConfigStore(database),
      new BackgroundStore(database),
      new AgentStore(database),
      new HistoryStore(database),
      new MessageStore(database),
      new ProjectStore(database)
    )

    const first = service.createConversation()
    const second = service.createConversation()
    const third = service.createConversation()

    expect(first.title).toBe("Untitled")
    expect(second.title).toBe("Untitled")
    expect(third.title).toBe("Untitled")
  })

  it("normalizes legacy untitled conversation names when listing resume conversations", () => {
    const database = openDatabase(":memory:")
    const messageStore = new MessageStore(database)
    const service = new ProjectService(
      new ConfigStore(database),
      new BackgroundStore(database),
      new AgentStore(database),
      new HistoryStore(database),
      messageStore,
      new ProjectStore(database)
    )

    service.ensureWindow({ windowId: "window-1", title: "Untitled Conversation 7" })
    messageStore.insert({
      id: 1,
      windowId: "window-1",
      role: "user",
      kind: "chat",
      content: "hello",
      timestamp: "2026-04-25T10:00:00.000Z",
    })

    expect(service.listResumeConversations()).toEqual([
      expect.objectContaining({
        windowId: "window-1",
        title: "Untitled",
      }),
    ])
  })

  it("persists normalized untitled titles back into the project store", () => {
    const database = openDatabase(":memory:")
    const projectStore = new ProjectStore(database)
    const service = new ProjectService(
      new ConfigStore(database),
      new BackgroundStore(database),
      new AgentStore(database),
      new HistoryStore(database),
      new MessageStore(database),
      projectStore
    )

    service.ensureWindow({ windowId: "window-1", title: "Untitled Conversation 9" })

    expect(projectStore.get("window-1")).toEqual(
      expect.objectContaining({
        windowId: "window-1",
        title: "Untitled",
      })
    )
  })

  it("deletes an agent by instance id", () => {
    const database = openDatabase(":memory:")
    const agentStore = new AgentStore(database)
    const accountStore = new AccountStore(database)
    const accountService = new AccountService(accountStore, new InMemoryAccountCredentialVault())
    const service = new ProjectService(
      new ConfigStore(database),
      new BackgroundStore(database),
      agentStore,
      new HistoryStore(database),
      new MessageStore(database),
      new ProjectStore(database),
      accountStore
    )

    return accountService
      .saveAccount({
        provider: "claude",
        displayName: "Claude Main",
        credentialKind: "token",
        credentialValue: "secret",
      })
      .then((account) => {
        const agent = service.createAgent({
          windowId: "window-1",
          name: "claude-temp",
          accountId: account.accountId,
        })

        service.deleteAgent(agent.instanceId)

        expect(agentStore.getByInstanceId(agent.instanceId)).toBeNull()
      })
  })

  it("branches a conversation by cutoff message id with cloned history and fresh agents", async () => {
    const database = openDatabase(":memory:")
    const configStore = new ConfigStore(database)
    const backgroundStore = new BackgroundStore(database)
    const agentStore = new AgentStore(database)
    const historyStore = new HistoryStore(database)
    const messageStore = new MessageStore(database)
    const projectStore = new ProjectStore(database)
    const accountStore = new AccountStore(database)
    const accountService = new AccountService(accountStore, new InMemoryAccountCredentialVault())
    const service = new ProjectService(
      configStore,
      backgroundStore,
      agentStore,
      historyStore,
      messageStore,
      projectStore,
      accountStore
    )

    service.ensureWindow({ windowId: "window-1", title: "Main", projectPath: "/workspace/main" })
    const configSnapshot = configStore.get("window-1") as MemorySystemConfig
    configSnapshot.memoryInjection.promptTemplate = "branch-test-template {{memory_context}}"
    configStore.upsert("window-1", configSnapshot, "2026-04-28T09:00:00.000Z")

    const account = await accountService.saveAccount({
      provider: "codex",
      connectionKind: "cli",
      displayName: "Codex CLI",
    })
    const agent = service.createAgent({
      windowId: "window-1",
      name: "codex",
      accountId: account.accountId,
      description: "Source agent",
    })
    agentStore.upsert({
      ...agent,
      coverage: [{ startMessageId: 1, endMessageId: 4, via: "raw" }],
      cliSessionId: "cli-session-1",
      loadProgress: {
        lastSyncedAt: "2026-04-28T09:00:00.000Z",
        loadedBackgroundVersion: 1,
        loadedEventIds: ["ev_1"],
        loadedMilestoneIds: ["mile_1"],
        loadedProgressionIds: ["prog_1"],
      },
    })

    for (const message of [
      { id: 1, role: "user", content: "one" },
      { id: 2, role: "assistant", content: "two" },
      { id: 3, role: "user", content: "three" },
      { id: 4, role: "assistant", content: "four" },
      { id: 5, role: "user", content: "five" },
    ] as const) {
      messageStore.insert({
        id: message.id,
        windowId: "window-1",
        role: message.role,
        kind: "chat",
        content: message.content,
        instanceId: message.role === "assistant" ? agent.instanceId : undefined,
        timestamp: `2026-04-28T09:00:0${message.id}.000Z`,
      })
    }

    historyStore.addRawEntryRefs("window-1", [1, 2, 3, 4, 5], "2026-04-28T09:05:00.000Z")
    backgroundStore.upsert("window-1", {
      version: 1,
      summary: "Background through message 4",
      sourceMessageRanges: [{ startMessageId: 1, endMessageId: 4 }],
      createdAt: "2026-04-28T09:05:00.000Z",
      updatedAt: "2026-04-28T09:05:00.000Z",
    })
    historyStore.appendEvent({
      id: "ev_source_1",
      type: "event",
      windowId: "window-1",
      title: "Decision",
      summary: "message 2 confirmed a decision",
      eventKind: "decision",
      sourceMessageRanges: [{ startMessageId: 2, endMessageId: 2 }],
      createdAt: "2026-04-28T09:05:01.000Z",
      updatedAt: "2026-04-28T09:05:01.000Z",
    })
    historyStore.appendMilestone({
      id: "mile_source_1",
      type: "milestone",
      windowId: "window-1",
      title: "Milestone kept",
      summary: "messages 1-4",
      sourceRawMessageCount: 4,
      sourceMessageRanges: [{ startMessageId: 1, endMessageId: 4 }],
      createdAt: "2026-04-28T09:05:02.000Z",
      updatedAt: "2026-04-28T09:05:02.000Z",
    })
    historyStore.appendMilestone({
      id: "mile_source_2",
      type: "milestone",
      windowId: "window-1",
      title: "Milestone dropped",
      summary: "messages 4-5",
      sourceRawMessageCount: 2,
      sourceMessageRanges: [{ startMessageId: 4, endMessageId: 5 }],
      createdAt: "2026-04-28T09:05:03.000Z",
      updatedAt: "2026-04-28T09:05:03.000Z",
    })
    historyStore.appendProgression({
      id: "prog_source_1",
      type: "progression",
      windowId: "window-1",
      title: "Progression kept",
      summary: "messages 1-4",
      sourceMilestoneIds: ["mile_source_1"],
      sourceMessageRanges: [{ startMessageId: 1, endMessageId: 4 }],
      createdAt: "2026-04-28T09:05:04.000Z",
      updatedAt: "2026-04-28T09:05:04.000Z",
    })

    const branched = service.branchConversation({
      sourceWindowId: "window-1",
      cutoffMessageId: 4,
      selectedSourceInstanceId: agent.instanceId,
      configSnapshot: configStore.get("window-1") as MemorySystemConfig,
    })

    expect(branched.windowId).not.toBe("window-1")
    expect(branched.title).toBe("Main Branch")
    expect(branched.clonedAgentId).toBeTruthy()
    expect(messageStore.listByWindow(branched.windowId).map((message) => message.id)).toEqual([1, 2, 3, 4])
    expect(historyStore.listRawEntries(branched.windowId).map((message) => message.id)).toEqual([1, 2, 3, 4])
    expect(backgroundStore.get(branched.windowId)?.summary).toBe("Background through message 4")
    expect(historyStore.listEvents(branched.windowId)).toHaveLength(1)
    expect(historyStore.listMilestones(branched.windowId)).toHaveLength(1)
    expect(historyStore.listProgressions(branched.windowId)).toHaveLength(1)
    expect(historyStore.listMilestones(branched.windowId)[0]?.id).not.toBe("mile_source_1")
    expect(historyStore.listProgressions(branched.windowId)[0]?.id).not.toBe("prog_source_1")
    expect(historyStore.listProgressions(branched.windowId)[0]?.sourceMilestoneIds).toEqual([
      historyStore.listMilestones(branched.windowId)[0]?.id,
    ])
    expect(configStore.get(branched.windowId)?.memoryInjection.promptTemplate).toBe(
      "branch-test-template {{memory_context}}"
    )

    const branchedAgent = agentStore.getByInstanceId(branched.clonedAgentId!)
    expect(branchedAgent).toEqual(
      expect.objectContaining({
        windowId: branched.windowId,
        provider: "codex-cli",
        displayName: "codex",
        description: "Source agent",
      })
    )
    expect(branchedAgent?.coverage).toEqual([])
    expect(branchedAgent?.cliSessionId).toBeUndefined()
    expect(branchedAgent?.loadProgress).toEqual({
      lastSyncedAt: expect.any(String),
      loadedProgressionIds: [],
      loadedEventIds: [],
      loadedMilestoneIds: [],
    })
  })
})
