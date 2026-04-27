import { beforeEach, describe, expect, it, vi } from "vitest"

function createMockPanel() {
  let disposeHandler: (() => void) | undefined
  let messageHandler: ((message: unknown) => void | Promise<void>) | undefined

  return {
    title: "Untitled",
    visible: false,
    reveal: vi.fn(function (this: { visible: boolean }) {
      this.visible = true
    }),
    dispose: vi.fn(function () {
      disposeHandler?.()
    }),
    onDidDispose: vi.fn((handler: () => void) => {
      disposeHandler = handler
      return { dispose: vi.fn() }
    }),
    webview: {
      html: "",
      postMessage: vi.fn(async () => true),
      onDidReceiveMessage: vi.fn((handler: (message: unknown) => void | Promise<void>) => {
        messageHandler = handler
        return { dispose: vi.fn() }
      }),
    },
    __messageHandler: () => messageHandler,
  }
}

describe("ConversationTabPanel.open", () => {
  beforeEach(() => {
    vi.resetModules()
  })

  it("reuses the existing panel for the same conversation id", async () => {
    const createWebviewPanel = vi.fn(() => createMockPanel())

    vi.doMock("vscode", () => ({
      ViewColumn: { One: 1 },
      window: {
        createWebviewPanel,
      },
    }))

    vi.doMock("./workbench-state", () => ({
      ensureConversationRecord: vi.fn(() => "window-1"),
      buildConversationState: vi.fn(
        async (
          _context: unknown,
          currentWindowId: string,
          _currentAgentId?: string,
          initialScrollMode?: "bottom"
        ) => ({
          currentWindowId,
          initialScrollMode,
          snapshot: { title: currentWindowId === "window-1" ? "Alpha" : "Beta", agents: [] },
          messages: [],
          resumeConversations: [],
          accounts: [],
          memory: {
            config: {},
            primaryProfile: {},
            progressionCompression: {},
            compactionRuntime: {},
            profiles: [],
            defaults: {
              rawToMilestonePromptTemplate: "",
              milestoneToProgressionPromptTemplate: "",
              memoryInjectionPromptTemplate: "",
            },
          },
        })
      ),
    }))

    vi.doMock("./workbench-command-router", () => ({
      handleConversationCommand: vi.fn(),
    }))

    const { ConversationTabPanel } = await import("./workbench-panel")
    const context = { subscriptions: [] } as any

    ConversationTabPanel.open(context, { windowId: "window-1" })
    await Promise.resolve()
    ConversationTabPanel.open(context, { windowId: "window-1" })
    await Promise.resolve()

    expect(createWebviewPanel).toHaveBeenCalledTimes(1)
    const firstPanel = createWebviewPanel.mock.results[0]?.value
    expect(firstPanel.reveal).toHaveBeenCalledTimes(1)
  })

  it("reveals an existing visible panel instead of creating a new one when no conversation id is provided", async () => {
    const createWebviewPanel = vi.fn(() => createMockPanel())

    vi.doMock("vscode", () => ({
      ViewColumn: { One: 1 },
      window: {
        createWebviewPanel,
      },
    }))

    vi.doMock("./workbench-state", () => ({
      ensureConversationRecord: vi.fn(() => "window-1"),
      buildConversationState: vi.fn(async (_context: unknown, currentWindowId: string) => ({
        currentWindowId,
        snapshot: { title: "Untitled", agents: [] },
        messages: [],
        resumeConversations: [],
        accounts: [],
        memory: {
          config: {},
          primaryProfile: {},
          progressionCompression: {},
          compactionRuntime: {},
          profiles: [],
          defaults: {
            rawToMilestonePromptTemplate: "",
            milestoneToProgressionPromptTemplate: "",
            memoryInjectionPromptTemplate: "",
          },
        },
      })),
    }))

    vi.doMock("./workbench-command-router", () => ({
      handleConversationCommand: vi.fn(),
    }))

    const { ConversationTabPanel } = await import("./workbench-panel")
    const context = { subscriptions: [] } as any

    ConversationTabPanel.open(context, { windowId: "window-1" })
    await Promise.resolve()

    const firstPanel = createWebviewPanel.mock.results[0]?.value
    firstPanel.visible = true

    ConversationTabPanel.open(context)
    await Promise.resolve()

    expect(createWebviewPanel).toHaveBeenCalledTimes(1)
    expect(firstPanel.reveal).toHaveBeenCalledTimes(1)
  })

  it("opens a new plugin tab when conversation/create is triggered", async () => {
    const createWebviewPanel = vi.fn(() => createMockPanel())
    const handleConversationCommand = vi.fn(async () => ({
      selection: {
        currentWindowId: "window-2",
        currentAgentId: undefined,
      },
      shouldRefresh: true,
    }))

    vi.doMock("vscode", () => ({
      ViewColumn: { One: 1 },
      window: {
        createWebviewPanel,
      },
    }))

    vi.doMock("./workbench-state", () => ({
      ensureConversationRecord: vi.fn(() => "window-1"),
      buildConversationState: vi.fn(
        async (
          _context: unknown,
          currentWindowId: string,
          _currentAgentId?: string,
          initialScrollMode?: "bottom"
        ) => ({
          currentWindowId,
          initialScrollMode,
          snapshot: { title: currentWindowId === "window-1" ? "Alpha" : "Beta", agents: [] },
          messages: [],
          resumeConversations: [],
          accounts: [],
          memory: {
            config: {},
            primaryProfile: {},
            progressionCompression: {},
            compactionRuntime: {},
            profiles: [],
            defaults: {
              rawToMilestonePromptTemplate: "",
              milestoneToProgressionPromptTemplate: "",
              memoryInjectionPromptTemplate: "",
            },
          },
        })
      ),
    }))

    vi.doMock("./workbench-command-router", () => ({
      handleConversationCommand,
    }))

    const { ConversationTabPanel } = await import("./workbench-panel")
    const context = { subscriptions: [] } as any

    ConversationTabPanel.open(context, { windowId: "window-1" })
    await Promise.resolve()

    const firstPanel = createWebviewPanel.mock.results[0]?.value
    const messageHandler = firstPanel.__messageHandler()
    await messageHandler?.({ type: "conversation/create", payload: {} })
    await Promise.resolve()

    expect(createWebviewPanel).toHaveBeenCalledTimes(2)
  })

  it("opens a new plugin tab when conversation/branchFromMessage is triggered", async () => {
    const createWebviewPanel = vi.fn(() => createMockPanel())
    const handleConversationCommand = vi.fn(async () => ({
      selection: {
        currentWindowId: "window-branch",
        currentAgentId: "agent-branch",
      },
      shouldRefresh: true,
    }))

    vi.doMock("vscode", () => ({
      ViewColumn: { One: 1 },
      window: {
        createWebviewPanel,
      },
    }))

    vi.doMock("./workbench-state", () => ({
      ensureConversationRecord: vi.fn(() => "window-1"),
      buildConversationState: vi.fn(
        async (
          _context: unknown,
          currentWindowId: string,
          _currentAgentId?: string,
          initialScrollMode?: "bottom"
        ) => ({
          currentWindowId,
          initialScrollMode,
          snapshot: { title: currentWindowId === "window-1" ? "Alpha" : "Branched", agents: [] },
          messages: [],
          resumeConversations: [],
          accounts: [],
          memory: {
            config: {},
            primaryProfile: {},
            progressionCompression: {},
            compactionRuntime: {},
            profiles: [],
            defaults: {
              rawToMilestonePromptTemplate: "",
              milestoneToProgressionPromptTemplate: "",
              memoryInjectionPromptTemplate: "",
            },
          },
        })
      ),
    }))

    vi.doMock("./workbench-command-router", () => ({
      handleConversationCommand,
    }))

    const { ConversationTabPanel } = await import("./workbench-panel")
    const context = { subscriptions: [] } as any

    ConversationTabPanel.open(context, { windowId: "window-1" })
    await Promise.resolve()

    const firstPanel = createWebviewPanel.mock.results[0]?.value
    const messageHandler = firstPanel.__messageHandler()
    await messageHandler?.({
      type: "conversation/branchFromMessage",
      payload: { messageId: 4, instanceId: "agent-source" },
    })
    await Promise.resolve()

    expect(createWebviewPanel).toHaveBeenCalledTimes(2)
    expect(handleConversationCommand).toHaveBeenCalled()
  })

  it("switches the current plugin tab to another saved conversation without opening a new tab", async () => {
    const createWebviewPanel = vi.fn(() => createMockPanel())
    const handleConversationCommand = vi.fn(async (_context: unknown, selection: { currentWindowId: string }, message: { type: string; payload?: { windowId?: string } }) => ({
      selection: {
        currentWindowId:
          message.type === "conversation/select" && message.payload?.windowId
            ? message.payload.windowId
            : selection.currentWindowId,
        currentAgentId: undefined,
      },
      shouldRefresh: true,
    }))

    vi.doMock("vscode", () => ({
      ViewColumn: { One: 1 },
      window: {
        createWebviewPanel,
      },
    }))

    vi.doMock("./workbench-state", () => ({
      ensureConversationRecord: vi.fn(() => "window-1"),
      buildConversationState: vi.fn(
        async (
          _context: unknown,
          currentWindowId: string,
          _currentAgentId?: string,
          initialScrollMode?: "bottom"
        ) => ({
          currentWindowId,
          initialScrollMode,
          snapshot: { title: currentWindowId === "window-1" ? "Alpha" : "Beta", agents: [] },
          messages: [],
          resumeConversations: [],
          accounts: [],
          memory: {
            config: {},
            primaryProfile: {},
            progressionCompression: {},
            compactionRuntime: {},
            profiles: [],
            defaults: {
              rawToMilestonePromptTemplate: "",
              milestoneToProgressionPromptTemplate: "",
              memoryInjectionPromptTemplate: "",
            },
          },
        })
      ),
    }))

    vi.doMock("./workbench-command-router", () => ({
      handleConversationCommand,
    }))

    const { ConversationTabPanel } = await import("./workbench-panel")
    const context = { subscriptions: [] } as any

    ConversationTabPanel.open(context, { windowId: "window-1" })
    await Promise.resolve()
    ConversationTabPanel.open(context, { windowId: "window-2" })
    await Promise.resolve()

    const firstPanel = createWebviewPanel.mock.results[0]?.value
    const messageHandler = firstPanel.__messageHandler()
    await messageHandler?.({ type: "conversation/select", payload: { windowId: "window-2", source: "resume" } })
    await Promise.resolve()

    expect(createWebviewPanel).toHaveBeenCalledTimes(2)
    const lastPostMessageCall = firstPanel.webview.postMessage.mock.calls.at(-1)?.[0]
    expect(lastPostMessageCall).toMatchObject({
      type: "state/bootstrap",
      payload: {
        currentWindowId: "window-2",
        initialScrollMode: "bottom",
      },
    })
  })

  it("reopens the current saved conversation at the bottom when conversation/select targets the same conversation from resume", async () => {
    const createWebviewPanel = vi.fn(() => createMockPanel())
    const buildConversationState = vi.fn(async (_context: unknown, currentWindowId: string, _currentAgentId?: string, initialScrollMode?: "bottom") => ({
      currentWindowId,
      initialScrollMode,
      snapshot: { title: "Alpha", agents: [] },
      messages: [],
      resumeConversations: [],
      accounts: [],
      memory: {
        config: {},
        primaryProfile: {},
        progressionCompression: {},
        compactionRuntime: {},
        profiles: [],
        defaults: {
          rawToMilestonePromptTemplate: "",
          milestoneToProgressionPromptTemplate: "",
          memoryInjectionPromptTemplate: "",
        },
      },
    }))
    const handleConversationCommand = vi.fn(async () => ({
      selection: {
        currentWindowId: "window-1",
        currentAgentId: undefined,
      },
      shouldRefresh: true,
    }))

    vi.doMock("vscode", () => ({
      ViewColumn: { One: 1 },
      window: {
        createWebviewPanel,
      },
    }))

    vi.doMock("./workbench-state", () => ({
      ensureConversationRecord: vi.fn(() => "window-1"),
      buildConversationState,
    }))

    vi.doMock("./workbench-command-router", () => ({
      handleConversationCommand,
    }))

    const { ConversationTabPanel } = await import("./workbench-panel")
    const context = { subscriptions: [] } as any

    ConversationTabPanel.open(context, { windowId: "window-1" })
    await Promise.resolve()

    const firstPanel = createWebviewPanel.mock.results[0]?.value
    const messageHandler = firstPanel.__messageHandler()
    await messageHandler?.({ type: "conversation/select", payload: { windowId: "window-1", source: "resume" } })
    await Promise.resolve()

    const lastPostMessageCall = firstPanel.webview.postMessage.mock.calls.at(-1)?.[0]
    expect(lastPostMessageCall).toMatchObject({
      type: "state/bootstrap",
      payload: {
        currentWindowId: "window-1",
        initialScrollMode: "bottom",
      },
    })
  })

  it("keeps the current plugin tab open and switches to the fallback conversation when deleting the current conversation", async () => {
    const createWebviewPanel = vi.fn(() => createMockPanel())
    const handleConversationCommand = vi.fn(async () => ({
      selection: {
        currentWindowId: "window-2",
        currentAgentId: undefined,
      },
      shouldRefresh: true,
    }))

    vi.doMock("vscode", () => ({
      ViewColumn: { One: 1 },
      window: {
        createWebviewPanel,
      },
    }))

    vi.doMock("./workbench-state", () => ({
      ensureConversationRecord: vi.fn(() => "window-2"),
      buildConversationState: vi.fn(async (_context: unknown, currentWindowId: string) => ({
        currentWindowId,
        snapshot: { title: currentWindowId === "window-1" ? "Alpha" : "Beta", agents: [] },
        messages: [],
        resumeConversations: [],
        accounts: [],
        memory: {
          config: {},
          primaryProfile: {},
          progressionCompression: {},
          compactionRuntime: {},
          profiles: [],
          defaults: {
            rawToMilestonePromptTemplate: "",
            milestoneToProgressionPromptTemplate: "",
            memoryInjectionPromptTemplate: "",
          },
        },
      })),
    }))

    vi.doMock("./workbench-command-router", () => ({
      handleConversationCommand,
    }))

    const { ConversationTabPanel } = await import("./workbench-panel")
    const context = { subscriptions: [] } as any

    ConversationTabPanel.open(context, { windowId: "window-1" })
    await Promise.resolve()

    const firstPanel = createWebviewPanel.mock.results[0]?.value
    const messageHandler = firstPanel.__messageHandler()
    await messageHandler?.({ type: "conversation/delete", payload: { windowId: "window-1" } })
    await Promise.resolve()

    expect(firstPanel.dispose).not.toHaveBeenCalled()
    expect(createWebviewPanel).toHaveBeenCalledTimes(1)
    const lastPostMessageCall = firstPanel.webview.postMessage.mock.calls.at(-1)?.[0]
    expect(lastPostMessageCall).toMatchObject({
      type: "state/bootstrap",
      payload: {
        currentWindowId: "window-2",
      },
    })
  })

  it("keeps the current plugin tab open when deleting a different conversation", async () => {
    const createWebviewPanel = vi.fn(() => createMockPanel())
    const handleConversationCommand = vi.fn(async () => ({
      selection: {
        currentWindowId: "window-1",
        currentAgentId: undefined,
      },
      shouldRefresh: true,
    }))

    vi.doMock("vscode", () => ({
      ViewColumn: { One: 1 },
      window: {
        createWebviewPanel,
      },
    }))

    vi.doMock("./workbench-state", () => ({
      ensureConversationRecord: vi.fn(() => "window-1"),
      buildConversationState: vi.fn(async (_context: unknown, currentWindowId: string) => ({
        currentWindowId,
        snapshot: { title: "Alpha", agents: [] },
        messages: [],
        resumeConversations: [],
        accounts: [],
        memory: {
          config: {},
          primaryProfile: {},
          progressionCompression: {},
          compactionRuntime: {},
          profiles: [],
          defaults: {
            rawToMilestonePromptTemplate: "",
            milestoneToProgressionPromptTemplate: "",
            memoryInjectionPromptTemplate: "",
          },
        },
      })),
    }))

    vi.doMock("./workbench-command-router", () => ({
      handleConversationCommand,
    }))

    const { ConversationTabPanel } = await import("./workbench-panel")
    const context = { subscriptions: [] } as any

    ConversationTabPanel.open(context, { windowId: "window-1" })
    await Promise.resolve()

    const firstPanel = createWebviewPanel.mock.results[0]?.value
    const messageHandler = firstPanel.__messageHandler()
    await messageHandler?.({ type: "conversation/delete", payload: { windowId: "window-9" } })
    await Promise.resolve()

    expect(firstPanel.dispose).not.toHaveBeenCalled()
    expect(createWebviewPanel).toHaveBeenCalledTimes(1)
  })

  it("does not force bottom scroll when selecting the current conversation outside resume", async () => {
    const createWebviewPanel = vi.fn(() => createMockPanel())
    const buildConversationState = vi.fn(async (_context: unknown, currentWindowId: string, _currentAgentId?: string, initialScrollMode?: "bottom") => ({
      currentWindowId,
      initialScrollMode,
      snapshot: { title: "Alpha", agents: [] },
      messages: [],
      resumeConversations: [],
      accounts: [],
      memory: {
        config: {},
        primaryProfile: {},
        progressionCompression: {},
        compactionRuntime: {},
        profiles: [],
        defaults: {
          rawToMilestonePromptTemplate: "",
          milestoneToProgressionPromptTemplate: "",
          memoryInjectionPromptTemplate: "",
        },
      },
    }))
    const handleConversationCommand = vi.fn(async () => ({
      selection: {
        currentWindowId: "window-1",
        currentAgentId: undefined,
      },
      shouldRefresh: true,
    }))

    vi.doMock("vscode", () => ({
      ViewColumn: { One: 1 },
      window: {
        createWebviewPanel,
      },
    }))

    vi.doMock("./workbench-state", () => ({
      ensureConversationRecord: vi.fn(() => "window-1"),
      buildConversationState,
    }))

    vi.doMock("./workbench-command-router", () => ({
      handleConversationCommand,
    }))

    const { ConversationTabPanel } = await import("./workbench-panel")
    const context = { subscriptions: [] } as any

    ConversationTabPanel.open(context, { windowId: "window-1" })
    await Promise.resolve()

    const firstPanel = createWebviewPanel.mock.results[0]?.value
    const messageHandler = firstPanel.__messageHandler()
    await messageHandler?.({ type: "conversation/select", payload: { windowId: "window-1" } })
    await Promise.resolve()

    const lastPostMessageCall = firstPanel.webview.postMessage.mock.calls.at(-1)?.[0]
    expect(lastPostMessageCall).toMatchObject({
      type: "state/bootstrap",
      payload: {
        currentWindowId: "window-1",
      },
    })
    expect(lastPostMessageCall.payload.initialScrollMode).toBeUndefined()
  })

  it("updates panel registration after switching the current plugin tab to another saved conversation", async () => {
    const createWebviewPanel = vi.fn(() => createMockPanel())
    const handleConversationCommand = vi.fn(async (_context: unknown, selection: { currentWindowId: string }, message: { type: string; payload?: { windowId?: string } }) => ({
      selection: {
        currentWindowId:
          message.type === "conversation/select" && message.payload?.windowId
            ? message.payload.windowId
            : selection.currentWindowId,
        currentAgentId: undefined,
      },
      shouldRefresh: true,
    }))

    vi.doMock("vscode", () => ({
      ViewColumn: { One: 1 },
      window: {
        createWebviewPanel,
      },
    }))

    vi.doMock("./workbench-state", () => ({
      ensureConversationRecord: vi.fn(() => "window-1"),
      buildConversationState: vi.fn(
        async (
          _context: unknown,
          currentWindowId: string,
          _currentAgentId?: string,
          initialScrollMode?: "bottom"
        ) => ({
          currentWindowId,
          initialScrollMode,
          snapshot: { title: currentWindowId, agents: [] },
          messages: [],
          resumeConversations: [],
          accounts: [],
          memory: {
            config: {},
            primaryProfile: {},
            progressionCompression: {},
            compactionRuntime: {},
            profiles: [],
            defaults: {
              rawToMilestonePromptTemplate: "",
              milestoneToProgressionPromptTemplate: "",
              memoryInjectionPromptTemplate: "",
            },
          },
        })
      ),
    }))

    vi.doMock("./workbench-command-router", () => ({
      handleConversationCommand,
    }))

    const { ConversationTabPanel } = await import("./workbench-panel")
    const context = { subscriptions: [] } as any

    ConversationTabPanel.open(context, { windowId: "window-1" })
    await Promise.resolve()

    const firstPanel = createWebviewPanel.mock.results[0]?.value
    const messageHandler = firstPanel.__messageHandler()
    await messageHandler?.({ type: "conversation/select", payload: { windowId: "window-2", source: "resume" } })
    await Promise.resolve()

    ConversationTabPanel.open(context, { windowId: "window-2" })
    await Promise.resolve()

    expect(createWebviewPanel).toHaveBeenCalledTimes(1)
    expect(firstPanel.reveal).toHaveBeenCalledTimes(1)

    ConversationTabPanel.open(context, { windowId: "window-1" })
    await Promise.resolve()

    expect(createWebviewPanel).toHaveBeenCalledTimes(2)
  })

  it("updates panel registration after switching the current plugin tab to a fallback conversation on delete", async () => {
    const createWebviewPanel = vi.fn(() => createMockPanel())
    const handleConversationCommand = vi.fn(async () => ({
      selection: {
        currentWindowId: "window-2",
        currentAgentId: undefined,
      },
      shouldRefresh: true,
    }))

    vi.doMock("vscode", () => ({
      ViewColumn: { One: 1 },
      window: {
        createWebviewPanel,
      },
    }))

    vi.doMock("./workbench-state", () => ({
      ensureConversationRecord: vi.fn(() => "window-2"),
      buildConversationState: vi.fn(
        async (
          _context: unknown,
          currentWindowId: string,
          _currentAgentId?: string,
          initialScrollMode?: "bottom"
        ) => ({
          currentWindowId,
          initialScrollMode,
          snapshot: { title: currentWindowId, agents: [] },
          messages: [],
          resumeConversations: [],
          accounts: [],
          memory: {
            config: {},
            primaryProfile: {},
            progressionCompression: {},
            compactionRuntime: {},
            profiles: [],
            defaults: {
              rawToMilestonePromptTemplate: "",
              milestoneToProgressionPromptTemplate: "",
              memoryInjectionPromptTemplate: "",
            },
          },
        })
      ),
    }))

    vi.doMock("./workbench-command-router", () => ({
      handleConversationCommand,
    }))

    const { ConversationTabPanel } = await import("./workbench-panel")
    const context = { subscriptions: [] } as any

    ConversationTabPanel.open(context, { windowId: "window-1" })
    await Promise.resolve()

    const firstPanel = createWebviewPanel.mock.results[0]?.value
    const messageHandler = firstPanel.__messageHandler()
    await messageHandler?.({ type: "conversation/delete", payload: { windowId: "window-1" } })
    await Promise.resolve()

    ConversationTabPanel.open(context, { windowId: "window-2" })
    await Promise.resolve()

    expect(createWebviewPanel).toHaveBeenCalledTimes(1)
    expect(firstPanel.reveal).toHaveBeenCalledTimes(1)

    ConversationTabPanel.open(context, { windowId: "window-1" })
    await Promise.resolve()

    expect(createWebviewPanel).toHaveBeenCalledTimes(2)
  })

  it("keeps both plugin tabs valid when two instances point to the same saved conversation", async () => {
    const createWebviewPanel = vi.fn(() => createMockPanel())
    const handleConversationCommand = vi.fn(async (_context: unknown, selection: { currentWindowId: string }, message: { type: string; payload?: { windowId?: string } }) => ({
      selection: {
        currentWindowId:
          message.type === "conversation/select" && message.payload?.windowId
            ? message.payload.windowId
            : selection.currentWindowId,
        currentAgentId: undefined,
      },
      shouldRefresh: true,
    }))

    vi.doMock("vscode", () => ({
      ViewColumn: { One: 1 },
      window: {
        createWebviewPanel,
      },
    }))

    vi.doMock("./workbench-state", () => ({
      ensureConversationRecord: vi.fn(() => "window-1"),
      buildConversationState: vi.fn(
        async (
          _context: unknown,
          currentWindowId: string,
          _currentAgentId?: string,
          initialScrollMode?: "bottom"
        ) => ({
          currentWindowId,
          initialScrollMode,
          snapshot: { title: currentWindowId, agents: [] },
          messages: [],
          resumeConversations: [],
          accounts: [],
          memory: {
            config: {},
            primaryProfile: {},
            progressionCompression: {},
            compactionRuntime: {},
            profiles: [],
            defaults: {
              rawToMilestonePromptTemplate: "",
              milestoneToProgressionPromptTemplate: "",
              memoryInjectionPromptTemplate: "",
            },
          },
        })
      ),
    }))

    vi.doMock("./workbench-command-router", () => ({
      handleConversationCommand,
    }))

    const { ConversationTabPanel } = await import("./workbench-panel")
    const context = { subscriptions: [] } as any

    ConversationTabPanel.open(context, { windowId: "window-1" })
    await Promise.resolve()
    ConversationTabPanel.open(context, { windowId: "window-3" })
    await Promise.resolve()

    const firstPanel = createWebviewPanel.mock.results[0]?.value
    const secondPanel = createWebviewPanel.mock.results[1]?.value

    await firstPanel.__messageHandler()?.({ type: "conversation/select", payload: { windowId: "window-2", source: "resume" } })
    await Promise.resolve()
    await secondPanel.__messageHandler()?.({ type: "conversation/select", payload: { windowId: "window-2", source: "resume" } })
    await Promise.resolve()

    ConversationTabPanel.open(context, { windowId: "window-2" })
    await Promise.resolve()

    expect(createWebviewPanel).toHaveBeenCalledTimes(2)
    expect(firstPanel.reveal.mock.calls.length + secondPanel.reveal.mock.calls.length).toBeGreaterThanOrEqual(1)

    ConversationTabPanel.open(context, { windowId: "window-1" })
    await Promise.resolve()
    ConversationTabPanel.open(context, { windowId: "window-3" })
    await Promise.resolve()

    expect(createWebviewPanel).toHaveBeenCalledTimes(4)
  })

  it("keeps remaining plugin tab registration intact when one of two tabs sharing the same conversation is closed", async () => {
    const createWebviewPanel = vi.fn(() => createMockPanel())
    const handleConversationCommand = vi.fn(async (_context: unknown, selection: { currentWindowId: string }, message: { type: string; payload?: { windowId?: string } }) => ({
      selection: {
        currentWindowId:
          message.type === "conversation/select" && message.payload?.windowId
            ? message.payload.windowId
            : selection.currentWindowId,
        currentAgentId: undefined,
      },
      shouldRefresh: true,
    }))

    vi.doMock("vscode", () => ({
      ViewColumn: { One: 1 },
      window: {
        createWebviewPanel,
      },
    }))

    vi.doMock("./workbench-state", () => ({
      ensureConversationRecord: vi.fn(() => "window-1"),
      buildConversationState: vi.fn(
        async (
          _context: unknown,
          currentWindowId: string,
          _currentAgentId?: string,
          initialScrollMode?: "bottom"
        ) => ({
          currentWindowId,
          initialScrollMode,
          snapshot: { title: currentWindowId, agents: [] },
          messages: [],
          resumeConversations: [],
          accounts: [],
          memory: {
            config: {},
            primaryProfile: {},
            progressionCompression: {},
            compactionRuntime: {},
            profiles: [],
            defaults: {
              rawToMilestonePromptTemplate: "",
              milestoneToProgressionPromptTemplate: "",
              memoryInjectionPromptTemplate: "",
            },
          },
        })
      ),
    }))

    vi.doMock("./workbench-command-router", () => ({
      handleConversationCommand,
    }))

    const { ConversationTabPanel } = await import("./workbench-panel")
    const context = { subscriptions: [] } as any

    ConversationTabPanel.open(context, { windowId: "window-1" })
    await Promise.resolve()
    ConversationTabPanel.open(context, { windowId: "window-3" })
    await Promise.resolve()

    const firstPanel = createWebviewPanel.mock.results[0]?.value
    const secondPanel = createWebviewPanel.mock.results[1]?.value

    await firstPanel.__messageHandler()?.({ type: "conversation/select", payload: { windowId: "window-2", source: "resume" } })
    await Promise.resolve()
    await secondPanel.__messageHandler()?.({ type: "conversation/select", payload: { windowId: "window-2", source: "resume" } })
    await Promise.resolve()

    firstPanel.dispose()

    ConversationTabPanel.open(context, { windowId: "window-2" })
    await Promise.resolve()

    expect(createWebviewPanel).toHaveBeenCalledTimes(2)
    expect(secondPanel.reveal).toHaveBeenCalledTimes(1)
  })
})
