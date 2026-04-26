import { ClaudeCliAdapter } from "../../integrations/cli/claude-cli-adapter"
import { CopilotCliAdapter } from "../../integrations/cli/copilot-cli-adapter"
import { CodexCliAdapter } from "../../integrations/cli/codex-cli-adapter"
import { GeminiCliAdapter } from "../../integrations/cli/gemini-cli-adapter"
import { OpenCodeCliAdapter } from "../../integrations/cli/opencode-cli-adapter"
import type { CliAdapter } from "../../integrations/cli/cli-adapter"
import { resolveCliProviderId } from "../providers/cli-provider-registry"
import type { AgentStore } from "../stores/agent-store"
import type { ConfigStore } from "../stores/config-store"
import type { MessageStore } from "../stores/message-store"
import type { ProjectStore } from "../stores/project-store"
import type { LoadingService } from "./loading-service"
import type { MemoryService } from "./memory-service"
import type { CompressionSchedulerService } from "./compression-scheduler-service"
import { nowIso } from "../../shared/time"
import type { LoadPlan } from "../types/load"
import type { Message } from "../types/memory"
import { DEFAULT_MEMORY_SYSTEM_CONFIG } from "../types/config"
import { mergeCoverageRanges } from "../rules/coverage-rules"

export interface PromptAttachment {
  path: string
  name: string
  kind: "file" | "image"
}

export interface CliMessageResult {
  fullText: string
  sessionId?: string
  scheduledJobCount: number
}

export type StreamCallback = (chunk: string) => void
export type StatusCallback = (status: string) => void

export class CliAgentService {
  private readonly adapters: Record<string, CliAdapter> = {
    "claudecode-cli": new ClaudeCliAdapter(),
    claude: new ClaudeCliAdapter(),
    "codex-cli": new CodexCliAdapter(),
    codex: new CodexCliAdapter(),
    "copilot-cli": new CopilotCliAdapter(),
    copilot: new CopilotCliAdapter(),
    "gemini-cli": new GeminiCliAdapter(),
    gemini: new GeminiCliAdapter(),
    "opencode-cli": new OpenCodeCliAdapter(),
    opencode: new OpenCodeCliAdapter(),
  }
  private readonly activeControllers = new Map<string, AbortController>()

  public constructor(
    private readonly agentStore: AgentStore,
    private readonly messageStore: MessageStore,
    private readonly configStore?: ConfigStore,
    private readonly projectStore?: ProjectStore,
    private readonly loadingService?: LoadingService,
    private readonly memoryService?: MemoryService,
    private readonly compressionSchedulerService?: CompressionSchedulerService
  ) {}

  public async sendMessage(
    windowId: string,
    instanceId: string,
    content: string,
    onChunk: StreamCallback,
    onStatus?: StatusCallback
  ): Promise<CliMessageResult> {
    const agent = this.agentStore.getByInstanceId(instanceId)
    if (!agent) {
      throw new Error(`Agent not found: ${instanceId}`)
    }

    const adapter =
      this.adapters[agent.provider] ??
      (resolveCliProviderId(agent.provider)
        ? this.adapters[resolveCliProviderId(agent.provider)!]
        : undefined)
    if (!adapter) {
      throw new Error(`No CLI adapter for provider: ${agent.provider}`)
    }

    if (this.activeControllers.has(instanceId)) {
      throw new Error("This agent is still replying. Wait for it to finish or stop it first.")
    }

    let fullText = ""
    let sessionId: string | undefined = agent.cliSessionId
    const cwd = this.projectStore?.get(windowId)?.projectPath
    const latestMessage = this.messageStore.getLatestByWindow(windowId)
    const currentUserMessageId =
      latestMessage?.role === "user" && latestMessage.content === content
        ? latestMessage.id
        : undefined
    const plan = this.loadingService?.buildLoadPlan({ instanceId })
    const injectionTemplate =
      this.configStore?.get(windowId)?.memoryInjection.promptTemplate ??
      DEFAULT_MEMORY_SYSTEM_CONFIG.memoryInjection.promptTemplate
    const prompt = buildInjectedPrompt(content, plan, currentUserMessageId, injectionTemplate)
    const controller = new AbortController()
    this.activeControllers.set(instanceId, controller)

    try {
      for await (const chunk of adapter.sendMessage(
        prompt,
        sessionId,
        cwd,
        controller.signal
      )) {
        if (chunk.type === "session_id" && chunk.sessionId) {
          sessionId = chunk.sessionId
          this.agentStore.updateCliSessionId(instanceId, sessionId)
        } else if (chunk.type === "status" && chunk.content) {
          onStatus?.(chunk.content)
        } else if (chunk.type === "text" && chunk.content) {
          fullText += chunk.content
          onChunk(chunk.content)
        } else if (chunk.type === "error") {
          throw new Error(chunk.content ?? "CLI execution failed")
        }
      }
    } finally {
      this.activeControllers.delete(instanceId)
    }

    if (controller.signal.aborted) {
      throw new Error("CLI execution aborted")
    }

    if (!fullText.trim()) {
      throw new Error(
        `${agent.provider === "codex" ? "Codex" : "CLI"} returned no response text. Check the local CLI setup and try again.`
      )
    }

    if (plan) {
      this.loadingService?.markPlanApplied(plan)
    }

    let scheduledJobCount = 0
    if (this.memoryService) {
      const appended = this.memoryService.appendMessage({
        windowId,
        message: {
          role: "assistant",
          kind: "chat",
          content: fullText,
          instanceId,
          timestamp: nowIso(),
        },
      })
      this.markOwnAssistantMessageAsCovered(instanceId, appended.appendedMessage.id)
      scheduledJobCount =
        this.compressionSchedulerService?.scheduleForWindow(windowId).length ?? 0
    } else {
      // Persist the agent response to DB
      const messages = this.messageStore.listByWindow(windowId)
      const nextId = (messages.length > 0 ? Math.max(...messages.map((m) => m.id)) : 0) + 1
      this.messageStore.insert({
        id: nextId,
        windowId,
        role: "assistant",
        kind: "chat",
        content: fullText,
        instanceId,
        timestamp: nowIso(),
      })
      this.markOwnAssistantMessageAsCovered(instanceId, nextId)
    }

    return { fullText, sessionId, scheduledJobCount }
  }

