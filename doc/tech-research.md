# Technical Feasibility Research

这份文档用于评估当前方案的技术可行性，目标是回答一个实际问题：

**我们现在这套“多 Agent 协作 + 共享 Memory”设计，在 VS Code 插件里实现起来到底难不难。**

结论先写在前面：

## 一句话结论

**能做，但要分层看。**

- `共享 memory / history / recent chat / instance sync` 这部分，技术上是可实现的，难度中等偏低
- `统一入口 UI` 这部分，技术上是可实现的，难度中等
- `Copilot/Claude 等外部 agent 的桥接接入`，部分可实现，但不能假设有完整官方控制能力，难度中高
- `直接接管或统一操控其他插件自己的聊天上下文`，在稳定 API 下基本不可行，或者至少不应该作为第一版前提

所以更准确地说：

**你的核心方案是可落地的，但前提是把“统一协作层”建立在你自己的插件能力之上，而不是建立在对其他厂商插件内部状态的直接控制之上。**

---

## 1. 先给总体判断

从技术结构上看，你的方案可以拆成五块：

1. 自己的 VS Code 插件 UI
2. 自己的项目记忆系统
3. 自己的任务编排与 agent instance 管理
4. 对外部 agent 的桥接机制
5. 对第三方插件原生会话的深度整合

其中：

- 前 1 到 4 块是可以做的
- 第 5 块是主要风险点

也就是说，这个项目不是“整体很难”，而是：

**有一部分很能做，有一部分必须绕开。**

---

## 2. 哪些部分实现难度不高

### 2.1 统一入口 UI

这一部分可行性很高。

VS Code 官方支持扩展使用 `Webview` 构建自定义界面，也支持在侧边栏、面板、编辑器标签页等区域展示自定义视图。Webview 可以和扩展主进程之间双向消息通信，因此完全够你做一个“项目级协作工作台”。

这意味着下面这些能力都属于常规扩展能力范围：

- 一个统一聊天入口
- agent instance 切换
- memory 面板
- 当前任务面板
- 历史查询界面
- 审批式 agent query 界面

判断：

- 技术难度：`中等`
- 风险：`低`
- 原因：主要是前端和状态管理工作，不是平台能力问题

### 2.2 Project Memory / Recent Chat / History

这部分也是明确可做的。

VS Code 扩展有多种本地存储能力：

- `workspaceState`
- `globalState`
- `storageUri`
- `globalStorageUri`
- `secrets`

其中最适合你的通常会是：

- 小型结构化状态放 `workspaceState`
- 较大的项目级数据文件放 `storageUri`
- API key 或敏感配置放 `secrets`

所以你的三层记忆完全可以落在本地：

- `Project Memory` 作为项目当前状态对象
- `Recent Chat` 作为最近消息环
- `History` 作为长期消息日志或分片归档
- `Agent Instance State` 作为实例同步位点

判断：

- 技术难度：`中等偏低`
- 风险：`低`
- 真正难点不在“能不能存”，而在“怎么压缩和更新规则设计得好”

### 2.3 增量补齐机制

你们现在的 `lastSeenMessageId` 思路非常落地。

从工程角度看，这只是一个典型的同步状态问题：

- 每条消息有递增 ID
- 每个 instance 记录自己读到哪
- 切换 instance 时计算缺失区间
- 根据上限 N 决定注入哪些 recent message

这类逻辑不依赖外部平台，只依赖你自己的消息总线和状态存储。

判断：

- 技术难度：`低`
- 风险：`低`
- 这是第一版里最值得先做的能力之一

### 2.4 History 查询

第一版 history 查询也不难。

如果先不做语义检索，只做：

- 按时间或消息区间查
- 按关键词查
- 按 instanceId 查

那么本质上只是本地索引和检索问题。即使先用 JSONL、SQLite、或简单文件分片都能落地。

判断：

- 技术难度：`低到中等`
- 风险：`低`
- 第一版不需要引入向量数据库

---

## 3. 哪些部分中等难度，但可控

### 3.1 Copilot / Claude / 其他 Agent 的桥接

这里要分两种情况看。

#### 情况 A：你自己直接调用模型 API

如果你不依赖第三方插件，而是直接通过 API 接 Claude、OpenAI 等模型，那么你可以完全控制：

