import type { DatabaseContext } from "./db"
import {
  DEFAULT_PRIMARY_COMPRESSION_PROFILE,
  DEFAULT_MEMORY_SYSTEM_CONFIG,
  type MemoryCompressionProfile,
  type MemorySystemConfig,
} from "../types/config"

export class ConfigStore {
  public constructor(private readonly database: DatabaseContext) {}

  public get(windowId: string): MemorySystemConfig | null {
    const row = this.database.db
      .prepare("SELECT config_json FROM window_configs WHERE window_id = ?")
      .get(windowId) as { config_json: string } | undefined

    if (!row) {
      return null
    }

    return normalizeConfig(JSON.parse(row.config_json) as Partial<MemorySystemConfig>)
  }

  public upsert(windowId: string, config: MemorySystemConfig, updatedAt: string): void {
    this.database.db
      .prepare(
        `
          INSERT INTO window_configs (
            window_id, config_json, updated_at
          ) VALUES (
            @windowId, @configJson, @updatedAt
          )
          ON CONFLICT(window_id) DO UPDATE SET
            config_json = excluded.config_json,
            updated_at = excluded.updated_at
        `
      )
      .run({
        windowId,
        configJson: JSON.stringify(config),
        updatedAt,
      })
  }

  public delete(windowId: string): void {
    this.database.db.prepare("DELETE FROM window_configs WHERE window_id = ?").run(windowId)
  }
}

function normalizeConfig(config: Partial<MemorySystemConfig>): MemorySystemConfig {
  const normalizedLegacyCompression = {
    ...DEFAULT_MEMORY_SYSTEM_CONFIG.compression,
    ...(config.compression ?? {}),
  }
  const normalizedRawProfiles = normalizeRawToMilestoneProfiles(config)
  const primaryRawProfileId = resolvePrimaryRawToMilestoneProfileId(config, normalizedRawProfiles)
  const primaryRawProfile =
    normalizedRawProfiles.find((profile) => profile.profileId === primaryRawProfileId) ??
    normalizedRawProfiles[0] ??
    DEFAULT_PRIMARY_COMPRESSION_PROFILE
  const normalizedRawCompression = {
    ...DEFAULT_MEMORY_SYSTEM_CONFIG.rawToMilestoneCompression,
    ...normalizedLegacyCompression,
    ...(config.rawToMilestoneCompression ?? {}),
    model: config.rawToMilestoneCompression?.model ?? primaryRawProfile.model,
    skillId: config.rawToMilestoneCompression?.skillId ?? primaryRawProfile.skillId,
    promptTemplate:
      config.rawToMilestoneCompression?.promptTemplate ?? primaryRawProfile.promptTemplate,
    provider: config.rawToMilestoneCompression?.provider ?? primaryRawProfile.provider,
    baseUrl: config.rawToMilestoneCompression?.baseUrl ?? primaryRawProfile.baseUrl,
    apiKey: config.rawToMilestoneCompression?.apiKey ?? primaryRawProfile.apiKey,
  }
  const normalizedProgressionCompression = {
    ...DEFAULT_MEMORY_SYSTEM_CONFIG.milestonesToProgressionCompression,
    ...(config.milestonesToProgressionCompression ?? {}),
  }
  const normalizedInjection = {
    ...DEFAULT_MEMORY_SYSTEM_CONFIG.memoryInjection,
    ...(config.memoryInjection ?? {}),
  }
  const normalizedCompactionRuntime = {
    ...DEFAULT_MEMORY_SYSTEM_CONFIG.compactionRuntime,
    ...(config.compactionRuntime ?? {}),
    model:
      config.compactionRuntime?.model ??
      config.rawToMilestoneCompression?.model ??
      config.compression?.model ??
      DEFAULT_MEMORY_SYSTEM_CONFIG.compactionRuntime.model,
    provider:
      config.compactionRuntime?.provider ??
      config.rawToMilestoneCompression?.provider ??
      DEFAULT_MEMORY_SYSTEM_CONFIG.compactionRuntime.provider,
    baseUrl:
      config.compactionRuntime?.baseUrl ??
      config.rawToMilestoneCompression?.baseUrl ??
      DEFAULT_MEMORY_SYSTEM_CONFIG.compactionRuntime.baseUrl,
    apiKey:
      config.compactionRuntime?.apiKey ??
      config.rawToMilestoneCompression?.apiKey ??
      DEFAULT_MEMORY_SYSTEM_CONFIG.compactionRuntime.apiKey,
    hasDirectApiKey:
      config.compactionRuntime?.hasDirectApiKey ??
      Boolean(
        config.compactionRuntime?.apiKey ??
          config.rawToMilestoneCompression?.apiKey ??
          DEFAULT_MEMORY_SYSTEM_CONFIG.compactionRuntime.apiKey
      ),
    disableThinking:
      config.compactionRuntime?.disableThinking ??
      DEFAULT_MEMORY_SYSTEM_CONFIG.compactionRuntime.disableThinking,
  }
  const normalizedDefaultAppearance = {
    ...DEFAULT_MEMORY_SYSTEM_CONFIG.defaultAppearance,
    ...(config.defaultAppearance ?? {}),
  }
  const normalizedWindowAppearance = {
    ...DEFAULT_MEMORY_SYSTEM_CONFIG.windowAppearance,
    ...(config.windowAppearance ?? {}),
  }

  return {
    ...DEFAULT_MEMORY_SYSTEM_CONFIG,
    ...config,
    compression: normalizedRawCompression,
    compressionProfiles: normalizedRawProfiles,
    primaryCompressionProfileId: primaryRawProfileId,
    rawToMilestoneCompression: normalizedRawCompression,
    rawToMilestoneProfiles: normalizedRawProfiles,
    primaryRawToMilestoneProfileId: primaryRawProfileId,
    milestonesToProgressionCompression: normalizedProgressionCompression,
    memoryInjection: normalizedInjection,
    compactionRuntime: normalizedCompactionRuntime,
    defaultAppearance: normalizedDefaultAppearance,
    windowAppearance: normalizedWindowAppearance,
    bridge: {
      ...DEFAULT_MEMORY_SYSTEM_CONFIG.bridge,
      ...(config.bridge ?? {}),
      instanceExecutorIds: {
        ...DEFAULT_MEMORY_SYSTEM_CONFIG.bridge.instanceExecutorIds,
        ...(config.bridge?.instanceExecutorIds ?? {}),
      },
      instanceAutoIngestResults: {
        ...DEFAULT_MEMORY_SYSTEM_CONFIG.bridge.instanceAutoIngestResults,
        ...(config.bridge?.instanceAutoIngestResults ?? {}),
      },
      instanceDecisionPolicies: {
        ...DEFAULT_MEMORY_SYSTEM_CONFIG.bridge.instanceDecisionPolicies,
        ...(config.bridge?.instanceDecisionPolicies ?? {}),
      },
    },
  }
}

