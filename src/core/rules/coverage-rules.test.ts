import { describe, expect, it } from "vitest"
import { hasUncoveredRange, isFullyCovered } from "./coverage-rules"

describe("coverage-rules", () => {
  it("returns false when ranges are fully covered", () => {
    expect(
      hasUncoveredRange(
        [{ startMessageId: 1, endMessageId: 10 }],
        [{ startMessageId: 1, endMessageId: 10, via: "raw" }]
      )
    ).toBe(false)
    expect(
      isFullyCovered(
        [{ startMessageId: 1, endMessageId: 10 }],
        [{ startMessageId: 1, endMessageId: 10, via: "raw" }]
      )
    ).toBe(true)
  })

  it("returns true when any source range remains uncovered", () => {
    expect(
      hasUncoveredRange(
        [{ startMessageId: 100, endMessageId: 180 }],
        [{ startMessageId: 101, endMessageId: 180, via: "progression" }]
      )
    ).toBe(true)
  })
})
