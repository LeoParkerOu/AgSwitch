import type { MessageRange } from "../types/memory"

export function compareRanges(a: MessageRange, b: MessageRange): number {
  if (a.startMessageId !== b.startMessageId) {
    return a.startMessageId - b.startMessageId
  }

  return a.endMessageId - b.endMessageId
}

export function normalizeRanges(ranges: MessageRange[]): MessageRange[] {
  return ranges
    .filter((range) => range.startMessageId <= range.endMessageId)
    .sort(compareRanges)
}

export function rangesOverlap(a: MessageRange, b: MessageRange): boolean {
  return a.startMessageId <= b.endMessageId && b.startMessageId <= a.endMessageId
}

export function rangesTouch(a: MessageRange, b: MessageRange): boolean {
  return a.endMessageId + 1 >= b.startMessageId && b.endMessageId + 1 >= a.startMessageId
}

export function mergeRanges(ranges: MessageRange[]): MessageRange[] {
  const normalized = normalizeRanges(ranges)
  if (normalized.length === 0) {
    return []
  }

  const merged: MessageRange[] = [normalized[0]]

  for (let index = 1; index < normalized.length; index += 1) {
    const current = normalized[index]
    const last = merged[merged.length - 1]

    if (rangesTouch(last, current)) {
      last.endMessageId = Math.max(last.endMessageId, current.endMessageId)
      continue
    }

    merged.push({ ...current })
  }

  return merged
}

export function subtractRanges(source: MessageRange[], covered: MessageRange[]): MessageRange[] {
  const normalizedSource = mergeRanges(source)
  const normalizedCovered = mergeRanges(covered)

  const result: MessageRange[] = []

  for (const sourceRange of normalizedSource) {
    let segments: MessageRange[] = [{ ...sourceRange }]

    for (const coveredRange of normalizedCovered) {
      const nextSegments: MessageRange[] = []

      for (const segment of segments) {
        if (!rangesOverlap(segment, coveredRange)) {
          nextSegments.push(segment)
          continue
        }

        if (coveredRange.startMessageId > segment.startMessageId) {
          nextSegments.push({
            startMessageId: segment.startMessageId,
            endMessageId: coveredRange.startMessageId - 1,
          })
        }

        if (coveredRange.endMessageId < segment.endMessageId) {
          nextSegments.push({
            startMessageId: coveredRange.endMessageId + 1,
            endMessageId: segment.endMessageId,
          })
        }
      }

      segments = nextSegments
      if (segments.length === 0) {
        break
      }
    }

    result.push(...segments)
  }

  return mergeRanges(result)
}
