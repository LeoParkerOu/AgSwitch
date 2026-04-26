# Recommended Project Structure

这份文档定义当前版本推荐的目录结构和模块职责。

目标是把已经确定的产品机制，收敛成一套可落地的工程组织方式。

当前已确认的前提：

- 存储使用 `SQLite`
- `store` 和 `service` 分层
- 压缩任务队列单独做轻量版
- `coverage` 计算抽成独立规则/工具模块

## 1. 设计原则

当前目录结构遵循下面几个原则：

1. 数据读写和业务流程分开
2. 同步快速路径和异步后台路径分开
3. 纯规则逻辑和依赖外部模型/API 的逻辑分开
4. 类型定义集中管理
5. 先按“能力模块”组织，而不是按页面或 provider 组织

## 2. 推荐目录树

```txt
src/
  extension/
    activate.ts
    commands.ts

  core/
    types/
      memory.ts
      history.ts
      agent.ts
      background.ts
      job.ts
      config.ts
      load.ts

    rules/
      coverage-rules.ts
      range-rules.ts
      load-rules.ts
      compression-rules.ts

    stores/
      db.ts
      message-store.ts
      history-store.ts
      agent-store.ts
      background-store.ts
      compression-job-store.ts
      config-store.ts

    services/
      memory-service.ts
      history-service.ts
      loading-service.ts
      compression-service.ts
      compression-scheduler-service.ts
      background-service.ts

    workers/
      compression-worker.ts

  integrations/
    compression/
      compression-client.ts
      default-compression-skill.ts

    agents/
      agent-client.ts
      file-bridge-client.ts

  ui/
    webview/
      index.tsx
      app.tsx
      panels/
        chat-panel.tsx
        history-panel.tsx
        agents-panel.tsx
        settings-panel.tsx

  shared/
    logger.ts
    errors.ts
    ids.ts
    time.ts
```

## 3. 顶层分层说明

### 3.1 `extension/`

这一层负责 VS Code 插件入口。

主要职责：

- 插件激活
- 注册命令
- 注册 webview
- 把 UI 事件转发到 core 层

这一层不应该承载记忆系统规则。

### 3.2 `core/`

这是整个系统的核心层。

这里放：

- 类型定义
- 规则模块
- SQLite store
- 核心 service
- 后台 worker

可以把它理解成：

**这个插件真正的协作系统内核。**

### 3.3 `integrations/`

这一层负责所有外部接入。

包括：

- 调用压缩模型 API
- File Bridge
- 后续如果接别的 agent adapter，也放这里

设计原则是：

- 外部依赖不要直接散落在 service 里
- 统一收口在 integrations

### 3.4 `ui/`

这一层只负责交互展示。

包括：

- 聊天面板
- history 面板
- agent 面板
- 设置面板

它消费 core 提供的数据和动作，不应该自己做记忆规则判断。

### 3.5 `shared/`

这一层放纯通用能力。

例如：

- 日志
- 错误定义
- id 生成
- 时间工具

## 4. types 层职责

`core/types/` 用来放正式对象格式。

推荐拆分如下：

### `memory.ts`

负责：

- `Message`
- `MemoryStore`
- `MessageRange`

### `history.ts`

负责：

- `ProjectBackground`
- `EventEntry`
- `MilestoneEntry`
- `ProgressionEntry`
- `HistoryStore`

### `agent.ts`

负责：

- `CoverageRange`
- `AgentLoadProgress`
- `AgentState`

### `background.ts`

负责：

- background 更新接口输入输出
- background version 相关对象

当前虽然不实现自动更新逻辑，但接口可以先放这里。

### `job.ts`

负责：

- `CompressionJob`
- `CompressionJobStatus`
- job 输入输出

### `config.ts`

负责：

- `MemorySystemConfig`
- `MemoryCompressionConfig`
- 默认配置

### `load.ts`

负责：

- `AgentContextBundle`
- `LoadPlan`
- `LoadExecutionResult`

## 5. rules 层职责

`core/rules/` 放纯规则、纯函数，不访问数据库，不调模型 API。

### `coverage-rules.ts`

负责：

- 某个 range 是否被 coverage 完全覆盖
- 某组 source ranges 是否存在未覆盖部分
- coverage merge
- coverage subtract

这是整个系统最关键的基础规则模块之一。

### `range-rules.ts`

负责：

- range merge
- range normalize
- range overlap
- range sort

这些是比 coverage 更底层的公共能力。

### `load-rules.ts`

负责：

- `progression -> background -> event -> milestone -> raw` 的加载顺序
- 每一层的筛选规则
- raw 限制 N 条的规则

### `compression-rules.ts`

负责：

- 什么时候从 raw 触发 milestone 压缩
- 什么时候从 milestone 触发 progression 压缩
- 哪一批对象应该进入压缩

注意：

- 这里只负责规则判断
- 不负责真正调用压缩 API

## 6. stores 层职责

`core/stores/` 只负责 SQLite 读写，不写业务判断。