  public buildFinalPrompt(
    windowId: string,
    instanceId: string,
    rawContent: string,
    attachments: PromptAttachment[] = [],
    currentUserMessageId?: number
  ): string {
    const baseContent = buildAttachmentAugmentedContent(rawContent, attachments)
    const plan = this.loadingService?.buildLoadPlan({ instanceId })
    const injectionTemplate =
      this.configStore?.get(windowId)?.memoryInjection.promptTemplate ??
      DEFAULT_MEMORY_SYSTEM_CONFIG.memoryInjection.promptTemplate
    return buildInjectedPrompt(baseContent, plan, currentUserMessageId, injectionTemplate)
  }

  public stopMessage(instanceId: string): boolean {
    const controller = this.activeControllers.get(instanceId)
    if (!controller) {
      return false
    }
    controller.abort()
    return true
  }

  private markOwnAssistantMessageAsCovered(instanceId: string, messageId: number): void {
    const latestAgent = this.agentStore.getByInstanceId(instanceId)
    if (!latestAgent) {
      return
    }

    latestAgent.coverage = mergeCoverageRanges([
      ...latestAgent.coverage,
      {
        startMessageId: messageId,
        endMessageId: messageId,
        via: "raw",
        sourceId: String(messageId),
      },
    ])
    latestAgent.updatedAt = nowIso()
    latestAgent.lastInteractionAt = nowIso()
    this.agentStore.upsert(latestAgent)
  }

}

export function buildAttachmentAugmentedContent(
  content: string,
  attachments: PromptAttachment[] = []
): string {
  const trimmedContent = String(content || "").trim()
  if (attachments.length === 0) {
    return trimmedContent
  }

  const imagePaths = attachments.filter((item) => item.kind === "image").map((item) => item.path)
  const filePaths = attachments.filter((item) => item.kind !== "image").map((item) => item.path)
  const lines = ["Attached local context:"]
  if (imagePaths.length > 0) {
    lines.push("Images:")
    imagePaths.forEach((path) => lines.push(`- ${path}`))
  }
  if (filePaths.length > 0) {
    lines.push("Files:")
    filePaths.forEach((path) => lines.push(`- ${path}`))
  }
  if (trimmedContent) {
    lines.push("", trimmedContent)
  } else {
    lines.push("", "Use the attached local context for this request.")
  }
  return lines.join("\n")
}

export function buildInjectedPrompt(
  content: string,
  plan: LoadPlan | undefined,
  currentUserMessageId?: number,
  template?: string
): string {
  if (!plan) {
    return content
  }

  const contextLines: string[] = []
  const filteredRawMessages = plan.context.rawMessages.filter(
    (message) => message.id !== currentUserMessageId
  )

  if (plan.context.background?.summary) {
    contextLines.push("## Project Background")
    contextLines.push(plan.context.background.summary.trim())
  }

  if (plan.context.progressions.length > 0) {
    contextLines.push("## Project Progression")
    for (const entry of plan.context.progressions) {
      contextLines.push(`- ${entry.title}: ${entry.summary}`)
    }
  }

  if (plan.context.milestones.length > 0) {
    contextLines.push("## Milestones")
    for (const entry of plan.context.milestones) {
      contextLines.push(`- ${entry.title}: ${entry.summary}`)
    }
  }

  if (plan.context.events.length > 0) {
    contextLines.push("## Recent Project Events")
    for (const entry of plan.context.events) {
      contextLines.push(`- ${entry.title}: ${entry.summary}`)
    }
  }

  if (filteredRawMessages.length > 0) {
    contextLines.push("## Recent Conversation Context")
    for (const message of filteredRawMessages) {
      contextLines.push(formatRawMessage(message))
    }
  }

  if (contextLines.length === 0) {
    return content
  }

  const context = contextLines.join("\n")
  const injectionTemplate =
    template?.trim() || DEFAULT_MEMORY_SYSTEM_CONFIG.memoryInjection.promptTemplate || ""

  return applyInjectionTemplate(injectionTemplate, {
    memory_context: context,
    current_user_request: content,
  })
}

function formatRawMessage(message: Message): string {
  const role =
    message.role === "assistant"
      ? message.instanceId
        ? `assistant:${message.instanceId}`
        : "assistant"
      : message.role

  return `- [${role}] ${message.content}`
}

function applyInjectionTemplate(
  template: string,
  variables: Record<string, string>
): string {
  const hasVariables =
    template.includes("{{memory_context}}") || template.includes("{{current_user_request}}")
  const rendered = template.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_match, key: string) => {
    return variables[key] ?? ""
  })

  if (!hasVariables) {
    return [
      "You are continuing work inside an existing multi-agent project conversation.",
      "",
      variables.memory_context,
      "",
      "## Current User Request",
      variables.current_user_request,
    ].join("\n")
  }

  return rendered
}
