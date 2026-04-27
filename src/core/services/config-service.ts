import { nowIso } from "../../shared/time"
import { ConfigStore } from "../stores/config-store"
import { DEFAULT_WINDOW_ID } from "../types/project"
import type { CompactionCredentialVault } from "./compaction-credential-vault"
import {
  type AppearanceConfig,
  type AppearanceDensity,
  type AppearanceFontSize,
  type AppearanceSkin,
  type CompactionRuntimeConfig,
  DEFAULT_MEMORY_SYSTEM_CONFIG,
  type BridgeExecutionConfig,
  type MemoryCompressionStageConfig,
  type MemoryCompressionProfile,
  type MemorySystemConfig,
  type UiLanguage,
  getDefaultPromptTemplates,
  getLegacyPromptTemplates,
} from "../types/config"
import { resolveBridgeExecutionSettings } from "../rules/bridge-config-rules"
import { createRuntimePrefixedId } from "../../shared/ids"

export interface UpdateWindowBridgeConfigInput {
  windowId: string
  executorId?: string
  autoIngestResults?: boolean
  decisionPolicy?: "manual" | "auto_approve" | "auto_reject"
}

export interface UpdateInstanceBridgeConfigInput {
  windowId: string
  instanceId: string
  executorId?: string
  autoIngestResults?: boolean
  decisionPolicy?: "manual" | "auto_approve" | "auto_reject"
}

export interface SaveCompressionProfileInput {
  windowId: string
  profileId?: string
  name: string
  model: string
  skillId?: string
  promptTemplate?: string
  provider?: string
  baseUrl?: string
  apiKey?: string
}

export interface UpdateMemorySettingsInput {
  windowId: string
  historyRawBatchSize?: number
  progressionCompactionThreshold?: number
}

export interface SaveCompressionStageConfigInput {
  windowId: string
  model?: string
  skillId?: string
  promptTemplate?: string
  provider?: string
  baseUrl?: string
  apiKey?: string
}

export interface UpdateMemoryInjectionInput {
  windowId: string
  promptTemplate?: string
}

export interface UpdateCompactionRuntimeInput {
  windowId: string
  targetType: "account" | "direct"
  accountId?: string
  model: string
  provider?: string
  baseUrl?: string
  apiKey?: string
  disableThinking?: boolean
}

export interface UpdateDefaultAppearanceInput {
  windowId: string
  skin?: AppearanceSkin
  density?: AppearanceDensity
  fontSize?: AppearanceFontSize
  language?: UiLanguage
}

export interface UpdateWindowAppearanceInput {
  windowId: string
  skin?: AppearanceSkin
  density?: AppearanceDensity
  fontSize?: AppearanceFontSize
}

export class ConfigService {
  public constructor(
    private readonly configStore: ConfigStore,
    private readonly compactionCredentialVault?: CompactionCredentialVault
  ) {}

  public getWindowConfig(windowId: string): MemorySystemConfig {
    const globalConfig = this.getGlobalSettingsConfig(windowId)
    const windowConfig =
      windowId !== DEFAULT_WINDOW_ID ? this.configStore.get(windowId) : null

    return {
      ...globalConfig,
      defaultAppearance: globalConfig.defaultAppearance,
      windowAppearance: windowConfig?.windowAppearance ?? globalConfig.windowAppearance,
      bridge: windowConfig?.bridge ?? globalConfig.bridge,
    }
  }

  public getDefaultAppearance(windowId: string): AppearanceConfig {
    return this.getGlobalSettingsConfig(windowId).defaultAppearance
  }

  public getLanguage(windowId: string): UiLanguage {
    return this.getGlobalSettingsConfig(windowId).language
  }

  public getWindowAppearancePreference(windowId: string) {
    if (windowId === DEFAULT_WINDOW_ID) {
      return {}
    }
    return this.configStore.get(windowId)?.windowAppearance ?? {}
  }

  public getResolvedAppearance(windowId: string): AppearanceConfig {
    const config = this.getWindowConfig(windowId)
    return {
      ...config.defaultAppearance,
      ...config.windowAppearance,
    }
  }

