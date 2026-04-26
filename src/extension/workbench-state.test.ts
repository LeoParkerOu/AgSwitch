import { beforeEach, describe, expect, it, vi } from "vitest"
import type * as vscode from "vscode"
import { buildConversationState } from "./workbench-state"

const mockApp = {
  stores: {
    messages: {
      listByWindow: vi.fn(() => []),
    },
  },
  services: {
    windowRuntime: {
      inspectWindow: vi.fn(() => ({
        windowId: "window-1",
        title: "Untitled",
        agents: [],
      })),
      bootstrapWindow: vi.fn(),
      getConversationProjectPath: vi.fn(() => "/workspace/project-a"),
      createAgent: vi.fn(() => ({ instanceId: "agent-1" })),
      listResumeConversations: vi.fn(() => []),
      listAccounts: vi.fn(async () => [
        {
          accountId: "acct-cli",
          provider: "claude",
          connectionKind: "cli",
          displayName: "Claude CLI",
          credentialKind: "token",
          credentialValue: "",
          isDefault: true,
          createdAt: "2026-04-23T00:00:00.000Z",
          updatedAt: "2026-04-23T00:00:00.000Z",
        },
      ]),
      checkCli: vi.fn(() => "installed_authenticated"),
    },
    config: {
      getWindowConfig: vi.fn(() => ({
        language: "en",
        primaryRawToMilestoneProfileId: "primary",
        primaryCompressionProfileId: "primary",
        historyRawBatchSize: 10,
        progressionCompactionThreshold: 10,
        memoryInjection: { promptTemplate: "Memory\n{{memory_context}}\n\nRequest\n{{current_user_request}}" },
      })),
      getLanguage: vi.fn(() => "en"),
      getDefaultAppearance: vi.fn(() => ({
        skin: "dark",
        density: "comfortable",
        fontSize: "medium",
      })),
      getWindowAppearancePreference: vi.fn(() => ({})),
      getResolvedAppearance: vi.fn(() => ({
        skin: "dark",
        density: "comfortable",
        fontSize: "medium",
      })),
      listCompressionProfiles: vi.fn(() => []),
      getPrimaryCompressionProfile: vi.fn(() => null),
      getProgressionCompression: vi.fn(() => null),
      getCompactionRuntimeState: vi.fn(async () => ({ targetType: "direct", model: "default-cheap-model", provider: "default", hasDirectApiKey: false })),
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

describe("buildConversationState", () => {
  const context = {} as vscode.ExtensionContext

  beforeEach(() => {
    vi.clearAllMocks()
    mockApp.services.windowRuntime.inspectWindow
      .mockReturnValueOnce({
        windowId: "window-1",
        title: "Untitled",
        agents: [],
      } as any)
      .mockReturnValue({
        windowId: "window-1",
        title: "Untitled",
        agents: [
          {
            instanceId: "agent-1",
            provider: "claude",
            connectionKind: "cli",
            roleLabel: "Claude Agent",
            displayName: "Claude Agent",
            accountId: "acct-cli",
            accountName: "Claude CLI",
          },
        ],
      } as any)
    mockApp.services.windowRuntime.getConversationProjectPath.mockReturnValue("/workspace/project-a")
  })

  it("hydrates CLI accounts with cliStatus and auto-creates a default agent when the default account is ready", async () => {
    const state = await buildConversationState(context, "window-1")

    expect(mockApp.services.windowRuntime.inspectWindow).toHaveBeenCalledWith("window-1")
    expect(mockApp.services.windowRuntime.checkCli).toHaveBeenCalledWith("claude")
    expect(mockApp.services.windowRuntime.createAgent).toHaveBeenCalledWith({
      windowId: "window-1",
      name: "Claude Agent",
      connectionKind: "cli",
      accountId: "acct-cli",
    })
    expect(state.snapshot.agents).toHaveLength(1)
    expect(state.accounts).toEqual([
      expect.objectContaining({
        accountId: "acct-cli",
        provider: "claude",
        connectionKind: "cli",
        cliStatus: "installed_authenticated",
        credentialValue: "",
      }),
    ])
    expect(state.cliProviders.map((provider) => provider.id)).toEqual([
      "claudecode-cli",
      "codex-cli",
      "copilot-cli",
      "gemini-cli",
      "opencode-cli",
    ])
  })

  it("does not auto-create a default agent when the default CLI account is not authenticated", async () => {
    mockApp.services.windowRuntime.checkCli.mockReturnValue("installed_not_authenticated")
    mockApp.services.windowRuntime.inspectWindow.mockReturnValue({
      windowId: "window-1",
      title: "Untitled",
      agents: [],
    } as any)

    const state = await buildConversationState(context, "window-1")

    expect(mockApp.services.windowRuntime.createAgent).not.toHaveBeenCalled()
    expect(state.snapshot.agents).toHaveLength(0)
    expect(state.accounts[0]).toEqual(
      expect.objectContaining({
        accountId: "acct-cli",
        cliStatus: "installed_not_authenticated",
      })
    )
  })

  it("auto-creates a default agent from a usable default CLI account", async () => {
    mockApp.services.windowRuntime.listAccounts.mockResolvedValueOnce([
      {
        accountId: "acct-api",
        provider: "claude",
        connectionKind: "cli",
        displayName: "Claude CLI",
        credentialKind: "token",
        credentialValue: "",
        isDefault: true,
        createdAt: "2026-04-23T00:00:00.000Z",
        updatedAt: "2026-04-23T00:00:00.000Z",
      },
    ])
    mockApp.services.windowRuntime.inspectWindow.mockReset()
    mockApp.services.windowRuntime.inspectWindow
      .mockReturnValueOnce({
        windowId: "window-1",
        title: "Untitled",
        agents: [],
      } as any)
      .mockReturnValue({
        windowId: "window-1",
        title: "Untitled",
        agents: [
          {
            instanceId: "agent-api-1",
            provider: "claude",
            connectionKind: "cli",
            roleLabel: "Claude Agent",
            displayName: "Claude Agent",
            accountId: "acct-api",
            accountName: "Claude CLI",
          },
        ],
      } as any)
    mockApp.services.windowRuntime.checkCli.mockReturnValue("installed_authenticated")

    const state = await buildConversationState(context, "window-1")

    expect(mockApp.services.windowRuntime.createAgent).toHaveBeenCalledWith({
      windowId: "window-1",
      name: "Claude Agent",
      connectionKind: "cli",
      accountId: "acct-api",
    })
    expect(state.snapshot.agents).toHaveLength(1)
    expect(state.accounts[0]).toEqual(
      expect.objectContaining({
        accountId: "acct-api",
        connectionKind: "cli",
        cliStatus: "installed_authenticated",
      })
    )
  })

})
