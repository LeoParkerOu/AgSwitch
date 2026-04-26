# VS Plugin 交接文档

本文档用于把 `/Users/hih/Desktop/vs_plugin` 交接给下一位同事。目标不是介绍所有历史细节，而是让接手人能够：

1. 快速理解产品和架构边界
2. 知道当前做到哪一步了
3. 知道怎么在本地跑起来
4. 知道最近改了什么、为什么改
5. 知道下一步最值得做什么

---

## 1. 项目一句话概述

这是一个 VS Code 多 agent 协作插件。

核心目标是：在一个统一的插件界面里，围绕“项目/对话”持续协作多个 agent，并用本插件维护项目级记忆、agent 状态和配置。

---

## 2. 产品原则（这是最重要的）

### 2.1 当前已经对齐并应当坚持的原则

#### A. 一个对话窗口就是一个项目

- 用户在插件里的一个 conversation，等价于一个长期项目上下文
- `/resume` 展示的是历史对话列表
- 只要用户不主动删除，该项目就持续存在

#### B. `/resume` 和 `/switch` 不是一回事

- `/resume`
  - 切换历史对话 / 历史项目
- `/switch`
  - 切换当前项目内部的 agent

这是后续设计必须坚持的边界，不能再混。

#### C. agent 必须由我们系统创建并托管

- 用户不能在别的插件里开到一半再切进来
- 我们不支持接管外部已存在会话
- 这是整个 memory、routing、恢复逻辑成立的前提

#### D. 插件是统一承载层，不是交互解释器

这是最近反复对齐后的最终原则：

- agent 输出什么，我们就展示什么
- 用户输入什么，我们就回传什么
- 中间不做语义识别
- 不把终端文本强行渲染成 Yes/No、审批卡片等“增强交互”

这条原则直接导致了一个重要纠偏：

- 之前做过的 `Review Queue` 独立审核区和交互卡片方向，已被收回，不再作为主产品路径

#### E. 前端展示只放用户需要理解的东西

用户只应看到：

- 当前对话名
- 当前 agent 名称
- provider
- account
- settings 中可配置的 account / memory 信息

用户不应看到：

- session id
- routing target
- binding kind
- recoverability
- 其他内部状态追踪字段

这些都属于系统自动维护的内部机制。

---

## 3. 当前 UI 形态（最新对齐版）

整体形态：**单聊天窗口 + 辅助面板**

### 3.1 顶部结构

- 左侧：当前 agent 的 provider 图标 + agent 名称
- 中间：当前对话名称
- 右侧：Settings 入口

### 3.2 主页面

- 主体就是聊天流
- 用户大部分时间停留在这里
- 聊天区按“原样展示 agent 输出”的原则工作

### 3.3 左侧浮层

#### Agent 浮层

由两种方式打开：

- 点击左上角当前 agent 区域
- 在输入框里输入 `/switch`

列表项展示：

- agent 名称
- provider
- account
- description

底部有 `+ Create New Agent`

#### Resume 浮层

由 `/resume` 打开。

列表项只展示：

- 对话标题
- 最近一条消息摘要

支持：

- 切换历史对话
- 新建对话
- 删除对话（有安全确认，默认 `No`）

### 3.4 Settings

Settings 是完整页面，不是小浮层。

当前第一版只保留两块：

- `Accounts`
- `Memory`

### 3.5 Create Agent

当前设计已经收成轻量表单：

- name（可留空，系统自动给默认名）
- account
- description

---

## 4. 当前后端/架构主线

### 4.1 记忆系统

项目内的记忆系统主线已经成型：

- `memory`
- `history`
  - `events`
  - `milestones`
  - `progressions`

并配套有：

- `coverage`
- `loadProgress`
- compression profile

相关设计文档见：

- `/Users/hih/Desktop/vs_plugin/doc/memory.md`
- `/Users/hih/Desktop/vs_plugin/doc/data-model.md`

### 4.2 当前代码分层

#### Extension / UI 层

- `/Users/hih/Desktop/vs_plugin/src/extension/activate.ts`
- `/Users/hih/Desktop/vs_plugin/src/extension/commands.ts`
- `/Users/hih/Desktop/vs_plugin/src/extension/workbench-panel.ts`

#### Conversation Tab 前端拆分出的 helper