### `db.ts`

负责：

- SQLite 初始化
- 建表
- 连接管理
- migration 入口

### `message-store.ts`

负责：

- 插入 message
- 查询某窗口 message
- 查询最近 N 条 message
- 按 range 查 message

### `history-store.ts`

负责：

- 读写 rawEntries
- 读写 events
- 读写 milestones
- 读写 progressions

### `agent-store.ts`

负责：

- 读写 `AgentState`
- 更新 `coverage`
- 更新 `loadProgress`

### `background-store.ts`

负责：

- 读取 background
- 手动更新 background
- 维护 version

### `compression-job-store.ts`

负责：

- 创建 compression job
- 更新 job 状态
- 查询 pending/running/failed jobs

### `config-store.ts`

负责：

- 读取窗口配置
- 更新配置

## 7. services 层职责

`core/services/` 负责业务流程编排。

### `memory-service.ts`

负责：

- 追加消息
- 驱动 raw window 滚动
- 把超出窗口的消息送入 history.rawEntries

它是消息进入系统后的第一个核心入口。

### `history-service.ts`

负责：

- 管理 history 相关流程
- 写入 event
- 写入 milestone
- 写入 progression
- 协调 history 结构更新

### `loading-service.ts`

负责：

- 给某个 agent 构建上下文
- 查询候选对象
- 调用 `rules/coverage-rules`
- 生成 `LoadPlan`
- 更新 `AgentState.coverage` 和 `loadProgress`

这条路径必须保持低延迟。

### `compression-service.ts`

负责：

- 根据输入对象准备压缩请求
- 调用 `integrations/compression/compression-client`
- 把结果转成 milestone/progression

它本身不决定“何时该压缩”，只负责“怎么压”。

### `compression-scheduler-service.ts`

负责：

- 检查是否命中压缩规则
- 创建 `CompressionJob`
- 驱动 worker 扫描待处理任务

它是压缩任务的调度层。

### `background-service.ts`

负责：

- 读取当前 background
- 手动更新 background
- 比较 background version

当前版本先不做自动 background 更新检测，但接口入口放这里。

## 8. workers 层职责

### `compression-worker.ts`

负责：

- 扫描 pending compression jobs
- 标记 running
- 调用 compression service
- 成功后写回 milestone/progression
- 失败后记录错误和重试信息

它的意义是把慢压缩从主交互路径中剥离出去。

## 9. integrations 层职责

### `compression/compression-client.ts`

负责：

- 调用专门压缩 API
- 统一请求格式
- 统一错误处理

### `compression/default-compression-skill.ts`

负责：

- 默认的压缩提示模板
- 默认 skill 规则

### `agents/agent-client.ts`

负责：

- 与未来可能的 agent provider 交互

### `agents/file-bridge-client.ts`

负责：

- File Bridge 的任务文件写入
- 结果文件读取

## 10. UI 层职责

UI 层只消费 service，不重复实现规则。

推荐先做这几个面板：

- `chat-panel`
- `history-panel`
- `agents-panel`
- `settings-panel`

其中：

- `chat-panel` 负责统一对话入口
- `history-panel` 负责 event / milestone / progression 展示
- `agents-panel` 负责切换与状态查看
- `settings-panel` 负责 N、M、压缩模型等配置

## 11. 当前最小可行实现范围

如果要尽快落地第一版，我建议优先实现下面这些文件：

### 必须先有

- `core/types/memory.ts`
- `core/types/history.ts`
- `core/types/agent.ts`
- `core/types/job.ts`
- `core/types/config.ts`
- `core/rules/range-rules.ts`
- `core/rules/coverage-rules.ts`
- `core/stores/db.ts`
- `core/stores/message-store.ts`
- `core/stores/history-store.ts`
- `core/stores/agent-store.ts`
- `core/stores/compression-job-store.ts`
- `core/services/memory-service.ts`
- `core/services/loading-service.ts`
- `core/services/compression-scheduler-service.ts`
- `core/workers/compression-worker.ts`

### 第二批再做

- `core/services/background-service.ts`
- `integrations/agents/file-bridge-client.ts`
- `ui/webview/panels/history-panel.tsx`
- `ui/webview/panels/settings-panel.tsx`

## 12. 模块关系

当前推荐关系是：

- `extension` 调 `services`
- `services` 调 `stores`、`rules`、`integrations`
- `stores` 只调 `db`
- `workers` 调 `services` 和 `stores`
- `ui` 通过 extension 暴露的接口调用 `services`

应该避免：

- UI 直接查 SQLite
- store 调 service
- rules 调 store
- integrations 直接写业务状态

## 13. 一句话总结

这套目录结构的核心思想是：

**用 `types` 定义对象，用 `stores` 管 SQLite，用 `rules` 管纯规则，用 `services` 管流程编排，用 `workers` 处理慢压缩任务，用 `integrations` 隔离外部 API，用 `ui` 只做展示和交互。**
