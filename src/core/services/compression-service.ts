import { ClaudeCliAdapter } from "../../integrations/cli/claude-cli-adapter"
import { CodexCliAdapter } from "../../integrations/cli/codex-cli-adapter"
import type { CompressionClient } from "../../integrations/compression/compression-client"
import {
  buildCompressionSystemPrompt,
  buildMilestonesToProgressionPrompt,
  buildRawToMilestonePrompt,
} from "../../integrations/compression/default-compression-skill"
import { createPrefixedId } from "../../shared/ids"
import { nowIso } from "../../shared/time"
import type { AccountRecord } from "../types/account"
import {
  DEFAULT_MEMORY_SYSTEM_CONFIG,
  type MemoryCompressionStageConfig,
} from "../types/config"
import type { MilestoneEntry, ProgressionEntry } from "../types/history"
import type { CompressionJob } from "../types/job"
import type { MessageRange } from "../types/memory"
import type { AccountService } from "./account-service"
import { CliDetectionService } from "./cli-detection-service"
import type { CompactionCredentialVault } from "./compaction-credential-vault"
import { ConfigStore } from "../stores/config-store"
import { HistoryStore } from "../stores/history-store"
import { MessageStore } from "../stores/message-store"
import { ProjectStore } from "../stores/project-store"
import { resolveCliProviderId } from "../providers/cli-provider-registry"
import type { ConfigService } from "./config-service"

export type CompressionOutput =
  | { type: "milestone"; entry: MilestoneEntry }
  | { type: "progression"; entry: ProgressionEntry }

type CompressionOutputPayload = {
  title: string
  summary: string
}

type ResolvedCompactionRuntime =
  | {
      mode: "direct"
      model: string
      provider?: string
      baseUrl?: string
      apiKey?: string
      disableThinking?: boolean
    }
  | {
      mode: "account-cli"
      model: string
      account: AccountRecord
      cwd?: string
    }

export class CompressionService {
  private readonly cliDetectionService = new CliDetectionService()
  private readonly cliAdapters = {
    claude: new ClaudeCliAdapter(),
    "claudecode-cli": new ClaudeCliAdapter(),
    codex: new CodexCliAdapter(),
    "codex-cli": new CodexCliAdapter(),
  } as const

  public constructor(
    private readonly compressionClient: CompressionClient,
    private readonly messageStore: MessageStore,
    private readonly historyStore: HistoryStore,
    private readonly configStore: ConfigStore,
    private readonly projectStore?: ProjectStore,
    private readonly accountService?: AccountService,
    private readonly compactionCredentialVault?: CompactionCredentialVault,
    private readonly configService?: ConfigService
  ) {}

  public async runJob(job: CompressionJob): Promise<CompressionOutput> {
    if (job.type === "raw_to_milestone") {
      return this.compressRawToMilestone(job)
    }

    return this.compressMilestonesToProgression(job)
  }

  private async compressRawToMilestone(job: CompressionJob): Promise<CompressionOutput> {
    const messages = this.messageStore.listByRanges(job.windowId, job.sourceMessageRanges)
    const stageConfig = this.getRawToMilestoneConfig(job.windowId)
    const runtimeConfig = await this.resolveCompactionRuntime(job.windowId)
    const rawMessagesContent = buildRawToMilestonePrompt(messages)
    const promptPair = this.buildCompressionPrompts(
      job,
      stageConfig.promptTemplate,
      { raw_messages: rawMessagesContent },
      rawMessagesContent
    )
    const response = await this.runCompressionRequest(
      runtimeConfig,
      promptPair.systemPrompt,
      promptPair.userPrompt
    )

    const entry: MilestoneEntry = {
      id: createPrefixedId("ms", firstMessageId(job.sourceMessageRanges)),
      type: "milestone",
      windowId: job.windowId,
      title: response.title,
      summary: response.summary,
      sourceMessageRanges: job.sourceMessageRanges,
      sourceRawMessageCount: messages.length,
      createdAt: nowIso(),
      updatedAt: nowIso(),
    }

    return { type: "milestone", entry }
  }