- `/Users/hih/Desktop/vs_plugin/src/extension/workbench-command-router.ts`
- `/Users/hih/Desktop/vs_plugin/src/extension/workbench-state.ts`
- `/Users/hih/Desktop/vs_plugin/src/extension/workbench-types.ts`
- `/Users/hih/Desktop/vs_plugin/src/extension/workbench-client-shell.ts`
- `/Users/hih/Desktop/vs_plugin/src/extension/workbench-client-chat.ts`
- `/Users/hih/Desktop/vs_plugin/src/extension/workbench-client-overlays.ts`
- `/Users/hih/Desktop/vs_plugin/src/extension/workbench-client-settings.ts`
- `/Users/hih/Desktop/vs_plugin/src/extension/workbench-client-modals.ts`

#### 核心服务层

- `/Users/hih/Desktop/vs_plugin/src/core/services/window-runtime-service.ts`
- `/Users/hih/Desktop/vs_plugin/src/core/services/project-service.ts`
- `/Users/hih/Desktop/vs_plugin/src/core/services/account-service.ts`
- `/Users/hih/Desktop/vs_plugin/src/core/services/config-service.ts`
- `/Users/hih/Desktop/vs_plugin/src/core/services/state-service.ts`

#### 存储层

- `/Users/hih/Desktop/vs_plugin/src/core/stores/db.ts`
- `/Users/hih/Desktop/vs_plugin/src/core/stores/*.ts`

---

## 5. 当前已经做到什么程度

### 5.1 已经打通的能力

下面这些功能已经不是“讨论中”，而是代码里有实现的：

- 打开 conversation tab
- 历史对话列表 `/resume`
- 当前项目内 agent 切换 `/switch`
- 新建 / 编辑 / 删除 agent
- 新建 / 重命名 / 删除对话
- Account 管理
- Memory 设置管理
- 主聊天区消息发送
- 项目级 memory/history 基础链路
- compression profile 基础配置

### 5.2 当前工程健康状态

截至本交接文档撰写时：

- `npm run build` 通过
- `npm run check` 通过
- `npm test` 通过

当前测试状态：

- 18 个测试文件
- 60 个测试全绿

说明：

- 自动化层面当前是稳定的
- 但真实用户体验仍然需要人工验收，尤其是 account 接入和第一次使用主链路

---

## 6. 如何在本地运行

### 6.1 基础命令

在项目根目录：

```bash
npm run build
npm run check
npm test
```

### 6.2 调试方式

本项目已经补好 VS Code 调试配置：

- `/Users/hih/Desktop/vs_plugin/.vscode/launch.json`
- `/Users/hih/Desktop/vs_plugin/.vscode/tasks.json`

调试步骤：

1. 用 VS Code 打开 `/Users/hih/Desktop/vs_plugin`
2. 打开 `Run and Debug`
3. 选择 `Run Extension`
4. 会弹出新的 **Extension Development Host** 窗口
5. 开发模式下会自动打开 `VS Plugin` conversation tab

相关入口：

- `Run Extension`
- 命令面板命令：`VS Plugin: Open Conversation Tab`

### 6.3 关键说明：开发模式自动打开 conversation tab

`/Users/hih/Desktop/vs_plugin/src/extension/activate.ts` 里做了开发模式自动打开：

- 注册命令
- 在 `ExtensionMode.Development` 下自动打开 conversation tab

这是为了避免每次调试还要手动找命令。

---

## 7. 最近一轮关键修复（接手人一定要知道）

### 7.1 调试链路修复

之前存在的问题：

- 没有标准 `Run Extension`
- 开发同事很难把插件跑起来

现在已修：

- 补了 `.vscode/launch.json`
- 补了 `.vscode/tasks.json`
- 开发模式自动打开 conversation tab

### 7.2 Conversation Tab 黑屏问题

之前的真实问题：

- Extension Development Host 能打开
- `VS Plugin` tab 也会出现
- 但页面是一片黑，因为 Webview 没真正渲染 HTML

现在已修：

- conversation tab 刷新时会写入真实 HTML
- 页面脚本注入问题也修过一轮

### 7.3 Electron / Node 下 `better-sqlite3` 兼容问题

这是一个非常重要的坑。

现状：

- 本地 Node 测试需要普通 `better-sqlite3`
- VS Code 扩展宿主（Electron）需要 Electron-compatible 版本

目前已经做了双运行时适配：

- 普通测试走 `node_modules/better-sqlite3`
- 扩展宿主走 `.vscode-runtime/node_modules/better-sqlite3`

入口在：

- `/Users/hih/Desktop/vs_plugin/src/core/stores/db.ts`

接手人如果发现数据库相关“本地测试正常、扩展宿主崩”问题，优先怀疑这里。

### 7.4 交互方向纠偏

