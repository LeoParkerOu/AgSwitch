# 当前阶段验收方案

## 1. 适用范围

这份验收方案针对当前项目所处阶段：

- 核心产品逻辑已基本敲定
- 后端主链路已实现
- 开发态命令和测试链路可用
- 正式前端界面尚未开始

当前验收目标不是“产品是否已经适合最终用户使用”，而是确认：

1. 核心系统是否已经跑通
2. 关键状态是否正确沉淀
3. 多 agent / bridge / memory 机制是否稳定
4. 后续前端是否已经有稳定的数据和服务接口可接

---

## 2. 验收结论类型

建议把验收结果分成三类：

- `通过`
  - 当前能力完整满足预期，允许进入前端阶段
- `通过但需记录风险`
  - 主链路已通，但存在不阻塞前端的已知缺口
- `不通过`
  - 主链路仍存在关键断点，不能进入前端阶段

当前这轮验收的目标，是尽可能拿到：

`通过但需记录风险`

如果关键场景全部通过且没有主链路断点，也可以直接判定为：

`通过`

---

## 3. 验收对象

本轮验收对象分为 6 个模块：

1. 基础存储与状态层
2. memory / history 主链路
3. agent 同步与 coverage 机制
4. bridge 执行与结果决策链路
5. bridge review queue / inspection / config 能力
6. 开发态命令与可观测性

---

## 4. 验收前提

开始验收前需要满足以下前提：

1. `npm run check` 通过
2. `npm test` 通过
3. 插件可在本地启动
4. SQLite 数据库可正常初始化
5. bridge 工作目录可正常创建和读写

如果这 5 条有任意一条不满足，则本轮验收直接中止，先修环境或主链路。

---

## 5. 验收方式

本轮验收分三层进行：

### A. 静态验收

确认：

- 类型检查通过
- 单测通过
- 关键对象模型存在
- 关键服务入口存在

### B. 集成验收

通过命令或测试脚本，验证：

- 一条消息进入后如何流经 memory / history / agent sync
- 一条 bridge task 如何创建、执行、回收、审批、沉淀

### C. 开发态操作验收

通过插件命令面板，验证：

- inspect state
- inspect bridge
- inspect bridge review queue
- approve / reject
- strategy 切换

也就是说，本轮验收重点不是 UI，而是：

**系统是否已经具备被 UI 正确消费的能力。**

---

## 6. 验收场景

下面这些场景建议按顺序执行。

### 场景 1：工程健康检查

目标：

- 确认项目当前基础健康

操作：

1. 运行 `npm run check`
2. 运行 `npm test`

通过标准：

- 两个命令都成功
- 没有类型错误
- 没有失败测试

验收记录：

- 保存命令结果摘要

---

### 场景 2：窗口初始化

目标：

- 确认一个窗口就是一个独立项目上下文

操作：

1. 初始化默认窗口
2. 设置背景
3. 注册至少 2 个 agent
4. inspect window state

通过标准：

- window 被创建
- config 已初始化
- background 已存在
- agents 已存在
- 初始 state 正常返回

重点检查：

- 不同窗口数据隔离
- 同一窗口 agent 共享项目上下文

---

### 场景 3：memory -> history 主链路

目标：

- 确认消息写入、active window 滚动、rawEntries、压缩链路正常

操作：

1. 连续写入多条消息
2. 观察 active memory 窗口溢出
3. 触发 rawEntries 累积
4. 运行压缩调度 / worker

通过标准：

- 新消息进入 memory
- 超出 active window 的消息进入 rawEntries
- rawEntries 达阈值后生成 milestone
- milestone 达阈值后生成 progression

重点检查：

- 不丢消息
- 不重复压缩
- progression 生成后旧 milestone 的处理符合当前设计

---

### 场景 4：agent sync 与 coverage

目标：

- 确认 agent 能拿到该拿的信息，同时避免重复加载

操作：

1. 初始化一个 agent 并同步
2. 再追加若干消息和 history 对象
3. 再次同步同一个 agent
4. 再新建第二个 agent 并同步

通过标准：

- 老 agent 不重复吃已覆盖内容
- 新 agent 能拿到 progression / milestone / raw / background
- background 版本被正确记录
- coverage 与 loadProgress 正常变化

重点检查：

- “任意未覆盖则整体加载”规则是否成立
- milestone/progression 新生成但底层已覆盖时不应误重复

---

### 场景 5：bridge task 创建

目标：

- 确认外部 agent 任务桥接已可用

操作：

1. 为某个 bridge agent 创建 task
2. 检查 task file 是否生成
3. 检查 task context 是否存在
4. 检查 memory 中是否记录 task message

通过标准：

- task 文件生成成功
- result 路径正确
- task 绑定正确 window / instance
- 系统已记录这次创建行为

重点检查：

- 创建 task 后，agent 的 coverage / loadProgress 是否按设计更新

---

### 场景 6：bridge executor 执行