  public updateDefaultAppearance(input: UpdateDefaultAppearanceInput): MemorySystemConfig {
    const current = this.getGlobalSettingsConfig(input.windowId)
    const previousLanguage = current.language
    const nextLanguage = input.language ?? previousLanguage
    const next: MemorySystemConfig = {
      ...current,
      defaultAppearance: {
        ...current.defaultAppearance,
        ...(input.skin !== undefined ? { skin: input.skin } : {}),
        ...(input.density !== undefined ? { density: input.density } : {}),
        ...(input.fontSize !== undefined ? { fontSize: input.fontSize } : {}),
      },
      ...(input.language !== undefined ? { language: input.language } : {}),
    }
    if (input.language !== undefined && nextLanguage !== previousLanguage) {
      applyLanguageToDefaultPromptTemplates(next, previousLanguage, nextLanguage)
    }
    this.configStore.upsert(DEFAULT_WINDOW_ID, next, nowIso())
    return next
  }

  public updateWindowAppearance(input: UpdateWindowAppearanceInput): MemorySystemConfig {
    const current = this.getWindowConfig(input.windowId)
    const next: MemorySystemConfig = {
      ...current,
      windowAppearance: {
        ...(input.skin !== undefined ? { skin: input.skin } : {}),
        ...(input.density !== undefined ? { density: input.density } : {}),
        ...(input.fontSize !== undefined ? { fontSize: input.fontSize } : {}),
      },
    }
    this.configStore.upsert(input.windowId, next, nowIso())
    return next
  }

  public updateWindowBridgeConfig(input: UpdateWindowBridgeConfigInput): MemorySystemConfig {
    const current = this.getWindowConfig(input.windowId)
    const next: MemorySystemConfig = {
      ...current,
      bridge: {
        ...current.bridge,
        ...(input.executorId !== undefined ? { executorId: input.executorId } : {}),
        ...(input.autoIngestResults !== undefined
          ? { autoIngestResults: input.autoIngestResults }
          : {}),
        ...(input.decisionPolicy !== undefined ? { decisionPolicy: input.decisionPolicy } : {}),
      },
    }

    this.configStore.upsert(input.windowId, next, nowIso())
    return next
  }

  public updateInstanceBridgeConfig(input: UpdateInstanceBridgeConfigInput): MemorySystemConfig {
    const current = this.getWindowConfig(input.windowId)
    const nextBridge: BridgeExecutionConfig = {
      ...current.bridge,
      instanceExecutorIds: {
        ...current.bridge.instanceExecutorIds,
        ...(input.executorId !== undefined
          ? { [input.instanceId]: input.executorId }
          : {}),
      },
      instanceAutoIngestResults: {
        ...current.bridge.instanceAutoIngestResults,
        ...(input.autoIngestResults !== undefined
          ? { [input.instanceId]: input.autoIngestResults }
          : {}),
      },
      instanceDecisionPolicies: {
        ...current.bridge.instanceDecisionPolicies,
        ...(input.decisionPolicy !== undefined
          ? { [input.instanceId]: input.decisionPolicy }
          : {}),
      },
    }

    const next: MemorySystemConfig = {
      ...current,
      bridge: nextBridge,
    }

    this.configStore.upsert(input.windowId, next, nowIso())
    return next
  }

  public clearInstanceBridgeConfig(windowId: string, instanceId: string): MemorySystemConfig {
    const current = this.getWindowConfig(windowId)
    const nextBridge: BridgeExecutionConfig = {
      ...current.bridge,
      instanceExecutorIds: omitKey(current.bridge.instanceExecutorIds, instanceId),
      instanceAutoIngestResults: omitKey(current.bridge.instanceAutoIngestResults, instanceId),
      instanceDecisionPolicies: omitKey(current.bridge.instanceDecisionPolicies, instanceId),
    }

    const next: MemorySystemConfig = {
      ...current,
      bridge: nextBridge,
    }

    this.configStore.upsert(windowId, next, nowIso())
    return next
  }

