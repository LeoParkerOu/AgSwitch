# Data Model Draft

这份文档把当前版本的记忆机制进一步落实为可实现的数据模型草图。

目标不是一次性定死所有字段，而是先定义一套足够稳定、可以支撑初版开发的核心结构。

当前范围覆盖：

- 窗口级项目状态
- `memory`
- `history`
- `progression`
- `agent coverage`
- 压缩配置
- 关键运行时算法的输入输出

## 1. 总体原则

当前版本遵循这几个原则：

1. 一个插件窗口就是一个项目上下文
2. 不同窗口之间完全隔离
3. 同一窗口内多个 agent instance 共享 `memory + history`
4. `memory` 全量保存原始对话
5. `history` 承接旧对话和项目进展
6. `progression` 是 milestone 的高层压缩层
7. agent 加载追踪按 `coverage` 判断，而不是只按“对象是否加载过”判断
8. 压缩可以调用专门模型 API，但加载必须是纯规则、全自动、低延迟流程

## 2. 顶层模型

```ts
export interface WindowProjectState {
  windowId: string
  projectId: string
  createdAt: string
  updatedAt: string
  config: MemorySystemConfig
  memory: MemoryStore
  history: HistoryStore
  agents: Record<string, AgentState>
}
```

### 字段说明

- `windowId`
  用来标识 VS Code 中的具体插件窗口实例
- `projectId`
  项目级标识，通常可由 workspace path 或内部生成 id 决定
- `createdAt` / `updatedAt`
  用于持久化、排序和调试
- `config`
  当前会话的记忆系统配置
- `memory`
  全量原始对话
- `history`
  历史承接与项目进展
- `agents`
  当前会话内各个 agent instance 的状态

## 3. Memory 模型

### 3.1 消息对象

```ts
export type MessageRole = "user" | "assistant" | "system"

export interface Message {
  id: number
  role: MessageRole
  instanceId?: string
  content: string
  timestamp: string
  kind: "chat" | "task" | "result" | "query" | "query_response"
  meta?: Record<string, unknown>
}
```

### 字段说明

- `id`
  窗口内单调递增的消息 id
- `role`
  消息身份
- `instanceId`
  当消息来自某个具体 agent instance 时必须填写
- `content`
  原始文本内容
- `timestamp`
  ISO 时间戳
- `kind`
  用于区分普通对话、任务、结果、agent query 等
- `meta`
  预留附加信息，例如来源文件、引用、任务 id

### 3.2 MemoryStore

```ts
export interface MemoryStore {
  messages: Message[]
  nextMessageId: number
}
```

### 设计说明

- `messages` 全量保存，不删除
- `nextMessageId` 用于分配新消息 id

如果后续消息量增大，可以把 `messages` 改成分片存储，但逻辑模型可以不变。

## 4. History 模型

`history` 由五部分组成：

1. `projectBackground`
2. `rawEntries`
3. `events`
4. `milestones`
5. `progressions`

### 4.1 Project Background

```ts
export interface ProjectBackground {
  summary: string
  createdAt: string
  updatedAt: string
  sourceMessageIds: number[]
}
```

### 设计说明

- `summary`
  项目背景描述，通常来自项目起始阶段
- `sourceMessageIds`
  追溯到哪些原始消息形成了这份背景

### 4.2 HistoryEntry 基类

```ts
export type HistoryEntryType = "event" | "milestone"

export interface HistoryEntryBase {
  id: string
  type: HistoryEntryType
  title: string
  summary: string
  sourceMessageIds: number[]
  createdAt: string
  updatedAt: string
}
```

### 4.3 EventEntry

```ts
export type EventKind =
  | "background"
  | "goal_update"
  | "decision"
  | "progress"
  | "blocker"
  | "blocker_resolved"
  | "next_step"
  | "phase_complete"

export interface EventEntry extends HistoryEntryBase {
  type: "event"
  eventKind: EventKind
}
```

### 4.4 MilestoneEntry

