export type CliProviderId =
  | "claudecode-cli"
  | "codex-cli"
  | "copilot-cli"
  | "gemini-cli"
  | "opencode-cli"

export interface CliProviderDefinition {
  id: CliProviderId
  label: string
  binary: string
  aliases: string[]
  defaultAccountName: string
  defaultAgentName: string
}

const CLI_PROVIDER_DEFINITIONS: CliProviderDefinition[] = [
  {
    id: "claudecode-cli",
    label: "Claude Code CLI",
    binary: "claude",
    aliases: ["claude"],
    defaultAccountName: "Claude Code CLI",
    defaultAgentName: "Claude Agent",
  },
  {
    id: "codex-cli",
    label: "Codex CLI",
    binary: "codex",
    aliases: ["codex"],
    defaultAccountName: "Codex CLI",
    defaultAgentName: "Codex Agent",
  },
  {
    id: "copilot-cli",
    label: "GitHub Copilot CLI",
    binary: "copilot",
    aliases: ["copilot"],
    defaultAccountName: "GitHub Copilot CLI",
    defaultAgentName: "Copilot Agent",
  },
  {
    id: "gemini-cli",
    label: "Gemini CLI",
    binary: "gemini",
    aliases: ["gemini"],
    defaultAccountName: "Gemini CLI",
    defaultAgentName: "Gemini Agent",
  },
  {
    id: "opencode-cli",
    label: "OpenCode CLI",
    binary: "opencode",
    aliases: ["opencode"],
    defaultAccountName: "OpenCode CLI",
    defaultAgentName: "OpenCode Agent",
  },
]

const CLI_PROVIDER_BY_ID = new Map(
  CLI_PROVIDER_DEFINITIONS.map((definition) => [definition.id, definition] as const)
)

const CLI_PROVIDER_BY_KEY = new Map<string, CliProviderDefinition>()
for (const definition of CLI_PROVIDER_DEFINITIONS) {
  CLI_PROVIDER_BY_KEY.set(definition.id, definition)
  for (const alias of definition.aliases) {
    CLI_PROVIDER_BY_KEY.set(alias, definition)
  }
}

export function listCliProviderDefinitions(): CliProviderDefinition[] {
  return [...CLI_PROVIDER_DEFINITIONS]
}

export function getCliProviderDefinition(provider: string): CliProviderDefinition | null {
  return CLI_PROVIDER_BY_KEY.get(provider.trim().toLowerCase()) ?? null
}

export function resolveCliProviderId(provider: string): CliProviderId | null {
  return getCliProviderDefinition(provider)?.id ?? null
}

export function isCliProvider(provider: string): boolean {
  return getCliProviderDefinition(provider) !== null
}

export function getCliProviderDisplayName(provider: string): string {
  return getCliProviderDefinition(provider)?.label ?? provider
}

export function getDefaultCliAccountName(provider: string): string {
  return getCliProviderDefinition(provider)?.defaultAccountName ?? `${provider} CLI`
}

export function getDefaultCliAgentName(provider: string): string {
  return getCliProviderDefinition(provider)?.defaultAgentName ?? "Agent"
}
