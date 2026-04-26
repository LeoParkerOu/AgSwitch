import * as vscode from "vscode"
import { getOrCreatePluginApp } from "../core/app/plugin-app"
import {
  getDefaultPromptTemplates,
} from "../core/types/config"
import { createRuntimePrefixedId } from "../shared/ids"
import { DEFAULT_WINDOW_ID } from "../core/types/project"
import {
  getDefaultCliAgentName,
  listCliProviderDefinitions,
} from "../core/providers/cli-provider-registry"
import type { ConversationTabAccount } from "./workbench-types"
import type { ConversationTabState } from "./workbench-types"

export function ensureConversationRecord(context: vscode.ExtensionContext): string {
  const app = getOrCreatePluginApp(context)
  const projectPath = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath
  const windowId = createRuntimePrefixedId("win")
  app.services.windowRuntime.bootstrapWindow({
    windowId,
    title: "Untitled",
    projectPath,
    backgroundSummary: "VS Code multi-agent collaboration plugin project.",
  })
  return windowId
}

export async function buildConversationState(
  context: vscode.ExtensionContext,
  currentWindowId: string,
  currentAgentId?: string,
  initialScrollMode?: "bottom"
): Promise<ConversationTabState> {
  const app = getOrCreatePluginApp(context)
  const workspacePath = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath
  const existingProjectPath = app.services.windowRuntime.getConversationProjectPath(currentWindowId)
  if (workspacePath && !existingProjectPath) {
    app.services.windowRuntime.bootstrapWindow({
      windowId: currentWindowId,
      projectPath: workspacePath,
    })
  }
  let snapshot = app.services.windowRuntime.inspectWindow(currentWindowId)

  const messages = app.stores.messages.listByWindow(currentWindowId)
  const resumeConversations = app.services.windowRuntime
    .listResumeConversations()
    .sort((left, right) => {
      if (left.pinned !== right.pinned) {
        return left.pinned ? -1 : 1
      }
      if (left.windowId === currentWindowId && right.windowId !== currentWindowId) {
        return -1
      }
      if (right.windowId === currentWindowId && left.windowId !== currentWindowId) {
        return 1
      }
      return right.updatedAt.localeCompare(left.updatedAt)
    })
  const accounts = (await app.services.windowRuntime.listAccounts()).map((account) => ({
    ...account,
    credentialValue: "",
    cliStatus:
      account.connectionKind === "cli"
        ? app.services.windowRuntime.checkCli(account.provider)
        : undefined,
  })) as ConversationTabAccount[]

  if (snapshot.agents.length === 0) {
    const defaultAccount = accounts.find((account) => account.isDefault) ?? accounts[0]
    if (defaultAccount?.connectionKind === "cli" && isAccountUsable(defaultAccount)) {
      app.services.windowRuntime.createAgent({
        windowId: currentWindowId,
        name: getDefaultAgentName(defaultAccount.provider),
        connectionKind: "cli",
        accountId: defaultAccount.accountId,
      })
      snapshot = app.services.windowRuntime.inspectWindow(currentWindowId)
    }
  }

  const config = app.services.config.getWindowConfig(currentWindowId)
  const profiles = app.services.config.listCompressionProfiles(currentWindowId)
  const primaryProfile = app.services.config.getPrimaryCompressionProfile(currentWindowId)
  const progressionCompression = app.services.config.getProgressionCompression(currentWindowId)
  const compactionRuntime = await app.services.config.getCompactionRuntimeState(currentWindowId)
  const language = app.services.config.getLanguage(currentWindowId)
  const defaultAppearance = app.services.config.getDefaultAppearance(currentWindowId)
  const windowAppearance = app.services.config.getWindowAppearancePreference(currentWindowId)
  const resolvedAppearance = app.services.config.getResolvedAppearance(currentWindowId)
  const nextCurrentAgentId =
    currentAgentId && snapshot.agents.some((agent) => agent.instanceId === currentAgentId)
      ? currentAgentId
      : snapshot.agents[0]?.instanceId

  return {
    currentWindowId,
    currentAgentId: nextCurrentAgentId,
    initialScrollMode,
    cliProviders: listCliProviderDefinitions().map((definition) => ({
      id: definition.id,
      label: definition.label,
      binary: definition.binary,
      defaultAccountName: definition.defaultAccountName,
      defaultAgentName: definition.defaultAgentName,
    })),
    snapshot,
    messages,
    resumeConversations,
    accounts,
    appearance: {
      language,
      defaultAppearance,
      windowAppearance,
      resolvedAppearance,
    },
    memory: {
      config,
      primaryProfile,
      progressionCompression,
      compactionRuntime,
      profiles,
      defaults: {
        rawToMilestonePromptTemplate: getDefaultPromptTemplates(language).rawToMilestone,
        milestoneToProgressionPromptTemplate: getDefaultPromptTemplates(language).milestoneToProgression,
        memoryInjectionPromptTemplate: getDefaultPromptTemplates(language).memoryInjection,
      },
    },
  }
}

function isAccountUsable(account: ConversationTabAccount): boolean {
  return account.connectionKind === "cli" && account.cliStatus === "installed_authenticated"
}

function getDefaultAgentName(provider: string): string {
  return getDefaultCliAgentName(provider)
}