前面一度做偏过的方向：

- 把 agent 文本交互解释成按钮/UI 卡片
- 把需要确认的结果抬出聊天流做 `Review Queue`

这些后来已经按产品原则纠偏：

- 不再做前端解释器
- 保持“agent 说什么就展示什么”
- 用户输入什么就回传什么

如果后续有人想重新做“智能交互渲染”，请先确认产品原则，避免再走回头路。

---

## 8. Account 接入：这是当前最敏感、最需要关注的模块

### 8.1 为什么它是当前重点

真实用户反馈里，当前最容易让人觉得“不可用”的地方就是 account 接入。

主要问题曾经有：

- 中文输入法 `Enter` 会误提交
- 一上来问用户：
  - password?
  - token?
  - key?
  用户完全不知道该怎么选
- 没有 account 时主链路太绕
- 连完第一个 account 之后下一步不明确

### 8.2 当前已经做过的改动

#### A. IME 提交问题已修

现在键盘处理会跳过 IME 组合输入态：

- `event.isComposing`
- `keyCode === 229`

所以中文输入法回车不应再误提交。

#### B. 不再让用户选择 `password/token/key`

现在前端不再暴露：

- `credentialKind`
- `password/token/key` 选择

后端会默认推断：

- `claude -> password`
- `codex/copilot/custom -> token`

这只是内部实现，不再暴露给用户。

#### C. Connect Account 已经收成显式连接项向导

第一步：

- 明确的连接项
  - `Claude CLI`
  - `Claude Token`
  - `Codex CLI`
  - `Codex Token`
  - `Copilot`
  - `Custom API`
- Name（可留空）

第二步：

- 如果是 API / Token 类连接：
  - Connection Info
  - Description
- 如果是 CLI 类连接：
  - 不问 token
  - 直接检查本机 CLI 是否已安装、是否已登录

并且：

- 名称会自动给默认值，例如 `Claude CLI`、`Claude Token`
- CLI 失败时会明确告诉用户下一步：
  - 去 Terminal 完成本地登录
  - 或者先在这台 Mac 上安装 CLI
- UI 文案整体已经从“保存配置”改成“连接 provider/connection”

#### D. 没 account 时的第一条主路径已简化

现在用户第一次用的主路径是：

1. 没有 account
2. 直接看到 `Connect Account`
3. 连接成功后，如果当前没有 agent，会**显式进入** `Create Agent`
4. 创建第一个 agent
5. 开始聊天

#### E. 编辑已有 account 时，不再回填 secret

现在 edit account 时：

- secret 输入框默认空
- 留空表示保持原 secret
- 不会把旧密钥明文回填到前端

### 8.3 这里仍然是人工验收重点

虽然上述问题已经修过很多轮，但这块仍然是接手后最值得优先真人试的地方。

接手人不要只看测试通过，一定要自己真点一遍：

- 没 account
- Connect Account
- 自动进 Create Agent
- 创建第一个 agent
- 开始聊天

---

## 9. Create Agent：当前状态

Create Agent 这条链也做过 UX 收口：

- 现在已经改成 **account-first**
- 不再走“先选 provider，再选 CLI/API”的三步流
- 直接选一个已经存在的 account
- account 自己已经明确表达：
  - provider
  - connection kind
  - 计费/额度路径
- 名称现在可选
- 留空时会自动给默认名，例如：
  - `Claude Agent`
  - `Codex Agent`
- 新连接的第一个 account 会自动预选
- 第一个 agent 创建成功后，toast 会明确提示：
  - `Your first agent is ready. You can start chatting now.`

这一块现在已经比早期版本顺很多，但也建议接手人真人走一遍。

### 9.1 Claude CLI 现在是正式 account，不再是临时分支

这是最近最重要的结构变化之一：

- `Claude CLI / Codex CLI` 现在已经进入正式 `account` 体系
- 不再是 Create Agent 时的临时 provider 分支
- account 现在至少包含：
  - `provider`
  - `connectionKind`

这带来的结果是：

- Settings > Accounts 能直接显示：
  - `Claude CLI`
  - `Claude Token`
  - `Codex CLI`
  - `Codex Token`
- CLI account 会显示状态：
  - `CLI ready`
  - `CLI needs sign-in`
  - `CLI not installed`
- Create Agent 选择的是 account，而不是重复做 provider/CLI/API 决策

---

## 10. 当前最需要接手人知道的“已知风险 / 未完成项”

### 10.1 已知风险

#### A. Conversation tab 仍然主要是字符串拼装式 Webview

