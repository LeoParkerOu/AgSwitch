# Memory Design v2

这份文档记录当前版本的记忆机制设计。

这一版不再使用复杂的多层 memory，而是先收敛为两层：

- `memory`
- `history`

目标是先把系统做简单、做稳，再逐步升级。

## 1. 当前版本的核心目标

这个系统要解决的问题是：

**在同一个插件窗口内，让多个 agent instance 围绕同一个项目保持连续认知；在不同窗口之间，记忆必须隔离。**

所以这里有两个边界：

- 一个插件窗口就是一个项目上下文
- 不同窗口之间不共享记忆
- 同一个窗口内，多个 agent instance 共享项目级记忆

## 2. 两层结构

### 2.1 memory

`memory` 是原始对话层。

它的职责是：

- 全量保存该窗口内的原始对话
- 保留完整 message 顺序
- 作为所有压缩、回溯、追踪的真实来源

它是保真层，不负责长期压缩。

### 2.2 history

`history` 是项目进展层。

它的职责是：

- 承接不再适合直接作为原始上下文加载的旧对话
- 记录关键项目进展
- 维护当前项目的整体背景和阶段状态

所以 `history` 不是简单“聊天摘要”，而是：

**项目总体进展 + 压缩后的历史承接层。**

## 3. Window 隔离

当前版本按窗口隔离记忆。

可以理解为：

```ts
type WindowProjectState = {
  windowId: string
  memory: MemoryStore
  history: HistoryStore
  agents: AgentState[]
}
```

规则如下：

- 一个窗口只对应一个项目上下文
- 该窗口内的 agent instance 共享这套 `memory + history`
- 另一个窗口必须有独立的 `memory + history`
- 不允许不同窗口自动共享项目记忆

这样才能避免多个项目串台。

## 4. memory 的保存规则

`memory` 必须全量保存，但运行时不需要每次都把全量 `memory` 注入给 agent。

它至少应该记录：

```ts
type Message = {
  id: number
  role: "user" | "assistant"
  instanceId?: string
  content: string
  timestamp: string
}
```

设计原则：

- 所有消息都进入 `memory`
- 不删除历史消息
- 每条消息有单调递增的 `id`
- 后续所有压缩都通过 `messageId` 回指原始消息

## 5. Agent 的加载规则

### 5.1 不是加载最近 N 条，而是加载“未加载过的最近 N 条”

这一点很重要。

给某个 agent instance 发消息时，不应该简单粗暴地总是加载最近 `N` 条消息，而应该：

- 只加载该 agent 还没被加载过的消息
- 但这次补齐最多只取最近 `N` 条

所以它是：

**按 agent instance 增量补齐，而不是固定窗口重复加载。**

### 5.2 N 是可配置超参数

`N` 必须是可配置项。

当前默认值：

- `N = 10`

用户可以自己改。

例如：

- 想要更稳的连续性，可以调大
- 想要更低的上下文成本，可以调小

### 5.3 建议的 agent 状态

```ts
type AgentState = {
  instanceId: string
  loadedMessageIds: number[]
  coveredHistoryEntryIds: string[]
}
```

实际实现时不一定要真的存成大数组，但语义上要能表达：

- 这个 agent 已经直接看过哪些原始消息
- 这个 agent 已经通过 `history` 看过哪些压缩条目

## 6. history 的两种 entry

`history` 分成两种 entry，这个设计目前成立。

### 6.1 event

记录明确的关键变化，例如：

- 项目背景明确
- 当前目标变化
- 做出关键决策
- blocker 出现或被解决
- 下一步方向变化
- 阶段完成

这类 entry 更接近“里程碑”或“项目事件”。

### 6.2 milestone

记录由旧对话压缩形成的阶段摘要。

它的作用是：

- 承接那些已经不适合继续原样补给 agent 的旧消息
- 防止旧上下文因为不再加载而丢失
- 给新 agent 提供压缩后的历史理解入口

所以：

- `event` 偏“关键变化”
- `milestone` 偏“阶段压缩”

## 7. history 的结构

我建议 `history` 至少包括三部分：

1. `projectBackground`
2. `rawEntries`
3. `milestones`

概念结构例如：

```ts
type HistoryEntry = {
  id: string
  type: "event" | "milestone"
  title: string
  summary: string
  sourceMessageIds: number[]
  timestamp: string
}

type HistoryStore = {
  projectBackground: string
  rawEntries: Message[]
  milestones: HistoryEntry[]
  events: HistoryEntry[]
}
```

这里：

- `projectBackground` 是项目最开头的背景说明
- `rawEntries` 是已经从活动 memory 区退出、但暂未压缩的原始对话
- `milestones` 是阶段压缩结果
- `events` 是关键项目事件

## 8. 当前建议的滚动机制

这部分是当前版本最关键的设计。

### 8.1 活动 memory 窗口

虽然 `memory` 全量保存，但运行时存在一个活动 raw 窗口。

规则是：

- 最近 `N` 条消息属于活动 `memory`
- 超出这个范围的旧消息，不再默认作为 raw memory 直接补给 agent

