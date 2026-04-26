export interface MessageRange {
  startMessageId: number
  endMessageId: number
}

export type MessageRole = "user" | "assistant" | "system"

export type MessageKind = "chat" | "task" | "result" | "query" | "query_response"

export type MessageInteractionKind = "yes_no" | "confirm_cancel" | "single_select" | "text_input"

export interface MessageInteractionRequest {
  kind: MessageInteractionKind
  prompt: string
  options?: string[]
  placeholder?: string
  submitLabel?: string
}

export interface MessageInteractionResponseMeta {
  responseToMessageId: number
  interactionKind: MessageInteractionKind
  selectedValue: string
}

export interface Message {
  id: number
  windowId: string
  role: MessageRole
  kind: MessageKind
  content: string
  timestamp: string
  instanceId?: string
  meta?: Record<string, unknown>
}

export interface MemoryStore {
  messages: Message[]
  nextMessageId: number
}
