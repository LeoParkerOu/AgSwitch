import fs from "node:fs"
import path from "node:path"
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
import type { MessageRange } from "../types/memory"
import { DEFAULT_MEMORY_SYSTEM_CONFIG } from "../types/config"
import type { UiLanguage } from "../types/config"
import { mergeCoverageRanges } from "../rules/coverage-rules"
import type { ConfigService } from "./config-service"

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
    private readonly compressionSchedulerService?: CompressionSchedulerService,
    private readonly dbPath?: string,
    private readonly configService?: ConfigService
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
    const historyLookupCommand = this.buildHistoryLookupCommand(windowId, instanceId)
    const language = this.getPromptLanguage(windowId)
    const identityInstruction = buildAgentIdentityInstruction(agent, language)
    const injectionTemplate = this.getConfig(windowId).memoryInjection.promptTemplate
    const prompt = buildInjectedPrompt(
      content,
      plan,
      currentUserMessageId,
      injectionTemplate,
      historyLookupCommand,
      identityInstruction,
      language
    )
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
    const agent = this.agentStore.getByInstanceId(instanceId)
    const plan = this.loadingService?.buildLoadPlan({ instanceId })
    const historyLookupCommand = this.buildHistoryLookupCommand(windowId, instanceId)
    const language = this.getPromptLanguage(windowId)
    const identityInstruction = agent
      ? buildAgentIdentityInstruction(agent, language)
      : undefined
    const injectionTemplate = this.getConfig(windowId).memoryInjection.promptTemplate
    return buildInjectedPrompt(
      baseContent,
      plan,
      currentUserMessageId,
      injectionTemplate,
      historyLookupCommand,
      identityInstruction,
      language
    )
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

  private buildHistoryLookupCommand(windowId: string, instanceId: string): string | undefined {
    const sessionFile = this.ensureRuntimeSessionFile(windowId, instanceId)
    if (!sessionFile) {
      return undefined
    }

    return `python3 tools/history_lookup.py --session ${sessionFile}`
  }

  private ensureRuntimeSessionFile(windowId: string, instanceId: string): string | undefined {
    if (!this.dbPath) {
      return undefined
    }

    const projectPath = this.projectStore?.get(windowId)?.projectPath
    if (!projectPath) {
      return undefined
    }

    const runtimeDir = path.join(projectPath, ".vs-plugin", "runtime")
    const sessionPath = path.join(runtimeDir, "current-session.json")

    try {
      fs.mkdirSync(runtimeDir, { recursive: true })
      fs.writeFileSync(
        sessionPath,
        JSON.stringify(
          {
            dbPath: this.dbPath,
            windowId,
            currentAgentId: instanceId,
          },
          null,
          2
        ) + "\n",
        "utf-8"
      )
      return ".vs-plugin/runtime/current-session.json"
    } catch {
      return undefined
    }
  }

  private getPromptLanguage(windowId: string): UiLanguage {
    return this.getConfig(windowId).language
  }

  private getConfig(windowId: string) {
    return this.configService?.getWindowConfig(windowId) ??
      this.configStore?.get(windowId) ??
      DEFAULT_MEMORY_SYSTEM_CONFIG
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
  template?: string,
  historyLookupCommand?: string,
  identityInstruction?: string,
  language: UiLanguage = DEFAULT_MEMORY_SYSTEM_CONFIG.language
): string {
  const copy = getPromptCopy(language)
  if (!plan) {
    return content
  }

  const contextLines: string[] = []
  const filteredRawMessages = plan.context.rawMessages.filter(
    (message) => message.id !== currentUserMessageId
  )

  if (plan.context.background?.summary) {
    contextLines.push(copy.projectBackground)
    if (plan.context.background.sourceMessageRanges.length > 0) {
      contextLines.push(
        `${copy.sourceMessages} ${formatMessageRanges(plan.context.background.sourceMessageRanges)}`
      )
    }
    contextLines.push(plan.context.background.summary.trim())
  }

  if (plan.context.progressions.length > 0) {
    contextLines.push(copy.projectProgression)
    for (const entry of plan.context.progressions) {
      contextLines.push(
        `- [messages ${formatMessageRanges(entry.sourceMessageRanges)}] ${entry.title}: ${entry.summary}`
      )
    }
  }

  if (plan.context.milestones.length > 0) {
    contextLines.push(copy.milestones)
    for (const entry of plan.context.milestones) {
      contextLines.push(
        `- [messages ${formatMessageRanges(entry.sourceMessageRanges)}] ${entry.title}: ${entry.summary}`
      )
    }
  }

  if (plan.context.events.length > 0) {
    contextLines.push(copy.recentProjectEvents)
    for (const entry of plan.context.events) {
      contextLines.push(
        `- [messages ${formatMessageRanges(entry.sourceMessageRanges)}] ${entry.title}: ${entry.summary}`
      )
    }
  }

  if (filteredRawMessages.length > 0) {
    contextLines.push(copy.recentConversationContext)
    for (const message of filteredRawMessages) {
      contextLines.push(formatRawMessage(message))
    }
  }

  if (historyLookupCommand) {
    contextLines.push(copy.rawHistoryLookup)
    contextLines.push(copy.rawHistoryLookupHelp)
    contextLines.push(`- ${copy.rangeLookup} ${historyLookupCommand} --messages 101:108`)
    contextLines.push(`- ${copy.idLookup} ${historyLookupCommand} --ids 101,108,112`)
    contextLines.push(`- ${copy.fileLookup} ${historyLookupCommand} --file "/abs/path/to/file.ts"`)
    contextLines.push(copy.lookupHint)
  }

  if (contextLines.length === 0) {
    return content
  }

  const context = contextLines.join("\n")
  const injectionTemplate =
    template?.trim() || DEFAULT_MEMORY_SYSTEM_CONFIG.memoryInjection.promptTemplate || ""

  const injected = applyInjectionTemplate(injectionTemplate, {
    memory_context: context,
    current_user_request: content,
  })

  return identityInstruction ? `${identityInstruction}\n\n${injected}` : injected
}

