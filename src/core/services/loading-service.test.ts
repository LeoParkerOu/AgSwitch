import { describe, expect, it } from "vitest"
import { buildLoadPlanFromResolvedData, type BuildLoadPlanFromResolvedDataInput } from "./loading-service"

describe("loading-service legacy load plan builder", () => {
  it("loads a progression when any part of its source range is uncovered", () => {
    const input: BuildLoadPlanFromResolvedDataInput = {
      agent: {
        instanceId: "agent-1",
        windowId: "window-1",
        provider: "mock",
        connectionKind: "cli" as const,
        roleLabel: "test",
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
        coverage: [{ startMessageId: 101, endMessageId: 180, via: "progression" }],
        loadProgress: {
          lastSyncedAt: "2026-01-01T00:00:00.000Z",
          loadedProgressionIds: [],
          loadedEventIds: [],
          loadedMilestoneIds: [],
        },
      },
      progressions: [
        {
          id: "pr_000100",
          type: "progression",
          windowId: "window-1",
          title: "Progression",
          summary: "Summary",
          sourceMessageRanges: [{ startMessageId: 100, endMessageId: 180 }],
          sourceMilestoneIds: ["ms_000100"],
          createdAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-01T00:00:00.000Z",
        },
      ],
      background: null,
      events: [],
      milestones: [],
      rawMessages: [],
    }

    const plan = buildLoadPlanFromResolvedData(input)
    expect(plan.context.progressions).toHaveLength(1)
  })

  it("loads background when a newer background version is available", () => {
    const input: BuildLoadPlanFromResolvedDataInput = {
      agent: {
        instanceId: "agent-1",
        windowId: "window-1",
        provider: "mock",
        connectionKind: "cli" as const,
        roleLabel: "test",
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
        coverage: [],
        loadProgress: {
          lastSyncedAt: "2026-01-01T00:00:00.000Z",
          loadedProgressionIds: [],
          loadedEventIds: [],
          loadedMilestoneIds: [],
          loadedBackgroundVersion: 1,
        },
      },
      progressions: [],
      background: {
        version: 2,
        summary: "Updated background",
        sourceMessageRanges: [],
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
      },
      events: [],
      milestones: [],
      rawMessages: [],
    }

    const plan = buildLoadPlanFromResolvedData(input)
    expect(plan.context.background?.version).toBe(2)
  })
})
