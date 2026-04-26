import type { BridgeExecutionConfig } from "../types/config"

export interface ResolvedBridgeExecutionSettings {
  executorId: string
  autoIngestResults: boolean
  decisionPolicy: "manual" | "auto_approve" | "auto_reject"
}

export function resolveBridgeExecutionSettings(
  bridgeConfig: BridgeExecutionConfig | undefined,
  instanceId: string
): ResolvedBridgeExecutionSettings {
  const executorId =
    bridgeConfig?.instanceExecutorIds?.[instanceId] ??
    bridgeConfig?.executorId ??
    "mock-bridge-executor"

  const autoIngestResults =
    bridgeConfig?.instanceAutoIngestResults?.[instanceId] ??
    bridgeConfig?.autoIngestResults ??
    false

  const decisionPolicy =
    bridgeConfig?.instanceDecisionPolicies?.[instanceId] ??
    bridgeConfig?.decisionPolicy ??
    (autoIngestResults ? "auto_approve" : "manual")

  return {
    executorId,
    autoIngestResults,
    decisionPolicy,
  }
}
