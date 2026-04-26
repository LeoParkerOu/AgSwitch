export const DEFAULT_WINDOW_ID = "default-window"

export interface ProjectRecord {
  windowId: string
  title: string
  pinned: boolean
  projectPath?: string
  createdAt: string
  updatedAt: string
}

export interface ResumeConversationItem {
  windowId: string
  title: string
  pinned: boolean
  lastMessagePreview?: string
  lastMessageAt?: string
  updatedAt: string
}
