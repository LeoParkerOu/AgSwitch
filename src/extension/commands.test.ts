import { beforeEach, describe, expect, it, vi } from "vitest"

const registeredCommands = new Map<string, () => Promise<unknown> | unknown>()
const shownMessages: string[] = []
const openConversationTab = vi.fn()

const mockApp = {
  dbPath: "/tmp/vs-plugin.sqlite",
  stores: {
    messages: {
      listByWindow: vi.fn(() => [{ id: 1 }]),
    },
  },
  services: {
    state: {
      snapshotWindow: vi.fn(() => ({
        windowId: "default-window",
        title: "Untitled",
        messageCount: 3,
        rawEntryCount: 1,
        eventCount: 2,
        milestoneCount: 1,
        progressionCount: 1,
        pendingJobCount: 1,
        runningJobCount: 0,
        backgroundVersion: 1,
        bridgeConfig: {
          executorId: "mock-bridge-executor",
          autoIngestResults: false,
          decisionPolicy: "manual",
          instanceOverrideCount: 1,
        },
        bridgeTaskCount: 2,
        bridgePendingCount: 1,
        bridgeResultAvailableCount: 1,
        bridgeIngestedCount: 1,
        bridgeFailedCount: 0,
        bridgeRejectedCount: 0,
        agents: [
          {
            instanceId: "copilot-longrun",
            provider: "copilot",
            roleLabel: "longrun",
            displayName: "copilot-longrun",
            accountName: "Copilot Main",
            description: "Long-running tasks",
            coverageRangeCount: 2,
            lastRawMessageIdLoaded: 3,
            loadedProgressionCount: 1,
            loadedEventCount: 1,
            loadedMilestoneCount: 1,
            loadedBackgroundVersion: 1,
            bridgeExecutorId: "mock-bridge-executor",
            bridgeAutoIngestResults: false,
            bridgeDecisionPolicy: "manual",
            bridgeTaskCount: 2,
            bridgePendingCount: 1,
            bridgeResultAvailableCount: 1,
            bridgeIngestedCount: 1,
            bridgeRejectedCount: 0,
            bridgeFailedCount: 0,
          },
        ],
      })),
      },
      config: {
        getWindowConfig: vi.fn(() => ({
          memoryActiveWindowSize: 10,
          historyRawBatchSize: 10,
          progressionCompactionThreshold: 10,
          defaultContextLoadLimit: 10,
          compression: {
            enabled: true,
            model: "cheap-model",
            skillId: "default-memory-compression",
          },
          compressionProfiles: [
            {
              profileId: "primary",
              name: "Default Compression",
              model: "cheap-model",
              skillId: "default-memory-compression",
            },
          ],
          primaryCompressionProfileId: "primary",
          bridge: {
            executorId: "mock-bridge-executor",
            autoIngestResults: false,
            decisionPolicy: "manual",
            instanceExecutorIds: {},
            instanceAutoIngestResults: {},
            instanceDecisionPolicies: {},
          },
        })),
        listCompressionProfiles: vi.fn(() => [
          {
            profileId: "primary",
            name: "Default Compression",
            model: "cheap-model",
            skillId: "default-memory-compression",
          },
        ]),
        getPrimaryCompressionProfile: vi.fn(() => ({
          profileId: "primary",
          name: "Default Compression",
          model: "cheap-model",
          skillId: "default-memory-compression",
        })),
      },
      project: {
        seedDemoConversation: vi.fn(() => [{ id: 1 }, { id: 2 }]),
      },
      accounts: {
        listAccounts: vi.fn(() => []),
      },
      windowRuntime: {
        bootstrapWindow: vi.fn(),
        listResumeConversations: vi.fn(() => []),
        listAccounts: vi.fn(() => []),
        createAgent: vi.fn(),
        deleteConversation: vi.fn(),
        saveAccount: vi.fn(),
        deleteAccount: vi.fn(),
        appendChatMessage: vi.fn(() => ({
        appendedMessageId: 9,
        activeMessageCount: 3,
        overflowMessageCount: 1,
        scheduledJobCount: 1,
      })),
      drainCompression: vi.fn(async () => ({
        completedPasses: 2,
        finalSnapshot: {
          milestoneCount: 1,
          progressionCount: 1,
          rawEntryCount: 0,
        },
      })),
      syncWindowAgents: vi.fn(() => [
        {
          agent: {
            instanceId: "copilot-longrun",
          },
          loadedCounts: {
            progressions: 1,
            events: 1,
            milestones: 1,
            rawMessages: 1,
            background: 1,
          },
        },
      ]),
      updateWindowBridgeConfig: vi.fn((input) => ({
        bridge: {
          executorId: "mock-bridge-executor",
          autoIngestResults: input.autoIngestResults ?? false,
          decisionPolicy: input.decisionPolicy ?? "manual",
        },
      })),
      createBridgeTask: vi.fn(() => ({
        task: {
          taskId: "bridge_1",
        },
        paths: {
          taskFilePath: "/tmp/task.json",
        },
      })),
      inspectBridgeTasks: vi.fn(() => [
        {
          record: {
            task: {
              taskId: "bridge_1",
              instanceId: "copilot-longrun",
            },
            status: "result_available",
          },
          resolvedSettings: {
            executorId: "mock-bridge-executor",
            decisionPolicy: "manual",
          },
          requiresManualReview: true,
        },
      ]),
      inspectBridgeTaskSummary: vi.fn(() => ({
        totalCount: 1,
        pendingCount: 1,
        manualReviewCount: 1,
        terminalCount: 0,
        byInstance: {
          "copilot-longrun": {
            totalCount: 1,
            pendingCount: 1,
            manualReviewCount: 1,
            terminalCount: 0,
          },
        },
      })),
      inspectBridgeReviewQueue: vi.fn(() => [
        {
          record: {
            task: {
              taskId: "bridge_1",
              instanceId: "copilot-longrun",
            },
            status: "result_available",
          },
        },
      ]),
      inspectBridgeReviewQueueSummary: vi.fn(() => ({
        reviewCount: 1,
        byInstance: {
          "copilot-longrun": 1,
        },
      })),
      inspectBridgeReviewQueueGroups: vi.fn(() => [
        {
          instanceId: "copilot-longrun",
          count: 1,
        },
      ]),
      ingestAvailableBridgeResults: vi.fn(() => ({
        ingestedCount: 1,
      })),
      approveAvailableBridgeResults: vi.fn(() => ({
        approvedCount: 1,
      })),
      rejectAvailableBridgeResults: vi.fn(() => ({
        rejectedCount: 1,
      })),
      simulateBridgeResult: vi.fn(() => ({
        task: {
          taskId: "bridge_1",
        },
        status: "result_available",
      })),
      runBridgeExecutor: vi.fn(async () => ({
        executedCount: 1,
        succeededCount: 1,
        failedCount: 0,
        manualReviewCount: 0,
        autoApprovedCount: 1,
        autoRejectedCount: 0,
        executorUsage: {
          "mock-bridge-executor": 1,
        },
        instanceSummaries: {
          "copilot-longrun": {
            executedCount: 1,
            succeededCount: 1,
            failedCount: 0,
            manualReviewCount: 0,
            autoApprovedCount: 1,
            autoRejectedCount: 0,
          },
        },
        scheduledJobCount: 1,
        syncedAgentCount: 1,
      })),
      runMockBridgeCycle: vi.fn(async () => ({
        createdTaskId: "bridge_1",
        simulatedStatus: "ingested",
        ingestedCount: 1,
        syncedAgentCount: 1,
      })),
    },
  },
}