- 消息格式
- 实例状态
- memory 注入
- 成本管理
- 输出结构

这条路是最可控的，代价是你需要自己处理：

- 认证
- 配额
- 请求编排
- 模型选择
- 可能的工具调用层

判断：

- 技术难度：`中等`
- 风险：`中等`
- 优点：架构最干净

#### 情况 B：桥接现成插件或现成 agent

如果你想复用现有工具，比如 Claude Code 扩展、Copilot、CLI agent，那么难度会上升，因为你不一定能拿到它们的内部会话控制权。

但“桥接”依然可以做，尤其是文件桥接和 URI/命令桥接。

例如，Claude Code 官方文档明确说明：

- 它在 VS Code 里支持多个会话，每个会话都有独立历史和上下文
- 它注册了 `vscode://anthropic.claude-code/open` 这样的 URI handler
- 可以通过 query 参数预填 prompt
- 但 prompt 只是预填，不会自动提交

这说明：

- 可以做“打开某个 Claude 会话并预填任务”的轻桥接
- 但不能把它当成一个完全可编排的后台 worker

判断：

- 技术难度：`中高`
- 风险：`中等`
- 关键在于桥接方式是否稳定、是否官方支持

### 3.2 File Bridge

你提的 File Bridge 是现实可行的，而且是整个方案里最工程化的一条路。

原因很简单：

- 它不依赖第三方插件开放内部 API
- 它只要求“对方能读文件、写文件”
- 它把协议控制权掌握在你手里

在 VS Code 侧，这也很容易落地，因为官方支持文件监听：

- 可以监听 workspace 内文件
- 也可以监听 workspace 外文件
- 可根据 create/change/delete 事件回收结果

这意味着你的流程：

1. 生成任务文件
2. 人类轻触发外部 agent
3. 监听结果文件
4. 自动回收进 history / memory

是非常可行的。

判断：

- 技术难度：`中等`
- 风险：`低到中等`
- 是第一版最值得优先押注的外部集成方案

---

## 4. 哪些部分会很难，甚至不该当成前提

### 4.1 直接统一控制第三方插件自己的聊天上下文

这是当前方案里最大的误区风险。

如果你的设想是：

- 插件直接读取 Copilot 聊天记录
- 插件直接读取 Claude 扩展的内部消息流
- 插件直接给第三方聊天窗口注入上下文
- 插件直接获知第三方窗口当前完整状态

那这在稳定 API 下大概率做不到，至少不能当成第一版能力假设。

原因有几层：

第一，VS Code 扩展本身受限制，官方明确说扩展不能直接访问 VS Code UI 的 DOM。

这意味着你不能靠“劫持界面”或“读别人的聊天面板 DOM”来实现整合。

第二，VS Code 的 Chat Participant API 设计的是“你自己的 participant”，不是“控制别人家的 participant”。

官方文档里甚至明确提到：

- participant 只能访问当前 chat session 里它被提及时的历史
- 历史也不会自动注入，需要 participant 自己决定是否加入 prompt

这说明聊天上下文本身是 participant 局部可见的，而不是全局开放的。

第三，我没有找到稳定官方文档表明：

- 某个普通扩展可以读另一个 AI 扩展的完整内部会话状态
- 某个普通扩展可以接管 Copilot/Claude 原生聊天线程

这是一个基于官方文档边界做出的推断：

**深度整合第三方原生会话，大概率不应视为当前稳定能力。**

判断：

- 技术难度：`高`
- 风险：`高`
- MVP 不应依赖这一点

### 4.2 让多个第三方 agent 自动互相对话

如果你想实现：

- Claude 自动问 Copilot
- Copilot 自动回 Claude
- 多个外部 agent 自动多轮协商

这在产品上也许很酷，但工程上会迅速失控。

问题不只是技术接入，还包括：

- 谁来仲裁
- 怎么防止循环
- 怎么做权限确认
- 怎么记录每轮上下文
- 怎么限制 token 和费用

这也是为什么你们现在定的规则“只能问、不能命令、需要用户确认、默认单轮”是对的。

判断：

- 技术难度：`高`
- 风险：`高`
- 不适合第一版

---