  private async compressMilestonesToProgression(job: CompressionJob): Promise<CompressionOutput> {
    const milestones = this.historyStore
      .listMilestones(job.windowId)
      .filter((milestone) => job.sourceMilestoneIds.includes(milestone.id))
    const stageConfig = this.getMilestonesToProgressionConfig(job.windowId)
    const runtimeConfig = await this.resolveCompactionRuntime(job.windowId)
    const milestonesContent = buildMilestonesToProgressionPrompt(milestones)
    const promptPair = this.buildCompressionPrompts(
      job,
      stageConfig.promptTemplate,
      { milestones: milestonesContent },
      milestonesContent
    )
    const response = await this.runCompressionRequest(
      runtimeConfig,
      promptPair.systemPrompt,
      promptPair.userPrompt
    )

    const entry: ProgressionEntry = {
      id: createPrefixedId("pr", firstMessageId(job.sourceMessageRanges)),
      type: "progression",
      windowId: job.windowId,
      title: response.title,
      summary: response.summary,
      sourceMessageRanges: job.sourceMessageRanges,
      sourceMilestoneIds: job.sourceMilestoneIds,
      createdAt: nowIso(),
      updatedAt: nowIso(),
    }

    return { type: "progression", entry }
  }

  private getRawToMilestoneConfig(windowId: string): MemoryCompressionStageConfig {
    const config = this.getConfig(windowId)
    return config.rawToMilestoneCompression
  }

  private getMilestonesToProgressionConfig(windowId: string): MemoryCompressionStageConfig {
    const config = this.getConfig(windowId)
    return config.milestonesToProgressionCompression
  }

  private async resolveCompactionRuntime(windowId: string): Promise<ResolvedCompactionRuntime> {
    const config = this.getConfig(windowId)
    const runtime = config.compactionRuntime
    const directApiKey =
      (this.compactionCredentialVault
        ? await this.compactionCredentialVault.get(windowId)
        : null) ??
      runtime.apiKey

    if (runtime.targetType === "direct" && runtime.provider?.trim() && directApiKey) {
      return {
        mode: "direct",
        model: runtime.model,
        provider: runtime.provider,
        baseUrl: runtime.baseUrl,
        apiKey: directApiKey,
        disableThinking: Boolean(runtime.disableThinking),
      }
    }

    if (runtime.targetType === "account" && runtime.accountId && this.accountService) {
      const account = await this.accountService.getAccount(runtime.accountId)
      if (account && this.isAccountUsableForCompaction(account)) {
        return this.buildAccountRuntime(runtime.model, windowId, account)
      }
    }

    const fallbackAccount = await this.findFallbackAccount()
    if (fallbackAccount) {
      return this.buildAccountRuntime(runtime.model, windowId, fallbackAccount)
    }

    if (runtime.provider?.trim() && directApiKey) {
      return {
        mode: "direct",
        model: runtime.model,
        provider: runtime.provider,
        baseUrl: runtime.baseUrl,
        apiKey: directApiKey,
        disableThinking: Boolean(runtime.disableThinking),
      }
    }

    if (!this.accountService && !this.compactionCredentialVault) {
      return {
        mode: "direct",
        model: runtime.model,
        provider: runtime.provider,
        baseUrl: runtime.baseUrl,
        apiKey: directApiKey,
        disableThinking: Boolean(runtime.disableThinking),
      }
    }

    throw new Error(
      "Compaction runtime is not ready. Configure a direct provider key or connect a usable account."
    )
  }

  private async findFallbackAccount(): Promise<AccountRecord | null> {
    if (!this.accountService) {
      return null
    }

    const accounts = await this.accountService.listAccounts()
    const orderedAccounts = [
      ...accounts.filter((account) => account.isDefault),
      ...accounts.filter((account) => !account.isDefault),
    ]
    return orderedAccounts.find((account) => this.isAccountUsableForCompaction(account)) ?? null
  }

  private getConfig(windowId: string) {
    return this.configService?.getWindowConfig(windowId) ??
      this.configStore.get(windowId) ??
      DEFAULT_MEMORY_SYSTEM_CONFIG
  }

  private isAccountUsableForCompaction(account: AccountRecord): boolean {
    return this.cliDetectionService.check(account.provider) === "installed_authenticated"
  }

  private buildAccountRuntime(
    model: string,
    windowId: string,
    account: AccountRecord
  ): ResolvedCompactionRuntime {
    const projectPath = this.projectStore?.get(windowId)?.projectPath
    return {
      mode: "account-cli",
      model,
      account,
      cwd: projectPath,
    }
  }