```ts
export interface MilestoneEntry extends HistoryEntryBase {
  type: "milestone"
  level: number
  sourceRawMessageCount: number
}
```

### 设计说明

- `level = 1`
  表示由 raw message 直接压缩出来
- `level > 1`
  表示由多个 milestone 再压缩而成
- `sourceRawMessageCount`
  用于 UI 和调试

初版如果已经单独引入 `progression`，那么 milestone 可以先只表示 raw -> milestone 这一级压缩。

### 4.5 ProgressionEntry

```ts
export interface ProgressionEntry extends HistoryEntryBase {
  type: "progression"
  sourceMilestoneIds: string[]
}
```

### 设计说明

- `progression` 由多个 milestone 压缩而成
- 运行时判断时应直接使用它预展开后的 `sourceMessageIds`
- `sourceMilestoneIds` 主要用于调试、追溯和 UI 展示

### 4.6 HistoryStore

```ts
export interface HistoryStore {
  projectBackground: ProjectBackground | null
  rawEntries: Message[]
  events: EventEntry[]
  milestones: MilestoneEntry[]
  progressions: ProgressionEntry[]
}
```

### 设计说明

- `rawEntries`
  指已经退出活动 raw 窗口、但尚未压缩的原始消息
- `events`
  项目关键变化
- `milestones`
  阶段压缩结果
- `progressions`
  更高层的长期摘要

## 5. Agent 模型

初版的关键不是“agent 看过哪些对象”，而是“agent 已经覆盖了哪些原始消息范围”。

### 5.1 CoverageRange

```ts
export type CoverageVia =
  | "raw"
  | "milestone"
  | "progression"
  | "event"
  | "background"

export interface CoverageRange {
  startMessageId: number
  endMessageId: number
  via: CoverageVia
  sourceId?: string
}
```

### 设计说明

- `startMessageId` / `endMessageId`
  表示某段原始消息范围已经被该 agent 理解过
- `via`
  表示这段覆盖是通过 raw、milestone、progression、event 或 background 方式建立的
- `sourceId`
  对应加载对象的 id，便于调试和去重

### 5.2 AgentLoadProgress

```ts
export interface AgentLoadProgress {
  lastSyncedAt: string
  lastRawMessageIdLoaded?: number
  loadedProgressionIds: string[]
  loadedEventIds: string[]
  loadedMilestoneIds: string[]
  loadedBackgroundVersion?: string
}
```

### 设计说明

- `lastSyncedAt`
  最近一次成功完成上下文同步的时间
- `lastRawMessageIdLoaded`
  最近一次以 raw 形式同步到的最大 message id
- `loadedProgressionIds` / `loadedEventIds` / `loadedMilestoneIds`
  用于快速判断最近同步边界和减少扫描成本
- `loadedBackgroundVersion`
  用于背景摘要版本变化时触发重新同步

这里要特别强调：

- `loadProgress` 是工程辅助状态
- `coverage` 才是判断是否真正已知的最终依据

### 5.3 AgentState

```ts
export interface AgentState {
  instanceId: string
  provider: string
  roleLabel: string
  createdAt: string
  updatedAt: string
  coverage: CoverageRange[]
  loadProgress: AgentLoadProgress
  lastInteractionAt?: string
}
```

### 字段说明

- `instanceId`
  例如 `claude-arch`、`codex-refactor`
- `provider`
  底层模型或接入方式，例如 `claude`、`codex`、`copilot-file-bridge`
- `roleLabel`
  用户赋予的角色名
- `coverage`
  该 agent 已覆盖的原始消息范围
- `loadProgress`
  工程侧加载进度，用于增量同步、调试和减少扫描成本
- `lastInteractionAt`
  最近一次交互时间

## 6. 配置模型

```ts
export interface MemoryCompressionConfig {
  enabled: boolean
  model: string
  skillId: string
  promptTemplate?: string
}

export interface MemorySystemConfig {
  memoryActiveWindowSize: number
  historyRawBatchSize: number
  milestoneCompactionThreshold: number
  progressionCompactionThreshold: number
  defaultContextLoadLimit: number
  compression: MemoryCompressionConfig
}
```

