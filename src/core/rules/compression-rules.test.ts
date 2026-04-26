import { describe, expect, it } from "vitest"
import { shouldCreateMilestone, shouldCreateProgression } from "./compression-rules"

describe("compression-rules", () => {
  it("creates milestone when raw entries reach threshold", () => {
    expect(shouldCreateMilestone(10, 10)).toBe(true)
    expect(shouldCreateMilestone(9, 10)).toBe(false)
  })

  it("creates progression when milestone count reaches 2M", () => {
    expect(shouldCreateProgression(20, 10)).toBe(true)
    expect(shouldCreateProgression(19, 10)).toBe(false)
  })
})
