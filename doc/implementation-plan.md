# Implementation Plan

这份文档记录当前版本的开发推进方案。

目标是把已经确定的产品逻辑和系统设计，转化成一条清晰、可执行、可验收的开发路径。

当前判断：

- 核心产品逻辑已基本敲定
- 前端展示设计尚未完全展开
- 当前最适合的推进方式是先做内核，再做界面

## 1. 当前开发原则

整个开发过程遵循以下原则：

1. 先做正确性核心，再做交互体验
2. 先做低层结构，再做高层界面
3. 先做规则化主链路，再接异步压缩和外部 agent
4. 用可测试的模块边界推进，而不是一口气写大而全功能
5. 每个阶段都要有明确验收标准

## 2. 当前已基本确定的产品逻辑

当前已经基本确定的内容包括：

- 产品目标：多 agent 围绕同一项目连续协作
- 系统边界：自有协作层，不依赖深度接管第三方原生会话
- 记忆结构：`memory + history`
- history 对象层级：`event / milestone / progression`
- 隔离规则：一个窗口一个项目上下文，不同窗口隔离
- 加载规则：必须纯规则、全自动、低延迟
- 去重原则：所有高层对象都回指到底层 `sourceMessageRanges`
- agent 状态：`coverage + loadProgress`
- 压缩策略：可使用独立模型/API/skill
- 存储方案：`SQLite`
- 工程边界：`store/service` 分层，压缩任务队列独立，coverage 规则独立模块

当前尚未完全展开但不阻塞开工的部分：

- 前端信息架构与视觉设计
- background 自动更新策略
- provider 接入的更深层体验
- 部分默认超参数的最终值

## 3. 开发阶段总览

推荐开发顺序：

1. 工程基座
2. 正式对象格式
3. SQLite schema 与 store 层
4. 规则模块
5. 核心 service 主链路
6. 压缩任务系统
7. 最小 agent 接入
8. 最小 UI
9. File Bridge
10. 集成测试与打磨

## 4. 阶段 A：工程基座

### 目标

建立稳定的开发骨架，让插件、构建、测试和 SQLite 能正常工作。

### 要做的事情

- 初始化 VS Code 插件工程
- 配置 TypeScript
- 配置 lint / format / test
- 引入 SQLite 依赖
- 创建推荐目录结构
- 建立日志和错误基础模块

### 产出

- 可启动的插件工程
- 稳定的目录结构
- 可运行的测试命令
- SQLite 初始化入口

### 验收标准

- 插件可以正常激活
- SQLite 可以正常初始化
- `npm/pnpm test` 可以运行
- 目录结构与文档一致

## 5. 阶段 B：正式对象格式

### 目标

把当前讨论出的对象模型正式落成 schema。

### 要做的事情

- 定稿 `Message`
- 定稿 `ProjectBackground`
- 定稿 `EventEntry`
- 定稿 `MilestoneEntry`
- 定稿 `ProgressionEntry`
- 定稿 `CoverageRange`
- 定稿 `AgentLoadProgress`
- 定稿 `AgentState`
- 定稿 `CompressionJob`
- 定稿 `LoadPlan / LoadExecutionResult`
- 定稿 `HistoryStore`
- 定稿 `WindowProjectState`
- 定稿 `MemorySystemConfig`

### 产出

- `core/types/*`
- 正式对象格式文档与代码一致

### 验收标准

- 所有核心对象有正式类型定义
- 持久化对象与运行时对象边界清晰
- `sourceMessageRanges` 作为统一 source 表达
- background 保留更新接口但不实现自动更新策略

## 6. 阶段 C：SQLite schema 与 store 层

### 目标

把所有核心对象落到 SQLite，并建立清晰的 store 层。

### 要做的事情

- 设计 SQLite schema
- 建表和 migration
- 实现 `db.ts`
- 实现 `message-store.ts`
- 实现 `history-store.ts`
- 实现 `agent-store.ts`
- 实现 `background-store.ts`
- 实现 `compression-job-store.ts`
- 实现 `config-store.ts`