### 默认建议

```ts
export const DEFAULT_MEMORY_SYSTEM_CONFIG: MemorySystemConfig = {
  memoryActiveWindowSize: 10,
  historyRawBatchSize: 10,
  milestoneCompactionThreshold: 5,
  progressionCompactionThreshold: 10,
  defaultContextLoadLimit: 10,
  compression: {
    enabled: true,
    model: "default-cheap-model",
    skillId: "default-memory-compression",
  },
}
```

### 说明

- `memoryActiveWindowSize`
  活动 raw 窗口大小
- `historyRawBatchSize`
  `history.rawEntries` 累积到多少条后触发一次 milestone 压缩
- `milestoneCompactionThreshold`
  `history.rawEntries` 压出 milestone 的批次阈值以外，额外用于 milestone 管理策略
- `progressionCompactionThreshold`
  milestone 数量达到多少时，触发一次 progression 压缩
- `defaultContextLoadLimit`
  给某个 agent 单次补齐 raw memory 时最多加载多少条，默认 10
- `compression`
  压缩模型与 skill 配置

## 7. 运行时上下文模型

为了真正给某个 agent 组织 prompt，还需要一个运行时上下文结构。

```ts
export interface AgentContextBundle {
  progressions: ProgressionEntry[]
  background: ProjectBackground | null
  events: EventEntry[]
  milestones: MilestoneEntry[]
  rawMessages: Message[]
}
```

### 设计说明

一次给 agent 发消息时，最终拼装出来的上下文就是这五部分。

## 8. 核心算法草图

下面不是最终代码，而是初版足够清晰的输入输出定义。

### 8.1 追加消息

```ts
export interface AppendMessageInput {
  windowState: WindowProjectState
  message: Omit<Message, "id">
}

export interface AppendMessageResult {
  windowState: WindowProjectState
  appendedMessage: Message
}
```

逻辑：

1. 用 `nextMessageId` 分配 id
2. 写入 `memory.messages`
3. 更新 `updatedAt`

### 8.2 活动窗口滚动

```ts
export interface RollMemoryWindowResult {
  activeMessages: Message[]
  overflowMessages: Message[]
}
```

逻辑：

1. 最近 `memoryActiveWindowSize` 条作为活动 raw 窗口
2. 更早但尚未进入 `history.rawEntries` 的消息作为 overflow
3. overflow 进入 `history.rawEntries`

### 8.3 触发 milestone 压缩

```ts
export interface CompressRawEntriesInput {
  rawEntries: Message[]
  compression: MemoryCompressionConfig
}

export interface CompressRawEntriesResult {
  milestone: MilestoneEntry
}
```

触发条件：

- `history.rawEntries.length >= historyRawBatchSize`

执行后：

1. 生成一个 level 1 milestone
2. 把这批 `rawEntries` 对应的 source message id 写入 milestone
3. 清空这批已压缩的 `history.rawEntries`

### 8.4 触发 milestone 二级压缩

```ts
export interface CompressProgressionsInput {
  milestones: MilestoneEntry[]
  compression: MemoryCompressionConfig
}

export interface CompressProgressionsResult {
  progression: ProgressionEntry
}
```

触发条件：

- milestone 数量达到 `2 * progressionCompactionThreshold`

执行后：

1. 取时间上最早的 `progressionCompactionThreshold` 个 milestone
2. 将其压缩成一个 progression
3. progression 记录 `sourceMilestoneIds`
4. progression 预展开并写入完整 `sourceMessageIds`
5. 被压缩的 milestone 从活动 milestone 列表移出

### 8.5 计算 agent 增量上下文

```ts
export interface BuildAgentContextInput {
  windowState: WindowProjectState
  instanceId: string
}

export interface BuildAgentContextResult {
  context: AgentContextBundle
  uncoveredMessageIds: number[]
}
```