## 5. 结合官方资料后的关键判断

### 5.1 你的插件最适合做“自己的协作层”

根据 VS Code 官方扩展能力：

- 你可以做自己的 UI
- 你可以做自己的命令、状态、存储、视图
- 你可以做自己的 chat participant
- 你可以调用语言模型、工具和 MCP

这说明你非常适合做：

**一个独立于第三方聊天面板的项目协作中枢。**

这条路是顺平台能力的。

### 5.2 不适合把第一版目标设成“整合所有现有 chat 面板”

根据官方边界和现有文档，我的判断是：

第一版不要把目标定义成：

“让 Claude/Copilot/Codex 原生窗口都被我接管，并在内部自动共享上下文。”

这会把你绑死在别人未公开的实现细节上。

更稳的定义应该是：

“我自己维护项目协作层，再用 API、MCP、CLI、文件、URI 等桥接方式连接外部 agent。”

这才是一个可长期演进的架构。

### 5.3 你的 Memory 设计和行业方向是一致的

GitHub Copilot 现在已经公开在做 agentic memory，而且它强调几个点：

- memory 是 repository-scoped
- memory 会附带 citations
- memory 使用前会做验证
- memory 会自动过期，避免陈旧信息污染后续推理

这说明“项目级 memory”本身不是伪需求，而是大方向正确。

你和 Copilot 的区别在于：

- Copilot 的 memory 是单厂商体系内的
- 你想做的是跨 agent / 跨实例 / 跨接入方式的项目级协作 memory

所以你的方向不是逆势，而是更进一步。

---

## 6. MVP 难度评估

我建议把 MVP 定义为下面这组能力：

### MVP 必做

- 一个自己的统一协作面板
- Project Memory
- Recent Chat
- History
- Agent Instance State
- Claude / OpenAI 这类至少一种模型 API 直连
- Copilot 或其他外部 agent 的 File Bridge

### MVP 先不做

- 直接读取第三方插件完整聊天历史
- 自动驱动第三方聊天窗口提交消息
- 多 agent 自动无限协商
- 复杂语义检索
- 高自治调度器

如果这样收敛，整体难度我会评估为：

**中等，可做。**

不是一个“几天插件 demo”级别的项目，但也绝对不是平台层面做不到的项目。

---

## 7. 我给你的最终判断

### 结论等级

- 产品方向可行：`是`
- 技术路径可行：`是`
- 第一版能落地：`是`
- 是否需要改变核心设计：`不需要`
- 是否需要调整实现预期：`需要`

### 最重要的预期调整

你要做的，不应该是：

**“统一控制所有现成 agent 的原生会话”**

而应该是：

**“构建自己的项目协作中枢，并把外部 agent 作为可桥接的执行节点接入进来。”**

这两者看起来很像，但技术难度完全不是一个量级。

前者容易卡死在平台边界和第三方私有实现上。
后者是可持续演进、可真正做出来的。

---

## 8. 最后的判断语

如果用一句最直接的话评价当前方案：

**这个项目不难在 memory，不难在 UI，也不难在本地协作状态管理；真正难的是不要把“第三方会话深度接管”误当成前提。**

只要第一版坚持“自有协作层 + 外部桥接”的路线，这个项目就是可落地的，而且方向是对的。

---

## 参考资料

- VS Code Webview API  
  https://code.visualstudio.com/api/extension-guides/webview
- VS Code Common Capabilities / Data Storage  
  https://code.visualstudio.com/api/extension-capabilities/common-capabilities
- VS Code Chat Participant API  
  https://code.visualstudio.com/api/extension-guides/ai/chat
- VS Code Extension Restrictions  
  https://code.visualstudio.com/api/extension-capabilities/overview
- VS Code FileSystemWatcher API  
  https://code.visualstudio.com/api/references/vscode-api
- VS Code Virtual Workspaces  
  https://code.visualstudio.com/api/extension-guides/virtual-workspaces
- Claude Code in VS Code  
  https://code.claude.com/docs/en/vs-code
- Claude Code MCP  
  https://code.claude.com/docs/en/mcp
- GitHub Copilot agentic memory  
  https://docs.github.com/en/enterprise-cloud@latest/copilot/concepts/agents/copilot-memory
