import { spawnCli, type CliAdapter, type CliChunk } from "./cli-adapter"

export class OpenCodeCliAdapter implements CliAdapter {
  readonly provider = "opencode-cli"

  async *sendMessage(
    prompt: string,
    _sessionId?: string,
    cwd?: string,
    signal?: AbortSignal
  ): AsyncGenerator<CliChunk> {
    const args = ["run", prompt]
    const proc = spawnCli("opencode", args, cwd, signal)
    let stderrText = ""

    proc.stderr?.on("data", (data: Buffer) => {
      stderrText += data.toString()
    })

    yield { type: "status", content: "Running…" }

    try {
      for await (const chunk of readTextChunks(proc.stdout!)) {
        if (chunk) {
          yield { type: "text", content: chunk }
        }
      }
    } catch (err) {
      yield {
        type: "error",
        content: err instanceof Error ? err.message : "OpenCode CLI error",
      }
      return
    }

    const exitCode = await waitForExit(proc)
    if (exitCode !== 0) {
      yield {
        type: "error",
        content: extractOpenCodeError(stderrText, exitCode ?? undefined),
      }
      return
    }

    yield { type: "done" }
  }
}

async function* readTextChunks(
  stream: NodeJS.ReadableStream
): AsyncGenerator<string> {
  for await (const chunk of stream) {
    const text = Buffer.isBuffer(chunk) ? chunk.toString() : String(chunk)
    if (text) {
      yield text
    }
  }
}

function extractOpenCodeError(stderrText: string, exitCode?: number): string {
  const lines = stderrText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)

  const finalLine = lines[lines.length - 1]
  return finalLine
    ? `OpenCode CLI failed: ${finalLine}`
    : `OpenCode CLI exited${typeof exitCode === "number" ? ` with code ${exitCode}` : ""}.`
}

function waitForExit(proc: ReturnType<typeof spawnCli>): Promise<number | null> {
  return new Promise((resolve, reject) => {
    proc.once("error", reject)
    proc.once("close", (code) => resolve(code))
  })
}
