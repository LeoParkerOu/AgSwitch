import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { describe, expect, it, vi } from "vitest"
import { openDatabase } from "../stores/db"
import { AgentStore } from "../stores/agent-store"
import { MessageStore } from "../stores/message-store"
import { ProjectStore } from "../stores/project-store"
import { buildAttachmentAugmentedContent, CliAgentService } from "./cli-agent-service"
import type { LoadPlan } from "../types/load"
import { HistoryStore } from "../stores/history-store"
import { ConfigStore } from "../stores/config-store"
import { MemoryService } from "./memory-service"
import { CompressionSchedulerService } from "./compression-scheduler-service"
import { CompressionJobStore } from "../stores/compression-job-store"
import { DEFAULT_MEMORY_SYSTEM_CONFIG, getDefaultPromptTemplates } from "../types/config"
import { nowIso } from "../../shared/time"
import type { Message } from "../types/memory"
import { DEFAULT_WINDOW_ID } from "../types/project"
import { ConfigService } from "./config-service"

describe("cli-agent-service", () => {
  it("builds attachment prompt content without polluting the stored raw user message shape", () => {
    expect(
      buildAttachmentAugmentedContent("Please review these.", [
        { path: "/tmp/diagram.png", name: "diagram.png", kind: "image" },
        { path: "/tmp/spec.md", name: "spec.md", kind: "file" },
      ])
    ).toContain("Attached local context:")
    expect(
      buildAttachmentAugmentedContent("Please review these.", [
        { path: "/tmp/diagram.png", name: "diagram.png", kind: "image" },
        { path: "/tmp/spec.md", name: "spec.md", kind: "file" },
      ])
    ).toContain("Please review these.")
  })

  it("throws when a CLI adapter returns no text instead of persisting an empty assistant message", async () => {
    const database = openDatabase(":memory:")
    const agentStore = new AgentStore(database)
    const messageStore = new MessageStore(database)
    const projectStore = new ProjectStore(database)
    const configStore = new ConfigStore(database)
    const service = new CliAgentService(agentStore, messageStore, configStore, projectStore)

    agentStore.upsert({
      instanceId: "codex-cli-1",
      windowId: "window-1",
      provider: "codex",
      connectionKind: "cli",
      roleLabel: "Codex Agent",
      displayName: "Codex Agent",
      accountId: "acct-codex-cli",
      accountName: "Codex CLI",
      coverage: [],
      loadProgress: {
        lastSyncedAt: "2026-04-23T00:00:00.000Z",
        loadedProgressionIds: [],
        loadedEventIds: [],
        loadedMilestoneIds: [],
      },
      createdAt: "2026-04-23T00:00:00.000Z",
      updatedAt: "2026-04-23T00:00:00.000Z",
    })

    ;(service as any).adapters["codex"] = {
      provider: "codex",
      async *sendMessage() {
        yield { type: "done" }
      },
    }

    await expect(
      service.sendMessage("window-1", "codex-cli-1", "hi", () => {})
    ).rejects.toThrow(/returned no response text/i)

    expect(messageStore.listByWindow("window-1")).toHaveLength(0)
  })

  it("passes the conversation project path to CLI adapters as cwd", async () => {
    const database = openDatabase(":memory:")
    const agentStore = new AgentStore(database)
    const messageStore = new MessageStore(database)
    const projectStore = new ProjectStore(database)
    const configStore = new ConfigStore(database)
    const service = new CliAgentService(agentStore, messageStore, configStore, projectStore)

    projectStore.upsert({
      windowId: "window-1",
      title: "Test",
      pinned: false,
      projectPath: "/workspace/project-a",
      createdAt: "2026-04-23T00:00:00.000Z",
      updatedAt: "2026-04-23T00:00:00.000Z",
    })

    agentStore.upsert({
      instanceId: "claude-cli-1",
      windowId: "window-1",
      provider: "claude",
      connectionKind: "cli",
      roleLabel: "Claude Agent",
      displayName: "Claude Agent",
      accountId: "acct-claude-cli",
      accountName: "Claude CLI",
      coverage: [],
      loadProgress: {
        lastSyncedAt: "2026-04-23T00:00:00.000Z",
        loadedProgressionIds: [],
        loadedEventIds: [],
        loadedMilestoneIds: [],
      },
      createdAt: "2026-04-23T00:00:00.000Z",
      updatedAt: "2026-04-23T00:00:00.000Z",
    })

    const sendMessageSpy = vi.fn(async function* (_prompt: string, _sessionId?: string, cwd?: string) {
      expect(cwd).toBe("/workspace/project-a")
      yield { type: "text" as const, content: "hello" }
      yield { type: "done" as const }
    })

    ;(service as any).adapters["claude"] = {
      provider: "claude",
      sendMessage: sendMessageSpy,
    }

    const result = await service.sendMessage("window-1", "claude-cli-1", "hi", () => {})

    expect(sendMessageSpy).toHaveBeenCalled()
    expect(result.fullText).toBe("hello")
  })

  it("forwards runtime status updates from adapters", async () => {
    const database = openDatabase(":memory:")
    const agentStore = new AgentStore(database)
    const messageStore = new MessageStore(database)
    const projectStore = new ProjectStore(database)
    const configStore = new ConfigStore(database)
    const service = new CliAgentService(agentStore, messageStore, configStore, projectStore)

    projectStore.upsert({
      windowId: "window-1",
      title: "Test",
      pinned: false,
      projectPath: "/workspace/project-a",
      createdAt: "2026-04-23T00:00:00.000Z",
      updatedAt: "2026-04-23T00:00:00.000Z",
    })

    agentStore.upsert({
      instanceId: "codex-cli-1",
      windowId: "window-1",
      provider: "codex",
      connectionKind: "cli",
      roleLabel: "Codex Agent",
      displayName: "Codex Agent",
      accountId: "acct-codex-cli",
      accountName: "Codex CLI",
      coverage: [],
      loadProgress: {
        lastSyncedAt: "2026-04-23T00:00:00.000Z",
        loadedProgressionIds: [],
        loadedEventIds: [],
        loadedMilestoneIds: [],
      },
      createdAt: "2026-04-23T00:00:00.000Z",
      updatedAt: "2026-04-23T00:00:00.000Z",
    })

    ;(service as any).adapters["codex"] = {
      provider: "codex",
      async *sendMessage() {
        yield { type: "status", content: "Running…" }
        yield { type: "text", content: "Hi." }
        yield { type: "done" }
      },
    }

    const statuses: string[] = []
    const result = await service.sendMessage(
      "window-1",
      "codex-cli-1",
      "hi",
      () => {},
      (status) => statuses.push(status)
    )

    expect(statuses).toEqual(["Running…"])
    expect(result.fullText).toBe("Hi.")
  })

  it("injects shared memory context into the prompt and marks the plan applied", async () => {
    const database = openDatabase(":memory:")
    const agentStore = new AgentStore(database)
    const messageStore = new MessageStore(database)
    const configStore = new ConfigStore(database)
    const projectStore = new ProjectStore(database)

    configStore.upsert(
      "window-1",
      {
        ...DEFAULT_MEMORY_SYSTEM_CONFIG,
        memoryInjection: {
          promptTemplate:
            "Memory Context\\n{{memory_context}}\\n\\nCurrent Request\\n{{current_user_request}}",
        },
      },
      nowIso()
    )

    projectStore.upsert({
      windowId: "window-1",
      title: "Test",
      pinned: false,
      projectPath: "/workspace/project-a",
      createdAt: "2026-04-23T00:00:00.000Z",
      updatedAt: "2026-04-23T00:00:00.000Z",
    })

    agentStore.upsert({
      instanceId: "claude-cli-1",
      windowId: "window-1",
      provider: "claude",
      connectionKind: "cli",
      roleLabel: "Claude Agent",
      displayName: "Claude Agent",
      accountId: "acct-claude-cli",
      accountName: "Claude CLI",
      coverage: [],
      loadProgress: {
        lastSyncedAt: "2026-04-23T00:00:00.000Z",
        loadedProgressionIds: [],
        loadedEventIds: [],
        loadedMilestoneIds: [],
      },
      createdAt: "2026-04-23T00:00:00.000Z",
      updatedAt: "2026-04-23T00:00:00.000Z",
    })

    messageStore.insert({
      id: 1,
      windowId: "window-1",
      role: "assistant",
      kind: "chat",
      content: "Shared project answer.",
      instanceId: "codex-cli-1",
      timestamp: "2026-04-23T00:00:00.000Z",
    })
    messageStore.insert({
      id: 2,
      windowId: "window-1",
      role: "user",
      kind: "chat",
      content: "Summarize what we know.",
      timestamp: "2026-04-23T00:01:00.000Z",
    })

    const plan: LoadPlan = {
      agent: agentStore.getByInstanceId("claude-cli-1")!,
      context: {
        background: {
          version: 1,
          summary: "This project is a VS Code multi-agent plugin.",
          sourceMessageRanges: [{ startMessageId: 1, endMessageId: 2 }],
          createdAt: "2026-04-23T00:00:00.000Z",
          updatedAt: "2026-04-23T00:00:00.000Z",
        },
        progressions: [
          {
            id: "prog-1",
            type: "progression",
            windowId: "window-1",
            title: "CLI integration",
            summary: "Claude CLI chat is already wired up.",
            sourceMilestoneIds: [],
            sourceMessageRanges: [{ startMessageId: 3, endMessageId: 8 }],
            createdAt: "2026-04-23T00:00:00.000Z",
            updatedAt: "2026-04-23T00:00:00.000Z",
          },
        ],
        events: [],
        milestones: [],
        rawMessages: messageStore.listByWindow("window-1"),
      },
      reason: "test plan",
    }

    const loadingService = {
      buildLoadPlan: vi.fn(() => plan),
      markPlanApplied: vi.fn(),
    }

    const configService = new ConfigService(configStore)
    const service = new CliAgentService(
      agentStore,
      messageStore,
      configStore,
      projectStore,
      loadingService as any,
      undefined,
      undefined,
      undefined,
      configService
    )

    const prompts: string[] = []
    ;(service as any).adapters["claude"] = {
      provider: "claude",
      async *sendMessage(prompt: string) {
        prompts.push(prompt)
        yield { type: "text" as const, content: "Here is the summary." }
        yield { type: "done" as const }
      },
    }

    const result = await service.sendMessage("window-1", "claude-cli-1", "Summarize what we know.", () => {})

    expect(result.fullText).toBe("Here is the summary.")
    expect(prompts).toHaveLength(1)
    expect(prompts[0]).toContain("Memory Context")
    expect(prompts[0]).toContain("## Active Agent Instruction")
    expect(prompts[0]).toContain("You are the current active agent: Claude Agent.")
    expect(prompts[0]).toContain("Your provider is: claude.")
    expect(prompts[0]).toContain("## Project Background")
    expect(prompts[0]).toContain("Source messages: 1-2")
    expect(prompts[0]).toContain("This project is a VS Code multi-agent plugin.")
    expect(prompts[0]).toContain("## Project Progression")
    expect(prompts[0]).toContain("[messages 3-8] CLI integration")
    expect(prompts[0]).toContain("Claude CLI chat is already wired up.")
    expect(prompts[0]).toContain("[message 1] [assistant:codex-cli-1] Shared project answer.")
    expect(prompts[0]).toContain("Memory Context")
    expect(prompts[0]).toContain("Summarize what we know.")
    expect(prompts[0]).not.toContain("[user] Summarize what we know.")
    expect(loadingService.buildLoadPlan).toHaveBeenCalledWith({ instanceId: "claude-cli-1" })
    expect(loadingService.markPlanApplied).toHaveBeenCalledWith(plan)
  })

  it("returns the raw user content when there is no missing shared context", () => {
    const database = openDatabase(":memory:")
    const agentStore = new AgentStore(database)
    const messageStore = new MessageStore(database)
    const configStore = new ConfigStore(database)

    agentStore.upsert({
      instanceId: "codex-cli-1",
      windowId: "window-1",
      provider: "codex-cli",
      connectionKind: "cli",
      roleLabel: "Codex Agent",
      displayName: "Codex Agent",
      coverage: [],
      loadProgress: {
        lastSyncedAt: nowIso(),
        loadedProgressionIds: [],
        loadedEventIds: [],
        loadedMilestoneIds: [],
      },
      createdAt: nowIso(),
      updatedAt: nowIso(),
    })

    const service = new CliAgentService(agentStore, messageStore, configStore)
    const prompt = service.buildFinalPrompt("window-1", "codex-cli-1", "你是什么模型")

    expect(prompt).toBe("你是什么模型")
    expect(prompt).not.toContain("Active Agent Instruction")
  })

  it("uses the merged global memory injection template and language at runtime", () => {
    const database = openDatabase(":memory:")
    const agentStore = new AgentStore(database)
    const messageStore = new MessageStore(database)
    const configStore = new ConfigStore(database)
    const configService = new ConfigService(configStore)

    configStore.upsert(
      DEFAULT_WINDOW_ID,
      {
        ...DEFAULT_MEMORY_SYSTEM_CONFIG,
        language: "zh",
        memoryInjection: {
          promptTemplate: "全局模板\\n{{memory_context}}\\n\\n当前请求\\n{{current_user_request}}",
        },
      },
      nowIso()
    )
    configStore.upsert(
      "window-1",
      {
        ...DEFAULT_MEMORY_SYSTEM_CONFIG,
        language: "en",
        memoryInjection: {
          promptTemplate: "WINDOW TEMPLATE {{current_user_request}}",
        },
      },
      nowIso()
    )

    agentStore.upsert({
      instanceId: "codex-cli-1",
      windowId: "window-1",
      provider: "codex-cli",
      connectionKind: "cli",
      roleLabel: "Codex Agent",
      displayName: "Codex Agent",
      coverage: [],
      loadProgress: {
        lastSyncedAt: nowIso(),
        loadedProgressionIds: [],
        loadedEventIds: [],
        loadedMilestoneIds: [],
      },
      createdAt: nowIso(),
      updatedAt: nowIso(),
    })

    const loadingService = {
      buildLoadPlan: vi.fn(() => ({
        agent: agentStore.getByInstanceId("codex-cli-1")!,
        context: {
          background: undefined,
          progressions: [],
          events: [],
          milestones: [],
          rawMessages: [
            {
              id: 1,
              windowId: "window-1",
              role: "assistant" as const,
              kind: "chat" as const,
              content: "旧上下文",
              timestamp: nowIso(),
            },
          ],
        },
        reason: "needs context",
      })),
      markPlanApplied: vi.fn(),
    }

    const service = new CliAgentService(
      agentStore,
      messageStore,
      configStore,
      undefined,
      loadingService as any,
      undefined,
      undefined,
      undefined,
      configService
    )
    const prompt = service.buildFinalPrompt("window-1", "codex-cli-1", "当前问题")

    expect(prompt).toContain("全局模板")
    expect(prompt).toContain("当前请求")
    expect(prompt).not.toContain("WINDOW TEMPLATE")
    expect(prompt).toContain("你当前正在扮演的 active agent 是：Codex Agent。")
  })

  it("routes assistant replies through memory rollover and schedules compression jobs", async () => {
    const database = openDatabase(":memory:")
    const agentStore = new AgentStore(database)
    const messageStore = new MessageStore(database)
    const projectStore = new ProjectStore(database)
    const historyStore = new HistoryStore(database)
    const configStore = new ConfigStore(database)
    const jobStore = new CompressionJobStore(database)
    const memoryService = new MemoryService(messageStore, historyStore, configStore)
    const compressionScheduler = new CompressionSchedulerService(historyStore, jobStore, configStore)

    configStore.upsert(
      "window-1",
      {
        ...DEFAULT_MEMORY_SYSTEM_CONFIG,
        memoryActiveWindowSize: 1,
        historyRawBatchSize: 1,
      },
      nowIso()
    )

    projectStore.upsert({
      windowId: "window-1",
      title: "Test",
      pinned: false,
      projectPath: "/workspace/project-a",
      createdAt: "2026-04-23T00:00:00.000Z",
      updatedAt: "2026-04-23T00:00:00.000Z",
    })

    messageStore.insert({
      id: 1,
      windowId: "window-1",
      role: "user",
      kind: "chat",
      content: "Earlier message",
      timestamp: "2026-04-23T00:00:00.000Z",
    })

    agentStore.upsert({
      instanceId: "claude-cli-1",
      windowId: "window-1",
      provider: "claude",
      connectionKind: "cli",
      roleLabel: "Claude Agent",
      displayName: "Claude Agent",
      accountId: "acct-claude-cli",
      accountName: "Claude CLI",
      coverage: [],
      loadProgress: {
        lastSyncedAt: "2026-04-23T00:00:00.000Z",
        loadedProgressionIds: [],
        loadedEventIds: [],
        loadedMilestoneIds: [],
      },
      createdAt: "2026-04-23T00:00:00.000Z",
      updatedAt: "2026-04-23T00:00:00.000Z",
    })

    const service = new CliAgentService(
      agentStore,
      messageStore,
      configStore,
      projectStore,
      undefined,
      memoryService,
      compressionScheduler
    )

    ;(service as any).adapters["claude"] = {
      provider: "claude",
      async *sendMessage() {
        yield { type: "text" as const, content: "Assistant reply" }
        yield { type: "done" as const }
      },
    }

    const result = await service.sendMessage("window-1", "claude-cli-1", "hi", () => {})

    expect(result.fullText).toBe("Assistant reply")
    expect(result.scheduledJobCount).toBe(1)
    expect(historyStore.listRawEntries("window-1").map((message) => message.content)).toEqual([
      "Earlier message",
    ])
    const updatedAgent = agentStore.getByInstanceId("claude-cli-1")
    expect(updatedAgent?.coverage.some((entry) => entry.startMessageId === 2 && entry.endMessageId === 2)).toBe(true)
  })

  it("sends the user message directly when there is no missing memory context", async () => {
    const database = openDatabase(":memory:")
    const agentStore = new AgentStore(database)
    const messageStore = new MessageStore(database)
    const configStore = new ConfigStore(database)
    const projectStore = new ProjectStore(database)

    projectStore.upsert({
      windowId: "window-1",
      title: "Test",
      pinned: false,
      projectPath: "/workspace/project-a",
      createdAt: "2026-04-23T00:00:00.000Z",
      updatedAt: "2026-04-23T00:00:00.000Z",
    })

    agentStore.upsert({
      instanceId: "claude-cli-1",
      windowId: "window-1",
      provider: "claude",
      connectionKind: "cli",
      roleLabel: "Claude Agent",
      displayName: "Claude Agent",
      accountId: "acct-claude-cli",
      accountName: "Claude CLI",
      coverage: [],
      loadProgress: {
        lastSyncedAt: "2026-04-23T00:00:00.000Z",
        loadedProgressionIds: [],
        loadedEventIds: [],
        loadedMilestoneIds: [],
      },
      createdAt: "2026-04-23T00:00:00.000Z",
      updatedAt: "2026-04-23T00:00:00.000Z",
    })

    const loadingService = {
      buildLoadPlan: vi.fn(() => ({
        agent: agentStore.getByInstanceId("claude-cli-1")!,
        context: {
          background: undefined,
          progressions: [],
          events: [],
          milestones: [],
          rawMessages: [],
        },
        reason: "no missing context",
      })),
      markPlanApplied: vi.fn(),
    }

    const prompts: string[] = []
    const configService = new ConfigService(configStore)
    const service = new CliAgentService(
      agentStore,
      messageStore,
      configStore,
      projectStore,
      loadingService as any,
      undefined,
      undefined,
      undefined,
      configService
    )
    ;(service as any).adapters["claude"] = {
      provider: "claude",
      async *sendMessage(prompt: string) {
        prompts.push(prompt)
        yield { type: "text" as const, content: "ok" }
        yield { type: "done" as const }
      },
    }

    await service.sendMessage("window-1", "claude-cli-1", "Just answer this.", () => {})

    expect(prompts).toHaveLength(1)
    expect(prompts[0]).toBe("Just answer this.")
  })

  it("can build a final preview prompt from raw content plus attachments", () => {
    const database = openDatabase(":memory:")
    const agentStore = new AgentStore(database)
    const messageStore = new MessageStore(database)
    const configStore = new ConfigStore(database)
    const projectStore = new ProjectStore(database)

    agentStore.upsert({
      instanceId: "claude-cli-1",
      windowId: "window-1",
      provider: "claude",
      connectionKind: "cli",
      roleLabel: "Claude Agent",
      displayName: "Claude Agent",
      accountId: "acct-claude-cli",
      accountName: "Claude CLI",
      coverage: [],
      loadProgress: {
        lastSyncedAt: "2026-04-23T00:00:00.000Z",
        loadedProgressionIds: [],
        loadedEventIds: [],
        loadedMilestoneIds: [],
      },
      createdAt: "2026-04-23T00:00:00.000Z",
      updatedAt: "2026-04-23T00:00:00.000Z",
    })

    const service = new CliAgentService(agentStore, messageStore, configStore, projectStore, {
      buildLoadPlan: vi.fn(() => undefined),
      markPlanApplied: vi.fn(),
    } as any)

    const prompt = service.buildFinalPrompt("window-1", "claude-cli-1", "Use these files.", [
      { path: "/tmp/a.png", name: "a.png", kind: "image" },
      { path: "/tmp/b.md", name: "b.md", kind: "file" },
    ])

    expect(prompt).toContain("Attached local context:")
    expect(prompt).toContain("/tmp/a.png")
    expect(prompt).toContain("/tmp/b.md")
    expect(prompt).toContain("Use these files.")
  })

  it("includes attachment paths in injected raw message context", async () => {
    const database = openDatabase(":memory:")
    const agentStore = new AgentStore(database)
    const messageStore = new MessageStore(database)
    const configStore = new ConfigStore(database)
    const projectStore = new ProjectStore(database)

    projectStore.upsert({
      windowId: "window-1",
      title: "Test",
      pinned: false,
      projectPath: "/workspace/project-a",
      createdAt: "2026-04-23T00:00:00.000Z",
      updatedAt: "2026-04-23T00:00:00.000Z",
    })

    agentStore.upsert({
      instanceId: "claude-cli-1",
      windowId: "window-1",
      provider: "claude",
      connectionKind: "cli",
      roleLabel: "Claude Agent",
      displayName: "Claude Agent",
      accountId: "acct-claude-cli",
      accountName: "Claude CLI",
      coverage: [],
      loadProgress: {
        lastSyncedAt: "2026-04-23T00:00:00.000Z",
        loadedProgressionIds: [],
        loadedEventIds: [],
        loadedMilestoneIds: [],
      },
      createdAt: "2026-04-23T00:00:00.000Z",
      updatedAt: "2026-04-23T00:00:00.000Z",
    })

    messageStore.insert({
      id: 1,
      windowId: "window-1",
      role: "user",
      kind: "chat",
      content: "Please use the attached spec.",
      timestamp: "2026-04-23T00:00:00.000Z",
      meta: {
        attachments: [{ path: "/tmp/spec.md", name: "spec.md", kind: "file" }],
      },
    })

    const plan: LoadPlan = {
      agent: agentStore.getByInstanceId("claude-cli-1")!,
      context: {
        background: null,
        progressions: [],
        events: [],
        milestones: [],
        rawMessages: messageStore.listByWindow("window-1"),
      },
      reason: "test attachments",
    }

    const loadingService = {
      buildLoadPlan: vi.fn(() => plan),
      markPlanApplied: vi.fn(),
    }

    const prompts: string[] = []
    const configService = new ConfigService(configStore)
    const service = new CliAgentService(
      agentStore,
      messageStore,
      configStore,
      projectStore,
      loadingService as any,
      undefined,
      undefined,
      undefined,
      configService
    )

    ;(service as any).adapters["claude"] = {
      provider: "claude",
      async *sendMessage(prompt: string) {
        prompts.push(prompt)
        yield { type: "text" as const, content: "done" }
        yield { type: "done" as const }
      },
    }

    await service.sendMessage("window-1", "claude-cli-1", "Current request.", () => {})

    expect(prompts[0]).toContain("[message 1] [user] Please use the attached spec.")
    expect(prompts[0]).toContain("attachments: /tmp/spec.md")
  })

  it("writes a runtime session file and injects direct history lookup commands", async () => {
    const database = openDatabase(":memory:")
    const agentStore = new AgentStore(database)
    const messageStore = new MessageStore(database)
    const configStore = new ConfigStore(database)
    const tempProjectDir = fs.mkdtempSync(path.join(os.tmpdir(), "vs-plugin-history-session-"))
    const tempDbPath = path.join(tempProjectDir, "vs-plugin.sqlite")
    const projectStore = new ProjectStore(database)

    projectStore.upsert({
      windowId: "window-1",
      title: "Test",
      pinned: false,
      projectPath: tempProjectDir,
      createdAt: "2026-04-23T00:00:00.000Z",
      updatedAt: "2026-04-23T00:00:00.000Z",
    })

    agentStore.upsert({
      instanceId: "claude-cli-1",
      windowId: "window-1",
      provider: "claude",
      connectionKind: "cli",
      roleLabel: "Claude Agent",
      displayName: "Claude Agent",
      accountId: "acct-claude-cli",
      accountName: "Claude CLI",
      coverage: [],
      loadProgress: {
        lastSyncedAt: "2026-04-23T00:00:00.000Z",
        loadedProgressionIds: [],
        loadedEventIds: [],
        loadedMilestoneIds: [],
      },
      createdAt: "2026-04-23T00:00:00.000Z",
      updatedAt: "2026-04-23T00:00:00.000Z",
    })

    const plan: LoadPlan = {
      agent: agentStore.getByInstanceId("claude-cli-1")!,
      context: {
        background: null,
        progressions: [],
        events: [],
        milestones: [],
        rawMessages: [
          {
            id: 1,
            windowId: "window-1",
            role: "assistant",
            kind: "chat",
            content: "Earlier context.",
            timestamp: "2026-04-23T00:00:00.000Z",
            instanceId: "codex-cli-1",
          },
        ],
      },
      reason: "test history command",
    }

    const loadingService = {
      buildLoadPlan: vi.fn(() => plan),
      markPlanApplied: vi.fn(),
    }

    const prompts: string[] = []
    const service = new CliAgentService(
      agentStore,
      messageStore,
      configStore,
      projectStore,
      loadingService as any,
      undefined,
      undefined,
      tempDbPath
    )

    ;(service as any).adapters["claude"] = {
      provider: "claude",
      async *sendMessage(prompt: string) {
        prompts.push(prompt)
        yield { type: "text" as const, content: "done" }
        yield { type: "done" as const }
      },
    }

    await service.sendMessage("window-1", "claude-cli-1", "Current request.", () => {})

    expect(prompts[0]).toContain("## Raw History Lookup")
    expect(prompts[0]).toContain(
      "python3 tools/history_lookup.py --session .vs-plugin/runtime/current-session.json --messages 101:108"
    )

    const sessionPath = path.join(tempProjectDir, ".vs-plugin", "runtime", "current-session.json")
    const session = JSON.parse(fs.readFileSync(sessionPath, "utf-8"))
    expect(session).toEqual({
      dbPath: tempDbPath,
      windowId: "window-1",
      currentAgentId: "claude-cli-1",
    })

    fs.rmSync(tempProjectDir, { recursive: true, force: true })
  })

  it("localizes injected helper sections when the configured language is Chinese", () => {
    const database = openDatabase(":memory:")
    const agentStore = new AgentStore(database)
    const messageStore = new MessageStore(database)
    const configStore = new ConfigStore(database)
    const projectStore = new ProjectStore(database)

    configStore.upsert(
      DEFAULT_WINDOW_ID,
      {
        ...DEFAULT_MEMORY_SYSTEM_CONFIG,
        language: "zh",
        memoryInjection: {
          promptTemplate: getDefaultPromptTemplates("zh").memoryInjection,
        },
      },
      nowIso()
    )

    projectStore.upsert({
      windowId: "window-1",
      title: "Test",
      pinned: false,
      projectPath: "/workspace/project-a",
      createdAt: nowIso(),
      updatedAt: nowIso(),
    })

    agentStore.upsert({
      instanceId: "codex-cli-1",
      windowId: "window-1",
      provider: "codex-cli",
      connectionKind: "cli",
      roleLabel: "Codex Agent",
      displayName: "Codex Agent",
      coverage: [],
      loadProgress: {
        lastSyncedAt: nowIso(),
        loadedProgressionIds: [],
        loadedEventIds: [],
        loadedMilestoneIds: [],
      },
      createdAt: nowIso(),
      updatedAt: nowIso(),
    })

    messageStore.insert({
      id: 1,
      windowId: "window-1",
      role: "assistant",
      kind: "chat",
      content: "历史回答",
      instanceId: "other-agent",
      timestamp: nowIso(),
    })

    const loadingService = {
      buildLoadPlan: vi.fn(
        () =>
          ({
            agent: agentStore.getByInstanceId("codex-cli-1")!,
            context: {
              background: null,
              progressions: [],
              events: [],
              milestones: [],
              rawMessages: messageStore.listByWindow("window-1"),
            },
            reason: "zh test",
          }) as LoadPlan
      ),
      markPlanApplied: vi.fn(),
    }

    const configService = new ConfigService(configStore)
    const service = new CliAgentService(
      agentStore,
      messageStore,
      configStore,
      projectStore,
      loadingService as any,
      undefined,
      undefined,
      undefined,
      configService
    )
    const prompt = service.buildFinalPrompt("window-1", "codex-cli-1", "你是什么模型")

    expect(prompt).toContain("## 当前 Agent 指令")
    expect(prompt).toContain("## 最近对话上下文")
    expect(prompt).toContain("你当前正在扮演的 active agent 是：Codex Agent。")
  })

  it("does not re-inject the same agent's own last assistant reply on the next turn", async () => {
    const database = openDatabase(":memory:")
    const agentStore = new AgentStore(database)
    const messageStore = new MessageStore(database)
    const configStore = new ConfigStore(database)
    const projectStore = new ProjectStore(database)
    const historyStore = new HistoryStore(database)
    const memoryService = new MemoryService(messageStore, historyStore, configStore)

    projectStore.upsert({
      windowId: "window-1",
      title: "Test",
      pinned: false,
      projectPath: "/workspace/project-a",
      createdAt: "2026-04-23T00:00:00.000Z",
      updatedAt: "2026-04-23T00:00:00.000Z",
    })

    agentStore.upsert({
      instanceId: "claude-cli-1",
      windowId: "window-1",
      provider: "claude",
      connectionKind: "cli",
      roleLabel: "Claude Agent",
      displayName: "Claude Agent",
      accountId: "acct-claude-cli",
      accountName: "Claude CLI",
      coverage: [],
      loadProgress: {
        lastSyncedAt: "2026-04-23T00:00:00.000Z",
        loadedProgressionIds: [],
        loadedEventIds: [],
        loadedMilestoneIds: [],
      },
      createdAt: "2026-04-23T00:00:00.000Z",
      updatedAt: "2026-04-23T00:00:00.000Z",
    })

    messageStore.insert({
      id: 1,
      windowId: "window-1",
      role: "user",
      kind: "chat",
      content: "First message",
      timestamp: "2026-04-23T00:00:00.000Z",
    })

    const plan = {
      agent: agentStore.getByInstanceId("claude-cli-1")!,
      context: {
        background: null,
        progressions: [],
        events: [],
        milestones: [],
        rawMessages: messageStore.listByWindow("window-1"),
      },
      reason: "initial sync",
    }

    const loadingService = {
      buildLoadPlan: vi
        .fn()
        .mockReturnValueOnce(plan)
        .mockImplementation(() => ({
          agent: agentStore.getByInstanceId("claude-cli-1")!,
          context: {
            background: null,
            progressions: [],
            events: [],
            milestones: [],
            rawMessages: messageStore
              .listByWindow("window-1")
              .filter((message: Message) =>
                !agentStore
                  .getByInstanceId("claude-cli-1")!
                  .coverage.some(
                    (entry) => entry.startMessageId <= message.id && entry.endMessageId >= message.id
                  )
              ),
          },
          reason: "follow-up sync",
        })),
      markPlanApplied: vi.fn((inputPlan) => {
        const latestAgent = agentStore.getByInstanceId("claude-cli-1")!
        latestAgent.coverage = [
          ...latestAgent.coverage,
          ...inputPlan.context.rawMessages.map((message: Message) => ({
            startMessageId: message.id,
            endMessageId: message.id,
            via: "raw" as const,
            sourceId: String(message.id),
          })),
        ]
        agentStore.upsert(latestAgent)
        return latestAgent
      }),
    }

    const service = new CliAgentService(
      agentStore,
      messageStore,
      configStore,
      projectStore,
      loadingService as any,
      memoryService
    )

    ;(service as any).adapters["claude"] = {
      provider: "claude",
      async *sendMessage() {
        yield { type: "text" as const, content: "Assistant reply" }
        yield { type: "done" as const }
      },
    }

    await service.sendMessage("window-1", "claude-cli-1", "First message", () => {})

    const followUpPrompt = service.buildFinalPrompt("window-1", "claude-cli-1", "Second message")
    expect(followUpPrompt).toBe("Second message")
  })
})
