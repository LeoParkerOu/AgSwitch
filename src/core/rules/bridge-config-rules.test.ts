import { describe, expect, it } from "vitest"
import { resolveBridgeExecutionSettings } from "./bridge-config-rules"

describe("bridge-config-rules", () => {
  it("falls back to default bridge executor settings", () => {
    expect(resolveBridgeExecutionSettings(undefined, "copilot-longrun")).toEqual({
      executorId: "mock-bridge-executor",
      autoIngestResults: false,
      decisionPolicy: "manual",
    })
  })

  it("applies per-instance bridge overrides over window defaults", () => {
    expect(
      resolveBridgeExecutionSettings(
        {
          executorId: "default-executor",
          autoIngestResults: false,
          decisionPolicy: "manual",
          instanceExecutorIds: {
            "copilot-longrun": "custom-executor",
          },
          instanceAutoIngestResults: {
            "copilot-longrun": true,
          },
          instanceDecisionPolicies: {
            "copilot-longrun": "auto_reject",
          },
        },
        "copilot-longrun"
      )
    ).toEqual({
      executorId: "custom-executor",
      autoIngestResults: true,
      decisionPolicy: "auto_reject",
    })
  })
})
