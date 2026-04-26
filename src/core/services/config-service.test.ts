import { describe, expect, it } from "vitest"
import { openDatabase } from "../stores/db"
import { ConfigStore } from "../stores/config-store"
import { ConfigService } from "./config-service"
import { InMemoryCompactionCredentialVault } from "./compaction-credential-vault"
import { DEFAULT_WINDOW_ID } from "../types/project"

describe("config-service", () => {
  it("updates conversation-level bridge config", () => {
    const database = openDatabase(":memory:")
    const configStore = new ConfigStore(database)
    const service = new ConfigService(configStore)

    const updated = service.updateWindowBridgeConfig({
      windowId: "window-1",
      executorId: "custom-executor",
      autoIngestResults: true,
      decisionPolicy: "auto_approve",
    })

    expect(updated.bridge.executorId).toBe("custom-executor")
    expect(updated.bridge.autoIngestResults).toBe(true)
    expect(updated.bridge.decisionPolicy).toBe("auto_approve")
    expect(service.getResolvedBridgeSettings("window-1", "copilot-longrun")).toEqual({
      executorId: "custom-executor",
      autoIngestResults: true,
      decisionPolicy: "auto_approve",
    })
  })

  it("updates and clears instance-level bridge config overrides", () => {
    const database = openDatabase(":memory:")
    const configStore = new ConfigStore(database)
    const service = new ConfigService(configStore)

    service.updateWindowBridgeConfig({
      windowId: "window-1",
      executorId: "default-executor",
      autoIngestResults: false,
      decisionPolicy: "manual",
    })

    const updated = service.updateInstanceBridgeConfig({
      windowId: "window-1",
      instanceId: "copilot-longrun",
      executorId: "custom-executor",
      autoIngestResults: true,
      decisionPolicy: "auto_reject",
    })

    expect(updated.bridge.instanceExecutorIds?.["copilot-longrun"]).toBe("custom-executor")
    expect(updated.bridge.instanceAutoIngestResults?.["copilot-longrun"]).toBe(true)
    expect(updated.bridge.instanceDecisionPolicies?.["copilot-longrun"]).toBe("auto_reject")
    expect(service.getResolvedBridgeSettings("window-1", "copilot-longrun")).toEqual({
      executorId: "custom-executor",
      autoIngestResults: true,
      decisionPolicy: "auto_reject",
    })

    service.clearInstanceBridgeConfig("window-1", "copilot-longrun")

    expect(service.getResolvedBridgeSettings("window-1", "copilot-longrun")).toEqual({
      executorId: "default-executor",
      autoIngestResults: false,
      decisionPolicy: "manual",
    })
  })

  it("manages compression profiles and primary profile selection", () => {
    const database = openDatabase(":memory:")
    const configStore = new ConfigStore(database)
    const service = new ConfigService(configStore)

    const afterSave = service.saveCompressionProfile({
      windowId: "window-1",
      name: "Cheap Compression",
      model: "minimax-cheap",
      provider: "minimax",
      promptTemplate: "compress this",
    })

    expect(afterSave.rawToMilestoneProfiles).toHaveLength(2)
    const customProfile = afterSave.rawToMilestoneProfiles.find((profile) => profile.model === "minimax-cheap")
    expect(customProfile?.provider).toBe("minimax")

    const afterPrimary = service.setPrimaryCompressionProfile("window-1", customProfile!.profileId)
    expect(afterPrimary.primaryRawToMilestoneProfileId).toBe(customProfile!.profileId)
    expect(afterPrimary.rawToMilestoneCompression.model).toBe("minimax-cheap")

    const afterDelete = service.deleteCompressionProfile("window-1", customProfile!.profileId)
    expect(afterDelete.rawToMilestoneProfiles).toHaveLength(1)
    expect(afterDelete.primaryRawToMilestoneProfileId).toBe(afterDelete.rawToMilestoneProfiles[0]?.profileId)
  })

  it("updates memory settings for N and M", () => {
    const database = openDatabase(":memory:")
    const configStore = new ConfigStore(database)
    const service = new ConfigService(configStore)

    const updated = service.updateMemorySettings({
      windowId: "window-1",
      historyRawBatchSize: 12,
      progressionCompactionThreshold: 6,
    })

    expect(updated.historyRawBatchSize).toBe(12)
    expect(updated.progressionCompactionThreshold).toBe(6)
    expect(updated.memoryActiveWindowSize).toBe(12)
    expect(updated.defaultContextLoadLimit).toBe(12)
    expect(service.getWindowConfig("window-1").historyRawBatchSize).toBe(12)
    expect(service.getWindowConfig("window-2").historyRawBatchSize).toBe(12)
    expect(service.getWindowConfig("window-1").progressionCompactionThreshold).toBe(6)
    expect(configStore.get(DEFAULT_WINDOW_ID)?.historyRawBatchSize).toBe(12)
  })

  it("stores default appearance and per-window appearance overrides separately", () => {
    const database = openDatabase(":memory:")
    const configStore = new ConfigStore(database)
    const service = new ConfigService(configStore)

    service.updateDefaultAppearance({
      windowId: "window-1",
      skin: "light",
      density: "compact",
      fontSize: "large",
    })
    service.updateWindowAppearance({
      windowId: "window-1",
      skin: "dark",
      density: "comfortable",
    })

    expect(service.getDefaultAppearance("window-1")).toEqual({
      skin: "light",
      density: "compact",
      fontSize: "large",
    })
    expect(service.getWindowAppearancePreference("window-1")).toEqual({
      skin: "dark",
      density: "comfortable",
    })
    expect(service.getResolvedAppearance("window-1")).toEqual({
      skin: "dark",
      density: "comfortable",
      fontSize: "large",
    })
    expect(service.getResolvedAppearance("window-2")).toEqual({
      skin: "light",
      density: "compact",
      fontSize: "large",
    })
  })

  it("rejects invalid memory settings and empty compression profile fields", () => {
    const database = openDatabase(":memory:")
    const configStore = new ConfigStore(database)
    const service = new ConfigService(configStore)

    expect(() =>
      service.updateMemorySettings({
        windowId: "window-1",
        historyRawBatchSize: 0,
      })
    ).toThrow("Memory N must be a positive integer.")

    expect(() =>
      service.updateMemorySettings({
        windowId: "window-1",
        progressionCompactionThreshold: -1,
      })
    ).toThrow("Memory M must be a positive integer.")

    expect(() =>
      service.saveCompressionProfile({
        windowId: "window-1",
        name: "   ",
        model: "cheap-model",
      })
    ).toThrow("Compression profile name is required.")

    expect(() =>
      service.saveCompressionProfile({
        windowId: "window-1",
        name: "Cheap Compression",
        model: "   ",
      })
    ).toThrow("Compression model is required.")
  })

  it("saves progression compression and memory injection separately", () => {
    const database = openDatabase(":memory:")
    const configStore = new ConfigStore(database)
    const service = new ConfigService(configStore)

    const afterProgression = service.saveProgressionCompression({
      windowId: "window-1",
      model: "progression-model",
      skillId: "progression-skill",
      promptTemplate: "summarize milestones into a progression",
      provider: "openai",
      baseUrl: "https://example.com",
      apiKey: "secret",
    })

    expect(afterProgression.milestonesToProgressionCompression.promptTemplate).toContain("progression")
    expect(afterProgression.milestonesToProgressionCompression.skillId).toBe("progression-skill")

    const afterInjection = service.updateMemoryInjection({
      windowId: "window-1",
      promptTemplate: "Memory:\\n{{memory_context}}\\n\\nRequest:\\n{{current_user_request}}",
    })

    expect(afterInjection.memoryInjection.promptTemplate).toContain("{{memory_context}}")
    expect(service.getProgressionCompression("window-1").promptTemplate).toContain("progression")
  })

  it("saves compaction runtime for both existing account and direct provider modes", async () => {
    const database = openDatabase(":memory:")
    const configStore = new ConfigStore(database)
    const vault = new InMemoryCompactionCredentialVault()
    const service = new ConfigService(configStore, vault)

    const afterAccount = await service.updateCompactionRuntime({
      windowId: "window-1",
      targetType: "account",
      accountId: "acct-1",
      model: "cheap-compactor",
    })

    expect(afterAccount.compactionRuntime.targetType).toBe("account")
    expect(afterAccount.compactionRuntime.accountId).toBe("acct-1")
    expect(afterAccount.compactionRuntime.model).toBe("default-cheap-model")

    const afterDirect = await service.updateCompactionRuntime({
      windowId: "window-1",
      targetType: "direct",
      model: "gpt-compact",
      provider: "openai",
      baseUrl: "https://example.com",
      apiKey: "secret",
      disableThinking: true,
    })

    expect(afterDirect.compactionRuntime.targetType).toBe("direct")
    expect(afterDirect.compactionRuntime.accountId).toBeUndefined()
    expect(afterDirect.compactionRuntime.provider).toBe("openai")
    expect(afterDirect.compactionRuntime.baseUrl).toBe("https://example.com")
    expect(afterDirect.compactionRuntime.disableThinking).toBe(true)

    const state = await service.getCompactionRuntimeState("window-1")
    expect(state.apiKey).toBeUndefined()
    expect(state.hasDirectApiKey).toBe(true)
    expect(await vault.get(DEFAULT_WINDOW_ID)).toBe("secret")
    expect(service.getCompactionRuntime("window-2").provider).toBe("openai")
  })
})
