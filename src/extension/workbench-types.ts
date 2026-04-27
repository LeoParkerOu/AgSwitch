import { getOrCreatePluginApp } from "../core/app/plugin-app"
import type { CliProviderId } from "../core/providers/cli-provider-registry"
import type { ResumeConversationItem } from "../core/types/project"
import type { CliStatus } from "../core/services/cli-detection-service"
import type {
  AppearanceConfig,
  AppearanceDensity,
  AppearanceFontSize,
  AppearanceSkin,
  UiLanguage,
} from "../core/types/config"

export type ConversationTabAccount = Awaited<
  ReturnType<ReturnType<typeof getOrCreatePluginApp>["services"]["accounts"]["listAccounts"]>
>[number] & {
  cliStatus?: CliStatus
}

export type ConversationTabState = {
  currentWindowId: string
  currentAgentId?: string
  initialScrollMode?: "bottom"
  cliProviders: Array<{
    id: CliProviderId
    label: string
    binary: string
    defaultAccountName: string
    defaultAgentName: string
  }>
  snapshot: ReturnType<ReturnType<typeof getOrCreatePluginApp>["services"]["state"]["snapshotWindow"]>
  messages: ReturnType<ReturnType<typeof getOrCreatePluginApp>["stores"]["messages"]["listByWindow"]>
  resumeConversations: ResumeConversationItem[]
  accounts: ConversationTabAccount[]
  appearance: {
    language: UiLanguage
    defaultAppearance: AppearanceConfig
    windowAppearance: Partial<AppearanceConfig>
    resolvedAppearance: AppearanceConfig
  }
  memory: {
    config: ReturnType<ReturnType<typeof getOrCreatePluginApp>["services"]["config"]["getWindowConfig"]>
    primaryProfile: ReturnType<
      ReturnType<typeof getOrCreatePluginApp>["services"]["config"]["getPrimaryCompressionProfile"]
    >
    progressionCompression: ReturnType<
      ReturnType<typeof getOrCreatePluginApp>["services"]["config"]["getProgressionCompression"]
    >
    compactionRuntime: ReturnType<
      ReturnType<typeof getOrCreatePluginApp>["services"]["config"]["getCompactionRuntime"]
    >
    profiles: ReturnType<
      ReturnType<typeof getOrCreatePluginApp>["services"]["config"]["listCompressionProfiles"]
    >
    defaults: {
      rawToMilestonePromptTemplate: string
      milestoneToProgressionPromptTemplate: string
      memoryInjectionPromptTemplate: string
    }
  }
}