  public getResolvedBridgeSettings(windowId: string, instanceId: string) {
    return resolveBridgeExecutionSettings(this.getWindowConfig(windowId).bridge, instanceId)
  }

  public updateMemorySettings(input: UpdateMemorySettingsInput): MemorySystemConfig {
    const current = this.getGlobalSettingsConfig(input.windowId)
    const historyRawBatchSize = normalizePositiveInteger(
      input.historyRawBatchSize,
      "Memory N must be a positive integer."
    )
    const progressionCompactionThreshold = normalizePositiveInteger(
      input.progressionCompactionThreshold,
      "Memory M must be a positive integer."
    )
    const next: MemorySystemConfig = {
      ...current,
      memoryActiveWindowSize: historyRawBatchSize ?? current.memoryActiveWindowSize,
      historyRawBatchSize: historyRawBatchSize ?? current.historyRawBatchSize,
      progressionCompactionThreshold:
        progressionCompactionThreshold ?? current.progressionCompactionThreshold,
      defaultContextLoadLimit: historyRawBatchSize ?? current.defaultContextLoadLimit,
    }

    this.configStore.upsert(DEFAULT_WINDOW_ID, next, nowIso())
    return next
  }

  public listCompressionProfiles(windowId: string): MemoryCompressionProfile[] {
    return this.getGlobalSettingsConfig(windowId).rawToMilestoneProfiles
  }

  public getPrimaryCompressionProfile(windowId: string): MemoryCompressionProfile {
    const config = this.getGlobalSettingsConfig(windowId)
    return (
      config.rawToMilestoneProfiles.find(
        (profile) => profile.profileId === config.primaryRawToMilestoneProfileId
      ) ?? config.rawToMilestoneProfiles[0]
    )
  }

  public saveCompressionProfile(input: SaveCompressionProfileInput): MemorySystemConfig {
    const current = this.getGlobalSettingsConfig(input.windowId)
    const name = input.name.trim()
    const model = input.model.trim()
    if (!name) {
      throw new Error("Compression profile name is required.")
    }
    if (!model) {
      throw new Error("Compression model is required.")
    }
    const profileId = input.profileId ?? createRuntimePrefixedId("cmp")
    const existing = current.rawToMilestoneProfiles.find((profile) => profile.profileId === profileId)
    const nextProfile: MemoryCompressionProfile = {
      profileId,
      name,
      model,
      skillId:
        input.skillId ?? existing?.skillId ?? current.rawToMilestoneCompression.skillId,
      promptTemplate: input.promptTemplate?.trim() || undefined,
      provider: input.provider?.trim() || undefined,
      baseUrl: input.baseUrl?.trim() || undefined,
      apiKey: input.apiKey?.trim() || undefined,
    }
    const remaining = current.rawToMilestoneProfiles.filter((profile) => profile.profileId !== profileId)
    const nextProfiles = [...remaining, nextProfile]
    const isPrimary =
      current.primaryRawToMilestoneProfileId === profileId ||
      current.rawToMilestoneProfiles.length === 0
    const primaryProfileId = isPrimary ? profileId : current.primaryRawToMilestoneProfileId
    const primaryProfile =
      nextProfiles.find((profile) => profile.profileId === primaryProfileId) ?? nextProfiles[0]

    const next: MemorySystemConfig = {
      ...current,
      compressionProfiles: nextProfiles,
      primaryCompressionProfileId: primaryProfile.profileId,
      rawToMilestoneProfiles: nextProfiles,
      primaryRawToMilestoneProfileId: primaryProfile.profileId,
      compression: {
        ...current.rawToMilestoneCompression,
        model: primaryProfile.model,
        skillId: primaryProfile.skillId,
        promptTemplate: primaryProfile.promptTemplate,
        provider: primaryProfile.provider,
        baseUrl: primaryProfile.baseUrl,
        apiKey: primaryProfile.apiKey,
      },
      rawToMilestoneCompression: {
        ...current.rawToMilestoneCompression,
        model: primaryProfile.model,
        skillId: primaryProfile.skillId,
        promptTemplate: primaryProfile.promptTemplate,
        provider: primaryProfile.provider,
        baseUrl: primaryProfile.baseUrl,
        apiKey: primaryProfile.apiKey,
      },
    }

    this.configStore.upsert(DEFAULT_WINDOW_ID, next, nowIso())
    return next
  }

