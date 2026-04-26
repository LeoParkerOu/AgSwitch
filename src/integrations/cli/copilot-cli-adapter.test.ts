import { EventEmitter } from "events"
import { describe, expect, it, vi } from "vitest"

const { spawnCliMock } = vi.hoisted(() => ({
  spawnCliMock: vi.fn(),
}))

vi.mock("./cli-adapter", () => ({
  spawnCli: spawnCliMock,
}))

import { CopilotCliAdapter } from "./copilot-cli-adapter"

function createMockProc() {
  const stdout = new EventEmitter() as EventEmitter & AsyncIterable<Buffer>
  stdout[Symbol.asyncIterator] = async function* () {
    yield Buffer.from("Hello from Copilot.")
  }

  return {
    stdout,
    stderr: new EventEmitter(),
    once: vi.fn((event: string, handler: (...args: unknown[]) => void) => {
      if (event === "close") {
        handler(0)
      }
      return undefined
    }),
  }
}

describe("copilot-cli-adapter", () => {
  it("streams plain text from copilot programmatic mode", async () => {
    const proc = createMockProc()
    spawnCliMock.mockReturnValue(proc)

    const adapter = new CopilotCliAdapter()
    const chunks = []
    for await (const chunk of adapter.sendMessage("hello", undefined, "/workspace/project-a")) {
      chunks.push(chunk)
    }

    expect(spawnCliMock).toHaveBeenCalledWith(
      "copilot",
      ["-p", "hello"],
      "/workspace/project-a",
      undefined
    )
    expect(chunks).toEqual([
      { type: "status", content: "Running…" },
      { type: "text", content: "Hello from Copilot." },
      { type: "done" },
    ])
  })

  it("surfaces stderr when copilot exits non-zero", async () => {
    const stdout = new EventEmitter() as EventEmitter & AsyncIterable<Buffer>
    stdout[Symbol.asyncIterator] = async function* () {}
    const stderr = new EventEmitter()
    const proc = {
      stdout,
      stderr,
      once: vi.fn((event: string, handler: (...args: unknown[]) => void) => {
        if (event === "close") {
          stderr.emit("data", Buffer.from("auth required\n"))
          handler(1)
        }
        return undefined
      }),
    }
    spawnCliMock.mockReturnValue(proc)

    const adapter = new CopilotCliAdapter()
    const chunks = []
    for await (const chunk of adapter.sendMessage("hello")) {
      chunks.push(chunk)
    }

    expect(chunks).toEqual([
      { type: "status", content: "Running…" },
      { type: "error", content: "Copilot CLI failed: auth required" },
    ])
  })
})
