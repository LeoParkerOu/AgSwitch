# 前端组件树与状态机设计

日期：2026-04-19

## 1. 目标

本文件用于在低保真线框基础上，继续收口第一版 Webview 的：

- 页面级组件树
- 前端状态模型
- 浮层 / 弹框状态机
- 前后端消息边界
- 第一版实现顺序

本文件面向：

- Webview UI 实现
- extension 与 webview 通信设计
- 前端任务拆分

---

## 2. 第一版前端总结构

第一版 Webview 只维护一个主根组件：

```text
AppShell
├── TopBar
├── MainContent
│   ├── ChatPage
│   └── SettingsPage
├── SideOverlay
│   ├── AgentSwitcherPanel
│   └── ResumePanel
└── ModalHost
    ├── CreateAgentDialog
    ├── ConfirmDeleteConversationDialog
    ├── AccountDialog
    └── CompressionProfileDialog
```

核心原则：

1. 主页面只有两种大页面：
   - `ChatPage`
   - `SettingsPage`
2. 左侧浮层只有两种：
   - `AgentSwitcherPanel`
   - `ResumePanel`
3. 所有弹框统一挂在 `ModalHost`
4. 不做复杂多页路由

---

## 3. 页面级组件树

### 3.1 AppShell

职责：

- 管理当前显示的是 `ChatPage` 还是 `SettingsPage`
- 管理当前左侧浮层状态
- 管理当前弹框状态
- 维护当前项目和当前 agent 的全局 UI 状态

建议状态：

- `page: "chat" | "settings"`
- `overlay: "none" | "agents" | "resume"`
- `modal: "none" | "createAgent" | "deleteConversation" | "editAccount" | "editCompressionProfile"`

### 3.2 TopBar

职责：

- 展示当前 agent provider 图标与 agent 名称
- 展示当前对话标题
- 提供 settings 入口

需要的输入：

- `currentAgent`
- `currentConversationTitle`
- `onOpenAgents`
- `onOpenSettings`
- `onRenameConversation`

### 3.3 MainContent

职责：

- 在 `ChatPage` 与 `SettingsPage` 之间切换

### 3.4 ChatPage

职责：

- 展示消息流
- 展示交互型消息卡片
- 维护输入框
- 处理 `/switch` 与 `/resume` 命令触发

内部组件建议：

```text
ChatPage
├── MessageList
│   ├── MessageBubble
│   ├── StreamingMessage
│   └── InteractionMessageCard
└── InputComposer
```

### 3.5 SettingsPage

职责：

- 承载 `Accounts` 与 `Memory`

内部组件建议：

```text
SettingsPage
├── SettingsSidebar
├── AccountsSection
└── MemorySection
```

### 3.6 SideOverlay

职责：

- 统一渲染左侧浮层容器
- 根据 `overlay` 状态切换子面板

### 3.7 ModalHost

职责：

- 统一渲染全局弹框
- 保证弹框焦点、遮罩、Esc 行为一致

---

## 4. 详细组件说明

### 4.1 MessageList

输入：

- `messages`
- `pendingInteraction`
- `streamingState`

职责：

- 从上到下渲染聊天流
- 保持消息顺序
- 支持滚动到底部

### 4.2 MessageBubble

职责：

- 展示普通用户消息 / agent 文本消息

第一版不负责：

- 富文本解析
- 复杂 markdown 扩展

### 4.3 StreamingMessage

职责：

- 展示 agent 正在流式输出的内容

输入：

- `agentName`
- `partialContent`
- `isStreaming`

### 4.4 InteractionMessageCard

职责：

- 展示 agent 触发的交互请求

第一版支持：

- `yes_no`
- `confirm_cancel`
- `single_select`
- `text_input`

输出：

- 用户选择
- 提交事件

### 4.5 InputComposer

职责：

- 发送普通文本消息
- 识别 `/switch`
- 识别 `/resume`

不在输入区内承载：

- agent 切换按钮
- 复杂 toolbar

### 4.6 AgentSwitcherPanel

职责：

- 展示当前项目内的 agent 列表
- 支持键盘高亮和 Enter 切换
- 支持创建新 agent

输入：

