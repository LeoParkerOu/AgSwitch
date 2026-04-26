import { execFileSync } from "child_process"
import { accessSync, constants, existsSync } from "fs"
import { homedir } from "os"
import { join } from "path"
import { getCliProviderDefinition } from "../providers/cli-provider-registry"

export type CliStatus = "installed_authenticated" | "installed_not_authenticated" | "not_installed"

export class CliDetectionService {
  public check(provider: string): CliStatus {
    const definition = getCliProviderDefinition(provider)
    if (!definition) {
      return "not_installed"
    }
    const cliName = definition.binary

    if (!this.isInstalled(cliName)) {
      return "not_installed"
    }

    if (!this.isAuthenticated(cliName)) {
      return "installed_not_authenticated"
    }

    return "installed_authenticated"
  }

  private isInstalled(cliName: string): boolean {
    try {
      execFileSync("which", [cliName], { stdio: "ignore", timeout: 5000 })
      return true
    } catch {
      return false
    }
  }

  private isAuthenticated(cliName: string): boolean {
    try {
      // Each CLI has its own way to check auth status
      if (cliName === "claude") {
        execFileSync("claude", ["auth", "status"], { stdio: "ignore", timeout: 8000 })
        return true
      }
      if (cliName === "codex") {
        execFileSync("codex", ["login", "status"], { stdio: "ignore", timeout: 8000 })
        return this.hasWritableCodexSessionStorage()
      }
      if (cliName === "copilot") {
        execFileSync("copilot", ["auth", "status"], { stdio: "ignore", timeout: 8000 })
        return true
      }
      if (cliName === "gemini") {
        execFileSync("gemini", ["auth", "status"], { stdio: "ignore", timeout: 8000 })
        return true
      }
      if (cliName === "opencode") {
        execFileSync("opencode", ["providers", "list"], { stdio: "ignore", timeout: 8000 })
        return true
      }
      return false
    } catch {
      return false
    }
  }

  private hasWritableCodexSessionStorage(): boolean {
    const codexDir = join(homedir(), ".codex")
    const sessionsDir = join(codexDir, "sessions")

    try {
      if (existsSync(sessionsDir)) {
        accessSync(sessionsDir, constants.W_OK)
        return true
      }
      if (existsSync(codexDir)) {
        accessSync(codexDir, constants.W_OK)
        return true
      }
      return false
    } catch {
      return false
    }
  }
}
