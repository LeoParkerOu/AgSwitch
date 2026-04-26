import { EventEmitter } from "events"
import { describe, expect, it, vi } from "vitest"

const { readJsonLinesMock, spawnCliMock } = vi.hoisted(() => ({
  readJsonLinesMock: vi.fn(),
  spawnCliMock: vi.fn(),
}))

vi.mock("./cli-adapter", () => ({
  readJsonLines: readJsonLinesMock,
  spawnCli: spawnCliMock,
}))

import { GeminiCliAdapter } from "./gemini-cli-adapter"

function createMockProc() {
  return {
    stdout: new EventEmitter(),
    stderr: new EventEmitter(),
    once: vi.fn((event: string, handler: (...args: unknown[]) => void) => {
      if (event === "close") {
        handler(0)
      }
      return undefined
    }),
  }
}

describe("gemini-cli-adapter", () => {
  it("parses Gemini stream-json events and resumes with session id", async () => {
    const proc = createMockProc()
    spawnCliMock.mockReturnValue(proc)
    readJsonLinesMock.mockImplementation(async function* () {
      yield { type: "init", session_id: "gemini-session-1" }
      yield {
        type: "message",
        role: "assistant",
        content: [{ text: "Hello" }],
      }
      yield {
        type: "message",
        role: "assistant",
        content: [{ text: "Hello from Gemini." }],
      }
      yield { type: "result", response: "Hello from Gemini." }
    })

    const adapter = new GeminiCliAdapter()
    const chunks = []
    for await (const chunk of adapter.sendMessage("hello", undefined, "/workspace/project-a")) {
      chunks.push(chunk)
    }

    expect(spawnCliMock).toHaveBeenCalledWith(
      "gemini",
      ["-p", "hello", "--output-format", "stream-json"],
      "/workspace/project-a",
      undefined
    )
    expect(chunks).toEqual([
      { type: "session_id", sessionId: "gemini-session-1" },
      { type: "status", content: "Running…" },
      { type: "text", content: "Hello" },
      { type: "text", content: " from Gemini." },
      { type: "done" },
    ])
  })

  it("passes session resume and surfaces tool statuses", async () => {
    const proc = createMockProc()
    spawnCliMock.mockReturnValue(proc)
    readJsonLinesMock.mockImplementation(async function* () {
      yield { type: "init", session_id: "gemini-session-2" }
      yield { type: "tool_use", name: "shell" }
      yield { type: "tool_result" }
      yield { type: "result", response: "Done." }
    })

    const adapter = new GeminiCliAdapter()
    const chunks = []
    for await (const chunk of adapter.sendMessage("hello", "existing-session")) {
      chunks.push(chunk)
    }

    expect(spawnCliMock).toHaveBeenCalledWith(
      "gemini",
      ["--resume", "existing-session", "-p", "hello", "--output-format", "stream-json"],
      undefined,
      undefined
    )
    expect(chunks).toEqual([
      { type: "status", content: "Running…" },
      { type: "status", content: "Using tool: shell…" },
      { type: "status", content: "Tool finished." },
      { type: "text", content: "Done." },
      { type: "done" },
    ])
  })

  it("surfaces Gemini error events", async () => {
    const proc = createMockProc()
    spawnCliMock.mockReturnValue(proc)
    readJsonLinesMock.mockImplementation(async function* () {
      yield { type: "init", session_id: "gemini-session-3" }
      yield { type: "error", message: "Gemini auth required" }
    })

    const adapter = new GeminiCliAdapter()
    const chunks = []
    for await (const chunk of adapter.sendMessage("hello")) {
      chunks.push(chunk)
    }

    expect(chunks).toEqual([
      { type: "session_id", sessionId: "gemini-session-3" },
      { type: "status", content: "Running…" },
      { type: "error", content: "Gemini auth required" },
    ])
  })
})
