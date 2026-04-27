import { nowIso } from "../../shared/time"
import type { AccountRecord } from "../types/account"
import type { AgentState } from "../types/agent"
import { AgentStore } from "../stores/agent-store"
import { AccountStore } from "../stores/account-store"
import {
  getCliProviderDefinition,
  listCliProviderDefinitions,
  resolveCliProviderId,
} from "./cli-provider-registry"

export function canonicalizeCliProvider(provider: string): string {
  return resolveCliProviderId(provider) ?? provider.trim().toLowerCase()
}

export function inferCliProviderIdFromAccountName(displayName?: string): string | null {
  const normalized = displayName?.trim().toLowerCase()
  if (!normalized) {
    return null
  }
  const match = listCliProviderDefinitions().find(
    (definition) => definition.defaultAccountName.trim().toLowerCase() === normalized
  )
  return match?.id ?? null
}

export function normalizeCliProviderForAccount(provider: string, displayName?: string): string {
  const canonicalProvider = canonicalizeCliProvider(provider)
  const inferredProvider = inferCliProviderIdFromAccountName(displayName)
  if (
    inferredProvider &&
    getCliProviderDefinition(canonicalProvider) &&
    inferredProvider !== canonicalProvider
  ) {
    return inferredProvider
  }
  return canonicalProvider
}

export function repairStoredCliProviderBindings(
  accountStore: AccountStore,
  agentStore: AgentStore
): void {
  const timestamp = nowIso()
  const normalizedProvidersByAccountId = new Map<string, string>()

  for (const account of accountStore.list()) {
    const normalizedProvider = normalizeCliProviderForAccount(
      account.provider,
      account.displayName
    )
    normalizedProvidersByAccountId.set(account.accountId, normalizedProvider)
    if (normalizedProvider === account.provider) {
      continue
    }
    accountStore.upsert({
      ...account,
      provider: normalizedProvider,
      updatedAt: timestamp,
    })
  }

  for (const agent of agentStore.listAll()) {
    const normalizedProvider = agent.accountId
      ? normalizedProvidersByAccountId.get(agent.accountId) ?? canonicalizeCliProvider(agent.provider)
      : canonicalizeCliProvider(agent.provider)
    if (normalizedProvider === agent.provider) {
      continue
    }
    agentStore.upsert({
      ...agent,
      provider: normalizedProvider,
      updatedAt: timestamp,
    })
  }
}