function normalizeCompressionProfiles(
  config: Partial<MemorySystemConfig>
): MemoryCompressionProfile[] {
  const rawProfiles = config.rawToMilestoneProfiles ?? config.compressionProfiles
  if (rawProfiles && rawProfiles.length > 0) {
    return rawProfiles.map((profile) => ({
      ...DEFAULT_PRIMARY_COMPRESSION_PROFILE,
      ...profile,
    }))
  }

  return [
      {
        ...DEFAULT_PRIMARY_COMPRESSION_PROFILE,
        model:
          config.compactionRuntime?.model ??
          config.rawToMilestoneCompression?.model ??
          config.compression?.model ??
          DEFAULT_MEMORY_SYSTEM_CONFIG.compactionRuntime.model,
        skillId:
          config.rawToMilestoneCompression?.skillId ??
          config.compression?.skillId ??
          DEFAULT_MEMORY_SYSTEM_CONFIG.rawToMilestoneCompression.skillId,
        promptTemplate:
          config.rawToMilestoneCompression?.promptTemplate ??
          config.compression?.promptTemplate ??
          DEFAULT_MEMORY_SYSTEM_CONFIG.rawToMilestoneCompression.promptTemplate,
        provider:
          config.compactionRuntime?.provider ??
          config.rawToMilestoneCompression?.provider ??
          DEFAULT_MEMORY_SYSTEM_CONFIG.compactionRuntime.provider,
        baseUrl:
          config.compactionRuntime?.baseUrl ??
          config.rawToMilestoneCompression?.baseUrl ??
          DEFAULT_MEMORY_SYSTEM_CONFIG.compactionRuntime.baseUrl,
        apiKey:
          config.compactionRuntime?.apiKey ??
          config.rawToMilestoneCompression?.apiKey ??
          DEFAULT_MEMORY_SYSTEM_CONFIG.compactionRuntime.apiKey,
      },
    ]
}

function resolvePrimaryCompressionProfileId(
  config: Partial<MemorySystemConfig>,
  profiles: MemoryCompressionProfile[]
): string {
  const requestedPrimaryId =
    config.primaryRawToMilestoneProfileId ?? config.primaryCompressionProfileId
  if (requestedPrimaryId && profiles.some((p) => p.profileId === requestedPrimaryId)) {
    return requestedPrimaryId
  }

  return profiles[0]?.profileId ?? DEFAULT_MEMORY_SYSTEM_CONFIG.primaryRawToMilestoneProfileId
}

const normalizeRawToMilestoneProfiles = normalizeCompressionProfiles
const resolvePrimaryRawToMilestoneProfileId = resolvePrimaryCompressionProfileId