  private async runCompressionRequest(
    runtime: ResolvedCompactionRuntime,
    systemPrompt: string,
    userPrompt: string
  ): Promise<CompressionOutputPayload> {
    if (runtime.mode === "account-cli") {
      return this.runCliCompression(runtime.account, runtime.model, systemPrompt, userPrompt, runtime.cwd)
    }

    return this.compressionClient.compress({
      systemPrompt,
      userPrompt,
      model: runtime.model,
      provider: runtime.provider,
      baseUrl: runtime.baseUrl,
      apiKey: runtime.apiKey,
      disableThinking: Boolean(runtime.disableThinking),
    })
  }

  private async runCliCompression(
    account: AccountRecord,
    model: string,
    systemPrompt: string,
    userPrompt: string,
    cwd?: string
  ): Promise<CompressionOutputPayload> {
    const providerId = resolveCliProviderId(account.provider) ?? account.provider
    const adapter = this.cliAdapters[providerId as keyof typeof this.cliAdapters]
    if (!adapter) {
      throw new Error(`Compaction does not support ${providerId} CLI yet.`)
    }

    const prompt = [
      systemPrompt,
      "",
      `Use model: ${model}.`,
      "Return only valid JSON with this exact shape:",
      '{"title":"short title","summary":"compact summary"}',
      "Do not add markdown fences or any other text.",
      "",
      userPrompt,
    ].join("\n")

    let fullText = ""
    for await (const chunk of adapter.sendMessage(prompt, undefined, cwd)) {
      if (chunk.type === "text" && chunk.content) {
        fullText += chunk.content
      }
      if (chunk.type === "error") {
        throw new Error(chunk.content || `${account.displayName} compaction failed.`)
      }
    }

    const parsed = parseCompressionPayload(fullText)
    if (!parsed) {
      throw new Error(
        `${account.displayName} returned an invalid compaction result. Expected JSON with title and summary.`
      )
    }

    return parsed
  }

  private buildCompressionPrompts(
    job: CompressionJob,
    promptTemplate: string | undefined,
    variables: Record<string, string>,
    fallbackUserPrompt: string
  ): { systemPrompt: string; userPrompt: string } {
    const basePrompt = buildCompressionSystemPrompt(job)
    const trimmedTemplate = promptTemplate?.trim()
    const formatHint = "Return valid JSON with keys title and summary."
    if (!trimmedTemplate) {
      return {
        systemPrompt: `${basePrompt}\n${formatHint}`,
        userPrompt: fallbackUserPrompt,
      }
    }

    const renderedTemplate = applyTemplateVariables(trimmedTemplate, variables)
    const usesVariables = Object.keys(variables).some((key) =>
      trimmedTemplate.includes(`{{${key}}}`)
    )

    return {
      systemPrompt: `${renderedTemplate}\n\n${basePrompt}\n${formatHint}`,
      userPrompt: usesVariables ? "请严格按上面的要求输出结果。" : fallbackUserPrompt,
    }
  }
}

function firstMessageId(ranges: MessageRange[]): number {
  return ranges.length > 0 ? ranges[0].startMessageId : 0
}

function parseCompressionPayload(rawText: string): CompressionOutputPayload | null {
  const trimmed = rawText.trim()
  if (!trimmed) {
    return null
  }

  const withoutFences = trimmed
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .trim()
  const candidate = extractJsonObject(withoutFences)
  if (!candidate) {
    return null
  }

  try {
    const parsed = JSON.parse(candidate) as Record<string, unknown>
    const title = typeof parsed.title === "string" ? parsed.title.trim() : ""
    const summary = typeof parsed.summary === "string" ? parsed.summary.trim() : ""
    if (!title || !summary) {
      return null
    }
    return { title, summary }
  } catch {
    return null
  }
}

function extractJsonObject(text: string): string | null {
  const start = text.indexOf("{")
  const end = text.lastIndexOf("}")
  if (start === -1 || end === -1 || end <= start) {
    return null
  }
  return text.slice(start, end + 1)
}

function applyTemplateVariables(template: string, variables: Record<string, string>): string {
  return template.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_match, key: string) => {
    return variables[key] ?? ""
  })
}