逻辑：

1. 读取该 agent 的 `coverage`
2. 参考该 agent 的 `loadProgress`，缩小候选扫描范围
3. 找出哪些 `progression` 仍有任意未覆盖 source range
4. 找出 background 是否已加载或已变更版本
5. 找出哪些 `event` 仍有任意未覆盖 source range
6. 找出哪些 `milestone` 仍有任意未覆盖 source range
7. 找出最近尚未覆盖的 raw message，最多 `defaultContextLoadLimit` 条

这里要特别强调：

- 高层对象不是“全部未加载才加载”
- 而是“只要存在任意未覆盖范围就整体加载”

这是一个纯规则过程，不应调用 LLM 决策。

### 8.6 应用上下文后的 coverage 更新

```ts
export interface ApplyContextCoverageInput {
  agent: AgentState
  context: AgentContextBundle
}

export interface ApplyContextCoverageResult {
  agent: AgentState
}
```

逻辑：

1. `background` 若存在，则把对应 `sourceMessageIds` 转成 coverage
2. 对 `progressions` / `events` / `milestones` 的 `sourceMessageIds` 建立 coverage
3. 对 `rawMessages` 的 message id 建立 coverage
4. 更新 `loadProgress` 中各层级对象和 raw message 的同步边界
5. 对相邻或重叠区间做 merge

## 9. 去重与重复加载判断

这部分是数据模型里最关键的行为约束。

### 核心规则

如果某个 history entry 覆盖的 `sourceMessageIds`，已经完全落在该 agent 的 `coverage` 范围内，那么：

- 即使这个 entry 是新生成的对象
- 也不要再次加载给该 agent

所以系统真正判断的是：

- 这段原始信息有没有被覆盖过

而不是：

- 这个摘要对象是不是新的

但反过来，只要某个对象覆盖的 `sourceMessageIds` 中还有任意一部分未被 coverage 覆盖，那么：

- 即使大部分内容已经见过
- 这个对象也应该整体加载

原因是：

- 摘要对象是整体语义单元
- 初版不做摘要切片加载
- 少量重复比信息缺失更可接受

### 推荐辅助函数

```ts
export function isMessageRangeCovered(
  coverage: CoverageRange[],
  startMessageId: number,
  endMessageId: number
): boolean

export function mergeCoverageRanges(
  coverage: CoverageRange[]
): CoverageRange[]
```

## 10. 持久化建议

初版可以先用下面这种结构：

- 每个窗口一个状态文件
- 或者每个窗口一个目录，里面拆成：
  - `memory.jsonl`
  - `history.json`
  - `agents.json`
  - `config.json`

如果你想更稳一点，也可以直接上 SQLite。

我的建议是：

- 如果你想尽快做出 MVP，先用 JSON/JSONL
- 如果你准备很快接历史检索和复杂查询，直接上 SQLite

## 11. 我建议第一版先固定的字段

如果要控制复杂度，第一版先不要继续加太多字段。

建议优先固定这些：

- `WindowProjectState`
- `Message`
- `ProjectBackground`
- `EventEntry`
- `MilestoneEntry`
- `ProgressionEntry`
- `HistoryStore`
- `CoverageRange`
- `AgentLoadProgress`
- `AgentState`
- `MemorySystemConfig`
- `AgentContextBundle`

这几组已经足够支撑：

- message 保存
- history 滚动
- milestone 压缩
- progression 压缩
- agent 增量补齐
- 去重和 coverage 追踪

## 12. 一句话总结

这版数据模型的核心思想是：

**用 `memory.messages` 保存全量原始对话，用 `history.rawEntries/events/milestones/progressions` 承接退出活动窗口的旧信息和项目进展，用 `AgentState.coverage` 表示每个 agent 已经理解过哪些原始消息范围，从而支持按 `progression -> background -> event -> milestone -> raw memory` 的顺序做纯规则化增量加载，并避免重复加载。**