- `agents`
- `currentAgentId`
- `highlightedAgentId`

输出：

- `onSelectAgent`
- `onCreateAgent`
- `onClose`

### 4.7 ResumePanel

职责：

- 展示历史项目/对话列表
- 支持恢复
- 支持删除

输入：

- `conversations`
- `highlightedConversationId`

输出：

- `onResumeConversation`
- `onRequestDeleteConversation`
- `onClose`

### 4.8 AccountsSection

职责：

- 展示 account 列表
- 触发新增 / 编辑 / 删除

### 4.9 MemorySection

职责：

- 展示主 compression profile
- 展示 `N / M`
- 允许编辑 prompt template
- 进入 `Manage Profiles`

---

## 5. 前端状态模型

第一版建议把前端状态收成 5 组。

### 5.1 AppShellState

```ts
type AppPage = "chat" | "settings"
type OverlayKind = "none" | "agents" | "resume"
type ModalKind =
  | "none"
  | "createAgent"
  | "deleteConversation"
  | "editAccount"
  | "editCompressionProfile"
```

```ts
type AppShellState = {
  page: AppPage
  overlay: OverlayKind
  modal: ModalKind
}
```

### 5.2 ChatViewState

```ts
type ChatViewState = {
  currentWindowId: string
  currentConversationTitle: string
  currentAgentId?: string
  inputValue: string
  isStreaming: boolean
}
```

### 5.3 OverlayState

```ts
type OverlayState = {
  highlightedAgentId?: string
  highlightedConversationId?: string
}
```

### 5.4 SettingsViewState

```ts
type SettingsSection = "accounts" | "memory"

type SettingsViewState = {
  activeSection: SettingsSection
}
```

### 5.5 ModalState

```ts
type CreateAgentDraft = {
  name: string
  accountId?: string
  description: string
}

type AccountDraft = {
  accountId?: string
  provider: string
  displayName: string
  credentialKind: "password" | "token" | "key"
  credentialValue: string
  description: string
}
```

---

## 6. ViewModel 设计

前端不要直接吃底层 store 结构，而是统一吃 ViewModel。

### 6.1 CurrentConversationView

```ts
type CurrentConversationView = {
  windowId: string
  title: string
}
```

### 6.2 AgentListItemView

```ts
type AgentListItemView = {
  instanceId: string
  provider: string
  displayName: string
  accountName?: string
  description?: string
  isCurrent: boolean
}
```

### 6.3 ResumeConversationItemView

```ts
type ResumeConversationItemView = {
  windowId: string
  title: string
  lastMessagePreview?: string
}
```

### 6.4 AccountListItemView

```ts
type AccountListItemView = {
  accountId: string
  provider: string
  displayName: string
  credentialKind: "password" | "token" | "key"
  description?: string
}
```

### 6.5 CompressionProfileView

```ts
type CompressionProfileView = {
  profileId: string
  name: string
  provider?: string
  model: string
  promptTemplate?: string
  isPrimary: boolean
}
```

### 6.6 InteractionMessageView

```ts
type InteractionMessageView =
  | {
      kind: "yes_no"
      messageId: string
      prompt: string
    }
  | {
      kind: "confirm_cancel"
      messageId: string
      prompt: string
    }
  | {
      kind: "single_select"
      messageId: string
      prompt: string
      options: string[]
    }
  | {
      kind: "text_input"
      messageId: string
      prompt: string
      placeholder?: string
    }
```

---

## 7. 状态机

### 7.1 顶层页面状态机

```text
ChatPage
  ├── open settings ─────────────▶ SettingsPage
  └── remain on chat

SettingsPage
  ├── close settings ────────────▶ ChatPage
  └── remain on settings
```

### 7.2 左侧浮层状态机

```text
none
  ├── /switch or top-left click ─▶ agents
  └── /resume ───────────────────▶ resume

agents
  ├── select agent ──────────────▶ none
  ├── esc ───────────────────────▶ none
  └── create agent ──────────────▶ modal:createAgent

resume
  ├── enter resume ──────────────▶ none
  ├── delete ────────────────────▶ modal:deleteConversation
  └── esc ───────────────────────▶ none
```

### 7.3 弹框状态机

