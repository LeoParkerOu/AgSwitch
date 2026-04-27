import * as vscode from "vscode"
import { getOrCreatePluginApp } from "../core/app/plugin-app"
import type { WebviewCommand } from "./workbench-types"
import { ensureConversationRecord } from "./workbench-state"

export type ConversationSelectionState = {
  currentWindowId: string
  currentAgentId?: string
}

export type ConversationCommandResult = {
  selection: ConversationSelectionState
  shouldRefresh: boolean
  extraEvent?: import("./workbench-types").WebviewEvent
  scheduledJobCount?: number
  appendedMessageId?: number
}

export async function handleConversationCommand(
  context: vscode.ExtensionContext,
  selection: ConversationSelectionState,
  message: WebviewCommand
): Promise<ConversationCommandResult> {
  const app = getOrCreatePluginApp(context)

  switch (message.type) {
    case "ui/ready":
      return { selection, shouldRefresh: true }
    case "agent/select":
      return {
        selection: {
          ...selection,
          currentAgentId: message.payload.instanceId,
        },
        shouldRefresh: true,
      }
    case "agent/create": {
      const created = app.services.windowRuntime.createAgent({
        windowId: selection.currentWindowId,
        name: message.payload.name,
        connectionKind: message.payload.connectionKind,
        accountId: message.payload.accountId,
        description: message.payload.description,
      })
      return {
        selection: {
          ...selection,
          currentAgentId: created.instanceId,
        },
        shouldRefresh: true,
      }
    }
    case "cli/check": {
      const status = app.services.windowRuntime.checkCli(message.payload.provider)
      return {
        selection,
        shouldRefresh: false,
        extraEvent: {
          type: "cli/checkResult",
          payload: { provider: message.payload.provider, status },
        } satisfies import("./workbench-types").WebviewEvent,
      }
    }
    case "agent/update":
      app.services.windowRuntime.updateAgent({
        instanceId: message.payload.instanceId,
        name: message.payload.name,
        description: message.payload.description,
      })
      return { selection, shouldRefresh: true }
    case "agent/delete":
      app.services.windowRuntime.deleteAgent(message.payload.instanceId)
      return {
        selection: {
          ...selection,
          currentAgentId:
            selection.currentAgentId === message.payload.instanceId
              ? undefined
              : selection.currentAgentId,
        },
        shouldRefresh: true,
      }
    case "conversation/create": {
      const projectPath =
        app.services.windowRuntime.getConversationProjectPath(selection.currentWindowId) ??
        vscode.workspace.workspaceFolders?.[0]?.uri.fsPath
      const created = app.services.windowRuntime.createConversation(
        message.payload?.title,
        projectPath
      )
      return {
        selection: {
          currentWindowId: created.windowId,
          currentAgentId: undefined,
        },
        shouldRefresh: true,
      }
    }
    case "conversation/branchFromMessage": {
      const created = app.services.windowRuntime.branchConversation({
        sourceWindowId: selection.currentWindowId,
        cutoffMessageId: message.payload.messageId,
        selectedSourceInstanceId: message.payload.instanceId,
      })
      return {
        selection: {
          currentWindowId: created.windowId,
          currentAgentId: created.clonedAgentId,
        },
        shouldRefresh: true,
      }
    }
    case "conversation/select":
      return {
        selection: {
          currentWindowId: message.payload.windowId,
          currentAgentId: undefined,
        },
        shouldRefresh: true,
      }
    case "conversation/delete": {
      app.services.windowRuntime.deleteConversation(message.payload.windowId)
      if (selection.currentWindowId !== message.payload.windowId) {
        return { selection, shouldRefresh: true }
      }
      const next =
        app.services.windowRuntime.listResumeConversations()[0]?.windowId ??
        ensureConversationRecord(context)
      return {
        selection: {
          currentWindowId: next,
          currentAgentId: undefined,
        },
        shouldRefresh: true,
      }
    }
    case "conversation/rename":
      app.services.windowRuntime.renameConversation(
        message.payload.windowId,
        message.payload.title
      )
      return { selection, shouldRefresh: true }
    case "conversation/pin":
      app.services.windowRuntime.setConversationPinned(
        message.payload.windowId,
        message.payload.pinned
      )
      return { selection, shouldRefresh: true }
    case "chat/sendMessage":
    {
      const appended = app.services.windowRuntime.appendChatMessage({
        windowId: selection.currentWindowId,
        role: "user",
        content: message.payload.content,
        instanceId: selection.currentAgentId,
        meta:
          message.payload.displayContent || (message.payload.attachments?.length ?? 0) > 0
            ? {
                displayContent: message.payload.displayContent ?? "",
                attachments: message.payload.attachments ?? [],
              }
            : undefined,
      })
      return {
        selection,
        shouldRefresh: true,
        scheduledJobCount: appended.scheduledJobCount,
        appendedMessageId: appended.appendedMessageId,
      }
    }
    case "chat/buildFinalSendPreview": {
      if (!selection.currentAgentId) {
        throw new Error("Create or switch to an agent before previewing the final message.")
      }
      const content = app.services.cliAgent.buildFinalPrompt(
        selection.currentWindowId,
        selection.currentAgentId,
        message.payload.content,
        message.payload.attachments ?? []
      )
      return {
        selection,
        shouldRefresh: false,
        extraEvent: {
          type: "chat/finalSendPreviewReady",
          payload: { content },
        } satisfies import("./workbench-types").WebviewEvent,
      }
    }
    case "chat/pickAttachments":
      return { selection, shouldRefresh: false }
    case "chat/importPastedAttachments":
      return { selection, shouldRefresh: false }
    case "chat/openAttachment":
      return { selection, shouldRefresh: false }
    case "chat/stopMessage":
      return { selection, shouldRefresh: false }
    case "account/save":
    {
      const account = await app.services.windowRuntime.saveAccount(message.payload)
      return {
        selection,
        shouldRefresh: true,
        extraEvent: {
          type: "account/saved",
          payload: {
            accountId: account.accountId,
            displayName: account.displayName,
          },
        } satisfies import("./workbench-types").WebviewEvent,
      }
    }
    case "account/delete":
      await app.services.windowRuntime.deleteAccount(message.payload.accountId)
      return { selection, shouldRefresh: true }
    case "account/setDefault":
      await app.services.windowRuntime.setDefaultAccount(message.payload.accountId)
      return { selection, shouldRefresh: true }
    case "appearance/saveWindow":
      app.services.config.updateWindowAppearance({
        windowId: selection.currentWindowId,
        skin: message.payload.skin,
        density: message.payload.density,
        fontSize: message.payload.fontSize,
      })
      return { selection, shouldRefresh: true }
    case "appearance/saveDefaults":
      app.services.config.updateDefaultAppearance({
        windowId: selection.currentWindowId,
        skin: message.payload.skin,
        density: message.payload.density,
        fontSize: message.payload.fontSize,
        language: message.payload.language,
      })
      return { selection, shouldRefresh: true }
    case "memory/savePrimaryProfile": {
      const currentPrimaryId =
        app.services.config.getWindowConfig(selection.currentWindowId).primaryRawToMilestoneProfileId
      app.services.config.saveCompressionProfile({
        windowId: selection.currentWindowId,
        profileId: currentPrimaryId,
        name: message.payload.name,
        model: message.payload.model,
        skillId: message.payload.skillId,
        promptTemplate: message.payload.promptTemplate,
        provider: message.payload.provider,
        baseUrl: message.payload.baseUrl,
        apiKey: message.payload.apiKey,
      })
      return { selection, shouldRefresh: true }
    }
    case "memory/saveProgressionCompression":
      app.services.config.saveProgressionCompression({
        windowId: selection.currentWindowId,
        model: message.payload.model,
        skillId: message.payload.skillId,
        promptTemplate: message.payload.promptTemplate,
        provider: message.payload.provider,
        baseUrl: message.payload.baseUrl,
        apiKey: message.payload.apiKey,
      })
      return { selection, shouldRefresh: true }
    case "memory/saveInjectionTemplate":
      app.services.config.updateMemoryInjection({
        windowId: selection.currentWindowId,
        promptTemplate: message.payload.promptTemplate,
      })
      return { selection, shouldRefresh: true }
    case "memory/saveCompactionRuntime":
      await app.services.config.updateCompactionRuntime({
        windowId: selection.currentWindowId,
        targetType: message.payload.targetType,
        accountId: message.payload.accountId,
        model: message.payload.model,
        provider: message.payload.provider,
        baseUrl: message.payload.baseUrl,
        apiKey: message.payload.apiKey,
        disableThinking: message.payload.disableThinking,
      })
      return { selection, shouldRefresh: true }
    case "memory/saveProfile":
      app.services.config.saveCompressionProfile({
        windowId: selection.currentWindowId,
        profileId: message.payload.profileId,
        name: message.payload.name,
        model: message.payload.model,
        skillId: message.payload.skillId,
        promptTemplate: message.payload.promptTemplate,
        provider: message.payload.provider,
        baseUrl: message.payload.baseUrl,
        apiKey: message.payload.apiKey,
      })
      return { selection, shouldRefresh: true }
    case "memory/setPrimaryProfile":
      app.services.config.setPrimaryCompressionProfile(
        selection.currentWindowId,
        message.payload.profileId
      )
      return { selection, shouldRefresh: true }
    case "memory/deleteProfile":
      app.services.config.deleteCompressionProfile(
        selection.currentWindowId,
        message.payload.profileId
      )
      return { selection, shouldRefresh: true }
    case "memory/updateSettings":
      app.services.windowRuntime.updateMemorySettings({
        windowId: selection.currentWindowId,
        historyRawBatchSize: message.payload.historyRawBatchSize,
        progressionCompactionThreshold: message.payload.progressionCompactionThreshold,
      })
      return { selection, shouldRefresh: true }
  }
}