### 8.2 超出活动窗口的消息进入 history.rawEntries

当旧消息超出活动 `memory` 窗口时：

- 不删除
- 仍保留在总 `memory`
- 同时进入 `history.rawEntries`

`history.rawEntries` 中的消息仍是全量原文，不做立即压缩。

所以初期会出现：

- 活动 `memory` 有最多 `N` 条 raw message
- `history.rawEntries` 也会暂时保留一批 raw message

这就是你说的“新 agent 初次加载时，可能会看到接近 `2N` 条全量原始信息”的来源。

这个设计是合理的，因为它避免“一超出窗口就立刻压缩一条消息”这种过于碎片化的行为。

### 8.3 history.rawEntries 累积到 N 条时，触发 milestone 压缩

当前建议规则：

- `history.rawEntries` 达到 `N` 条时
- 触发一次压缩
- 生成一个新的 `milestone`
- 压缩完成后，清空这批 `history.rawEntries`

然后再进入下一轮累积。

这个机制的优点是：

- 不会只为了 1 条溢出消息就立刻做压缩
- milestone 的粒度更稳定
- 历史压缩更像“阶段块”，而不是零散碎片

## 9. progression 压缩

只保留 `milestone` 这一层也不够，因为 milestone 数量仍然会持续增长。

所以当前版本再增加一层更高层对象：

- `progression`

它的定位是：

- 用更粗粒度承接更早的一批 milestone
- 给新 agent 提供长期历史总览
- 避免 milestone 无限累积

当前建议规则：

- 设定 milestone 阈值 `M`
- 当 milestone 数量达到 `2M` 时
- 取时间上最早的 `M` 个 milestone
- 压缩成 1 个 `progression`
- 较新的 `M` 个 milestone 继续保留
- `progression` 不再继续被压缩

这样就形成了当前版本的稳定层级：

- `memory`
- `milestone`
- `progression`

再加一个平行的结构化层：

- `event`

## 10. 压缩不是固定交给主力 agent

`memory -> history` 的压缩不应该默认交给主力执行 agent。

因为压缩本质上是一个后台整理任务，它更适合：

- 使用便宜模型
- 使用专门的小模型
- 使用用户指定的模型
- 使用可配置的 memory compression skill

所以这里应该有专门配置项。

同时要明确区分两类行为：

- 压缩：可以走专门的模型 API 或专门的压缩 skill
- 加载：必须走全自动规则判断，不能依赖 LLM 临场决策

原因是：

- 压缩是后台整理任务，可以接受异步和较高延迟
- 加载发生在每次给 agent 发消息之前，必须足够快、足够稳定
- 如果加载判断也交给模型，会引入额外延迟、额外成本和不稳定性

所以当前版本应明确规定：

**压缩可以模型化，加载必须规则化。**

## 11. Memory Compression Skill

这一层应该独立出来，允许用户配置。

建议包含：

- 默认压缩 skill
- 可选择的压缩模型
- 可点开自定义 prompt / rule / style

概念上可以理解为：

```ts
type MemoryCompressionConfig = {
  model: string
  skillId: string
  promptTemplate?: string
  enabled: boolean
}
```

默认情况下：

- 系统提供一个内置压缩 skill
- 用户也可以替换成自己想要的压缩器

这样主力 agent 就能专注于任务执行，而不是消耗在记忆整理上。

## 12. Agent 加载追踪如何实现

这是当前设计里的关键难点。

因为如果只记录“哪些原始消息加载过”，会出现一个问题：

- 某 agent 早期已经看过 raw message 1 到 20
- 后来系统把 1 到 10 压成了一个 milestone
- 如果只看“这个 milestone 是新生成的”
- 就可能错误地再次把它加载给该 agent

这会造成信息重复。

### 12.1 需要区分两个概念

这里最好明确区分两件事：

1. `coverage`
2. `load progress`

它们不是一回事。

`coverage` 回答的是：

- 这个 agent 已经覆盖了哪些底层 source message

`load progress` 回答的是：

- 系统最近把哪些层级对象同步给了这个 agent
- 同步边界走到了哪里
- 下次增量同步时可以从哪里继续

前者用于保证正确性，后者用于工程实现和调试。

### 12.2 当前建议：追踪“覆盖关系”，而不只是追踪“加载事件”

这里更合理的不是单纯记录：

- 这个 agent 加载过什么对象

而是记录：

- 这个 agent 的认知已经覆盖了哪些 source message

因为一个 milestone 虽然是新对象，但它覆盖的消息范围可能不是新信息。

### 12.3 高层对象必须带 source 范围

每个 `milestone / progression / event` 都必须记录它覆盖的原始消息范围：

```ts
type SourceBoundEntry = {
  id: string
  type: "milestone" | "progression" | "event"
  title: string
  summary: string
  sourceMessageIds: number[]
  timestamp: string
}
```

### 12.4 agent 需要维护 coverage

建议 agent 状态里至少能表达这两类信息：

- 通过 raw 方式已经知道的消息范围
- 通过高层对象方式已经知道的消息范围

