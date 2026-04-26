import { beforeEach, describe, expect, it, vi } from "vitest"

const {
  execFileSyncMock,
  accessSyncMock,
  existsSyncMock,
  homedirMock,
} = vi.hoisted(() => ({
  execFileSyncMock: vi.fn(),
  accessSyncMock: vi.fn(),
  existsSyncMock: vi.fn(),
  homedirMock: vi.fn(() => "/Users/tester"),
}))

vi.mock("child_process", () => ({
  execFileSync: execFileSyncMock,
}))

vi.mock("fs", () => ({
  accessSync: accessSyncMock,
  existsSync: existsSyncMock,
  constants: {
    W_OK: 2,
  },
}))

vi.mock("os", () => ({
  homedir: homedirMock,
}))

import { CliDetectionService } from "./cli-detection-service"

describe("cli-detection-service", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    existsSyncMock.mockReturnValue(false)
  })

  it("treats codex as installed but not authenticated when login status fails", () => {
    execFileSyncMock
      .mockImplementationOnce(() => undefined) // which codex
      .mockImplementationOnce(() => {
        throw new Error("not logged in")
      }) // codex login status

    const service = new CliDetectionService()

    expect(service.check("codex")).toBe("installed_not_authenticated")
    expect(execFileSyncMock).toHaveBeenNthCalledWith(
      2,
      "codex",
      ["login", "status"],
      expect.objectContaining({ stdio: "ignore" })
    )
  })

  it("treats codex as installed but not authenticated when session storage is not writable", () => {
    execFileSyncMock
      .mockImplementationOnce(() => undefined) // which codex
      .mockImplementationOnce(() => undefined) // codex login status
    existsSyncMock.mockImplementation((target: string) => target === "/Users/tester/.codex/sessions")
    accessSyncMock.mockImplementation(() => {
      throw new Error("permission denied")
    })

    const service = new CliDetectionService()

    expect(service.check("codex")).toBe("installed_not_authenticated")
  })

  it("treats codex as authenticated only when login works and session storage is writable", () => {
    execFileSyncMock
      .mockImplementationOnce(() => undefined) // which codex
      .mockImplementationOnce(() => undefined) // codex login status
    existsSyncMock.mockImplementation((target: string) => target === "/Users/tester/.codex/sessions")
    accessSyncMock.mockImplementation(() => undefined)

    const service = new CliDetectionService()

    expect(service.check("codex")).toBe("installed_authenticated")
  })

  it("resolves canonical CLI provider ids through the registry", () => {
    execFileSyncMock
      .mockImplementationOnce(() => undefined) // which claude
      .mockImplementationOnce(() => undefined) // claude auth status

    const service = new CliDetectionService()

    expect(service.check("claudecode-cli")).toBe("installed_authenticated")
    expect(execFileSyncMock).toHaveBeenNthCalledWith(
      2,
      "claude",
      ["auth", "status"],
      expect.objectContaining({ stdio: "ignore" })
    )
  })

  it("treats opencode as authenticated when providers list succeeds", () => {
    execFileSyncMock
      .mockImplementationOnce(() => undefined) // which opencode
      .mockImplementationOnce(() => undefined) // opencode providers list

    const service = new CliDetectionService()

    expect(service.check("opencode-cli")).toBe("installed_authenticated")
    expect(execFileSyncMock).toHaveBeenNthCalledWith(
      2,
      "opencode",
      ["providers", "list"],
      expect.objectContaining({ stdio: "ignore" })
    )
  })
})