  public setPrimaryCompressionProfile(windowId: string, profileId: string): MemorySystemConfig {
    const current = this.getGlobalSettingsConfig(windowId)
    const target = current.rawToMilestoneProfiles.find((profile) => profile.profileId === profileId)
    if (!target) {
      throw new Error(`Compression profile not found: ${profileId}`)
    }

    const next: MemorySystemConfig = {
      ...current,
      primaryCompressionProfileId: profileId,
      primaryRawToMilestoneProfileId: profileId,
      compression: {
        ...current.rawToMilestoneCompression,
        model: target.model,
        skillId: target.skillId,
        promptTemplate: target.promptTemplate,
        provider: target.provider,
        baseUrl: target.baseUrl,
        apiKey: target.apiKey,
      },
      rawToMilestoneCompression: {
        ...current.rawToMilestoneCompression,
        model: target.model,
        skillId: target.skillId,
        promptTemplate: target.promptTemplate,
        provider: target.provider,
        baseUrl: target.baseUrl,
        apiKey: target.apiKey,
      },
    }

    this.configStore.upsert(DEFAULT_WINDOW_ID, next, nowIso())
    return next
  }

  public deleteCompressionProfile(windowId: string, profileId: string): MemorySystemConfig {
    const current = this.getGlobalSettingsConfig(windowId)
    const nextProfiles = current.rawToMilestoneProfiles.filter((profile) => profile.profileId !== profileId)
    if (nextProfiles.length === 0) {
      throw new Error("At least one compression profile must remain.")
    }

    const nextPrimaryId =
      current.primaryRawToMilestoneProfileId === profileId
        ? nextProfiles[0].profileId
        : current.primaryRawToMilestoneProfileId
    const nextPrimary =
      nextProfiles.find((profile) => profile.profileId === nextPrimaryId) ?? nextProfiles[0]

    const next: MemorySystemConfig = {
      ...current,
      compressionProfiles: nextProfiles,
      primaryCompressionProfileId: nextPrimary.profileId,
      rawToMilestoneProfiles: nextProfiles,
      primaryRawToMilestoneProfileId: nextPrimary.profileId,
      compression: {
        ...current.rawToMilestoneCompression,
        model: nextPrimary.model,
        skillId: nextPrimary.skillId,
        promptTemplate: nextPrimary.promptTemplate,
        provider: nextPrimary.provider,
        baseUrl: nextPrimary.baseUrl,
        apiKey: nextPrimary.apiKey,
      },
      rawToMilestoneCompression: {
        ...current.rawToMilestoneCompression,
        model: nextPrimary.model,
        skillId: nextPrimary.skillId,
        promptTemplate: nextPrimary.promptTemplate,
        provider: nextPrimary.provider,
        baseUrl: nextPrimary.baseUrl,
        apiKey: nextPrimary.apiKey,
      },
    }

    this.configStore.upsert(DEFAULT_WINDOW_ID, next, nowIso())
    return next
  }

  public getProgressionCompression(windowId: string): MemoryCompressionStageConfig {
    return this.getGlobalSettingsConfig(windowId).milestonesToProgressionCompression
  }

  public saveProgressionCompression(input: SaveCompressionStageConfigInput): MemorySystemConfig {
    const current = this.getGlobalSettingsConfig(input.windowId)
    const next = {
      ...current,
      milestonesToProgressionCompression: {
        ...current.milestonesToProgressionCompression,
        ...normalizeCompressionStageInput(input, current.milestonesToProgressionCompression),
      },
    }
    this.configStore.upsert(DEFAULT_WINDOW_ID, next, nowIso())
    return next
  }

