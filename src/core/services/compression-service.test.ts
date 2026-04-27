import { describe, expect, it } from "vitest"
import { openDatabase } from "../stores/db"
import { MessageStore } from "../stores/message-store"
import { HistoryStore } from "../stores/history-store"
import { ConfigStore } from "../stores/config-store"
import { CompressionService } from "./compression-service"
import { AccountStore } from "../stores/account-store"
import { AccountService } from "./account-service"
import { InMemoryAccountCredentialVault } from "./account-credential-vault"
import { ProjectStore } from "../stores/project-store"
import { nowIso } from "../../shared/time"
import { ConfigService } from "./config-service"
import { DEFAULT_WINDOW_ID } from "../types/project"
import { DEFAULT_MEMORY_SYSTEM_CONFIG } from "../types/config"

describe("compression-service", () => {
  it("falls back to the first usable account when no direct compaction key is configured", async () => {
    const database = openDatabase(":memory:")
    const messageStore = new MessageStore(database)
    const historyStore = new HistoryStore(database)
    const configStore = new ConfigStore(database)
    const accountStore = new AccountStore(database)
    const projectStore = new ProjectStore(database)
    const accountService = new AccountService(
      accountStore,
      new InMemoryAccountCredentialVault()
    )

    const account = await accountService.saveAccount({
      provider: "codex",
      connectionKind: "cli",
      displayName: "Reusable Compression Account",
      credentialValue: "acct-secret",
    })

    configStore.upsert(
      "window-1",
      {
        ...configStore.get("window-1"),
        compactionRuntime: {
          enabled: true,
          targetType: "direct",
          model: "cheap-compact-model",
          provider: "minimax",
          hasDirectApiKey: false,
        },
      } as any,
      nowIso()
    )

    messageStore.insert({
      id: 1,
      windowId: "window-1",
      role: "user",
      kind: "chat",
      content: "message one",
      timestamp: nowIso(),
    })
    messageStore.insert({
      id: 2,
      windowId: "window-1",
      role: "assistant",
      kind: "chat",
      content: "message two",
      timestamp: nowIso(),
      meta: {
        attachments: [{ path: "/tmp/spec.md", name: "spec.md", kind: "file" }],
      },
    })

    let capturedPrompt = ""
    const compressionClient = {
      async compress(request: {
        provider?: string
        apiKey?: string
        model?: string
      }) {
        return { title: "Title", summary: "Summary" }
      },
    }

    const service = new CompressionService(
      compressionClient,
      messageStore,
      historyStore,
      configStore,
      projectStore,
      accountService
    )
    ;(service as any).cliDetectionService = {
      check: () => "installed_authenticated",
    }
    ;(service as any).cliAdapters.codex = {
      async *sendMessage(prompt: string) {
        capturedPrompt = prompt
        yield { type: "text", content: '{"title":"Title","summary":"Summary"}' }
      },
    }
    ;(service as any).cliAdapters["codex-cli"] = (service as any).cliAdapters.codex

    const result = await service.runJob({
      id: "job-1",
      windowId: "window-1",
      type: "raw_to_milestone",
      status: "pending",
      sourceMessageRanges: [{ startMessageId: 1, endMessageId: 2 }],
      sourceMilestoneIds: [],
      retryCount: 0,
      createdAt: nowIso(),
      updatedAt: nowIso(),
    })

    expect(result.type).toBe("milestone")
    expect(capturedPrompt).toContain("Use model: cheap-compact-model.")
    expect(capturedPrompt).toContain("Return only valid JSON")
  })

  it("renders compression prompt placeholders before sending the request", async () => {
    const database = openDatabase(":memory:")
    const messageStore = new MessageStore(database)
    const historyStore = new HistoryStore(database)
    const configStore = new ConfigStore(database)

    configStore.upsert(
      "window-1",
      {
        ...configStore.get("window-1"),
        rawToMilestoneCompression: {
          ...(configStore.get("window-1")?.rawToMilestoneCompression ?? {}),
          promptTemplate:
            "请基于下面的 raw 内容进行压缩：\n{{raw_messages}}\n\n只输出 JSON。",
        },
      } as any,
      nowIso()
    )

    messageStore.insert({
      id: 1,
      windowId: "window-1",
      role: "user",
      kind: "chat",
      content: "message one",
      timestamp: nowIso(),
    })
    messageStore.insert({
      id: 2,
      windowId: "window-1",
      role: "assistant",
      kind: "chat",
      content: "message two",
      timestamp: nowIso(),
      meta: {
        attachments: [{ path: "/tmp/spec.md", name: "spec.md", kind: "file" }],
      },
    })

    let capturedSystemPrompt = ""
    let capturedUserPrompt = ""
    const compressionClient = {
      async compress(request: {
        systemPrompt: string
        userPrompt: string
      }) {
        capturedSystemPrompt = request.systemPrompt
        capturedUserPrompt = request.userPrompt
        return { title: "Title", summary: "Summary" }
      },
    }

    const service = new CompressionService(
      compressionClient,
      messageStore,
      historyStore,
      configStore
    )

    await service.runJob({
      id: "job-2",
      windowId: "window-1",
      type: "raw_to_milestone",
      status: "pending",
      sourceMessageRanges: [{ startMessageId: 1, endMessageId: 2 }],
      sourceMilestoneIds: [],
      retryCount: 0,
      createdAt: nowIso(),
      updatedAt: nowIso(),
    })

    expect(capturedSystemPrompt).toContain("[message 1] user: message one")
    expect(capturedSystemPrompt).toContain("[message 2] assistant: message two")
    expect(capturedSystemPrompt).toContain("attachments: /tmp/spec.md")
    expect(capturedSystemPrompt).not.toContain("{{raw_messages}}")
    expect(capturedUserPrompt).toBe("请严格按上面的要求输出结果。")
  })

  it("uses the merged global primary compression prompt at runtime", async () => {
    const database = openDatabase(":memory:")
    const messageStore = new MessageStore(database)
    const historyStore = new HistoryStore(database)
    const configStore = new ConfigStore(database)
    const configService = new ConfigService(configStore)

    configStore.upsert(
      DEFAULT_WINDOW_ID,
      {
        ...DEFAULT_MEMORY_SYSTEM_CONFIG,
        rawToMilestoneCompression: {
          ...DEFAULT_MEMORY_SYSTEM_CONFIG.rawToMilestoneCompression,
          promptTemplate: "GLOBAL TEMPLATE\\n{{raw_messages}}\\n只输出 JSON。",
        },
      },
      nowIso()
    )
    configStore.upsert(
      "window-1",
      {
        ...DEFAULT_MEMORY_SYSTEM_CONFIG,
        rawToMilestoneCompression: {
          ...DEFAULT_MEMORY_SYSTEM_CONFIG.rawToMilestoneCompression,
          promptTemplate: "WINDOW TEMPLATE SHOULD NOT RUN\\n{{raw_messages}}",
        },
      },
      nowIso()
    )

    messageStore.insert({
      id: 1,
      windowId: "window-1",
      role: "user",
      kind: "chat",
      content: "message one",
      timestamp: nowIso(),
    })

    let capturedSystemPrompt = ""
    const compressionClient = {
      async compress(request: { systemPrompt: string; userPrompt: string }) {
        capturedSystemPrompt = request.systemPrompt
        return { title: "Title", summary: "Summary" }
      },
    }

    const service = new CompressionService(
      compressionClient,
      messageStore,
      historyStore,
      configStore,
      undefined,
      undefined,
      undefined,
      configService
    )

    await service.runJob({
      id: "job-global",
      windowId: "window-1",
      type: "raw_to_milestone",
      status: "pending",
      sourceMessageRanges: [{ startMessageId: 1, endMessageId: 1 }],
      sourceMilestoneIds: [],
      retryCount: 0,
      createdAt: nowIso(),
      updatedAt: nowIso(),
    })

    expect(capturedSystemPrompt).toContain("GLOBAL TEMPLATE")
    expect(capturedSystemPrompt).not.toContain("WINDOW TEMPLATE SHOULD NOT RUN")
  })

  it("passes disableThinking to direct compaction requests", async () => {
    const database = openDatabase(":memory:")
    const messageStore = new MessageStore(database)
    const historyStore = new HistoryStore(database)
    const configStore = new ConfigStore(database)

    configStore.upsert(
      "window-1",
      {
        ...configStore.get("window-1"),
        compactionRuntime: {
          enabled: true,
          targetType: "direct",
          model: "MiniMax-M2.5",
          provider: "minimax",
          hasDirectApiKey: true,
          disableThinking: true,
        },
      } as any,
      nowIso()
    )

    messageStore.insert({
      id: 1,
      windowId: "window-1",
      role: "user",
      kind: "chat",
      content: "message one",
      timestamp: nowIso(),
    })
    messageStore.insert({
      id: 2,
      windowId: "window-1",
      role: "assistant",
      kind: "chat",
      content: "message two",
      timestamp: nowIso(),
    })

    let capturedDisableThinking = false
    const compressionClient = {
      async compress(request: {
        disableThinking?: boolean
      }) {
        capturedDisableThinking = Boolean(request.disableThinking)
        return { title: "Title", summary: "Summary" }
      },
    }

    const service = new CompressionService(
      compressionClient,
      messageStore,
      historyStore,
      configStore
    )

    await service.runJob({
      id: "job-3",
      windowId: "window-1",
      type: "raw_to_milestone",
      status: "pending",
      sourceMessageRanges: [{ startMessageId: 1, endMessageId: 2 }],
      sourceMilestoneIds: [],
      retryCount: 0,
      createdAt: nowIso(),
      updatedAt: nowIso(),
    })

    expect(capturedDisableThinking).toBe(true)
  })
})
