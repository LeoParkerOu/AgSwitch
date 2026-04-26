import { beforeEach, describe, expect, it, vi } from "vitest"
import type * as vscode from "vscode"
import { handleConversationCommand, type ConversationSelectionState } from "./workbench-command-router"

const mockApp = {
  services: {
    windowRuntime: {
      createAgent: vi.fn(() => ({ instanceId: "agent-2" })),
      updateAgent: vi.fn(),
      deleteAgent: vi.fn(),
      createConversation: vi.fn(() => ({ windowId: "window-2" })),
      getConversationProjectPath: vi.fn(() => "/workspace/project-a"),
      listResumeConversations: vi.fn(() => [{ windowId: "window-2" }]),
      deleteConversation: vi.fn(),
      renameConversation: vi.fn(),
      appendChatMessage: vi.fn(),
      saveAccount: vi.fn(() => ({ accountId: "account-1", displayName: "Claude CLI" })),
      deleteAccount: vi.fn(),
      updateMemorySettings: vi.fn(),
      bootstrapWindow: vi.fn(),
    },
    cliAgent: {
      buildFinalPrompt: vi.fn(() => "FINAL PROMPT"),
    },
    config: {
      getWindowConfig: vi.fn(() => ({
        primaryCompressionProfileId: "primary",
      })),
      saveCompressionProfile: vi.fn(),
      setPrimaryCompressionProfile: vi.fn(),
      deleteCompressionProfile: vi.fn(),
    },
    project: {
      listResumeConversations: vi.fn(() => [{ windowId: "window-2" }]),
    },
  },
}

vi.mock("../core/app/plugin-app", () => ({
  getOrCreatePluginApp: vi.fn(() => mockApp),
}))

vi.mock("vscode", () => ({
  workspace: {
    workspaceFolders: [
      {
        uri: {
          fsPath: "/workspace/project-a",
        },
      },
    ],
  },
}))

describe("conversation-command-router", () => {
  const context = {} as vscode.ExtensionContext
  const baseSelection: ConversationSelectionState = {
    currentWindowId: "window-1",
    currentAgentId: "agent-1",
  }

  beforeEach(() => {
    vi.clearAllMocks()
    mockApp.services.windowRuntime.createAgent.mockReturnValue({ instanceId: "agent-2" })
    mockApp.services.windowRuntime.createConversation.mockReturnValue({ windowId: "window-2" })
    mockApp.services.windowRuntime.listResumeConversations.mockReturnValue([{ windowId: "window-2" }])
    mockApp.services.windowRuntime.saveAccount.mockReturnValue({
      accountId: "account-1",
      displayName: "Claude CLI",
    })
  })

  it("updates selection when creating an agent", async () => {
    const result = await handleConversationCommand(context, baseSelection, {
      type: "agent/create",
      payload: {
        name: "Architect",
        connectionKind: "cli",
        accountId: "account-1",
        description: "Architecture agent",
      },
    })

    expect(mockApp.services.windowRuntime.createAgent).toHaveBeenCalledWith({
      windowId: "window-1",
      name: "Architect",
      connectionKind: "cli",
      accountId: "account-1",
      description: "Architecture agent",
    })
    expect(result.selection.currentAgentId).toBe("agent-2")
    expect(result.selection.currentWindowId).toBe("window-1")
    expect(result.shouldRefresh).toBe(true)
  })

  it("switches to the new conversation when creating one", async () => {
    const result = await handleConversationCommand(context, baseSelection, {
      type: "conversation/create",
      payload: { title: "Fresh Thread" },
    })

    expect(mockApp.services.windowRuntime.createConversation).toHaveBeenCalledWith(
      "Fresh Thread",
      "/workspace/project-a"
    )
    expect(result.selection).toEqual({
      currentWindowId: "window-2",
      currentAgentId: undefined,
    })
    expect(result.shouldRefresh).toBe(true)
    expect(mockApp.services.windowRuntime.deleteConversation).not.toHaveBeenCalled()
  })

  it("selects the requested saved conversation without mutating it in-place", async () => {
    const result = await handleConversationCommand(context, baseSelection, {
      type: "conversation/select",
      payload: { windowId: "window-9", source: "resume" },
    })

    expect(result.selection).toEqual({
      currentWindowId: "window-9",
      currentAgentId: undefined,
    })
    expect(result.shouldRefresh).toBe(true)
  })

  it("falls back to another conversation after deleting the current one", async () => {
    const result = await handleConversationCommand(context, baseSelection, {
      type: "conversation/delete",
      payload: { windowId: "window-1" },
    })

    expect(mockApp.services.windowRuntime.deleteConversation).toHaveBeenCalledWith("window-1")
    expect(result.selection).toEqual({
      currentWindowId: "window-2",
      currentAgentId: undefined,
    })
    expect(result.shouldRefresh).toBe(true)
  })

  it("persists memory settings against the current window", async () => {
    const result = await handleConversationCommand(context, baseSelection, {
      type: "memory/updateSettings",
      payload: {
        historyRawBatchSize: 12,
        progressionCompactionThreshold: 6,
      },
    })

    expect(mockApp.services.windowRuntime.updateMemorySettings).toHaveBeenCalledWith({
      windowId: "window-1",
      historyRawBatchSize: 12,
      progressionCompactionThreshold: 6,
    })
    expect(result.selection).toEqual(baseSelection)
    expect(result.shouldRefresh).toBe(true)
  })

  it("returns a simple account saved event after connecting an account", async () => {
    const result = await handleConversationCommand(context, {
      currentWindowId: "window-1",
      currentAgentId: undefined,
    }, {
      type: "account/save",
      payload: {
        provider: "claude",
        connectionKind: "cli",
        displayName: "Claude CLI",
        credentialValue: "",
      },
    })

    expect(mockApp.services.windowRuntime.saveAccount).toHaveBeenCalledWith({
      provider: "claude",
      connectionKind: "cli",
      displayName: "Claude CLI",
      credentialValue: "",
    })
    expect(result.shouldRefresh).toBe(true)
    expect(result.extraEvent).toEqual({
      type: "account/saved",
      payload: {
        accountId: "account-1",
        displayName: "Claude CLI",
      },
    })
  })

  it("builds the final-send preview without mutating stored conversation state", async () => {
    const result = await handleConversationCommand(context, baseSelection, {
      type: "chat/buildFinalSendPreview",
      payload: {
        content: "raw draft",
        attachments: [{ path: "/tmp/a.md", name: "a.md", kind: "file" }],
      },
    })

    expect(mockApp.services.cliAgent.buildFinalPrompt).toHaveBeenCalledWith(
      "window-1",
      "agent-1",
      "raw draft",
      [{ path: "/tmp/a.md", name: "a.md", kind: "file" }]
    )
    expect(result.shouldRefresh).toBe(false)
    expect(result.extraEvent).toEqual({
      type: "chat/finalSendPreviewReady",
      payload: { content: "FINAL PROMPT" },
    })
  })
})