```text
none
  ├── create agent ──────────────▶ createAgent
  ├── delete conversation ───────▶ deleteConversation
  ├── add/edit account ──────────▶ editAccount
  └── edit compression profile ─▶ editCompressionProfile

any modal
  ├── cancel ────────────────────▶ none
  ├── esc ───────────────────────▶ none
  └── submit success ────────────▶ none
```

### 7.4 聊天交互状态机

```text
idle
  ├── user send message ─────────▶ waiting
  ├── agent stream start ────────▶ streaming
  └── interaction request ───────▶ interaction_pending

streaming
  ├── stream append ─────────────▶ streaming
  └── stream end ────────────────▶ idle

interaction_pending
  ├── user responds ─────────────▶ waiting
  └── cancel / close not allowed  (must resolve)
```

---

## 8. 键盘交互规范

### 8.1 全局

- `Esc`
  - 优先关闭弹框
  - 没有弹框时关闭左侧浮层

### 8.2 Agent 面板

- `↑ / ↓`：移动高亮
- `Enter`：切换或创建
- `Esc`：关闭

### 8.3 Resume 面板

- `↑ / ↓`：移动高亮
- `Enter`：恢复
- `Delete`：请求删除
- `Esc`：关闭

### 8.4 创建 Agent 弹框

- `Tab / Shift+Tab`：切换字段
- `Enter`：提交
- `Esc`：取消

### 8.5 删除确认弹框

- 默认焦点在 `No`
- 左右方向键切换 `No / Yes`
- `Enter` 执行当前选项

---

## 9. 前后端消息边界

第一版建议 Webview 与 extension 之间采用显式消息协议。

### 9.1 Webview -> Extension

建议动作：

- `ui/init`
- `conversation/select`
- `conversation/delete`
- `conversation/rename`
- `agent/select`
- `agent/create`
- `account/save`
- `account/delete`
- `settings/open`
- `settings/updateMemory`
- `settings/saveCompressionProfile`
- `settings/setPrimaryCompressionProfile`
- `chat/sendMessage`
- `chat/respondInteraction`

### 9.2 Extension -> Webview

建议事件：

- `state/bootstrap`
- `state/windowSnapshot`
- `state/resumeConversations`
- `state/agents`
- `state/accounts`
- `state/memorySettings`
- `chat/messages`
- `chat/streamChunk`
- `chat/streamComplete`
- `chat/interactionRequested`
- `ui/error`
- `ui/success`

### 9.3 边界原则

1. Webview 不直接读数据库
2. Webview 不直接理解内部 session / binding
3. Webview 只消费用户对象和 ViewModel
4. Extension 负责把系统对象映射成 UI 数据

---

## 10. 第一版实现顺序

建议按下面顺序开发：

### 阶段 A：壳子

- `AppShell`
- `TopBar`
- `ChatPage`
- `SideOverlay`

### 阶段 B：主路径

- `AgentSwitcherPanel`
- `ResumePanel`
- `CreateAgentDialog`
- `ConfirmDeleteConversationDialog`

### 阶段 C：Settings

- `SettingsPage`
- `AccountsSection`
- `MemorySection`
- `AccountDialog`

### 阶段 D：消息能力

- `MessageList`
- `MessageBubble`
- `StreamingMessage`
- `InteractionMessageCard`

### 阶段 E：联调

- 接入真实 runtime façade
- 接入 `/switch`
- 接入 `/resume`
- 接入 account CRUD
- 接入 memory profile 更新

---

## 11. 当前后端对应关系

本阶段已经可直接复用的后端能力：

- 项目 / resume 列表
- 项目删除
- 项目重命名
- agent 创建
- account CRUD
- window snapshot
- compression profile CRUD

因此前端下一步的重点不再是补底层模型，而是：

- 搭 UI 壳子
- 定消息协议
- 把这些现有 runtime 接口接进页面

---

## 12. 下一步建议

基于本文件，下一步最合适的是直接开始：

1. 搭 Webview 前端目录和入口
2. 建立最小的 `AppShell`
3. 先接 `TopBar + AgentSwitcherPanel + ResumePanel`
4. 再接 `SettingsPage`
5. 最后接聊天流与交互卡片