export type WebviewCommand =
  | { type: "ui/ready"; payload?: Record<string, never> }
  | { type: "agent/select"; payload: { instanceId: string } }
  | { type: "agent/update"; payload: { instanceId: string; name: string; description?: string } }
  | { type: "agent/delete"; payload: { instanceId: string } }
  | { type: "conversation/create"; payload?: { title?: string } }
  | {
      type: "conversation/branchFromMessage"
      payload: { messageId: number; instanceId?: string }
    }
  | { type: "conversation/select"; payload: { windowId: string; source?: "resume" } }
  | { type: "conversation/delete"; payload: { windowId: string } }
  | { type: "conversation/rename"; payload: { windowId: string; title: string } }
  | { type: "conversation/pin"; payload: { windowId: string; pinned: boolean } }
  | {
      type: "chat/sendMessage"
      payload: {
        content: string
        displayContent?: string
        finalContent?: string
        attachments?: Array<{
          path: string
          name: string
          kind: "file" | "image"
        }>
      }
    }
  | {
      type: "chat/buildFinalSendPreview"
      payload: {
        content: string
        attachments?: Array<{
          path: string
          name: string
          kind: "file" | "image"
        }>
      }
    }
  | { type: "chat/pickAttachments"; payload?: Record<string, never> }
  | {
      type: "chat/importPastedAttachments"
      payload: {
        attachments: Array<
          | {
              path: string
              name: string
              kind: "file" | "image"
            }
          | {
              name: string
              kind: "file" | "image"
              mimeType: string
              dataBase64: string
            }
        >
      }
    }
  | { type: "chat/openAttachment"; payload: { path: string } }
  | { type: "chat/stopMessage"; payload?: Record<string, never> }
  | {
      type: "account/save"
      payload: {
        accountId?: string
        provider: string
        connectionKind: "cli"
        displayName: string
        credentialValue: string
        description?: string
      }
    }
  | { type: "account/delete"; payload: { accountId: string } }
  | { type: "account/setDefault"; payload: { accountId: string } }
  | { type: "cli/check"; payload: { provider: string } }
  | {
      type: "agent/create"
      payload: {
        name: string
        connectionKind: "cli"
        accountId?: string
        description?: string
      }
    }
  | {
      type: "appearance/saveWindow"
      payload: {
        skin?: AppearanceSkin
        density?: AppearanceDensity
        fontSize?: AppearanceFontSize
        language?: UiLanguage
      }
    }
  | {
      type: "appearance/saveDefaults"
      payload: {
        skin?: AppearanceSkin
        density?: AppearanceDensity
        fontSize?: AppearanceFontSize
        language?: UiLanguage
      }
    }
  | {
      type: "memory/updateSettings"
      payload: {
        historyRawBatchSize: number
        progressionCompactionThreshold: number
      }
    }
  | {
      type: "memory/saveProfile"
      payload: {
        profileId?: string
        name: string
        model: string
        skillId: string
        promptTemplate?: string
        provider?: string
        baseUrl?: string
        apiKey?: string
      }
    }
  | {
      type: "memory/setPrimaryProfile"
      payload: {
        profileId: string
      }
    }
  | {
      type: "memory/deleteProfile"
      payload: {
        profileId: string
      }
    }
  | {
      type: "memory/savePrimaryProfile"
      payload: {
        name: string
        model: string
        skillId: string
        promptTemplate?: string
        provider?: string
        baseUrl?: string
        apiKey?: string
      }
    }
  | {
      type: "memory/saveProgressionCompression"
      payload: {
        model: string
        skillId: string
        promptTemplate?: string
        provider?: string
        baseUrl?: string
        apiKey?: string
      }
    }
  | {
      type: "memory/saveInjectionTemplate"
      payload: {
        promptTemplate?: string
      }
    }
  | {
      type: "memory/saveCompactionRuntime"
      payload: {
        targetType: "account" | "direct"
        accountId?: string
        model: string
        provider?: string
        baseUrl?: string
        apiKey?: string
        disableThinking?: boolean
      }
    }

export type WebviewEvent =
  | {
      type: "state/bootstrap"
      payload: ConversationTabState
    }
  | {
      type: "account/saved"
      payload: {
        accountId: string
        displayName: string
      }
    }
  | {
      type: "cli/checkResult"
      payload: {
        provider: string
        status: "installed_authenticated" | "installed_not_authenticated" | "not_installed"
      }
    }
  | {
      type: "chat/streamChunk"
      payload: { instanceId: string; chunk: string }
    }
  | {
      type: "chat/streamStatus"
      payload: { instanceId: string; message: string }
    }
  | {
      type: "chat/streamDone"
      payload: { instanceId: string }
    }
  | {
      type: "chat/attachmentsPicked"
      payload: {
        attachments: Array<{
          path: string
          name: string
          kind: "file" | "image"
        }>
      }
    }
  | {
      type: "chat/finalSendPreviewReady"
      payload: {
        content: string
      }
    }
  | {
      type: "chat/streamError"
      payload: { instanceId: string; message: string }
    }
  | {
      type: "chat/streamStopped"
      payload: { instanceId: string }
    }
  | {
      type: "ui/error"
      payload: {
        message: string
      }
    }

export function serializeForHtml(value: unknown): string {
  return JSON.stringify(value).replace(/</g, "\\u003c").replace(/>/g, "\\u003e")
}