  public updateMemoryInjection(input: UpdateMemoryInjectionInput): MemorySystemConfig {
    const current = this.getGlobalSettingsConfig(input.windowId)
    const next = {
      ...current,
      memoryInjection: {
        ...current.memoryInjection,
        promptTemplate: input.promptTemplate?.trim() || undefined,
      },
    }
    this.configStore.upsert(DEFAULT_WINDOW_ID, next, nowIso())
    return next
  }

  public getCompactionRuntime(windowId: string): CompactionRuntimeConfig {
    const runtime = this.getGlobalSettingsConfig(windowId).compactionRuntime
    return {
      ...runtime,
      apiKey: undefined,
    }
  }

  public async getCompactionRuntimeState(windowId: string): Promise<CompactionRuntimeConfig> {
    const current = this.getGlobalSettingsConfig(windowId)
    const legacyApiKey = current.compactionRuntime.apiKey?.trim() || ""
    const storedApiKey = this.compactionCredentialVault
      ? await this.compactionCredentialVault.get(windowId)
      : null

    if (legacyApiKey && this.compactionCredentialVault && !storedApiKey) {
      await this.compactionCredentialVault.set(DEFAULT_WINDOW_ID, legacyApiKey)
      const next = {
        ...current,
        compactionRuntime: {
          ...current.compactionRuntime,
          apiKey: undefined,
          hasDirectApiKey: true,
        },
      }
      this.configStore.upsert(DEFAULT_WINDOW_ID, next, nowIso())
      return {
        ...next.compactionRuntime,
        apiKey: undefined,
      }
    }

    if (storedApiKey && this.compactionCredentialVault) {
      await this.compactionCredentialVault.set(DEFAULT_WINDOW_ID, storedApiKey)
    }

    return {
      ...current.compactionRuntime,
      apiKey: undefined,
      hasDirectApiKey: Boolean(storedApiKey || legacyApiKey || current.compactionRuntime.hasDirectApiKey),
    }
  }

  public async updateCompactionRuntime(input: UpdateCompactionRuntimeInput): Promise<MemorySystemConfig> {
    const current = this.getGlobalSettingsConfig(input.windowId)
    const model = input.model.trim()
    if (input.targetType === "direct" && !model) {
      throw new Error("Compaction model is required.")
    }
    if (input.targetType === "account" && !input.accountId?.trim()) {
      throw new Error("Compaction account is required.")
    }
    if (input.targetType === "direct" && !(input.provider?.trim())) {
      throw new Error("Compaction provider is required.")
    }

    const nextApiKey =
      input.targetType === "direct" ? input.apiKey?.trim() || undefined : undefined

    if (input.targetType === "direct" && nextApiKey && this.compactionCredentialVault) {
      await this.compactionCredentialVault.set(DEFAULT_WINDOW_ID, nextApiKey)
    }

    const next = {
      ...current,
      compactionRuntime: {
        ...current.compactionRuntime,
        targetType: input.targetType,
        accountId: input.targetType === "account" ? input.accountId?.trim() : undefined,
        model:
          input.targetType === "account"
            ? current.compactionRuntime.model
            : model,
        provider: input.targetType === "direct" ? input.provider?.trim() || undefined : undefined,
        baseUrl: input.targetType === "direct" ? input.baseUrl?.trim() || undefined : undefined,
        apiKey: undefined,
        disableThinking: input.targetType === "direct" ? Boolean(input.disableThinking) : false,
        hasDirectApiKey:
          input.targetType === "direct"
            ? Boolean(
                nextApiKey ||
                  current.compactionRuntime.hasDirectApiKey ||
                  current.compactionRuntime.apiKey
              )
            : current.compactionRuntime.hasDirectApiKey,
      },
    }
    this.configStore.upsert(DEFAULT_WINDOW_ID, next, nowIso())
    return next
  }

