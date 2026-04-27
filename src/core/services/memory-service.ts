import { MessageStore } from "../stores/message-store"
import { HistoryStore } from "../stores/history-store"
import { ConfigStore } from "../stores/config-store"
import type { Message } from "../types/memory"
import type { MemorySystemConfig } from "../types/config"
import { DEFAULT_MEMORY_SYSTEM_CONFIG } from "../types/config"
import { nowIso } from "../../shared/time"
import type { ConfigService } from "./config-service"

export interface AppendMessageInput {
  windowId: string
  message: Omit<Message, "id" | "windowId">
}

export interface AppendMessageResult {
  appendedMessage: Message
  activeMessages: Message[]
  overflowMessages: Message[]
}

export class MemoryService {
  public constructor(
    private readonly messageStore: MessageStore,
    private readonly historyStore: HistoryStore,
    private readonly configStore: ConfigStore,
    private readonly configService?: ConfigService
  ) {}

  public appendMessage(input: AppendMessageInput): AppendMessageResult {
    const nextMessageId = this.messageStore.getMaxMessageId(input.windowId) + 1
    const appendedMessage: Message = {
      id: nextMessageId,
      windowId: input.windowId,
      ...input.message,
    }

    this.messageStore.insert(appendedMessage)

    const config = this.getConfig(input.windowId)
    const allMessages = this.messageStore.listByWindow(input.windowId)
    const { activeMessages, overflowMessages } = rollMemoryWindow(
      allMessages,
      config.memoryActiveWindowSize
    )

    const existingRawEntryIds = new Set(
      this.historyStore.listRawEntries(input.windowId).map((message) => message.id)
    )
    const compactedMessageIds = getCompactedMessageIds(this.historyStore, input.windowId)
    const newOverflowIds = overflowMessages
      .map((message) => message.id)
      .filter((messageId) => !existingRawEntryIds.has(messageId))
      .filter((messageId) => !compactedMessageIds.has(messageId))

    if (newOverflowIds.length > 0) {
      this.historyStore.addRawEntryRefs(input.windowId, newOverflowIds, nowIso())
    }

    return {
      appendedMessage,
      activeMessages,
      overflowMessages,
    }
  }

  private getConfig(windowId: string): MemorySystemConfig {
    return (
      this.configService?.getWindowConfig(windowId) ??
      this.configStore.get(windowId) ??
      DEFAULT_MEMORY_SYSTEM_CONFIG
    )
  }
}

function getCompactedMessageIds(historyStore: HistoryStore, windowId: string): Set<number> {
  const compactedIds = new Set<number>()
  const coveredRanges = [
    ...historyStore.listMilestones(windowId).flatMap((entry) => entry.sourceMessageRanges),
    ...historyStore.listProgressions(windowId).flatMap((entry) => entry.sourceMessageRanges),
  ]

  for (const range of coveredRanges) {
    for (let messageId = range.startMessageId; messageId <= range.endMessageId; messageId += 1) {
      compactedIds.add(messageId)
    }
  }

  return compactedIds
}

function rollMemoryWindow(
  messages: Message[],
  activeWindowSize: number
): { activeMessages: Message[]; overflowMessages: Message[] } {
  if (messages.length <= activeWindowSize) {
    return {
      activeMessages: [...messages],
      overflowMessages: [],
    }
  }

  const splitIndex = messages.length - activeWindowSize

  return {
    activeMessages: messages.slice(splitIndex),
    overflowMessages: messages.slice(0, splitIndex),
  }
}
