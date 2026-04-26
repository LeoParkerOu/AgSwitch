import { type CliAdapter, type CliChunk, readJsonLines, spawnCli } from "./cli-adapter"

export class CodexCliAdapter implements CliAdapter {
  readonly provider = "codex"

  async *sendMessage(
    prompt: string,
    sessionId?: string,
    cwd?: string,
    signal?: AbortSignal
  ): AsyncGenerator<CliChunk> {
    const args: string[] = sessionId
      ? ["exec", "resume", sessionId, prompt, "--json", "--skip-git-repo-check"]
      : ["exec", prompt, "--json", "--skip-git-repo-check"]

    const proc = spawnCli("codex", args, cwd, signal)
    let knownSessionId = sessionId
    let stderrText = ""
    proc.stderr?.on("data", (data: Buffer) => {
      stderrText += data.toString()
    })

    try {
      for await (const event of readJsonLines(proc.stdout!)) {
        const e = event as Record<string, unknown>

        // Extract session ID from whichever event carries it
        const sid = (
          e["thread_id"] ??
          e["session_id"] ??
          e["id"]
        ) as string | undefined
        if (sid && !knownSessionId) {
          knownSessionId = sid
          yield { type: "session_id", sessionId: knownSessionId }
        }

        if (e["type"] === "turn.started") {
          yield { type: "status", content: "Running…" }
        }

        // assistant/agent text content
        if (
          e["type"] === "message" &&
          (e["role"] === "assistant" || e["role"] === "agent")
        ) {
          const content = extractTextPayload(e["content"])
          if (content) {
            yield { type: "text", content }
          }
        }

        // Some versions emit delta events for streaming
        if (e["type"] === "content_block_delta" || e["type"] === "delta") {
          const delta =
            extractTextPayload(e["delta"]) ??
            extractTextPayload(e["text"]) ??
            extractTextPayload(e["content"])
          if (delta) {
            yield { type: "text", content: delta }
          }
        }

        // Current Codex JSONL commonly emits item.completed with an agent_message item.
        if (e["type"] === "item.completed") {
          const item = e["item"]
          const itemRecord = item && typeof item === "object" ? (item as Record<string, unknown>) : undefined
          if (itemRecord?.["type"] === "agent_message") {
            const content =
              extractTextPayload(itemRecord["text"]) ??
              extractTextPayload(itemRecord["content"]) ??
              extractTextPayload(itemRecord["message"])
            if (content) {
              yield { type: "text", content }
            }
          }
        }

        // Be tolerant of alternate delta/item event names for streaming payloads.
        if (
          e["type"] === "item.delta" ||
          e["type"] === "item.updated" ||
          e["type"] === "agent_message_delta"
        ) {
          const delta =
            extractTextPayload(e["delta"]) ??
            extractTextPayload(e["text"]) ??
            extractTextPayload(e["content"]) ??
            extractTextPayload(e["item"])
          if (delta) {
            yield { type: "text", content: delta }
          }
        }

        if (e["type"] === "error") {
          const message =
            extractTextPayload(e["message"]) ??
            extractTextPayload(e["error"]) ??
            extractTextPayload(e["content"])
          if (message && /^Reconnecting\.\.\./i.test(message)) {
            yield { type: "status", content: message }
            continue
          }
          yield {
            type: "error",
            content: message ?? "Codex CLI returned an error event.",
          }
          return
        }

        if (
          e["type"] === "done" ||
          e["type"] === "session_complete" ||
          e["type"] === "turn.completed"
        ) {
          yield { type: "done" }
          return
        }
      }
    } catch (err) {
      yield {
        type: "error",
        content: err instanceof Error ? err.message : "Codex CLI error",
      }
      return
    }

    const exitCode = await waitForExit(proc)
    if (exitCode !== 0) {
      yield {
        type: "error",
        content: extractCodexError(stderrText, exitCode ?? undefined),
      }
      return
    }

    yield { type: "done" }
  }
}

function extractTextPayload(value: unknown): string | undefined {
  if (typeof value === "string") {
    return value
  }

  if (Array.isArray(value)) {
    const text = value
      .map((item) => extractTextPayload(item))
      .filter((item): item is string => Boolean(item))
      .join("")
    return text || undefined
  }

  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>
    const direct =
      extractTextPayload(record["text"]) ??
      extractTextPayload(record["content"]) ??
      extractTextPayload(record["output_text"]) ??
      extractTextPayload(record["message"]) ??
      extractTextPayload(record["parts"]) ??
      extractTextPayload(record["delta"])
    return direct
  }

  return undefined
}

function extractCodexError(stderrText: string, exitCode?: number): string {
  const lines = stderrText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)

  const sessionError = lines.find((line) => /session files|permission denied/i.test(line))
  if (sessionError) {
    return sessionError
  }

  const finalLine = lines[lines.length - 1]
  return finalLine
    ? `Codex CLI failed: ${finalLine}`
    : `Codex CLI exited${typeof exitCode === "number" ? ` with code ${exitCode}` : ""}.`
}

function waitForExit(proc: ReturnType<typeof spawnCli>): Promise<number | null> {
  return new Promise((resolve, reject) => {
    proc.once("error", reject)
    proc.once("close", (code) => resolve(code))
  })
}