vi.mock("vscode", () => ({
  commands: {
    registerCommand: vi.fn((commandId: string, callback: () => Promise<unknown> | unknown) => {
      registeredCommands.set(commandId, callback)
      return {
        dispose: vi.fn(),
      }
    }),
  },
  window: {
    showInformationMessage: vi.fn(async (message: string) => {
      shownMessages.push(message)
      return message
    }),
  },
}))

vi.mock("../core/app/plugin-app", () => ({
  getOrCreatePluginApp: vi.fn(() => mockApp),
}))

vi.mock("./workbench-panel", () => ({
  ConversationTabPanel: {
    open: openConversationTab,
  },
}))

describe("commands", () => {
  beforeEach(() => {
    registeredCommands.clear()
    shownMessages.length = 0
    openConversationTab.mockReset()
  })

  it("registers and executes key development commands", async () => {
    const { registerCommands } = await import("./commands")
    const context = {
      subscriptions: [],
    } as unknown as Parameters<typeof registerCommands>[0]

    registerCommands(context)

    const expectedCommands = [
      "vs-plugin.inspectState",
      "vs-plugin.openConversationTab",
      "vs-plugin.openWorkbench",
      "vs-plugin.inspectBridge",
      "vs-plugin.inspectBridgeReviewQueue",
      "vs-plugin.runBridgeExecutor",
      "vs-plugin.approveBridgeResults",
      "vs-plugin.rejectBridgeResults",
      "vs-plugin.setBridgeManualPolicy",
      "vs-plugin.setBridgeAutoApprovePolicy",
      "vs-plugin.setBridgeAutoRejectPolicy",
    ]

    for (const commandId of expectedCommands) {
      expect(registeredCommands.has(commandId)).toBe(true)
    }

    await registeredCommands.get("vs-plugin.inspectState")?.()
    await registeredCommands.get("vs-plugin.openConversationTab")?.()
    await registeredCommands.get("vs-plugin.openWorkbench")?.()
    await registeredCommands.get("vs-plugin.inspectBridge")?.()
    await registeredCommands.get("vs-plugin.inspectBridgeReviewQueue")?.()
    await registeredCommands.get("vs-plugin.runBridgeExecutor")?.()
    await registeredCommands.get("vs-plugin.approveBridgeResults")?.()
    await registeredCommands.get("vs-plugin.rejectBridgeResults")?.()
    await registeredCommands.get("vs-plugin.setBridgeManualPolicy")?.()
    await registeredCommands.get("vs-plugin.setBridgeAutoApprovePolicy")?.()
    await registeredCommands.get("vs-plugin.setBridgeAutoRejectPolicy")?.()

    expect(shownMessages.some((message) => message.includes("State for default-window"))).toBe(true)
    expect(openConversationTab).toHaveBeenCalledTimes(2)
    expect(shownMessages.some((message) => message.includes("Bridge state: total=1"))).toBe(true)
    expect(shownMessages.some((message) => message.includes("Bridge review queue: total=1"))).toBe(true)
    expect(shownMessages.some((message) => message.includes("Mock bridge executor complete."))).toBe(
      true
    )
    expect(shownMessages.filter((message) => message.includes("Bridge policy updated.")).length).toBe(
      3
    )
  })

  it("keeps openWorkbench as a compatibility alias for openConversationTab", async () => {
    const { registerCommands } = await import("./commands")
    const context = {
      subscriptions: [],
    } as unknown as Parameters<typeof registerCommands>[0]

    registerCommands(context)

    const primary = registeredCommands.get("vs-plugin.openConversationTab")
    const alias = registeredCommands.get("vs-plugin.openWorkbench")

    expect(primary).toBeTypeOf("function")
    expect(alias).toBeTypeOf("function")

    await primary?.()
    await alias?.()

    expect(openConversationTab).toHaveBeenCalledTimes(2)
  })
})
