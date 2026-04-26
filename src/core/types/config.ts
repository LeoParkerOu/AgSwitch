export interface MemoryCompressionProfile {
  profileId: string
  name: string
  model: string
  skillId: string
  promptTemplate?: string
  provider?: string
  baseUrl?: string
  apiKey?: string
}

export interface MemoryCompressionStageConfig {
  enabled: boolean
  skillId: string
  promptTemplate?: string
  // Legacy fields kept so older persisted configs/tests still deserialize cleanly.
  model?: string
  provider?: string
  baseUrl?: string
  apiKey?: string
}

export interface MemoryInjectionConfig {
  promptTemplate?: string
}

export interface CompactionRuntimeConfig {
  enabled: boolean
  targetType: "account" | "direct"
  accountId?: string
  model: string
  provider?: string
  baseUrl?: string
  apiKey?: string
  hasDirectApiKey?: boolean
  disableThinking?: boolean
}

export interface BridgeExecutionConfig {
  executorId: string
  autoIngestResults: boolean
  decisionPolicy: "manual" | "auto_approve" | "auto_reject"
  instanceExecutorIds?: Record<string, string>
  instanceAutoIngestResults?: Record<string, boolean>
  instanceDecisionPolicies?: Record<string, "manual" | "auto_approve" | "auto_reject">
}

export interface MemorySystemConfig {
  memoryActiveWindowSize: number
  historyRawBatchSize: number
  progressionCompactionThreshold: number
  defaultContextLoadLimit: number
  // Legacy raw-to-milestone config fields kept for compatibility with older persisted data.
  compression: MemoryCompressionStageConfig
  compressionProfiles: MemoryCompressionProfile[]
  primaryCompressionProfileId: string
  rawToMilestoneCompression: MemoryCompressionStageConfig
  rawToMilestoneProfiles: MemoryCompressionProfile[]
  primaryRawToMilestoneProfileId: string
  milestonesToProgressionCompression: MemoryCompressionStageConfig
  memoryInjection: MemoryInjectionConfig
  compactionRuntime: CompactionRuntimeConfig
  bridge: BridgeExecutionConfig
}

export const DEFAULT_PRIMARY_COMPRESSION_PROFILE_ID = "default-primary-compression"

export const DEFAULT_RAW_TO_MILESTONE_PROMPT_TEMPLATE = `你是项目记忆压缩助手。你的任务是把一段较早的项目会话压缩成一个 milestone。

请严格遵守：
1. 只总结输入里已经明确出现的信息，不要补充臆测。
2. 重点保留：已完成事项、关键决策、重要约束、失败与风险、后续待办。
3. 不要逐条复述聊天原文，要提炼成便于后续 agent 继续工作的项目记忆。
4. 输出必须尽量短、密、可执行。
5. 输出结果必须是一个 JSON 对象，只包含两个字段：title、summary。`
  + `

待压缩的 raw session 内容如下：
{{raw_messages}}`

export const DEFAULT_MILESTONE_TO_PROGRESSION_PROMPT_TEMPLATE = `你是项目记忆压缩助手。你的任务是把多个 milestone 继续压缩成一个更高层的 progression。

请严格遵守：
1. 只总结输入里已经明确出现的信息，不要补充臆测。
2. 重点保留项目阶段演进、重要转折、关键架构/产品决策、持续性约束与风险。
3. 不要重复 milestone 的细枝末节，要强调“项目是怎么一步步推进到现在的”。
4. 输出结果要足够短，但能帮助后续 agent 快速理解长期上下文。
5. 输出结果必须是一个 JSON 对象，只包含两个字段：title、summary。`
  + `

待压缩的 milestones 如下：
{{milestones}}`

export const DEFAULT_MEMORY_INJECTION_PROMPT_TEMPLATE = `你会收到一段“项目共享记忆”和当前用户请求。

请遵守：
1. 只有当共享记忆与当前请求相关时才使用它。
2. 不要机械复述共享记忆原文，而是把它当作背景上下文。
3. 如果共享记忆与当前请求无关，就忽略它，直接完成当前请求。
4. 你的回答重点始终是当前用户这一次要解决的问题。

项目共享记忆：
{{memory_context}}

当前用户请求：
{{current_user_request}}`

export const DEFAULT_PRIMARY_COMPRESSION_PROFILE: MemoryCompressionProfile = {
  profileId: DEFAULT_PRIMARY_COMPRESSION_PROFILE_ID,
  name: "默认压缩",
  model: "default-cheap-model",
  skillId: "default-memory-compression",
  promptTemplate: DEFAULT_RAW_TO_MILESTONE_PROMPT_TEMPLATE,
  provider: "default",
}

export const DEFAULT_MEMORY_SYSTEM_CONFIG: MemorySystemConfig = {
  memoryActiveWindowSize: 10,
  historyRawBatchSize: 10,
  progressionCompactionThreshold: 10,
  defaultContextLoadLimit: 10,
  compression: {
    enabled: true,
    model: "default-cheap-model",
    skillId: "default-memory-compression",
  },
  compressionProfiles: [DEFAULT_PRIMARY_COMPRESSION_PROFILE],
  primaryCompressionProfileId: DEFAULT_PRIMARY_COMPRESSION_PROFILE_ID,
  rawToMilestoneCompression: {
    enabled: true,
    skillId: "default-memory-compression",
    promptTemplate: DEFAULT_RAW_TO_MILESTONE_PROMPT_TEMPLATE,
  },
  rawToMilestoneProfiles: [DEFAULT_PRIMARY_COMPRESSION_PROFILE],
  primaryRawToMilestoneProfileId: DEFAULT_PRIMARY_COMPRESSION_PROFILE_ID,
  milestonesToProgressionCompression: {
    enabled: true,
    skillId: "default-memory-compression",
    promptTemplate: DEFAULT_MILESTONE_TO_PROGRESSION_PROMPT_TEMPLATE,
  },
  memoryInjection: {
    promptTemplate: DEFAULT_MEMORY_INJECTION_PROMPT_TEMPLATE,
  },
  compactionRuntime: {
    enabled: true,
    targetType: "direct",
    model: "default-cheap-model",
    provider: "default",
    hasDirectApiKey: false,
    disableThinking: false,
  },
  bridge: {
    executorId: "mock-bridge-executor",
    autoIngestResults: false,
    decisionPolicy: "manual",
    instanceExecutorIds: {},
    instanceAutoIngestResults: {},
    instanceDecisionPolicies: {},
  },
}
