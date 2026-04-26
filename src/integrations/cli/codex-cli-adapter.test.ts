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

import { CodexCliAdapter } from "./codex-cli-adapter"

function createMockProc() {
  return {
    stdout: new EventEmitter(),
    stderr: new EventEmitter(),
    once: vi.fn(),
  }
}

describe("codex-cli-adapter", () => {
  it("parses current Codex success events", async () => {
    const proc = createMockProc()
    spawnCliMock.mockReturnValue(proc)
    readJsonLinesMock.mockImplementation(async function* () {
      yield { type: "thread.started", thread_id: "thread-123" }
      yield { type: "turn.started" }
      yield {
        type: "item.completed",
        item: { id: "item-0", type: "agent_message", text: "Hi." },
      }
      yield { type: "turn.completed" }
    })

    const adapter = new CodexCliAdapter()
    const chunks = []
    for await (const chunk of adapter.sendMessage("hello", undefined, "/workspace/project-a")) {
      chunks.push(chunk)
    }

    expect(spawnCliMock).toHaveBeenCalledWith(
      "codex",
      ["exec", "hello", "--json", "--skip-git-repo-check"],
      "/workspace/project-a",
      undefined
    )
    expect(chunks).toEqual([
      { type: "session_id", sessionId: "thread-123" },
      { type: "status", content: "Running…" },
      { type: "text", content: "Hi." },
      { type: "done" },
    ])
  })

  it("treats reconnecting error events as runtime status instead of fatal errors", async () => {
    const proc = createMockProc()
    spawnCliMock.mockReturnValue(proc)
    readJsonLinesMock.mockImplementation(async function* () {
      yield { type: "thread.started", thread_id: "thread-123" }
      yield { type: "error", message: "Reconnecting... 1/5 (stream disconnected)" }
      yield { type: "turn.completed" }
    })

    const adapter = new CodexCliAdapter()
    const chunks = []
    for await (const chunk of adapter.sendMessage("hello")) {
      chunks.push(chunk)
    }

    expect(chunks).toEqual([
      { type: "session_id", sessionId: "thread-123" },
      { type: "status", content: "Reconnecting... 1/5 (stream disconnected)" },
      { type: "done" },
    ])
  })

  it("surfaces fatal Codex error events", async () => {
    const proc = createMockProc()
    spawnCliMock.mockReturnValue(proc)
    readJsonLinesMock.mockImplementation(async function* () {
      yield { type: "thread.started", thread_id: "thread-123" }
      yield { type: "error", message: "Codex CLI failed: setup required" }
    })

    const adapter = new CodexCliAdapter()
    const chunks = []
    for await (const chunk of adapter.sendMessage("hello")) {
      chunks.push(chunk)
    }

    expect(chunks).toEqual([
      { type: "session_id", sessionId: "thread-123" },
      { type: "error", content: "Codex CLI failed: setup required" },
    ])
  })
})
