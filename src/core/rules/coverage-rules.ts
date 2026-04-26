import type { CoverageRange } from "../types/agent"
import type { MessageRange } from "../types/memory"
import { mergeRanges, subtractRanges } from "./range-rules"

export function coverageToRanges(coverage: CoverageRange[]): MessageRange[] {
  return mergeRanges(
    coverage.map((entry) => ({
      startMessageId: entry.startMessageId,
      endMessageId: entry.endMessageId,
    }))
  )
}

export function hasUncoveredRange(
  sourceRanges: MessageRange[],
  coverage: CoverageRange[]
): boolean {
  const uncovered = subtractRanges(sourceRanges, coverageToRanges(coverage))
  return uncovered.length > 0
}

export function isFullyCovered(
  sourceRanges: MessageRange[],
  coverage: CoverageRange[]
): boolean {
  return !hasUncoveredRange(sourceRanges, coverage)
}

export function mergeCoverageRanges(coverage: CoverageRange[]): CoverageRange[] {
  const merged = mergeRanges(
    coverage.map((entry) => ({
      startMessageId: entry.startMessageId,
      endMessageId: entry.endMessageId,
    }))
  )

  return merged.map((entry) => ({
    ...entry,
    via: "raw" as const,
  }))
}
