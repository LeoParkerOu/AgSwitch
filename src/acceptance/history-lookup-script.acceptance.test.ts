import fs from "fs"
import os from "os"
import path from "path"
import { execFileSync } from "child_process"
import { afterEach, describe, expect, it } from "vitest"
import { openDatabase } from "../core/stores/db"
import { MessageStore } from "../core/stores/message-store"

describe("history_lookup.py", () => {
  const tempDirs: string[] = []

  afterEach(() => {
    for (const dir of tempDirs.splice(0, tempDirs.length)) {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  it("returns messages by id range in json mode", () => {
    const { dbPath } = seedDatabase("window-1")

    const output = execFileSync(
      "python3",
      ["tools/history_lookup.py", "--db", dbPath, "--window", "window-1", "--messages", "1:2"],
      {
        cwd: "/Users/hih/Desktop/vs_plugin",
        encoding: "utf-8",
      }
    )

    const payload = JSON.parse(output)
    expect(payload.windowId).toBe("window-1")
    expect(payload.query).toEqual({ type: "messages", start: 1, end: 2 })
    expect(payload.messages).toHaveLength(2)
    expect(payload.messages[0].id).toBe(1)
    expect(payload.messages[1].id).toBe(2)
  })

  it("finds messages by file path through attachments", () => {
    const { dbPath } = seedDatabase("window-2")

    const output = execFileSync(
      "python3",
      [
        "tools/history_lookup.py",
        "--db",
        dbPath,
        "--window",
        "window-2",
        "--file",
        "/tmp/spec.md",
      ],
      {
        cwd: "/Users/hih/Desktop/vs_plugin",
        encoding: "utf-8",
      }
    )

    const payload = JSON.parse(output)
    expect(payload.messages).toHaveLength(1)
    expect(payload.messages[0].id).toBe(2)
    expect(payload.messages[0].attachments).toEqual(["/tmp/spec.md"])
    expect(payload.messages[0].matchReasons).toEqual(["attachment"])
  })

  function seedDatabase(windowId: string): { dbPath: string } {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "vs-plugin-history-lookup-"))
    tempDirs.push(tempDir)
    const dbPath = path.join(tempDir, "vs-plugin.sqlite")
    const database = openDatabase(dbPath)
    const messageStore = new MessageStore(database)

    messageStore.insert({
      id: 1,
      windowId,
      role: "user",
      kind: "chat",
      content: "Please review the latest design.",
      timestamp: "2026-04-27T00:00:00.000Z",
    })
    messageStore.insert({
      id: 2,
      windowId,
      role: "assistant",
      kind: "chat",
      content: "I reviewed the attached spec.",
      timestamp: "2026-04-27T00:00:01.000Z",
      meta: {
        attachments: [{ path: "/tmp/spec.md", name: "spec.md", kind: "file" }],
      },
    })

    database.db.close()
    return { dbPath }
  }
})