function formatRawMessage(message: Message): string {
  const role =
    message.role === "assistant"
      ? message.instanceId
        ? `assistant:${message.instanceId}`
        : "assistant"
      : message.role

  const attachmentPaths = getMessageAttachmentPaths(message)
  const parts = [`- [message ${message.id}] [${role}] ${message.content}`]
  if (attachmentPaths.length > 0) {
    parts.push(`  attachments: ${attachmentPaths.join(", ")}`)
  }
  return parts.join("\n")
}

function getMessageAttachmentPaths(message: Message): string[] {
  const attachments = message.meta?.attachments
  if (!Array.isArray(attachments)) {
    return []
  }

  return attachments
    .map((attachment) =>
      attachment && typeof attachment === "object" && "path" in attachment
        ? String((attachment as { path?: unknown }).path || "").trim()
        : ""
    )
    .filter((path) => path.length > 0)
}

function formatMessageRanges(ranges: MessageRange[]): string {
  return ranges
    .map((range) =>
      range.startMessageId === range.endMessageId
        ? String(range.startMessageId)
        : `${range.startMessageId}-${range.endMessageId}`
    )
    .join(", ")
}

function buildAgentIdentityInstruction(agent: {
  displayName?: string
  roleLabel: string
  provider: string
  instanceId: string
}, language: UiLanguage): string {
  const name = agent.displayName || agent.roleLabel
  const copy = getPromptCopy(language)
  return [
    copy.activeAgentInstruction,
    copy.activeAgentLine(name),
    copy.providerLine(agent.provider),
    copy.instanceIdLine(agent.instanceId),
    copy.identityQuestionRule,
    copy.neverClaimOtherProviderRule,
    copy.previousAssistantRule,
    copy.unknownModelRule,
  ].join(" ")
}

function getPromptCopy(language: UiLanguage) {
  if (language === "zh") {
    return {
      projectBackground: "## 项目背景",
      sourceMessages: "源消息：",
      projectProgression: "## 项目演进",
      milestones: "## 里程碑",
      recentProjectEvents: "## 最近项目事件",
      recentConversationContext: "## 最近对话上下文",
      rawHistoryLookup: "## 原始历史回查",
      rawHistoryLookupHelp: "如果这些压缩后的上下文仍然不够，请在工作区根目录执行以下命令之一：",
      rangeLookup: "按范围查询：",
      idLookup: "按消息 id 查询：",
      fileLookup: "按文件查询：",
      lookupHint: "优先使用能拿到缺失细节的最小查询范围。",
      activeAgentInstruction: "## 当前 Agent 指令",
      activeAgentLine: (name: string) => `你当前正在扮演的 active agent 是：${name}。`,
      providerLine: (provider: string) => `你当前使用的 provider 是：${provider}。`,
      instanceIdLine: (instanceId: string) => `你的实例 id 是：${instanceId}。`,
      identityQuestionRule:
        "如果用户问你是谁、你是什么模型、你用什么 provider，或类似身份问题，只能依据这段指令回答。",
      neverClaimOtherProviderRule:
        "除非这段指令明确这样写，否则不要声称自己是 Claude、Anthropic 或其他 provider。",
      previousAssistantRule:
        "其他 agent 之前的 assistant 消息只是历史上下文，不定义你的身份。",
      unknownModelRule:
        "如果这段指令没有明确给出底层模型名，就不要猜测。",
    }
  }

  return {
    projectBackground: "## Project Background",
    sourceMessages: "Source messages:",
    projectProgression: "## Project Progression",
    milestones: "## Milestones",
    recentProjectEvents: "## Recent Project Events",
    recentConversationContext: "## Recent Conversation Context",
    rawHistoryLookup: "## Raw History Lookup",
    rawHistoryLookupHelp:
      "If this compressed context is still not enough, run one of these commands from the workspace root:",
    rangeLookup: "Range lookup:",
    idLookup: "Id lookup:",
    fileLookup: "File lookup:",
    lookupHint: "Prefer the smallest query that gives you the missing detail.",
    activeAgentInstruction: "## Active Agent Instruction",
    activeAgentLine: (name: string) => `You are the current active agent: ${name}.`,
    providerLine: (provider: string) => `Your provider is: ${provider}.`,
    instanceIdLine: (instanceId: string) => `Your instance id is: ${instanceId}.`,
    identityQuestionRule:
      "If the user asks who you are, what model you are, which provider you use, or similar identity questions, answer only from this instruction.",
    neverClaimOtherProviderRule:
      "Never claim to be Claude, Anthropic, or any other provider unless this instruction explicitly says so.",
    previousAssistantRule:
      "Previous assistant messages from other agents are historical context only and do not define your identity.",
    unknownModelRule:
      "If the exact underlying model name is not explicitly known from this instruction, do not guess it.",
  }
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
