# 会话 Tab 设计方案

日期：2026-04-25

## 1. 目标

本方案用于说明：

- 为什么放弃“单 Webview 内模拟页面内多会话”
- 如何切换到“一个会话一个独立插件 tab / webview”
- `+`、`/create`、`/resume` 在新方案下怎么工作
- 哪些状态天然隔离，哪些仍需持久化

本方案不覆盖视觉细节，只定义结构和行为。

---

## 2. 架构结论

## 2.1 一会话一 panel

正确方案为：

- **一个 conversation = 一个独立会话 tab panel 实例**
- **一个会话 tab panel = 一个独立 VS Code webview tab**

也就是说：

- 不再在单个插件页里手工画 tabs
- 不再在单个前端状态树里模拟多个会话
- 直接利用 VS Code 原生 tab 容器承载会话 tab

## 2.2 `/resume` 与会话 tab 并行

`/resume` 不是会话 tab 容器，也不是当前活跃 tab 切换器。

它只负责：

- 展示历史会话
- 重新打开旧会话

在新方案里，`/resume` 选中一个会话后：

- 如果该会话已经有打开的 panel，则直接 reveal 那个 panel
- 如果还没有打开，则创建一个新的 panel 并绑定该会话

---

## 3. 为什么弃用单 Webview 模拟 tabs

当前已验证的问题包括：

- 运行态容易串窗
- 回复流和状态显示需要手工隔离
- 输入草稿和滚动位置要自行缓存
- tabs 观感不像 Claude Code
- 拖拽排序需要手工实现

而使用独立 panel 后：

- 每个 panel 自带独立前端状态
- VS Code 原生 tab 自带拖拽排序
- tabs 位于插件区域顶部，不侵入聊天内容区
- 观感天然更接近 Claude Code

---

## 4. 面板生命周期

## 4.1 会话 tab 打开入口

需要将当前单例：

- 单例 current 方案

改成：

- `Map<string, panel>`

key 为：

- `windowId`

行为：

- `open(context)`：创建一个新的 conversation，并为其新建 panel
- `open(context, { windowId })`：打开或 reveal 指定 conversation 的 panel

## 4.2 panel 绑定关系

每个 panel 一旦创建，就固定绑定一个：

- `windowId`

panel 内部的：

- `currentWindowId`

不再作为“在多个会话间切换”的可变字段，而是这个 panel 自己的会话 id。

换句话说：

- 一个 panel 不再切换到别的 conversation
- panel 只负责展示自己绑定的那个 conversation

---

## 5. 入口行为设计

## 5.1 `+`

行为：

1. 创建新 conversation
2. 新建一个新的会话 tab panel
3. 将该 panel 绑定到新 conversation
4. reveal 到用户面前

## 5.2 `/create`

行为与 `+` 完全一致：

1. 创建新 conversation
2. 新建新的 panel
3. 绑定新 conversation
4. reveal

## 5.3 `/resume`

行为：

1. 在当前 panel 内打开历史列表
2. 用户选中一个历史 conversation
3. 如果该 conversation 已经有 panel：
   - reveal 该 panel
4. 否则：
   - 新建一个新的 panel
   - 绑定该 conversation

注意：

- 当前插件页不切换内容
- `resume` 打开的会话在新 panel 中按“默认到底部”规则展示

---

## 6. 标题规则

## 6.1 默认标题

未命名 conversation 统一叫：

- `Untitled`

不再在标题后附加编号。

## 6.2 panel 标题

VS Code tab 标题直接使用 conversation title。

因此：

- 顶栏中间标题是什么
- VS Code 顶部 tab 名就是什么

当 conversation 改名时：

- 顶栏标题更新
- 对应 panel title 同步更新

---

## 7. 状态模型

## 7.1 会话持久数据

继续由现有后端存储：

- messages
- agents
- memory/history
- projectPath
- title
- pinned
- updatedAt

## 7.2 panel 前端运行态

由于每个 conversation 有独立 panel，以下状态天然按 panel 隔离：

- streamingText
- runtimeStatuses
- awaitingReply
- elapsed timer
- composer draft
- overlay state
- scroll position

因此：

- 不需要再在单个 Webview 里维护“页面内多会话 UI cache”
- 也不需要手工隔离不同会话 tab 的运行中状态

## 7.3 `/resume` 恢复定位

虽然 panel 天然保留自己的现场，但通过 `/resume` 打开的旧 conversation 应按产品要求：

- 初始进入时默认滚到底部

这意味着恢复旧 conversation panel 时，需要显式设置：

- `forceInitialScrollToBottom = true`

该标志仅在“通过 `/resume` 首次打开这个 panel”时生效。

---

## 8. 空会话规则

继续沿用：

- 无消息的 conversation 不进入 `/resume`
- 只要有任何消息，就保留在历史里

但在新方案下：

- 空 conversation 仍然可以作为独立插件 tab 存在
- 只是不会出现在历史恢复列表中

---

## 9. 代码改造顺序

## 阶段 A：拆会话 tab panel 单例

- 将单例 current 改为 `Map<string, panel>`
- 支持按 `windowId` 打开或 reveal panel

## 阶段 B：去掉页面内模拟 tabs

- 删除 Webview 内顶部 tabs 渲染
- 删除相关 active tabs 状态和缓存逻辑

## 阶段 C：改 `+` / `/create`

- 新建 conversation 后创建新的 panel
- 当前 panel 不切换内容

## 阶段 D：改 `/resume`

- 选历史 conversation 时打开或 reveal 独立 panel
- 首次恢复默认到底部

## 阶段 E：标题同步

- conversation rename 同步到 panel title
- 默认标题统一为 `Untitled`

---

## 10. 验收标准

1. 点击 `+` 会打开一个新的插件 tab
2. 输入 `/create` 会打开一个新的插件 tab
3. 多个会话能同时在 VS Code 顶部 tab 共存
4. tab 可由 VS Code 原生拖拽排序
5. 在会话 A 等待回复时，切到会话 B 不会看到 A 的运行态
6. `/resume` 打开的旧会话会在新的 panel 中打开
7. `/resume` 首次打开旧会话默认定位到底部
8. 未命名会话统一叫 `Untitled`