目标：

- 确认 bridge executor 能消费 pending task 并产出结果

操作：

1. 创建 pending bridge task
2. 执行 bridge executor
3. 检查结果文件
4. 检查执行摘要

通过标准：

- pending task 被执行
- result file 成功写入
- 执行返回统计正确
- executor usage / instance summary 正确

重点检查：

- 不同 executor 配置是否生效
- executor 抛错时是否转成 failed result

---

### 场景 7：bridge 审批流

目标：

- 确认 manual / approve / reject / auto-approve / auto-reject 全部成立

操作：

1. 手动模式下生成 result
2. 检查是否进入 review queue
3. approve 一条
4. reject 一条
5. auto-approve 模式下再执行一条
6. auto-reject 模式下再执行一条

通过标准：

- manual 模式进入 review queue
- approve 后状态变为 ingested
- reject 后状态变为 rejected
- auto-approve 不进入人工审核
- auto-reject 不进入人工审核

重点检查：

- ingest 会回写 memory
- reject 会写 decision message
- event 沉淀符合预期

---

### 场景 8：bridge inspection / review queue

目标：

- 确认前端未来所需的 inspection 数据已经齐备

操作：

1. 创建多个 bridge task
2. 构造不同状态：
   - pending
   - result_available
   - ingested
   - rejected
3. 运行：
   - inspectBridgeTasks
   - inspectBridgeTaskSummary
   - inspectBridgeReviewQueue
   - inspectBridgeReviewQueueSummary
   - inspectBridgeReviewQueueGroups

通过标准：

- inspection 能返回 resolved settings
- manual review 标记正确
- terminal 标记正确
- review queue 只包含待人工审核任务
- group 结果能按 instance 正确分组

这一步非常关键，因为它实际上是在验收：

**前端未来是否已经有稳定数据源。**

---

### 场景 9：bridge 配置更新

目标：

- 确认窗口级与 instance 级 bridge 配置可改、可清理、可观察

操作：

1. 更新会话默认 bridge 配置
2. 更新某个 instance override
3. inspect state
4. 清理该 instance override
5. 再次 inspect state

通过标准：

- 配置落库成功
- instance override 生效
- 清理 override 后回退到窗口默认
- state snapshot 中能反映当前真实生效值

重点检查：

- state 中的 bridgeConfig
- agent 级 bridgeExecutorId / decisionPolicy / autoIngest

---

### 场景 10：开发态命令可用性

目标：

- 确认当前命令集已经足够支撑后续前端联调前的开发工作

重点命令：

- `Inspect State`
- `Inspect Bridge`
- `Inspect Bridge Review Queue`
- `Run Bridge Executor`
- `Approve Bridge Results`
- `Reject Bridge Results`
- `Set Bridge Policy Manual`
- `Set Bridge Policy Auto Approve`
- `Set Bridge Policy Auto Reject`

通过标准：

- 命令可执行
- 返回信息和状态一致
- 能支撑无 UI 阶段的联调

---

## 7. 通过标准

建议本轮整体验收使用下面的判定方式：

### 必须通过

以下任何一项失败，都应判定本轮不通过：

- 工程健康检查失败
- memory/history 主链路断裂
- agent sync / coverage 明显错误
- bridge task 创建失败
- bridge executor 执行失败
- approve / reject 主链路错误
- inspection/review queue 结果不可信

### 可记录风险但不阻塞

以下问题可以记录风险，但不阻塞进入前端：

- provider adapter 还只有 mock 为主
- background 自动更新策略尚未落地
- 命令输出还偏开发态，不够面向最终用户
- review queue 还没有正式 UI

---

## 8. 验收产出物

建议验收完成后留这几类产出：

1. 验收结果结论
   - 通过 / 通过但有风险 / 不通过

2. 问题清单
   - 阻塞问题
   - 非阻塞风险

3. 测试结果摘要
   - `check`
   - `test`
   - 关键场景结果

4. 下一阶段建议
   - 如果通过，则进入前端信息架构和 UI 设计
   - 如果不通过，则先修阻塞问题

---

## 9. 当前推荐结论模板

如果按当前实现状态来套这套方案，我建议最后验收结论模板写成：

### 验收结论

当前系统核心后端链路已基本打通，memory/history、agent sync、bridge execution、decision flow、inspection/review queue、config override 均具备可运行能力，允许进入前端阶段。

### 风险备注

- 当前 provider adapter 仍以 mock / bridge 为主
- background 自动更新策略尚未实现
- 当前操作入口仍以命令面板为主，正式交互体验尚待前端承接

### 下一步

开始前端信息架构和界面设计，重点承接：

- chat panel
- agent panel
- history panel
- bridge review panel
- settings panel

---

## 10. 一句话总结

这轮验收的本质不是看“产品好不好看”，而是确认：

**前端现在是否已经有一套稳定、可验证、可消费的后端系统可以接。**
