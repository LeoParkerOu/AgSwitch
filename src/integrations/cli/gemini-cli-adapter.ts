import { readJsonLines, spawnCli, type CliAdapter, type CliChunk } from "./cli-adapter"

export class GeminiCliAdapter implements CliAdapter {
  readonly provider = "gemini-cli"

  async *sendMessage(
    prompt: string,
    sessionId?: string,
    cwd?: string,
    signal?: AbortSignal
  ): AsyncGenerator<CliChunk> {
    const args: string[] = []
    if (sessionId) {
      args.push("--resume", sessionId)
    }
    args.push("-p", prompt, "--output-format", "stream-json")

    const proc = spawnCli("gemini", args, cwd, signal)
    let knownSessionId = sessionId
    let lastMessageText = ""
    let stderrText = ""

    proc.stderr?.on("data", (data: Buffer) => {
      stderrText += data.toString()
    })

    try {
      for await (const event of readJsonLines(proc.stdout!)) {
        const e = event as Record<string, unknown>

        if (e["type"] === "init") {
          const sid =
            (e["session_id"] as string | undefined) ??
            (e["sessionId"] as string | undefined)
          if (sid && !knownSessionId) {
            knownSessionId = sid
            yield { type: "session_id", sessionId: sid }
          }
          yield { type: "status", content: "Running…" }
          continue
        }

        if (e["type"] === "message") {
          const role = e["role"] as string | undefined
          if (role === "assistant" || role === "model") {
            const text =
              extractGeminiText(e["content"]) ??
              extractGeminiText(e["message"]) ??
              extractGeminiText(e["text"]) ??
              ""
            if (text.length > lastMessageText.length) {
              yield { type: "text", content: text.slice(lastMessageText.length) }
              lastMessageText = text
            }
          }
          continue
        }

        if (e["type"] === "tool_use") {
          const toolName =
            (e["name"] as string | undefined) ??
            (e["tool_name"] as string | undefined) ??
            "tool"
          yield { type: "status", content: `Using tool: ${toolName}…` }
          continue
        }

        if (e["type"] === "tool_result") {
          yield { type: "status", content: "Tool finished." }
          continue
        }

        if (e["type"] === "error") {
          const message =
            extractGeminiText(e["message"]) ??
            extractGeminiText(e["error"]) ??
            "Gemini CLI returned an error event."
          yield { type: "error", content: message }
          return
        }

        if (e["type"] === "result") {
          const response =
            extractGeminiText(e["response"]) ??
            extractGeminiText(e["result"]) ??
            extractGeminiText(e["message"])
          if (response && response.length > lastMessageText.length) {
            yield { type: "text", content: response.slice(lastMessageText.length) }
          }
          yield { type: "done" }
          return
        }
      }
    } catch (err) {
      yield {
        type: "error",
        content: err instanceof Error ? err.message : "Gemini CLI error",
      }
      return
    }

    const exitCode = await waitForExit(proc)
    if (exitCode !== 0) {
      yield {
        type: "error",
        content: extractGeminiError(stderrText, exitCode ?? undefined),
      }
      return
    }

    yield { type: "done" }
  }
}

function extractGeminiText(value: unknown): string | undefined {
  if (typeof value === "string") {
    return value
  }

  if (Array.isArray(value)) {
    const text = value
      .map((item) => extractGeminiText(item))
      .filter((item): item is string => Boolean(item))
      .join("")
    return text || undefined
  }

  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>
    return (
      extractGeminiText(record["text"]) ??
      extractGeminiText(record["content"]) ??
      extractGeminiText(record["response"]) ??
      extractGeminiText(record["message"]) ??
      extractGeminiText(record["parts"])
    )
  }

  return undefined
}

function extractGeminiError(stderrText: string, exitCode?: number): string {
  const lines = stderrText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)

  const finalLine = lines[lines.length - 1]
  return finalLine
    ? `Gemini CLI failed: ${finalLine}`
    : `Gemini CLI exited${typeof exitCode === "number" ? ` with code ${exitCode}` : ""}.`
}

function waitForExit(proc: ReturnType<typeof spawnCli>): Promise<number | null> {
  return new Promise((resolve, reject) => {
    proc.once("error", reject)
    proc.once("close", (code) => resolve(code))
  })
}