虽然已经把很多 helper 拆出去了，但本质上还是：

- 一个中心 Webview 页面
- 大量 HTML/JS 字符串拼装

`/Users/hih/Desktop/vs_plugin/src/extension/workbench-panel.ts` 仍然很重要，也仍然比较大。

#### B. account 接入虽然修过多轮，但还没做完真实用户验证

这是目前最大的 UX 风险点。

#### C. 双 runtime SQLite 方案是有效但脆弱的

这块工程上能跑，但后续如果升级 `better-sqlite3` / Node / VS Code 版本，仍然要重点盯。

### 10.2 未完成项 / 建议下一步

#### 第一优先级：真人验收 account -> first agent 主链路

这是最值得优先做的，不要再只靠代码感觉。

#### 第二优先级：继续把 conversation tab 从“工程壳子”磨成“真实产品”

重点看：

- 文案是否还有工程味
- 焦点/输入/空态是否顺手
- settings 是否还是太像后台配置页

#### 第三优先级：继续拆分 conversation tab 代码

虽然已经拆出了：

- `conversation-command-router`
- `conversation-state`
- `conversation-tab-client-*`

但如果后续功能还继续长，仍然要进一步模块化。

#### 第四优先级：真实 provider 接入路径还需要更具体实现

当前 UI/状态/配置壳子已经有了，但真正 provider 连接流程要不要做更深的“连接向导”体验，后续还需要继续收。

---

## 11. 当前测试与验收资料

### 自动化测试

关键测试包括但不限于：

- `/Users/hih/Desktop/vs_plugin/src/extension/workbench-command-router.test.ts`
- `/Users/hih/Desktop/vs_plugin/src/core/services/project-service.test.ts`
- `/Users/hih/Desktop/vs_plugin/src/core/services/account-service.test.ts`
- `/Users/hih/Desktop/vs_plugin/src/core/services/config-service.test.ts`
- `/Users/hih/Desktop/vs_plugin/src/core/services/window-runtime-service.test.ts`

### 文档资料

建议接手人先看这些：

- `/Users/hih/Desktop/vs_plugin/doc/README.md`
- `/Users/hih/Desktop/vs_plugin/doc/implementation-plan.md`
- `/Users/hih/Desktop/vs_plugin/doc/project-structure.md`
- `/Users/hih/Desktop/vs_plugin/doc/memory.md`
- `/Users/hih/Desktop/vs_plugin/doc/data-model.md`
- `/Users/hih/Desktop/vs_plugin/doc/frontend-ia.md`
- `/Users/hih/Desktop/vs_plugin/doc/frontend-wireframes.md`
- `/Users/hih/Desktop/vs_plugin/doc/frontend-components-state.md`
- `/Users/hih/Desktop/vs_plugin/doc/manual-qa-checklist.md`

### 当前推荐的人工验收顺序

强烈建议先按这条链路测：

1. 打开 conversation tab
2. 无 account
3. Connect Account
4. 自动进入 Create Agent
5. 创建第一个 agent
6. 发第一条消息
7. 再去测：
   - `/switch`
   - `/resume`
   - Settings

---

## 12. 给接手同事的建议

### 不要一上来就做什么

- 不要一上来重构整个架构
- 不要一上来把产品原则改回“智能交互解释器”
- 不要一上来就继续堆新功能

### 最推荐的接手方式

#### 第一步

先把项目本地跑起来：

- `npm run build`
- `npm test`
- `Run Extension`

#### 第二步

自己真人走一遍主链路：

- account
- create agent
- start chat

#### 第三步

记录真实不顺手点，再决定下一步是：

- UX 收口
- conversation tab 再拆分
- provider 接入细化

### 当前最容易误判的地方

自动化全绿 != 真实可用。

这个项目现在最需要的不是“再写 20 个测试”，而是：

- 真实点一遍
- 发现真实卡点
- 再精确修

---

## 13. 交接结论

这个项目现在的状态可以概括成：

- 核心架构已经基本站住
- conversation tab 已经不是空壳，能真实跑起来
- 主要产品原则已经对齐
- 最大风险已经从“系统没通”变成“UX 是否真的顺”

所以接手重点应是：

1. 先真人验收 account / first agent 主链路
2. 再决定后续是继续 UX 收口，还是继续 provider 接入细化
3. 同时保持 conversation tab 相关代码继续模块化，避免单文件继续膨胀

如果只记一句话：

**当前项目不是“不能接”，而是“已经进入需要真实用户视角打磨”的阶段。**
