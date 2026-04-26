import { describe, expect, it } from "vitest"
import { mergeRanges, subtractRanges } from "./range-rules"

describe("range-rules", () => {
  it("merges overlapping and touching ranges", () => {
    expect(
      mergeRanges([
        { startMessageId: 5, endMessageId: 8 },
        { startMessageId: 1, endMessageId: 3 },
        { startMessageId: 4, endMessageId: 4 },
      ])
    ).toEqual([{ startMessageId: 1, endMessageId: 8 }])
  })

  it("subtracts covered ranges from source ranges", () => {
    expect(
      subtractRanges(
        [{ startMessageId: 100, endMessageId: 110 }],
        [{ startMessageId: 103, endMessageId: 108 }]
      )
    ).toEqual([
      { startMessageId: 100, endMessageId: 102 },
      { startMessageId: 109, endMessageId: 110 },
    ])
  })
})