### 产出

- 可持久化的记忆系统底座
- 各 store 的基本 CRUD 能力

### 验收标准

- 每个 store 只负责数据读写，不夹杂业务规则
- 按 `windowId` 查询能保证数据隔离
- message / history / agent / jobs / config 都可正确读写

### 测试重点

- message id 递增
- 多会话隔离
- 按 range 查询 message
- job 状态读写
- config 读写

## 7. 阶段 D：规则模块

### 目标

实现系统的正确性核心。

### 要做的事情

- 实现 `range-rules.ts`
- 实现 `coverage-rules.ts`
- 实现 `load-rules.ts`
- 实现 `compression-rules.ts`

### 产出

- range 操作基础能力
- coverage 判断能力
- 加载顺序与筛选规则
- raw -> milestone -> progression 的规则判断

### 验收标准

- range 合并、排序、重叠判断正确
- coverage 完全覆盖 / 部分覆盖 / 零覆盖判断正确
- 高层对象“任意未覆盖则整体加载”规则正确
- progression 触发规则正确

### 测试重点

- 连续区间
- 非连续区间
- 大部分已覆盖但仍有一点未覆盖
- 对象新生成但底层 source 已覆盖
- raw、milestone、progression 三层组合下的判断

## 8. 阶段 E：核心 service 主链路

### 目标

打通从消息写入到 agent 上下文构建的主链路。

### 要做的事情

- 实现 `memory-service.ts`
- 实现 `history-service.ts`
- 实现 `loading-service.ts`

### 核心链路

1. 新消息进入
2. 写入 `memory`
3. raw window 滚动
4. 超出窗口的消息进入 `history.rawEntries`
5. 给某个 agent 构建 `LoadPlan`
6. 按 `progression -> background -> event -> milestone -> raw` 生成上下文
7. 更新 `coverage + loadProgress`

### 产出

- 可运行的记忆主链路
- 多 agent 增量上下文加载能力

### 验收标准

- 新 agent 首次接入能拿到完整必要上下文
- 老 agent 不会重复加载已覆盖信息
- 部分未覆盖 progression 会被整体加载
- 不同 agent 的加载进度互不干扰

### 测试重点

- 新 agent 首次加载
- 老 agent 增量加载
- 已覆盖 milestone 不重复发
- progression 部分未覆盖时整体发
- loadProgress 只是优化，不影响正确性

## 9. 阶段 F：压缩任务系统

### 目标

把慢压缩从主交互路径中剥离，构建异步压缩任务系统。

### 要做的事情

- 实现 `compression-service.ts`
- 实现 `compression-scheduler-service.ts`
- 实现 `compression-worker.ts`
- 实现 `integrations/compression/compression-client.ts`
- 实现 `CompressionJob` 状态流转

### 核心链路

1. `history.rawEntries` 达阈值
2. 创建 `CompressionJob`
3. worker 拉取 pending job
4. 调用压缩 API
5. 写回 milestone / progression
6. 更新 job 状态

### 产出

- milestone 压缩链路
- progression 压缩链路
- 独立压缩队列

### 验收标准

- 压缩不阻塞主交互
- job 有清晰状态
- milestone / progression 正确写入
- 失败可记录并重试

### 测试重点

- raw -> milestone
- oldest M milestones -> progression
- API 失败 / 超时
- 重试逻辑
- worker 重启后的恢复

## 10. 阶段 G：最小 agent 接入

### 目标

先打通一个最小可用的 agent 交互闭环。

### 推荐顺序

1. 先做 mock agent
2. 再接真实压缩 API
3. 再接 File Bridge

### 原因

- 先验证自己的内核逻辑
- 不把项目早期风险押在第三方接入上

### 验收标准

- 至少一个 agent 可以走通消息输入、上下文加载、结果回写
- agent instance 状态可以正确切换和保存

