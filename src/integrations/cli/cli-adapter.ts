import * as readline from "readline"
import { spawn } from "child_process"

export interface CliChunk {
  type: "text" | "session_id" | "status" | "done" | "error"
  content?: string
  sessionId?: string
}

export interface CliAdapter {
  readonly provider: string
  sendMessage(
    prompt: string,
    sessionId?: string,
    cwd?: string,
    signal?: AbortSignal
  ): AsyncGenerator<CliChunk>
}

export async function* readJsonLines(
  stream: NodeJS.ReadableStream
): AsyncGenerator<unknown> {
  const rl = readline.createInterface({ input: stream, crlfDelay: Infinity })
  for await (const line of rl) {
    const trimmed = line.trim()
    if (!trimmed) continue
    try {
      yield JSON.parse(trimmed)
    } catch {
      // non-JSON line, skip
    }
  }
}

// Known paths where CLIs installed via npm/nvm/homebrew might live
const EXTRA_BIN_PATHS = [
  "/usr/local/bin",
  "/opt/homebrew/bin",
  "/opt/homebrew/sbin",
]

function buildPath(): string {
  const base = process.env["PATH"] ?? ""
  // Add nvm per-version bin dirs if NVM_BIN or NODE_PATH is set
  const nvmBin = process.env["NVM_BIN"]
  const extra = nvmBin ? [nvmBin, ...EXTRA_BIN_PATHS] : EXTRA_BIN_PATHS
  const additions = extra.filter((p) => !base.includes(p)).join(":")
  return additions ? `${additions}:${base}` : base
}

export function spawnCli(cmd: string, args: string[], cwd?: string, signal?: AbortSignal) {
  const env = { ...process.env, PATH: buildPath() }
  const proc = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"], env, cwd })
  if (signal) {
    const stopProcess = () => {
      if (!proc.killed) {
        proc.kill("SIGTERM")
      }
    }
    if (signal.aborted) {
      stopProcess()
    } else {
      signal.addEventListener("abort", stopProcess, { once: true })
      proc.once("close", () => {
        signal.removeEventListener("abort", stopProcess)
      })
    }
  }
  proc.on("error", (err) => {
    console.log(`[vs-plugin] ${cmd} spawn error:`, err.message)
    // Fallback: try via login shell if binary not found in PATH
  })
  proc.stderr?.on("data", (data: Buffer) => {
    console.log(`[vs-plugin] ${cmd} stderr:`, data.toString().slice(0, 300))
  })
  return proc
}