概念上例如：

```ts
type CoverageRange = {
  startMessageId: number
  endMessageId: number
  via: "raw" | "milestone" | "progression" | "event" | "background"
}

type AgentState = {
  instanceId: string
  coverage: CoverageRange[]
  coveredEntryIds: string[]
}
```

实现层可以做范围合并，不一定真的存很多离散项。

### 12.5 agent 也需要维护 load progress

除了 coverage，agent 还应该维护一个更偏工程态的加载进度。

概念上可以理解为：

```ts
type AgentLoadProgress = {
  lastSyncedAt: string
  lastRawMessageIdLoaded?: number
  loadedProgressionIds: string[]
  loadedEventIds: string[]
  loadedMilestoneIds: string[]
  loadedBackgroundVersion?: string
}
```

这里要注意：

- `load progress` 只是工程辅助状态
- 真正的正确性仍然由 `coverage` 保证

也就是说：

- `load progress` 用来帮助快速定位同步边界和减少扫描成本
- `coverage` 用来决定某个对象是否真的已经被该 agent 理解

### 12.6 判断是否需要加载对象

规则应该统一适用于 `progression / event / milestone`：

- 如果某个对象覆盖的全部 source message，对该 agent 来说已经被 coverage 覆盖
- 那么即使这个对象是新生成的，也不要再加载

反过来：

- 如果这个 agent 对该对象覆盖的 source message 中，仍有任意一部分未覆盖
- 且那段原始消息也已经不适合再直接以 raw 方式补给
- 那么这个对象就应该整体成为它的补齐内容

这才是真正避免重复的方法。

这里要特别注意：

- 判断标准是“是否存在未覆盖信息”
- 不是“是否整体都没看过”

也就是说，只要一个对象的信息源里还有哪怕一小段未覆盖范围，这个对象就应该被整体加载。

这是一个有意接受“少量重复信息”的设计，因为：

- 对象是整体语义单元，不能安全地只加载半条摘要
- 少量重复比信息缺失更可接受
- 这样规则更稳定，也更容易实现

### 12.7 加载必须是全自动规则

加载过程必须全自动，并且完全基于规则执行。

不应该做成：

- 调一个模型来判断该加载什么
- 让某个主力 agent 临时决定加载哪些历史
- 让压缩模型顺手做加载规划

正确做法是：

1. 读取候选对象的 `sourceMessageRanges`
2. 读取目标 agent 的 `coverage`
3. 计算是否存在未覆盖范围
4. 有则整体加载，无则跳过

所以加载模块应当是：

- 同步或近同步
- 低延迟
- 纯规则
- 不依赖外部模型

## 13. 实际加载顺序建议

给某个 agent 发消息时，建议按下面顺序决定上下文：

1. 该窗口的 `progression`
2. 该窗口的 `projectBackground`
3. 该 agent 尚未覆盖的 `event`
4. 该 agent 尚未覆盖的 `milestone`
5. 该 agent 尚未覆盖的最近 `N` 条 raw memory

这样做的好处是：

- 先补最高层历史
- 再补长期背景
- 再补结构化事件
- 再补阶段压缩
- 最后补最近现场

而不是一股脑全部塞。

而且每一层都遵循同一个判断规则：

- 只要该对象的 `sourceMessageRanges` 中存在任意未覆盖部分，就整体加载
- 如果其 `sourceMessageRanges` 已被完全覆盖，就跳过

## 14. 当前版本的配置项

当前至少需要这些配置项：

- `memoryActiveWindowSize`
- `historyRawBatchSize`
- `milestoneCompactionThreshold`
- `progressionCompactionThreshold`
- `memoryCompressionModel`
- `memoryCompressionSkill`

默认建议：

- `memoryActiveWindowSize = 10`
- `historyRawBatchSize = 10`
- `milestoneCompactionThreshold = 用户可配置`
- `progressionCompactionThreshold = 用户可配置`

这里的第一项和第二项，当前版本可以先默认保持一致。

## 15. 当前版本的简单定义

可以把这一版机制压成一句话：

**同一个插件窗口对应一个独立项目记忆空间；`memory` 全量保存原始对话，但每个 agent 只按自己的未覆盖内容增量加载最近 `N` 条，`N` 默认 10 且可配置；超出活动窗口的旧消息先进入 `history.rawEntries` 全量保留，累计到 `N` 条后压缩成 `milestone`；当 milestone 数量达到阈值时，再把更早的一批 milestone 压成 `progression`；压缩可以调用专门模型 API，但加载必须完全基于 coverage 规则自动完成。**

## 16. 当前版本最重要的原则

1. 不同窗口之间记忆必须隔离
2. 同一窗口内记忆可以共享
3. `memory` 负责保真，不负责长期表达
4. `history` 负责承接和项目进展表达
5. 压缩任务应可配置，不默认绑死在主力 agent 上
6. 加载追踪必须按 coverage 判断，不能只按“对象是否新生成”判断
7. 高层对象只要包含任意未覆盖信息，就应整体加载
8. 压缩可以模型化，加载必须规则化