## 11. 阶段 H：前端设计与最小 UI

### 目标

在核心内核稳定后，构建最小可用 UI。

### 前端何时开始

建议在阶段 E 基本打通后开始设计和实现。

原因：

- 太早做 UI，底层状态结构还会变化
- 太晚做 UI，会影响联调效率

### 第一版先做的面板

- `chat-panel`
- `history-panel`
- `agents-panel`
- `settings-panel`

### 第一版 UI 的目标

- 状态可见
- 操作可用
- 便于调试

不要求：

- 很复杂的视觉系统
- 很完整的 provider 深接体验
- 高度打磨的交互细节

### 验收标准

- 用户可以发消息
- 可以切 agent
- 可以看到 history 层级
- 可以修改 N / M / 压缩配置
- 可以看到压缩任务状态

## 12. 阶段 I：File Bridge

### 目标

把外部 agent 接入纳入统一协作体系。

### 要做的事情

- 实现任务文件写入
- 实现结果文件监听和读取
- 把结果回收进 memory / history

### 验收标准

- 能生成标准任务文件
- 能监听结果文件
- 能回收结果并更新系统状态

## 13. 阶段 J：集成测试与验收

### 目标

验证整条链路的可用性，而不是只看单元测试通过。

### 必测场景

#### 场景 1：单窗口单 agent 基本流程

- 连续对话
- memory 累积
- raw window 滚动
- history 形成

#### 场景 2：单窗口多 agent 协作

- agent A 先工作
- agent B 中途接入
- agent B 能拿到未覆盖上下文
- agent A 不会重复吃历史

#### 场景 3：milestone / progression 生效

- rawEntries 达 N
- 生成 milestone
- milestones 达阈值
- 生成 progression
- 新 agent 先吃 progression，再吃 milestone，再吃 recent raw

#### 场景 4：coverage 去重

- 对象虽新生成但底层 source 已覆盖
- 不应重复加载
- progression 只差一个 source range 未覆盖
- 应整体加载

#### 场景 5：压缩任务失败恢复

- API 失败
- job 状态正确
- 可以重试
- 不造成脏数据

#### 场景 6：窗口隔离

- 窗口 A 和窗口 B 各自维护独立 memory/history/agent 状态
- 不产生串台

#### 场景 7：配置生效

- 修改 N
- 修改 M
- 修改压缩模型 / skill
- 后续行为按新配置执行

## 14. 测试策略

建议采用三层测试：

### 单元测试

重点覆盖：

- range
- coverage
- load-rules
- compression-rules

### 集成测试

重点覆盖：

- SQLite + store + service 组合
- 消息写入
- 状态滚动
- 加载流程
- job 流转

### 端到端测试

重点覆盖：

- 用户发消息
- 切 agent
- history 展示
- 设置变更
- File Bridge 结果回收

## 15. 关键风险点

当前最关键的风险不在 UI，而在内核正确性。

主要风险包括：

1. coverage 判断错误导致重复加载或信息缺失
2. loadProgress 和 coverage 混淆，导致优化影响正确性
3. 压缩产物 source 范围记录不准确
4. 异步压缩任务状态流转不稳定
5. 多会话隔离不彻底导致项目串台

## 16. 当前建议的最近执行顺序

如果现在马上进入开发，我建议最近的执行顺序是：

1. `core/types/*`
2. SQLite schema + `db.ts`
3. `range-rules.ts`
4. `coverage-rules.ts`
5. `message-store.ts`
6. `history-store.ts`
7. `agent-store.ts`
8. `compression-job-store.ts`
9. `memory-service.ts`
10. `loading-service.ts`

这是一条最稳的起手路线。

## 17. 一句话总结

当前最合理的推进方式是：

**先把数据模型、SQLite、规则模块和核心 service 主链路做稳，再接异步压缩、最小 agent 接入和最小 UI，最后通过集成测试验证整条链路。**
