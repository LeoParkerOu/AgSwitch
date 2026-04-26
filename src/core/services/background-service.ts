import { BackgroundStore } from "../stores/background-store"
import type { UpdateBackgroundInput, UpdateBackgroundResult } from "../types/background"
import type { ProjectBackground } from "../types/history"
import { nowIso } from "../../shared/time"

export class BackgroundService {
  public constructor(private readonly backgroundStore: BackgroundStore) {}

  public get(windowId: string): ProjectBackground | null {
    return this.backgroundStore.get(windowId)
  }

  public update(input: UpdateBackgroundInput): UpdateBackgroundResult {
    const existing = this.backgroundStore.get(input.windowId)
    const background: ProjectBackground = {
      version: (existing?.version ?? 0) + 1,
      summary: input.summary,
      sourceMessageRanges: input.sourceMessageRanges,
      createdAt: existing?.createdAt ?? nowIso(),
      updatedAt: nowIso(),
    }

    this.backgroundStore.upsert(input.windowId, background)

    return { background }
  }
}