  private getGlobalSettingsConfig(windowId?: string): MemorySystemConfig {
    const globalConfig = this.configStore.get(DEFAULT_WINDOW_ID)
    if (globalConfig) {
      if (upgradeLegacyCompressionPromptTemplates(globalConfig)) {
        this.configStore.upsert(DEFAULT_WINDOW_ID, globalConfig, nowIso())
      }
      return globalConfig
    }

    const windowConfig = windowId ? this.configStore.get(windowId) : null
    if (windowConfig) {
      upgradeLegacyCompressionPromptTemplates(windowConfig)
      this.configStore.upsert(DEFAULT_WINDOW_ID, windowConfig, nowIso())
      return windowConfig
    }

    return DEFAULT_MEMORY_SYSTEM_CONFIG
  }
}

function applyLanguageToDefaultPromptTemplates(
  config: MemorySystemConfig,
  previousLanguage: UiLanguage,
  nextLanguage: UiLanguage
): void {
  const previousDefaults = getDefaultPromptTemplates(previousLanguage)
  const nextDefaults = getDefaultPromptTemplates(nextLanguage)

  const shouldReplace = (value: string | undefined, previousDefault: string) => {
    const trimmed = value?.trim()
    return !trimmed || trimmed === previousDefault.trim()
  }

  if (shouldReplace(config.rawToMilestoneCompression.promptTemplate, previousDefaults.rawToMilestone)) {
    config.rawToMilestoneCompression.promptTemplate = nextDefaults.rawToMilestone
  }

  for (const profile of config.rawToMilestoneProfiles) {
    if (shouldReplace(profile.promptTemplate, previousDefaults.rawToMilestone)) {
      profile.promptTemplate = nextDefaults.rawToMilestone
    }
  }

  if (
    shouldReplace(
      config.milestonesToProgressionCompression.promptTemplate,
      previousDefaults.milestoneToProgression
    )
  ) {
    config.milestonesToProgressionCompression.promptTemplate =
      nextDefaults.milestoneToProgression
  }

  if (shouldReplace(config.memoryInjection.promptTemplate, previousDefaults.memoryInjection)) {
    config.memoryInjection.promptTemplate = nextDefaults.memoryInjection
  }
}

function upgradeLegacyCompressionPromptTemplates(config: MemorySystemConfig): boolean {
  const legacyDefaults = getLegacyPromptTemplates(config.language)
  const nextDefaults = getDefaultPromptTemplates(config.language)
  let changed = false

  const shouldUpgrade = (value: string | undefined, legacyDefault: string, nextDefault: string) => {
    const trimmed = value?.trim()
    return Boolean(trimmed) && trimmed === legacyDefault.trim() && trimmed !== nextDefault.trim()
  }

  if (
    shouldUpgrade(
      config.rawToMilestoneCompression.promptTemplate,
      legacyDefaults.rawToMilestone,
      nextDefaults.rawToMilestone
    )
  ) {
    config.rawToMilestoneCompression.promptTemplate = nextDefaults.rawToMilestone
    changed = true
  }

  for (const profile of config.rawToMilestoneProfiles) {
    if (
      shouldUpgrade(
        profile.promptTemplate,
        legacyDefaults.rawToMilestone,
        nextDefaults.rawToMilestone
      )
    ) {
      profile.promptTemplate = nextDefaults.rawToMilestone
      changed = true
    }
  }

  if (
    shouldUpgrade(
      config.milestonesToProgressionCompression.promptTemplate,
      legacyDefaults.milestoneToProgression,
      nextDefaults.milestoneToProgression
    )
  ) {
    config.milestonesToProgressionCompression.promptTemplate =
      nextDefaults.milestoneToProgression
    changed = true
  }

  return changed
}

function omitKey<Value>(
  record: Record<string, Value> | undefined,
  key: string
): Record<string, Value> {
  if (!record) {
    return {}
  }

  const next = { ...record }
  delete next[key]
  return next
}

function normalizePositiveInteger(value: number | undefined, errorMessage: string): number | undefined {
  if (value === undefined) {
    return undefined
  }

  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(errorMessage)
  }

  return value
}

function normalizeCompressionStageInput(
  input: SaveCompressionStageConfigInput,
  fallback: MemoryCompressionStageConfig
) {
  return {
    skillId: input.skillId ?? fallback.skillId,
    promptTemplate: input.promptTemplate?.trim() || undefined,
  }
}
