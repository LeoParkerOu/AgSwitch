import * as vscode from "vscode"
import { getOrCreatePluginApp } from "../core/app/plugin-app"
import { DEFAULT_WINDOW_ID } from "../core/types/project"
import { ConversationTabPanel } from "./workbench-panel"

export function registerCommands(context: vscode.ExtensionContext): void {
  const openConversationTab = async () => {
    ConversationTabPanel.open(context)
  }

  const openConversationTabDisposable = vscode.commands.registerCommand(
    "vs-plugin.openConversationTab",
    openConversationTab
  )

  const openConversationTabAliasDisposable = vscode.commands.registerCommand(
    "vs-plugin.openWorkbench",
    openConversationTab
  )

  const helloDisposable = vscode.commands.registerCommand("vs-plugin.hello", async () => {
    const app = getOrCreatePluginApp(context)
    const snapshot = app.services.windowRuntime.inspectWindow(DEFAULT_WINDOW_ID)
    await vscode.window.showInformationMessage(
      `VS Plugin initialized. DB: ${app.dbPath}. Messages=${snapshot.messageCount}, Events=${snapshot.eventCount}`
    )
  })

  const seedDemoDisposable = vscode.commands.registerCommand("vs-plugin.seedDemo", async () => {
    const app = getOrCreatePluginApp(context)
    app.services.windowRuntime.bootstrapWindow({
      windowId: DEFAULT_WINDOW_ID,
      backgroundSummary: "VS Code multi-agent collaboration plugin project.",
      agents: [
        { provider: "claude", roleLabel: "arch" },
        { provider: "codex", roleLabel: "impl" },
      ],
    })

    const existingMessages = app.stores.messages.listByWindow(DEFAULT_WINDOW_ID)
    if (existingMessages.length === 0) {
      const seeded = app.services.project.seedDemoConversation(DEFAULT_WINDOW_ID)
      await vscode.window.showInformationMessage(
        `Seeded ${seeded.length} demo messages into ${DEFAULT_WINDOW_ID}.`
      )
      return
    }

    const appended = app.services.windowRuntime.appendChatMessage({
      windowId: DEFAULT_WINDOW_ID,
      role: "user",
      content: "Demo follow-up message from runtime pipeline.",
    })

    await vscode.window.showInformationMessage(
      `Appended message ${appended.appendedMessageId}. Active=${appended.activeMessageCount}, Overflow=${appended.overflowMessageCount}, ScheduledJobs=${appended.scheduledJobCount}.`
    )
  })

  const runCompressionDisposable = vscode.commands.registerCommand(
    "vs-plugin.runCompression",
    async () => {
      const app = getOrCreatePluginApp(context)
      const result = await app.services.windowRuntime.drainCompression(DEFAULT_WINDOW_ID)
      const stats = result.finalSnapshot
      await vscode.window.showInformationMessage(
        `Compression run complete. Passes=${result.completedPasses}, Milestones=${stats.milestoneCount}, Progressions=${stats.progressionCount}, RawEntries=${stats.rawEntryCount}.`
      )
    }
  )

  const inspectStateDisposable = vscode.commands.registerCommand(
    "vs-plugin.inspectState",
    async () => {
      const app = getOrCreatePluginApp(context)
      const stats = app.services.state.snapshotWindow(DEFAULT_WINDOW_ID)
      const agentSummary =
        stats.agents.length === 0
          ? "none"
          : stats.agents
              .map(
                (agent) =>
                  `${agent.instanceId}(cov=${agent.coverageRangeCount}, raw=${agent.lastRawMessageIdLoaded ?? "-"}, pr=${agent.loadedProgressionCount}, ev=${agent.loadedEventCount}, ms=${agent.loadedMilestoneCount}, bg=${agent.loadedBackgroundVersion ?? "-"}, bridge=${agent.bridgeTaskCount}/${agent.bridgePendingCount}/${agent.bridgeResultAvailableCount}/${agent.bridgeIngestedCount}/${agent.bridgeRejectedCount}, policy=${agent.bridgeExecutorId}/${agent.bridgeDecisionPolicy}/${agent.bridgeAutoIngestResults ? "auto" : "manual"})`
              )
              .join("; ")
      await vscode.window.showInformationMessage(
        `State for ${DEFAULT_WINDOW_ID}: messages=${stats.messageCount}, raw=${stats.rawEntryCount}, events=${stats.eventCount}, milestones=${stats.milestoneCount}, progressions=${stats.progressionCount}, pendingJobs=${stats.pendingJobCount}, runningJobs=${stats.runningJobCount}, bg=${stats.backgroundVersion ?? "-"}, bridgeConfig={executor:${stats.bridgeConfig.executorId},auto:${stats.bridgeConfig.autoIngestResults},policy:${stats.bridgeConfig.decisionPolicy},overrides:${stats.bridgeConfig.instanceOverrideCount}}, bridge={all:${stats.bridgeTaskCount},pending:${stats.bridgePendingCount},available:${stats.bridgeResultAvailableCount},ingested:${stats.bridgeIngestedCount},failed:${stats.bridgeFailedCount},rejected:${stats.bridgeRejectedCount}}, agents=[${agentSummary}]`
      )
    }
  )

  const syncAgentsDisposable = vscode.commands.registerCommand(
    "vs-plugin.syncAgents",
    async () => {
      const app = getOrCreatePluginApp(context)
      const results = app.services.windowRuntime.syncWindowAgents(DEFAULT_WINDOW_ID)
      const summary =
        results.length === 0
          ? "No agents to sync."
          : results
              .map(
                (result) =>
                  `${result.agent.instanceId}: p=${result.loadedCounts.progressions}, e=${result.loadedCounts.events}, m=${result.loadedCounts.milestones}, raw=${result.loadedCounts.rawMessages}, bg=${result.loadedCounts.background}`
              )
              .join(" | ")

      await vscode.window.showInformationMessage(`Agent sync complete. ${summary}`)
    }
  )

  const setBridgeManualPolicyDisposable = vscode.commands.registerCommand(
    "vs-plugin.setBridgeManualPolicy",
    async () => {
      const app = getOrCreatePluginApp(context)
      const config = app.services.windowRuntime.updateWindowBridgeConfig({
        windowId: DEFAULT_WINDOW_ID,
        decisionPolicy: "manual",
        autoIngestResults: false,
      })

      await vscode.window.showInformationMessage(
        `Bridge policy updated. executor=${config.bridge.executorId}, auto=${config.bridge.autoIngestResults}, policy=${config.bridge.decisionPolicy}.`
      )
    }
  )

  const setBridgeAutoApprovePolicyDisposable = vscode.commands.registerCommand(
    "vs-plugin.setBridgeAutoApprovePolicy",
    async () => {
      const app = getOrCreatePluginApp(context)
      const config = app.services.windowRuntime.updateWindowBridgeConfig({
        windowId: DEFAULT_WINDOW_ID,
        decisionPolicy: "auto_approve",
        autoIngestResults: true,
      })

      await vscode.window.showInformationMessage(
        `Bridge policy updated. executor=${config.bridge.executorId}, auto=${config.bridge.autoIngestResults}, policy=${config.bridge.decisionPolicy}.`
      )
    }
  )

  const setBridgeAutoRejectPolicyDisposable = vscode.commands.registerCommand(
    "vs-plugin.setBridgeAutoRejectPolicy",
    async () => {
      const app = getOrCreatePluginApp(context)
      const config = app.services.windowRuntime.updateWindowBridgeConfig({
        windowId: DEFAULT_WINDOW_ID,
        decisionPolicy: "auto_reject",
        autoIngestResults: false,
      })

      await vscode.window.showInformationMessage(
        `Bridge policy updated. executor=${config.bridge.executorId}, auto=${config.bridge.autoIngestResults}, policy=${config.bridge.decisionPolicy}.`
      )
    }
  )

  const createBridgeTaskDisposable = vscode.commands.registerCommand(
    "vs-plugin.createBridgeTask",
    async () => {
      const app = getOrCreatePluginApp(context)
      app.services.windowRuntime.bootstrapWindow({
        windowId: DEFAULT_WINDOW_ID,
        backgroundSummary: "VS Code multi-agent collaboration plugin project.",
        agents: [{ provider: "copilot", roleLabel: "longrun" }],
      })

      const created = app.services.windowRuntime.createBridgeTask({
        windowId: DEFAULT_WINDOW_ID,
        instanceId: "copilot-longrun",
        title: "External long-run task",
        prompt: "Read the task context and return a concise implementation plan with risks.",
      })

      await vscode.window.showInformationMessage(
        `Bridge task created: ${created.task.taskId}. Task=${created.paths.taskFilePath}`
      )
    }
  )

  const inspectBridgeDisposable = vscode.commands.registerCommand(
    "vs-plugin.inspectBridge",
    async () => {
      const app = getOrCreatePluginApp(context)
      const records = app.services.windowRuntime.inspectBridgeTasks(DEFAULT_WINDOW_ID)
      const summarySnapshot = app.services.windowRuntime.inspectBridgeTaskSummary(DEFAULT_WINDOW_ID)
      const summary =
        records.length === 0
          ? "No bridge tasks."
          : records
              .map(
                (entry) =>
                  `${entry.record.task.taskId}:${entry.record.status}:${entry.resolvedSettings.executorId}:${entry.resolvedSettings.decisionPolicy}:${entry.requiresManualReview ? "review" : "auto"}`
              )
              .join(" | ")
      const instanceSummary =
        Object.keys(summarySnapshot.byInstance).length === 0
          ? "none"
          : Object.entries(summarySnapshot.byInstance)
              .map(
                ([instanceId, snapshot]) =>
                  `${instanceId}:${snapshot.totalCount}/${snapshot.pendingCount}/${snapshot.manualReviewCount}/${snapshot.terminalCount}`
              )
              .join("; ")

      await vscode.window.showInformationMessage(
        `Bridge state: total=${summarySnapshot.totalCount}, pending=${summarySnapshot.pendingCount}, review=${summarySnapshot.manualReviewCount}, terminal=${summarySnapshot.terminalCount}, instances=${instanceSummary}; tasks=${summary}`
      )
    }
  )

  const inspectBridgeReviewQueueDisposable = vscode.commands.registerCommand(
    "vs-plugin.inspectBridgeReviewQueue",
    async () => {
      const app = getOrCreatePluginApp(context)
      const records = app.services.windowRuntime.inspectBridgeReviewQueue(DEFAULT_WINDOW_ID)
      const summary = app.services.windowRuntime.inspectBridgeReviewQueueSummary(DEFAULT_WINDOW_ID)
      const groups = app.services.windowRuntime.inspectBridgeReviewQueueGroups(DEFAULT_WINDOW_ID)
      const recordSummary =
        records.length === 0
          ? "none"
          : records
              .map(
                (entry) =>
                  `${entry.record.task.instanceId}:${entry.record.task.taskId}:${entry.record.status}`
              )
              .join(" | ")
      const instanceSummary =
        groups.length === 0
          ? "none"
          : groups
              .map((group) => `${group.instanceId}:${group.count}`)
              .join("; ")

      await vscode.window.showInformationMessage(
        `Bridge review queue: total=${summary.reviewCount}, instances=${instanceSummary}, tasks=${recordSummary}`
      )
    }
  )

  const ingestBridgeResultsDisposable = vscode.commands.registerCommand(
    "vs-plugin.ingestBridgeResults",
    async () => {
      const app = getOrCreatePluginApp(context)
      const result = app.services.windowRuntime.ingestAvailableBridgeResults(DEFAULT_WINDOW_ID)
      await vscode.window.showInformationMessage(
        `Bridge ingest complete. Ingested=${result.ingestedCount}.`
      )
    }
  )

  const approveBridgeResultsDisposable = vscode.commands.registerCommand(
    "vs-plugin.approveBridgeResults",
    async () => {
      const app = getOrCreatePluginApp(context)
      const result = app.services.windowRuntime.approveAvailableBridgeResults(DEFAULT_WINDOW_ID)
      await vscode.window.showInformationMessage(
        `Bridge approve complete. Approved=${result.approvedCount}.`
      )
    }
  )

  const rejectBridgeResultsDisposable = vscode.commands.registerCommand(
    "vs-plugin.rejectBridgeResults",
    async () => {
      const app = getOrCreatePluginApp(context)
      const result = app.services.windowRuntime.rejectAvailableBridgeResults(
        DEFAULT_WINDOW_ID,
        undefined,
        "Rejected from dev command."
      )
      await vscode.window.showInformationMessage(
        `Bridge reject complete. Rejected=${result.rejectedCount}.`
      )
    }
  )

  const mockBridgeResultDisposable = vscode.commands.registerCommand(
    "vs-plugin.mockBridgeResult",
    async () => {
      const app = getOrCreatePluginApp(context)
      const record = app.services.windowRuntime.simulateBridgeResult({
        windowId: DEFAULT_WINDOW_ID,
      })

      await vscode.window.showInformationMessage(
        record === null
          ? "No pending bridge task to simulate."
          : `Mock bridge result written for ${record.task.taskId}. Status=${record.status}`
      )
    }
  )

  const runBridgeExecutorDisposable = vscode.commands.registerCommand(
    "vs-plugin.runBridgeExecutor",
    async () => {
      const app = getOrCreatePluginApp(context)
      const result = await app.services.windowRuntime.runBridgeExecutor(DEFAULT_WINDOW_ID)
      const instanceSummary = Object.entries(result.instanceSummaries)
        .map(
          ([instanceId, summary]) =>
            `${instanceId}:${summary.executedCount}/${summary.succeededCount}/${summary.failedCount}/${summary.manualReviewCount}/${summary.autoApprovedCount}/${summary.autoRejectedCount}`
        )
        .join("; ")
      await vscode.window.showInformationMessage(
        `Mock bridge executor complete. Executed=${result.executedCount}, succeeded=${result.succeededCount}, failed=${result.failedCount}, manual=${result.manualReviewCount}, autoApproved=${result.autoApprovedCount}, autoRejected=${result.autoRejectedCount}, executors=${Object.entries(result.executorUsage)
          .map(([executorId, count]) => `${executorId}:${count}`)
          .join(",") || "none"}, instances=${instanceSummary || "none"}, scheduledJobs=${result.scheduledJobCount}, syncedAgents=${result.syncedAgentCount}.`
      )
    }
  )

  const runMockBridgeCycleDisposable = vscode.commands.registerCommand(
    "vs-plugin.runMockBridgeCycle",
    async () => {
      const app = getOrCreatePluginApp(context)
      app.services.windowRuntime.bootstrapWindow({
        windowId: DEFAULT_WINDOW_ID,
        backgroundSummary: "VS Code multi-agent collaboration plugin project.",
        agents: [{ provider: "copilot", roleLabel: "longrun" }],
      })

      const result = await app.services.windowRuntime.runMockBridgeCycle({
        windowId: DEFAULT_WINDOW_ID,
        instanceId: "copilot-longrun",
        title: "Mock bridge cycle",
        prompt: "Read the shared context and return a concise execution summary.",
      })

      await vscode.window.showInformationMessage(
        result === null
          ? "Mock bridge cycle could not be completed."
          : `Mock bridge cycle complete. Task=${result.createdTaskId}, simulated=${result.simulatedStatus}, ingested=${result.ingestedCount}, syncedAgents=${result.syncedAgentCount}.`
      )
    }
  )

  context.subscriptions.push(
    openConversationTabDisposable,
    openConversationTabAliasDisposable,
    helloDisposable,
    seedDemoDisposable,
    runCompressionDisposable,
    inspectStateDisposable,
    syncAgentsDisposable,
    setBridgeManualPolicyDisposable,
    setBridgeAutoApprovePolicyDisposable,
    setBridgeAutoRejectPolicyDisposable,
    createBridgeTaskDisposable,
    inspectBridgeDisposable,
    inspectBridgeReviewQueueDisposable,
    ingestBridgeResultsDisposable,
    approveBridgeResultsDisposable,
    rejectBridgeResultsDisposable,
    mockBridgeResultDisposable,
    runBridgeExecutorDisposable,
    runMockBridgeCycleDisposable
  )
}
