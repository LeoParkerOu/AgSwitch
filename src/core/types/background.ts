import type { MessageRange } from "./memory"
import type { ProjectBackground } from "./history"

export interface UpdateBackgroundInput {
  windowId: string
  summary: string
  sourceMessageRanges: MessageRange[]
}

export interface UpdateBackgroundResult {
  background: ProjectBackground
}
