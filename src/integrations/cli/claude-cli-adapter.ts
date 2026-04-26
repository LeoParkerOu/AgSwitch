import { type CliAdapter, type CliChunk, readJsonLines, spawnCli } from "./cli-adapter"

export class ClaudeCliAdapter implements CliAdapter {
  readonly provider = "claude"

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
    args.push(
      "--print",
      "--verbose",
      "--output-format", "stream-json",
      "--include-partial-messages",
      prompt
    )

    const proc = spawnCli("claude", args, cwd, signal)
    let knownSessionId = sessionId
    let lastText = ""

    try {
      for await (const event of readJsonLines(proc.stdout!)) {
        const e = event as Record<string, unknown>
        console.log("[vs-plugin] claude event:", JSON.stringify(e).slice(0, 200))

        if (e["session_id"] && !knownSessionId) {
          knownSessionId = e["session_id"] as string
          yield { type: "session_id", sessionId: knownSessionId }
        }

        if (e["type"] === "system") {
          const subtype = e["subtype"] as string | undefined
          if (subtype === "status") {
            const status = e["status"] as string | undefined
            if (status === "requesting") {
              yield { type: "status", content: "Requesting response…" }
            } else if (status) {
              yield { type: "status", content: status }
            }
          } else if (subtype === "api_retry") {
            const attempt = e["attempt"]
            const maxRetries = e["max_retries"]
            yield {
              type: "status",
              content:
                typeof attempt === "number" && typeof maxRetries === "number"
                  ? `Retrying request (${attempt}/${maxRetries})…`
                  : "Retrying request…",
            }
          }
        }

        if (e["type"] === "assistant") {
          const msg = e["message"] as Record<string, unknown> | undefined
          const content = msg?.["content"] as Array<{ type: string; text: string }> | undefined
          if (content) {
            const text = content
              .filter((c) => c.type === "text")
              .map((c) => c.text)
              .join("")
            if (text.length > lastText.length) {
              yield { type: "text", content: text.slice(lastText.length) }
              lastText = text
            }
          }
        }

        if (e["type"] === "result") {
          // result event always has the full response text — use it as source of truth
          const resultText = e["result"] as string | undefined
          console.log("[vs-plugin] result text:", resultText?.slice(0, 200))
          if (resultText && resultText.length > lastText.length) {
            yield { type: "text", content: resultText.slice(lastText.length) }
          }
          yield { type: "done" }
          return
        }
      }
    } catch (err) {
      yield {
        type: "error",
        content: err instanceof Error ? err.message : "Claude CLI error",
      }
      return
    }

    yield { type: "done" }
  }
}
