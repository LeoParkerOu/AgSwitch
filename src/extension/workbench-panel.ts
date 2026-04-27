import * as vscode from "vscode"
import * as os from "os"
import * as path from "path"
import { DEFAULT_WINDOW_ID } from "../core/types/project"
import { CONVERSATION_TAB_CHAT_HELPERS } from "./workbench-client-chat"
import { CONVERSATION_TAB_MODAL_HELPERS } from "./workbench-client-modals"
import { CONVERSATION_TAB_OVERLAY_HELPERS } from "./workbench-client-overlays"
import { CONVERSATION_TAB_SHELL_HELPERS } from "./workbench-client-shell"
import { CONVERSATION_TAB_SETTINGS_HELPERS } from "./workbench-client-settings"
import { handleConversationCommand } from "./workbench-command-router"
import { buildConversationState, ensureConversationRecord } from "./workbench-state"
import {
  serializeForHtml,
  type ConversationTabState,
  type WebviewCommand,
  type WebviewEvent,
} from "./workbench-types"

export class ConversationTabPanel {
  private static readonly panelsByWindowId = new Map<string, Set<ConversationTabPanel>>()
  private static readonly HTML_VERSION = 19
  private initialized = false

  private static registerPanel(windowId: string, panel: ConversationTabPanel): void {
    const registeredPanels = ConversationTabPanel.panelsByWindowId.get(windowId) ?? new Set<ConversationTabPanel>()
    registeredPanels.add(panel)
    ConversationTabPanel.panelsByWindowId.set(windowId, registeredPanels)
  }

  private static unregisterPanel(windowId: string, panel: ConversationTabPanel): void {
    const registeredPanels = ConversationTabPanel.panelsByWindowId.get(windowId)
    if (!registeredPanels) return
    registeredPanels.delete(panel)
    if (registeredPanels.size === 0) {
      ConversationTabPanel.panelsByWindowId.delete(windowId)
      return
    }
    ConversationTabPanel.panelsByWindowId.set(windowId, registeredPanels)
  }

  private static getRevealTarget(): ConversationTabPanel | undefined {
    const panels = Array.from(ConversationTabPanel.panelsByWindowId.values()).flatMap((registeredPanels) =>
      Array.from(registeredPanels)
    )
    return panels.find((panel) => panel.panel.visible) ?? panels[0]
  }

  public static open(
    context: vscode.ExtensionContext,
    options?: { windowId?: string; reveal?: boolean; initialScrollMode?: "bottom" }
  ): void {
    if (!options?.windowId) {
      const existingPanel = ConversationTabPanel.getRevealTarget()
      if (existingPanel) {
        if (options?.reveal !== false) {
          existingPanel.panel.reveal(vscode.ViewColumn.One)
        }
        void existingPanel.refresh()
        return
      }
    }
    const windowId = options?.windowId ?? ensureConversationRecord(context)
    const existing = ConversationTabPanel.panelsByWindowId.get(windowId)?.values().next().value
    if (existing) {
      if (options?.initialScrollMode) {
        existing.nextBootstrapScrollMode = options.initialScrollMode
      }
      if (options?.reveal !== false) {
        existing.panel.reveal(vscode.ViewColumn.One)
      }
      void existing.refresh()
      return
    }

    const panel = vscode.window.createWebviewPanel(
      "vsPluginConversationTab",
      "Untitled",
      vscode.ViewColumn.One,
      {
        enableScripts: true,
        retainContextWhenHidden: true,
      }
    )

    new ConversationTabPanel(context, panel, windowId)
  }

  private currentWindowId = DEFAULT_WINDOW_ID
  private currentAgentId: string | undefined
  private nextBootstrapScrollMode: "bottom" | undefined

  private syncConversationRegistration(previousWindowId?: string): void {
    if (previousWindowId) {
      ConversationTabPanel.unregisterPanel(previousWindowId, this)
    }
    ConversationTabPanel.registerPanel(this.currentWindowId, this)
  }

  private sanitizeAttachmentBaseName(name: string): string {
    const base = String(name || "attachment")
      .replace(/\.[^/.]+$/, "")
      .replace(/[^a-zA-Z0-9\u4e00-\u9fa5._-]+/g, "-")
      .replace(/^-+|-+$/g, "")
    return base || "attachment"
  }

  private extensionForMimeType(mimeType: string, kind: "file" | "image"): string {
    const normalized = String(mimeType || "").toLowerCase()
    if (normalized === "image/png") return ".png"
    if (normalized === "image/jpeg") return ".jpg"
    if (normalized === "image/webp") return ".webp"
    if (normalized === "image/gif") return ".gif"
    if (normalized === "image/svg+xml") return ".svg"
    if (normalized === "image/bmp") return ".bmp"
    if (normalized === "image/tiff") return ".tiff"
    if (normalized === "application/pdf") return ".pdf"
    if (normalized === "text/plain") return ".txt"
    if (normalized === "text/markdown") return ".md"
    return kind === "image" ? ".png" : ".bin"
  }

  private constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly panel: vscode.WebviewPanel,
    initialWindowId: string
  ) {
    ConversationTabPanel.registerPanel(initialWindowId, this)
    this.panel.webview.html = this.renderLoadingHtml()
    try {
      this.currentWindowId = initialWindowId
    } catch (error) {
      this.panel.webview.html = this.renderFatalHtml(
        "VS Plugin failed while initializing this conversation tab.",
        error
      )
      throw error
    }
    this.panel.webview.onDidReceiveMessage(
      async (message: WebviewCommand) => {
        try {
          await this.handleMessage(message)
        } catch (error) {
          await this.panel.webview.postMessage({
            type: "ui/error",
            payload: {
              message: error instanceof Error ? error.message : "Unknown error",
            },
          } satisfies WebviewEvent)
        }
      },
      undefined,
      this.context.subscriptions
    )
    void this.refresh()
    this.panel.onDidDispose(
      () => {
        ConversationTabPanel.unregisterPanel(this.currentWindowId, this)
      },
      undefined,
      this.context.subscriptions
    )
  }

  private async buildState(): Promise<ConversationTabState> {
    const state = await buildConversationState(
      this.context,
      this.currentWindowId,
      this.currentAgentId,
      this.nextBootstrapScrollMode
    )
    this.currentAgentId = state.currentAgentId
    this.nextBootstrapScrollMode = undefined
    return state
  }

  private async refresh(): Promise<void> {
    try {
      const state = await this.buildState()
      this.panel.title = state.snapshot.title || "Untitled"
      const expectedVersionMarker = `data-vs-plugin-shell-version="${ConversationTabPanel.HTML_VERSION}"`
      if (!this.initialized || !this.panel.webview.html.includes(expectedVersionMarker)) {
        this.panel.webview.html = this.renderHtml(state)
        this.initialized = true
      }
      await this.panel.webview.postMessage({
        type: "state/bootstrap",
        payload: state,
      } satisfies WebviewEvent)
    } catch (error) {
      this.panel.webview.html = this.renderFatalHtml(
        "VS Plugin failed while refreshing this conversation tab.",
        error
      )
      throw error
    }
  }

  private async postUiError(error: unknown): Promise<void> {
    await this.panel.webview.postMessage({
      type: "ui/error",
      payload: {
        message: error instanceof Error ? error.message : "Unknown error",
      },
    } satisfies WebviewEvent)
  }

  private async handleMessage(message: WebviewCommand): Promise<void> {
    if (message.type === "chat/stopMessage") {
      await this.stopCurrentCliMessage()
      return
    }
    if (message.type === "chat/pickAttachments") {
      const pickedUris = await vscode.window.showOpenDialog({
        canSelectMany: true,
        canSelectFiles: true,
        canSelectFolders: false,
        openLabel: "Attach",
      })
      if (!pickedUris || pickedUris.length === 0) {
        return
      }
      const attachments = pickedUris.map((uri) => {
        const path = uri.fsPath
        const name = path.split(/[\\/]/).pop() || path
        const isImage = /\.(png|jpe?g|gif|webp|bmp|svg|heic|heif|tiff?)$/i.test(path)
        return {
          path,
          name,
          kind: isImage ? ("image" as const) : ("file" as const),
        }
      })
      await this.panel.webview.postMessage({
        type: "chat/attachmentsPicked",
        payload: { attachments },
      } satisfies WebviewEvent)
      return
    }
    if (message.type === "chat/importPastedAttachments") {
      const tempDir = path.join(os.tmpdir(), "vs-plugin-pasted-attachments")
      await vscode.workspace.fs.createDirectory(vscode.Uri.file(tempDir))
      const importedAttachments = await Promise.all(
        (message.payload.attachments || []).map(async (attachment) => {
          if ("path" in attachment) {
            return attachment
          }
          const extension = this.extensionForMimeType(attachment.mimeType, attachment.kind)
          const safeBaseName = this.sanitizeAttachmentBaseName(
            attachment.name || `pasted-${attachment.kind}-${Date.now()}`
          )
          const filePath = path.join(
            tempDir,
            `${safeBaseName}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}${extension}`
          )
          const bytes = Uint8Array.from(Buffer.from(attachment.dataBase64, "base64"))
          await vscode.workspace.fs.writeFile(vscode.Uri.file(filePath), bytes)
          return {
            path: filePath,
            name: path.basename(filePath),
            kind: attachment.kind,
          } as const
        })
      )
      await this.panel.webview.postMessage({
        type: "chat/attachmentsPicked",
        payload: { attachments: importedAttachments },
      } satisfies WebviewEvent)
      return
    }
    if (message.type === "chat/openAttachment") {
      await vscode.commands.executeCommand(
        "vscode.open",
        vscode.Uri.file(message.payload.path)
      )
      return
    }
    const result = await handleConversationCommand(
      this.context,
      {
        currentWindowId: this.currentWindowId,
        currentAgentId: this.currentAgentId,
      },
      message
    )
    if (message.type === "conversation/create") {
      ConversationTabPanel.open(this.context, {
        windowId: result.selection.currentWindowId,
      })
      return
    }
    if (message.type === "conversation/branchFromMessage") {
      ConversationTabPanel.open(this.context, {
        windowId: result.selection.currentWindowId,
      })
      return
    }
    const previousWindowId = this.currentWindowId
    if (message.type === "conversation/select") {
      const initialScrollMode = message.payload.source === "resume" ? "bottom" : undefined
      if (initialScrollMode) {
        this.nextBootstrapScrollMode = initialScrollMode
      }
    }
    this.currentWindowId = result.selection.currentWindowId
    this.currentAgentId = result.selection.currentAgentId
    if (this.currentWindowId !== previousWindowId) {
      this.syncConversationRegistration(previousWindowId)
    }
    if (result.extraEvent) {
      if (result.shouldRefresh) {
        await this.refresh()
        await this.panel.webview.postMessage(result.extraEvent)
      } else {
        await this.panel.webview.postMessage(result.extraEvent)
      }
      return
    }
    if (result.shouldRefresh) {
      await this.refresh()
    }
    if (
      message.type === "chat/sendMessage" &&
      this.currentAgentId &&
      (result.scheduledJobCount ?? 0) > 0
    ) {
      await this.runCompaction(this.currentWindowId, this.currentAgentId)
    }
    // After saving the user message, trigger CLI execution if applicable
    if (message.type === "chat/sendMessage" && this.currentAgentId) {
      void this.maybeRunCli(
        this.currentWindowId,
        this.currentAgentId,
        message.payload.content,
        message.payload.attachments ?? [],
        result.appendedMessageId,
        message.payload.finalContent
      )
    }
  }

  private async stopCurrentCliMessage(): Promise<void> {
    if (!this.currentAgentId) return
    const { getOrCreatePluginApp } = await import("../core/app/plugin-app")
    const app = getOrCreatePluginApp(this.context)
    const stopped = app.services.cliAgent.stopMessage(this.currentAgentId)
    if (!stopped) {
      return
    }
    await this.panel.webview.postMessage({
      type: "chat/streamStopped",
      payload: { instanceId: this.currentAgentId },
    } satisfies import("./workbench-types").WebviewEvent)
  }

  private async runCompaction(windowId: string, instanceId: string): Promise<void> {
    const { getOrCreatePluginApp } = await import("../core/app/plugin-app")
    await this.panel.webview.postMessage({
      type: "chat/streamStatus",
      payload: { instanceId, message: "Compacting…" },
    } satisfies import("./workbench-types").WebviewEvent)
    const app = getOrCreatePluginApp(this.context)
    await app.services.windowRuntime.drainCompression(windowId)
    await this.refresh()
  }

  private async maybeRunCli(
    windowId: string,
    instanceId: string,
    rawContent: string,
    attachments: Array<{ path: string; name: string; kind: "file" | "image" }>,
    currentUserMessageId?: number,
    finalContentOverride?: string
  ): Promise<void> {
    const { getOrCreatePluginApp } = await import("../core/app/plugin-app")
    const app = getOrCreatePluginApp(this.context)
    const agent = app.stores.agents.getByInstanceId(instanceId)
    console.log("[vs-plugin] maybeRunCli agent:", agent?.instanceId, "connectionKind:", agent?.connectionKind)
    if (!agent || agent.connectionKind !== "cli") return

    try {
      const finalContent =
        finalContentOverride ??
        app.services.cliAgent.buildFinalPrompt(
          windowId,
          instanceId,
          rawContent,
          attachments,
          currentUserMessageId
        )
      const result = await app.services.cliAgent.sendMessage(windowId, instanceId, finalContent, async (chunk) => {
        await this.panel.webview.postMessage({
          type: "chat/streamChunk",
          payload: { instanceId, chunk },
        } satisfies import("./workbench-types").WebviewEvent)
      }, async (message) => {
        await this.panel.webview.postMessage({
          type: "chat/streamStatus",
          payload: { instanceId, message },
        } satisfies import("./workbench-types").WebviewEvent)
      })
      await this.panel.webview.postMessage({
        type: "chat/streamDone",
        payload: { instanceId },
      } satisfies import("./workbench-types").WebviewEvent)
      if (result.scheduledJobCount > 0) {
        await this.runCompaction(windowId, instanceId)
      }
      await this.refresh()
    } catch (err) {
      if (err instanceof Error && /aborted|terminated|stop it first/i.test(err.message)) {
        await this.panel.webview.postMessage({
          type: "chat/streamStopped",
          payload: { instanceId },
        } satisfies import("./workbench-types").WebviewEvent)
        return
      }
      await this.panel.webview.postMessage({
        type: "chat/streamError",
        payload: {
          instanceId,
          message: err instanceof Error ? err.message : "CLI execution failed",
        },
      } satisfies import("./workbench-types").WebviewEvent)
    }
  }

  private renderHtml(state: ConversationTabState): string {
    const initialState = serializeForHtml(state)

    return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta data-vs-plugin-shell-version="${ConversationTabPanel.HTML_VERSION}" />
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>VS Plugin</title>
    <style>
      :root {
        --bg: var(--vscode-editor-background);
        --panel: var(--vscode-sideBar-background, var(--vscode-editor-background));
        --panel-2: var(--vscode-input-background);
        --panel-3: var(--vscode-list-activeSelectionBackground);
        --border: var(--vscode-panel-border, var(--vscode-widget-border));
        --text: var(--vscode-editor-foreground);
        --muted: var(--vscode-descriptionForeground);
        --accent: var(--vscode-textLink-foreground);
        --danger: var(--vscode-errorForeground);
        --input-bg: var(--vscode-input-background);
        --input-fg: var(--vscode-input-foreground);
        --input-border: var(--vscode-input-border, var(--border));
        --button-bg: var(--vscode-button-background);
        --button-fg: var(--vscode-button-foreground);
        --hover-bg: rgba(255, 255, 255, 0.06);
        --surface-overlay: rgba(20, 23, 29, 0.98);
        --surface-panel-strong: rgba(23, 26, 33, 0.85);
        --surface-card: rgba(23, 26, 33, 0.9);
        --surface-notice: rgba(17, 19, 25, 0.82);
        --modal-backdrop: rgba(0, 0, 0, 0.45);
        --elevated-shadow: 0 12px 32px rgba(0, 0, 0, 0.28);
        --topbar-height: 42px;
        --messages-padding-y: 16px;
        --messages-padding-x: 20px;
        --messages-gap: 10px;
        --composer-padding-top: 8px;
        --composer-padding-x: 12px;
        --composer-padding-bottom: 10px;
        --composer-max-width: 860px;
        --composer-radius: 14px;
        --composer-textarea-min-height: 34px;
        --composer-textarea-max-height: 108px;
        --composer-toolbar-min-height: 36px;
        --composer-tool-size: 28px;
        --composer-submit-size: 34px;
        --font-size-body: 13px;
        --font-size-meta: 12px;
        --font-size-small: 11px;
        --font-size-tiny: 10px;
        --font-size-title: 12px;
      }
      * { box-sizing: border-box; }
      body {
        margin: 0;
        font-family: var(--vscode-font-family, ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif);
        background: var(--bg);
        color: var(--text);
        height: 100vh;
        overflow: hidden;
      }
      body[data-skin="light"] {
        --bg: #f6f5f1;
        --panel: #ffffff;
        --panel-2: #ffffff;
        --panel-3: #eef2f5;
        --border: rgba(22, 27, 34, 0.12);
        --text: #1f2937;
        --muted: #667085;
        --accent: #0b6fcb;
        --danger: #c2413a;
        --input-bg: #ffffff;
        --input-fg: #1f2937;
        --input-border: rgba(15, 23, 42, 0.14);
        --button-bg: #0b6fcb;
        --button-fg: #ffffff;
        --hover-bg: rgba(15, 23, 42, 0.06);
        --surface-overlay: rgba(255, 255, 255, 0.98);
        --surface-panel-strong: rgba(255, 255, 255, 0.92);
        --surface-card: rgba(255, 255, 255, 0.94);
        --surface-notice: rgba(255, 255, 255, 0.96);
        --modal-backdrop: rgba(17, 24, 39, 0.18);
        --elevated-shadow: 0 12px 32px rgba(15, 23, 42, 0.08);
      }
      body[data-density="compact"] {
        --topbar-height: 38px;
        --messages-padding-y: 12px;
        --messages-padding-x: 16px;
        --messages-gap: 8px;
        --composer-padding-top: 6px;
        --composer-padding-x: 10px;
        --composer-padding-bottom: 8px;
        --composer-max-width: 820px;
        --composer-radius: 12px;
        --composer-textarea-min-height: 30px;
        --composer-textarea-max-height: 96px;
        --composer-toolbar-min-height: 32px;
        --composer-tool-size: 26px;
        --composer-submit-size: 32px;
      }
      body[data-font-size="small"] {
        --font-size-body: 12px;
        --font-size-meta: 11px;
        --font-size-small: 10px;
        --font-size-tiny: 9px;
        --font-size-title: 11px;
      }
      body[data-font-size="large"] {
        --font-size-body: 14px;
        --font-size-meta: 13px;
        --font-size-small: 12px;
        --font-size-tiny: 11px;
        --font-size-title: 13px;
      }
      button, input, textarea, select {
        font: inherit;
      }
      .app {
        display: grid;
        grid-template-rows: var(--topbar-height) 1fr;
        height: 100vh;
      }
      .topbar {
        position: relative;
        display: grid;
        grid-template-columns: 1fr auto 1fr;
        align-items: center;
        padding: 0 10px;
        background: var(--bg);
        gap: 10px;
      }
      .topbar::after {
        content: "";
        position: absolute;
        left: 0;
        right: 0;
        bottom: 0;
        height: 1px;
        background: var(--border);
        pointer-events: none;
      }
      .agent-anchor, .settings-button, .sidebar-item, .modal button, .composer button, .inline-button {
        cursor: pointer;
      }
      .topbar-left {
        justify-self: start;
        display: inline-flex;
        align-items: center;
        gap: 6px;
        min-width: 0;
        max-width: 100%;
      }
      .agent-anchor {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        color: var(--text);
        background: transparent;
        border: 0;
        padding: 0;
        font-size: 12px;
        min-width: 0;
        max-width: 100%;
      }
      .history-button {
        border: 0;
        background: transparent;
        color: var(--text);
        border-radius: 9px;
        width: 28px;
        height: 28px;
        padding: 0;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex: 0 0 auto;
      }
      .history-button:hover {
        background: var(--hover-bg);
      }
      .history-icon {
        display: block;
        width: 18px;
        height: 18px;
      }
      .provider-icon {
        width: 22px;
        height: 22px;
        border-radius: 50%;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        background: var(--panel-3);
        color: var(--accent);
        font-size: 11px;
        font-weight: 700;
        flex: 0 0 auto;
      }
      .conversation-title {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        min-width: 0;
        max-width: min(60vw, 720px);
        justify-self: center;
      }
      .conversation-title.editing {
        width: min(60vw, 440px);
      }
      .conversation-title-button {
        text-align: center;
        font-size: var(--font-size-title);
        font-weight: 500;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        border: 0;
        background: transparent;
        color: var(--text);
        cursor: pointer;
        max-width: min(60vw, 100%);
      }
      .conversation-title-button:hover {
        color: var(--accent);
      }
      .conversation-title-input {
        width: 100%;
        border: 1px solid color-mix(in srgb, var(--accent) 40%, var(--border));
        outline: none;
        background: color-mix(in srgb, var(--panel) 82%, transparent);
        color: var(--text);
        text-align: center;
        font: inherit;
        font-size: var(--font-size-title);
        font-weight: 500;
        padding: 6px 10px;
        border-radius: 9px;
        box-shadow: 0 0 0 1px color-mix(in srgb, var(--accent) 18%, transparent), 0 8px 24px rgba(0, 0, 0, 0.16);
      }
      .conversation-title-input:focus {
        border-color: color-mix(in srgb, var(--accent) 70%, var(--border));
        box-shadow: 0 0 0 1px color-mix(in srgb, var(--accent) 32%, transparent), 0 10px 28px rgba(0, 0, 0, 0.2);
      }
      .topbar-actions {
        justify-self: end;
        display: inline-flex;
        align-items: center;
        gap: 2px;
      }
      .topbar-icon-button,
      .settings-button {
        border: 0;
        background: transparent;
        color: var(--text);
        border-radius: 9px;
        padding: 5px;
      }
      .topbar-icon-button:hover,
      .settings-button:hover {
        background: var(--hover-bg);
      }
      .topbar-icon-button {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 30px;
        height: 30px;
        font-size: 19px;
        line-height: 1;
      }
      .settings-icon {
        display: block;
        width: 19px;
        height: 19px;
      }
      .content {
        position: relative;
        overflow: hidden;
      }
      .toast {
        position: absolute;
        right: 18px;
        bottom: 18px;
        z-index: 70;
        max-width: min(360px, calc(100vw - 48px));
        border: 1px solid var(--border);
        background: var(--vscode-notifications-background, var(--panel));
        color: var(--vscode-notifications-foreground, var(--text));
        border-radius: 14px;
        padding: 12px 14px;
        box-shadow: var(--elevated-shadow);
      }
      .toast.success {
        border-color: rgba(184, 233, 134, 0.45);
      }
      .toast.info {
        border-color: rgba(112, 183, 255, 0.45);
      }
      .toast.error {
        border-color: rgba(255, 133, 122, 0.45);
      }
      .settings-notice {
        border: 1px solid var(--border);
        background: var(--surface-notice);
        border-radius: 12px;
        padding: 10px 12px;
        margin-bottom: 14px;
        color: var(--text);
      }
      .settings-notice.success {
        border-color: rgba(184, 233, 134, 0.45);
      }
      .settings-notice.info {
        border-color: rgba(112, 183, 255, 0.45);
      }
      .settings-notice.error {
        border-color: rgba(255, 133, 122, 0.45);
      }
      .chat-page, .settings-page {
        height: 100%;
      }
      .chat-page {
        display: grid;
        grid-template-rows: 1fr auto;
      }
      .messages {
        overflow: auto;
        padding: var(--messages-padding-y) var(--messages-padding-x);
        display: flex;
        flex-direction: column;
        gap: var(--messages-gap);
      }
      .message-row {
        display: flex;
      }
      .message-row.user,
      .message-row.user-attachments {
        display: block;
        text-align: right;
      }
      .message-row.agent {
        justify-content: flex-start;
      }
      .message-row.system {
        justify-content: flex-start;
      }
      .user-bubble {
        display: inline-block;
        vertical-align: top;
        max-width: 62%;
        padding: 10px 14px;
        border-radius: 14px;
        line-height: 1.5;
        font-size: var(--font-size-body);
        background: color-mix(in srgb, var(--vscode-button-background) 72%, var(--bg));
        color: var(--vscode-button-foreground);
        text-align: left;
        white-space: pre-wrap;
        word-break: break-word;
      }
      .agent-block {
        width: min(100%, 920px);
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        line-height: 1.55;
        white-space: pre-wrap;
        word-break: break-word;
        font-size: var(--font-size-body);
        color: var(--text);
        font-family: var(--vscode-editor-font-family, var(--vscode-font-family, ui-monospace, SFMono-Regular, Menlo, monospace));
      }
      .agent-label {
        font-size: var(--font-size-small);
        color: var(--muted);
        margin-bottom: 4px;
        display: flex;
        align-items: center;
        gap: 6px;
        flex-wrap: wrap;
        width: 100%;
        justify-content: flex-start;
        text-align: left;
      }
      .agent-label-main {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        flex-wrap: wrap;
      }
      .agent-label-elapsed {
        color: var(--muted);
      }
      .agent-branch-button {
        width: 24px;
        height: 24px;
        border-radius: 8px;
        border: 1px solid transparent;
        background: transparent;
        color: color-mix(in srgb, var(--muted) 90%, transparent);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        transition: background 120ms ease, border-color 120ms ease, color 120ms ease;
      }
      .agent-branch-button:hover {
        color: var(--text);
        border-color: var(--border);
      }
      .agent-branch-button:focus-visible {
        outline: none;
        border-color: var(--vscode-focusBorder, var(--vscode-button-background));
      }
      .agent-branch-icon {
        width: 14px;
        height: 14px;
      }
      .agent-text {
        width: 100%;
        white-space: pre-wrap;
        word-break: break-word;
        text-align: left;
      }
      .agent-block.streaming .agent-text {
        color: var(--text);
      }
      .system-note {
        width: min(100%, 920px);
        color: var(--muted);
        font-size: var(--font-size-meta);
        line-height: 1.5;
        padding: 2px 0;
      }
      .runtime-status-line {
        width: min(100%, 920px);
        color: var(--muted);
        font-size: var(--font-size-meta);
        line-height: 1.5;
        padding: 2px 0;
        display: inline-flex;
        align-items: center;
        gap: 8px;
        font-family: var(--vscode-editor-font-family, var(--vscode-font-family, ui-monospace, SFMono-Regular, Menlo, monospace));
        opacity: 0.9;
      }
      .runtime-status-elapsed {
        color: color-mix(in srgb, var(--muted) 88%, transparent);
      }
      .runtime-status-spinner {
        width: 12px;
        height: 12px;
        border-radius: 50%;
        border: 1.5px solid color-mix(in srgb, var(--muted) 35%, transparent);
        border-top-color: var(--muted);
        animation: spin 0.9s linear infinite;
        flex: 0 0 auto;
      }
      .awaiting-line {
        width: min(100%, 920px);
        color: var(--muted);
        font-size: var(--font-size-meta);
        line-height: 1.5;
        padding: 2px 0;
        display: inline-flex;
        align-items: center;
        gap: 8px;
      }
      .awaiting-spinner {
        width: 12px;
        height: 12px;
        border-radius: 50%;
        border: 1.5px solid color-mix(in srgb, var(--muted) 35%, transparent);
        border-top-color: var(--muted);
        animation: spin 0.9s linear infinite;
        flex: 0 0 auto;
      }
      .system-note-title {
        color: var(--text);
        font-size: var(--font-size-meta);
        font-weight: 600;
        margin-bottom: 4px;
      }
      .stream-cursor {
        display: inline-block;
        animation: blink 1s step-end infinite;
        opacity: 1;
      }
      @keyframes blink {
        50% { opacity: 0; }
      }
      @keyframes spin {
        to { transform: rotate(360deg); }
      }
      .message-meta {
        font-size: var(--font-size-meta);
        color: var(--muted);
        margin-bottom: 6px;
      }
      .message-attachments {
        display: inline-flex;
        flex-direction: column;
        align-items: flex-end;
        gap: 4px;
        max-width: 62%;
        padding: 0 2px;
      }
      .message-attachment-link {
        border: 0;
        background: transparent;
        color: var(--muted);
        padding: 0;
        text-decoration: none;
        font-size: var(--font-size-small);
        display: inline-flex;
        align-items: center;
        gap: 6px;
        max-width: 100%;
      }
      .message-attachment-link:hover {
        color: var(--text);
        text-decoration: underline;
        text-underline-offset: 2px;
      }
      .message-attachment-label {
        color: var(--muted);
        text-transform: uppercase;
        font-size: var(--font-size-tiny);
        letter-spacing: 0.04em;
        flex: 0 0 auto;
      }
      .message-attachment-name {
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .inline-button[disabled] {
        opacity: 0.45;
        cursor: default;
      }
      .inline-button {
        border: 1px solid var(--border);
        background: var(--panel);
        color: var(--text);
        border-radius: 10px;
        padding: 8px 12px;
      }
      .inline-button.active-choice {
        border-color: var(--accent);
        background: var(--panel-3);
      }
      .composer {
        border-top: 0;
        background: transparent;
        padding: var(--composer-padding-top) var(--composer-padding-x) var(--composer-padding-bottom);
      }
      .composer-main {
        width: min(100%, var(--composer-max-width));
        margin: 0 auto;
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: 0;
      }
      .composer-shell {
        border: 1px solid var(--input-border);
        background: color-mix(in srgb, var(--input-bg) 94%, var(--bg));
        border-radius: var(--composer-radius);
        overflow: hidden;
      }
      .composer-attachments {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        padding: 8px 10px 0;
      }
      .attachment-chip {
        max-width: min(100%, 320px);
        border: 1px solid color-mix(in srgb, var(--border) 85%, transparent);
        background: color-mix(in srgb, var(--panel) 78%, transparent);
        color: var(--text);
        border-radius: 999px;
        padding: 5px 9px;
        display: inline-flex;
        align-items: center;
        gap: 8px;
        min-width: 0;
      }
      .attachment-chip-kind {
        color: var(--muted);
        font-size: 11px;
        text-transform: uppercase;
        letter-spacing: 0.04em;
        flex: 0 0 auto;
      }
      .attachment-chip-name {
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        font-size: var(--font-size-meta);
      }
      .attachment-chip-remove {
        border: 0;
        background: transparent;
        color: var(--muted);
        width: 18px;
        height: 18px;
        padding: 0;
        border-radius: 999px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex: 0 0 auto;
      }
      .attachment-chip-remove:hover {
        background: var(--hover-bg);
        color: var(--text);
      }
      .composer textarea {
        width: 100%;
        min-height: var(--composer-textarea-min-height);
        max-height: var(--composer-textarea-max-height);
        resize: none;
        overflow-y: auto;
        border-radius: 0;
        background: transparent;
        color: var(--input-fg);
        border: 0;
        padding: 10px 12px 8px;
        line-height: 1.4;
        font-size: var(--font-size-meta);
        outline: none;
      }
      .composer-toolbar {
        min-height: var(--composer-toolbar-min-height);
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding: 6px 10px;
        border-top: 1px solid rgba(255, 255, 255, 0.06);
      }
      .composer-toolbar-left,
      .composer-toolbar-right {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        min-width: 0;
      }
      .composer-tool-button {
        border: 0;
        background: transparent;
        color: var(--muted);
        border-radius: 9px;
        width: var(--composer-tool-size);
        height: var(--composer-tool-size);
        padding: 0;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex: 0 0 auto;
      }
      .composer-tool-button:hover {
        background: var(--hover-bg);
        color: var(--text);
      }
      .composer-tool-icon {
        display: block;
        width: 16px;
        height: 16px;
      }
      .composer-submit {
        width: var(--composer-submit-size);
        height: var(--composer-submit-size);
        border: 0;
        border-radius: 999px;
        background: var(--button-bg);
        color: var(--button-fg);
        font-weight: 700;
        padding: 0;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        font-size: 15px;
      }
      .composer-submit[disabled] {
        opacity: 0.5;
        cursor: default;
      }
      .composer-submit .send-icon {
        transform: translateX(0.5px) scale(0.9);
      }
      .slash-menu {
        border: 1px solid rgba(255, 255, 255, 0.08);
        background: var(--surface-overlay);
        border-radius: 12px;
        overflow: hidden;
        display: flex;
        flex-direction: column;
      }
      .slash-item {
        width: 100%;
        border: 0;
        background: transparent;
        color: var(--text);
        text-align: left;
        padding: 10px 14px;
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: 2px;
        min-height: 0;
        border-radius: 0;
      }
      .slash-item + .slash-item {
        border-top: 1px solid rgba(255, 255, 255, 0.04);
      }
      .slash-item.active {
        background: var(--hover-bg);
      }
      .slash-item-command {
        font-weight: 600;
        font-size: 14px;
        line-height: 1.35;
        color: var(--text);
        white-space: nowrap;
      }
      .slash-item-detail {
        color: var(--muted);
        font-size: 13px;
        line-height: 1.35;
        white-space: normal;
        overflow: visible;
        text-overflow: clip;
      }
      .settings-page {
        display: grid;
        grid-template-columns: 200px 1fr;
      }
      .settings-toolbar {
        display: flex;
        justify-content: flex-end;
        margin-bottom: 14px;
      }
      .settings-nav {
        border-right: 1px solid var(--border);
        background: var(--surface-panel-strong);
        padding: 20px 12px;
        display: flex;
        flex-direction: column;
        gap: 4px;
      }
      .settings-nav button {
        border: 0;
        background: transparent;
        color: var(--muted);
        text-align: left;
        border-radius: 0;
        padding: 8px 12px;
        cursor: pointer;
        font-size: var(--font-size-body);
      }
      .settings-nav button.active {
        background: var(--hover-bg);
        color: var(--text);
      }
      .settings-nav button:hover {
        background: var(--hover-bg);
        color: var(--text);
      }
      .settings-section {
        overflow: auto;
        padding: 24px;
      }
      .settings-flow {
        display: flex;
        flex-direction: column;
      }
      .settings-inline-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 16px;
        padding-bottom: 14px;
      }
      .settings-add-anchor {
        position: relative;
      }
      .settings-add-menu {
        position: absolute;
        top: calc(100% + 8px);
        right: 0;
        min-width: 200px;
        border: 1px solid var(--border);
        background: var(--surface-overlay);
        border-radius: 12px;
        box-shadow: var(--elevated-shadow);
        overflow: hidden;
        z-index: 6;
      }
      .settings-add-menu-item,
      .settings-add-menu-empty {
        display: block;
        width: 100%;
        padding: 10px 12px;
        text-align: left;
        font-size: var(--font-size-meta);
      }
      .settings-add-menu-item {
        border: 0;
        background: transparent;
        color: var(--text);
      }
      .settings-add-menu-item:hover {
        background: var(--hover-bg);
      }
      .settings-add-menu-empty {
        color: var(--muted);
      }
      .settings-block {
        display: flex;
        flex-direction: column;
        gap: 14px;
        padding: 2px 0;
      }
      .settings-block-title {
        font-size: var(--font-size-title);
        font-weight: 600;
        color: var(--text);
      }
      .settings-row {
        display: grid;
        grid-template-columns: minmax(0, 1fr) 180px;
        gap: 18px;
        align-items: start;
        padding: 2px 0;
      }
      .settings-row-label {
        font-size: var(--font-size-body);
        color: var(--text);
      }
      .settings-row-help {
        margin-top: 4px;
        font-size: var(--font-size-meta);
        color: var(--muted);
        line-height: 1.5;
      }
      .settings-row select {
        width: 100%;
        appearance: none;
        -webkit-appearance: none;
        border-radius: 0;
        border: 0;
        background-color: transparent;
        color: var(--input-fg);
        padding: 8px 28px 8px 0;
        outline: none;
        background-image:
          linear-gradient(45deg, transparent 50%, var(--muted) 50%),
          linear-gradient(135deg, var(--muted) 50%, transparent 50%);
        background-position:
          calc(100% - 10px) calc(50% - 2px),
          calc(100% - 4px) calc(50% - 2px);
        background-size: 6px 6px, 6px 6px;
        background-repeat: no-repeat;
      }
      .settings-divider {
        height: 1px;
        background: var(--border);
        margin: 18px 0;
      }
      .settings-actions {
        display: flex;
        justify-content: flex-end;
        padding-top: 20px;
      }
      .settings-section .inline-button {
        background: transparent;
        border-radius: 0;
        padding: 6px 0;
        border: 0;
        border-bottom: 1px solid transparent;
      }
      .settings-section .inline-button:hover {
        border-bottom-color: var(--border);
      }
      .account-list {
        display: flex;
        flex-direction: column;
      }
      .account-row {
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto;
        gap: 18px;
        padding: 18px 0;
        border-top: 1px solid var(--border);
      }
      .account-row:first-child {
        border-top: 0;
      }
      .account-row-main {
        min-width: 0;
      }
      .account-row-title {
        display: flex;
        align-items: center;
        gap: 8px;
        font-size: var(--font-size-body);
        font-weight: 600;
        color: var(--text);
      }
      .account-row-meta {
        margin-top: 4px;
        color: var(--muted);
        font-size: var(--font-size-meta);
        line-height: 1.5;
      }
      .account-row-actions {
        display: inline-flex;
        align-items: flex-start;
        gap: 8px;
        flex-wrap: wrap;
        justify-content: flex-end;
      }
      .section-card {
        border: 1px solid var(--border);
        background: var(--surface-card);
        border-radius: 18px;
        padding: 18px;
        margin-bottom: 18px;
      }
      .section-header {
        display: flex;
        justify-content: space-between;
        align-items: center;
        margin-bottom: 14px;
      }
      .list {
        display: flex;
        flex-direction: column;
        gap: 10px;
      }
      .list-item {
        border: 1px solid var(--border);
        background: var(--panel);
        border-radius: 14px;
        padding: 14px;
      }
      .list-item-title {
        font-weight: 600;
        display: flex;
        align-items: center;
        gap: 8px;
      }
      .default-badge {
        font-size: 11px;
        font-weight: 600;
        color: var(--accent);
        border: 1px solid var(--accent);
        border-radius: 999px;
        padding: 1px 7px;
      }
      .list-item-sub {
        color: var(--muted);
        font-size: 13px;
        margin-top: 4px;
      }
      .list-item-actions {
        display: flex;
        gap: 8px;
        margin-top: 10px;
      }
      .overlay {
        position: absolute;
        inset: 0 auto 0 0;
        width: 360px;
        background: var(--vscode-sideBar-background, var(--panel));
        border-right: 1px solid var(--border);
        box-shadow: 16px 0 42px rgba(0, 0, 0, 0.35);
        display: none;
        flex-direction: column;
        z-index: 30;
      }
      .overlay.open {
        display: flex;
      }
      .overlay-header {
        padding: 18px 16px;
        border-bottom: 1px solid var(--border);
        font-weight: 700;
      }
      .overlay-subheader {
        padding: 10px 16px 0;
        font-size: 12px;
        color: var(--muted);
      }
      .overlay-body {
        padding: 12px;
        overflow: auto;
        display: flex;
        flex-direction: column;
        gap: 10px;
      }
      .resume-overlay-body {
        gap: 8px;
      }
      .overlay-group-label {
        font-size: 12px;
        color: var(--muted);
        text-transform: uppercase;
        letter-spacing: 0.04em;
        padding: 2px 2px 0;
      }
      .overlay-context-menu {
        position: fixed;
        z-index: 40;
        min-width: 148px;
        border: 1px solid rgba(255, 255, 255, 0.08);
        background: var(--surface-overlay);
        border-radius: 12px;
        box-shadow: var(--elevated-shadow);
        padding: 6px;
        display: flex;
        flex-direction: column;
        gap: 2px;
      }
      .overlay-context-item {
        width: 100%;
        border: 0;
        background: transparent;
        color: var(--text);
        text-align: left;
        padding: 9px 11px;
        border-radius: 8px;
        font: inherit;
      }
      .overlay-context-item:hover,
      .overlay-context-item.active {
        background: var(--hover-bg);
      }
      .overlay-context-item.destructive {
        color: #ffb4ab;
      }
      .sidebar-item {
        width: 100%;
        text-align: left;
        border: 1px solid var(--border);
        background: var(--panel);
        color: var(--text);
        border-radius: 14px;
        padding: 14px;
      }
      .sidebar-item.active {
        border-color: var(--accent);
        background: var(--panel-3);
      }
      .sidebar-item.current {
        border-color: rgba(110, 170, 255, 0.38);
        background: rgba(31, 40, 56, 0.88);
      }
      .sidebar-item.focus {
        border-color: var(--accent);
        background: var(--panel-3);
      }
      .sidebar-item.conversation-item {
        min-height: 72px;
        display: flex;
        flex-direction: column;
        justify-content: center;
        gap: 4px;
      }
      .sidebar-item .name {
        font-weight: 600;
        display: flex;
        align-items: center;
        gap: 8px;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .sidebar-item .detail {
        color: var(--muted);
        font-size: 13px;
        margin-top: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .modal-root {
        position: absolute;
        inset: 0;
        display: none;
        align-items: center;
        justify-content: center;
        background: var(--modal-backdrop);
        z-index: 50;
      }
      .modal-root.open {
        display: flex;
      }
      .modal {
        width: min(520px, calc(100vw - 40px));
        background: var(--vscode-editorWidget-background, var(--panel));
        border: 1px solid var(--vscode-editorWidget-border, var(--border));
        border-radius: 18px;
        padding: 18px;
      }
      .final-send-preview-root {
        align-items: stretch;
        justify-content: stretch;
        background: rgba(0, 0, 0, 0.18);
      }
      .final-send-dialog-window {
        position: absolute;
        width: min(920px, calc(100vw - 48px));
        max-width: calc(100vw - 48px);
        padding: 18px;
      }
      .final-send-dialog-header {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 16px;
        margin-bottom: 16px;
      }
      .final-send-dialog-drag-region {
        flex: 1 1 auto;
        cursor: move;
        user-select: none;
      }
      .final-send-close-button {
        min-width: 36px;
        min-height: 36px;
        padding: 0;
        font-size: 20px;
        line-height: 1;
      }
      .final-send-editor {
        min-height: 380px;
        resize: vertical;
        line-height: 1.6;
        font-size: 13px;
        font-family: var(--vscode-editor-font-family, var(--vscode-font-family, ui-monospace, SFMono-Regular, Menlo, monospace));
      }
      .modal h3 {
        margin: 0 0 16px;
      }
      .field {
        display: flex;
        flex-direction: column;
        gap: 6px;
        margin-bottom: 14px;
      }
      .field-help {
        font-size: 12px;
        color: var(--muted);
        line-height: 1.45;
      }
      .field input, .field textarea, .field select {
        border-radius: 0;
        border: 0;
        background: transparent;
        color: var(--input-fg);
        padding: 8px 0;
        outline: none;
      }
      .field input[name="memory-n"],
      .field input[name="memory-m"] {
        width: 84px;
      }
      .field select {
        appearance: none;
        -webkit-appearance: none;
        padding-right: 28px;
        background-image:
          linear-gradient(45deg, transparent 50%, var(--muted) 50%),
          linear-gradient(135deg, var(--muted) 50%, transparent 50%);
        background-position:
          calc(100% - 10px) calc(50% - 2px),
          calc(100% - 4px) calc(50% - 2px);
        background-size: 6px 6px, 6px 6px;
        background-repeat: no-repeat;
      }
      .field textarea.prompt-template-editor {
        min-height: 260px;
        resize: vertical;
        line-height: 1.7;
        font-size: 13px;
        font-family: var(--vscode-editor-font-family, var(--vscode-font-family, ui-monospace, SFMono-Regular, Menlo, monospace));
        border: 1px solid var(--input-border);
        padding: 10px 12px;
      }
      .modal-actions {
        display: flex;
        justify-content: flex-end;
        gap: 8px;
        margin-top: 18px;
      }
      .danger {
        background: var(--danger);
        color: #180606;
      }
      .modal-hint {
        font-size: 12px;
        color: var(--muted);
        font-weight: normal;
      }
      p.modal-hint {
        margin: 0 0 14px;
      }
      .provider-grid {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 8px;
        margin-bottom: 14px;
      }
      .provider-choice {
        border: 1px solid var(--border);
        background: var(--panel-2);
        color: var(--text);
        border-radius: 12px;
        padding: 12px;
        cursor: pointer;
        text-align: center;
        display: flex;
        flex-direction: column;
        gap: 4px;
      }
      .provider-choice.active-choice {
        border-color: var(--accent);
        background: var(--panel-3);
      }
      .empty {
        color: var(--muted);
        padding: 24px 8px;
      }
      .empty-state {
        padding: 24px 8px;
        display: flex;
        flex-direction: column;
        gap: 10px;
        max-width: 560px;
      }
      .empty-title {
        font-size: 14px;
        font-weight: 600;
        color: var(--text);
      }
      .empty-copy {
        color: var(--muted);
        line-height: 1.5;
      }
      .empty-actions {
        display: flex;
        gap: 10px;
        flex-wrap: wrap;
      }
      .connection-page {
        height: 100%;
        display: grid;
        grid-template-rows: 1fr auto;
      }
      .connection-messages {
        overflow: auto;
        padding: 24px 20px 12px;
        display: flex;
        flex-direction: column;
        gap: 12px;
      }
      .connection-msg {
        max-width: 76%;
        padding: 12px 16px;
        border-radius: 14px;
        line-height: 1.5;
        white-space: pre-wrap;
        word-break: break-word;
      }
      .connection-msg-system {
        align-self: flex-start;
        background: var(--panel);
        border: 1px solid var(--border);
        color: var(--text);
      }
      .connection-msg-user {
        align-self: flex-end;
        background: var(--vscode-button-background);
        color: var(--vscode-button-foreground);
      }
      .connection-choices {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        margin-top: 4px;
      }
      .connection-choice {
        padding: 10px 18px;
      }
      .connection-input {
        flex: 1;
        border-radius: 14px;
        background: var(--vscode-input-background);
        color: var(--vscode-input-foreground);
        border: 1px solid var(--vscode-input-border, var(--border));
        padding: 12px 14px;
        font: inherit;
      }
      .fatal-error {
        margin: 24px;
        border: 1px solid rgba(255, 133, 122, 0.45);
        background: rgba(42, 16, 18, 0.92);
        color: #ffd7d2;
        border-radius: 16px;
        padding: 18px;
        white-space: pre-wrap;
        line-height: 1.5;
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      }
      @media (max-width: 900px) {
        .settings-page {
          grid-template-columns: 1fr;
        }
        .settings-nav {
          border-right: 0;
          border-bottom: 1px solid var(--border);
          padding: 12px;
          flex-direction: row;
          flex-wrap: wrap;
        }
        .settings-section {
          padding: 18px 16px 24px;
        }
        .settings-row {
          grid-template-columns: 1fr;
          gap: 10px;
        }
        .account-row {
          grid-template-columns: 1fr;
          gap: 12px;
        }
        .account-row-actions {
          justify-content: flex-start;
        }
      }
    </style>
  </head>
  <body>
    <div id="app"></div>
    <script>
      const vscode = acquireVsCodeApi();
      const initialState = ${initialState};

      const ui = {
        page: 'chat', // 'chat' | 'settings' | 'connection'
        settingsSection: 'appearance',
        overlay: 'none',
        overlayIndex: 0,
        modal: 'none',
        toast: null,
        toastTimer: null,
        deleteAccountId: null,
        deleteWindowId: null,
        deleteProfileId: null,
        deleteAgentId: null,
        restoreTemplateTarget: null,
        renameWindowId: null,
        branchMessageId: null,
        branchSourceInstanceId: null,
        inlineConversationTitleEditing: false,
        confirmChoice: 'no',
        draftAgent: { accountId: '', name: '', description: '' },
        draftAgentEdit: { instanceId: '', name: '', description: '' },
        draftAccount: { accountId: undefined, provider: 'claudecode-cli', connectionKind: 'cli', credentialKind: 'token', displayName: '', credentialValue: '', description: '' },
        draftCompressionProfile: { profileId: undefined, name: '', model: '', skillId: '', promptTemplate: '', provider: '', baseUrl: '', apiKey: '' },
        draftConversationTitle: '',
        draftPrimaryProfile: null,
        draftProgressionCompression: null,
        draftInjectionTemplate: null,
        draftCompactionRuntime: null,
        draftAppearance: null,
        draftCompactionApiKey: '',
        accountAddMenuOpen: false,
        settingsNotice: null,
        settingsNoticeTimer: null,
        settingsScrollTop: 0,
        overlayScrollTop: 0,
        pendingMessagesScrollTop: null,
        pendingMessagesScrollMode: null,
        // Connection session state
        connectionFlow: null, // null | { step, provider, connectionKind, displayName, credentialInput, messages }
        _pendingCliAccount: null, // null | { provider, connectionKind, displayName, description }
        _pendingCliCreate: null, // null | { name, description, provider, accountId }
        // Streaming state
        streamingText: '', // accumulates current agent response while streaming
        streamingInstanceId: null,
        runtimeStatuses: [],
        inlineSystemMessages: [],
        awaitingReply: false,
        awaitingInstanceId: null,
        awaitingAssistantCount: 0,
        responseStartedAt: 0,
        responseElapsedTimer: null,
        responseElapsedByMessageId: {},
        composerText: '',
        composerAttachments: [],
        composerSelectionStart: 0,
        composerSelectionEnd: 0,
        slashQuery: '',
        slashIndex: 0,
        slashMenuPinned: false,
        composerImeActive: false,
        composerImeJustFinished: false,
        composerImeResetTimer: null,
        shouldFocusComposer: false,
        conversationMenu: null,
        suppressNextOverlayScrollClose: false,
        optimisticMessages: [],
        finalSendPreview: {
          loading: false,
          rawContent: '',
          draftContent: '',
          positionX: null,
          positionY: null,
        },
        finalSendPreviewDrag: null,
      };

      const state = {
        data: initialState,
      };

      function createPrimaryProfileDraft(profile) {
        return {
          promptTemplate: profile?.promptTemplate ?? '',
        };
      }

      function startResponseElapsedTimer() {
        if (ui.responseElapsedTimer) return;
        ui.responseElapsedTimer = setInterval(() => {
          if (!isReplyInFlight()) {
            stopResponseElapsedTimer();
            return;
          }
          render();
        }, 1000);
      }

      function stopResponseElapsedTimer() {
        if (ui.responseElapsedTimer) {
          clearInterval(ui.responseElapsedTimer);
          ui.responseElapsedTimer = null;
        }
      }

      function beginResponseElapsed() {
        if (!ui.responseStartedAt) {
          ui.responseStartedAt = Date.now();
        }
        startResponseElapsedTimer();
      }

      function resetResponseElapsed() {
        ui.responseStartedAt = 0;
        stopResponseElapsedTimer();
      }

      function beginInlineConversationRename() {
        ui.inlineConversationTitleEditing = true;
        ui.draftConversationTitle = state.data.snapshot.title || '';
      }

      function cancelInlineConversationRename() {
        ui.inlineConversationTitleEditing = false;
        ui.draftConversationTitle = state.data.snapshot.title || '';
      }

      function submitInlineConversationRename() {
        const title = (ui.draftConversationTitle || '').trim();
        if (!title) {
          cancelInlineConversationRename();
          render();
          return;
        }
        if (title !== (state.data.snapshot.title || '')) {
          post('conversation/rename', {
            windowId: state.data.currentWindowId,
            title,
          });
          showToast('Conversation renamed.', 'success');
        }
        ui.inlineConversationTitleEditing = false;
        render();
      }

      function createProgressionCompressionDraft(config) {
        return {
          promptTemplate: config?.promptTemplate ?? '',
        };
      }

      function closeConversationMenu() {
        ui.conversationMenu = null;
      }

      function createInjectionDraft(config) {
        return {
          promptTemplate: config?.promptTemplate ?? '',
        };
      }

      function createCompactionRuntimeDraft(config) {
        return {
          targetType: config?.targetType ?? 'account',
          accountId: config?.accountId ?? '',
          model: config?.model ?? '',
          provider: config?.provider ?? 'openai',
          baseUrl: config?.baseUrl ?? '',
          apiKey: '',
          hasDirectApiKey: Boolean(config?.hasDirectApiKey),
          disableThinking: Boolean(config?.disableThinking),
        };
      }

      function createAppearanceDraft(appearance) {
        return {
          window: {
            skin: appearance?.windowAppearance?.skin || 'default',
            density: appearance?.windowAppearance?.density || 'default',
            fontSize: appearance?.windowAppearance?.fontSize || 'default',
          },
          defaults: {
            skin: appearance?.defaultAppearance?.skin || 'dark',
            density: appearance?.defaultAppearance?.density || 'comfortable',
            fontSize: appearance?.defaultAppearance?.fontSize || 'medium',
            language: appearance?.language || 'en',
          },
        };
      }

      function getResolvedAppearance() {
        return state.data.appearance?.resolvedAppearance || {
          skin: 'dark',
          density: 'comfortable',
          fontSize: 'medium',
        };
      }

      function applyAppearance() {
        const resolved = getResolvedAppearance();
        document.body.dataset.skin = resolved.skin || 'dark';
        document.body.dataset.density = resolved.density || 'comfortable';
        document.body.dataset.fontSize = resolved.fontSize || 'medium';
      }

      function getCurrentLanguage() {
        return state.data.appearance?.language || 'en';
      }

      function t(key) {
        const language = getCurrentLanguage();
        const dict = {
          en: {
            settings_appearance: 'Appearance',
            settings_accounts: 'Accounts',
            settings_memory: 'Memory',
            settings_compaction: 'Compaction',
            appearance_theme: 'Theme',
            appearance_current_window: 'Current window',
            appearance_new_window_default: 'New window default',
            appearance_follow_default: 'Follow default',
            appearance_dark: 'Dark',
            appearance_light: 'Light',
            appearance_theme_help_current: 'Only affects this conversation window.',
            appearance_theme_help_default: 'New windows will use this theme by default.',
            appearance_density: 'Density',
            appearance_density_help_current: 'Controls spacing in the top bar, messages, and composer.',
            appearance_density_help_default: 'New windows will use this density by default.',
            appearance_comfortable: 'Comfortable',
            appearance_compact: 'Compact',
            appearance_font_size: 'Font size',
            appearance_font_help_current: 'Controls the main text size across chat and settings.',
            appearance_font_help_default: 'New windows will use this text size by default.',
            appearance_small: 'Small',
            appearance_medium: 'Medium',
            appearance_large: 'Large',
            appearance_language: 'Language',
            appearance_language_label: 'Global language',
            appearance_language_help: 'Applies across the product. Built-in prompt templates follow this language too.',
            appearance_save: 'Save Appearance',
            account_add: 'Add',
            account_title: 'Accounts',
            account_provider_added_all: 'All available providers are already added.',
            account_empty: 'No accounts yet. Add one to start creating agents.',
            account_default: 'Default',
            account_set_default: 'Set as Default',
            account_edit: 'Edit',
            account_delete: 'Delete',
            account_used_none: 'Not currently used by any agent',
            account_used_count: 'Used by {count} agent{suffix}',
            cli_ready: 'CLI ready',
            cli_needs_setup: 'CLI needs setup',
            cli_not_installed: 'CLI not installed',
            cli_status_unknown: 'CLI status unknown',
            cli_detail_ready: 'CLI is installed and ready on this machine.',
            cli_detail_needs_setup: 'CLI is installed, but it is not ready yet. Open Terminal on this Mac, finish the local sign-in/setup flow, and make sure it can write its local session files before using this account.',
            cli_detail_not_installed: 'CLI was not found on this machine. Install it on this Mac first, then come back and connect this account again.',
            cli_detail_unknown: 'We could not confirm the local CLI state yet.',
            account_added: 'added.',
            account_added_chat: 'added. You can start chatting now.',
            account_cli_not_installed: 'CLI is not installed on this Mac yet.',
            account_cli_not_ready: 'CLI is installed but not ready yet. Finish the local sign-in/setup flow first.',
            memory_rules: 'Memory Rules',
            memory_n_help: 'The live session keeps the most recent N raw messages, counting both user and assistant messages. When the session reaches about 2N, the older N raw messages are compacted into one milestone.',
            memory_m_help: 'When milestone count reaches about 2M, the older M milestones are compacted into one progression entry.',
            memory_raw_prompt: 'Raw -> Milestone Prompt',
            memory_progression_prompt: 'Milestone -> Progression Prompt',
            memory_injection_prompt: 'Memory Injection Prompt',
            memory_prompt_template: 'Prompt Template',
            memory_raw_prompt_help: 'Used when compacting the older N raw session messages into one milestone. Available placeholder: {{raw_messages}}.',
            memory_progression_prompt_help: 'Used when compacting the older M milestones into one progression. Available placeholder: {{milestones}}.',
            memory_injection_prompt_help: 'Used only when an agent is missing shared memory. Available placeholders: {{memory_context}} and {{current_user_request}}.',
            memory_save_nm: 'Save N / M',
            memory_restore: 'Restore',
            memory_save: 'Save',
            compaction_runtime: 'Compaction Runtime',
            compaction_mode: 'Mode',
            compaction_mode_account: 'Existing account',
            compaction_mode_token: 'Token',
            compaction_mode_help: 'Choose a connected account or configure a direct API key workflow.',
            compaction_account: 'Account',
            compaction_account_help: 'Use one of the connected accounts to run compaction tasks.',
            compaction_select_account: 'Select an account',
            compaction_provider: 'Provider',
            compaction_provider_help: 'Choose the hosted provider for direct token mode.',
            compaction_model: 'Model',
            compaction_model_help: 'Optional in account mode. Required in token mode.',
            compaction_select_model: 'Select a model',
            compaction_base_url: 'Base URL',
            compaction_base_url_help: 'Optional. Use only if your provider requires a custom endpoint.',
            compaction_api_key: 'API Key',
            compaction_api_key_help: 'Saved securely for token mode.',
            compaction_api_key_add: 'Add API Key',
            compaction_api_key_update: 'Update API Key',
            compaction_save: 'Save',
            modal_final_send_title: 'Final Send Draft',
            modal_final_send_help: 'This is the actual content that will be sent to the current agent.',
            modal_final_send_label: 'Final Content',
            modal_final_send_placeholder: 'Final content will appear here...',
            common_cancel: 'Cancel',
            common_send: 'Send',
            create_agent_title: 'Create Agent',
            create_agent_account: 'Account',
            create_agent_empty: 'No accounts yet. Add one first, then create an agent from it.',
            create_agent_name: 'Name',
            create_agent_description: 'Description',
            create_agent_optional: 'optional',
            create_agent_add_account: 'Add Account',
            create_agent_create: 'Create',
            create_agent_created: 'Agent created. You can start chatting now.',
            branch_conversation_tooltip: 'Create branch window',
            branch_conversation_title: 'Create Branch Window',
            branch_conversation_help: 'Create a new conversation window using all history up to this message? The new window will inherit the earlier messages and compressed memory, and future chat will continue independently.',
            branch_conversation_confirm: 'Create Branch',
          },
          zh: {
            settings_appearance: '外观',
            settings_accounts: '账户',
            settings_memory: '记忆',
            settings_compaction: '压缩',
            appearance_theme: '皮肤',
            appearance_current_window: '当前窗口',
            appearance_new_window_default: '新窗口默认',
            appearance_follow_default: '跟随默认',
            appearance_dark: '深色',
            appearance_light: '浅色',
            appearance_theme_help_current: '只影响这个会话窗口。',
            appearance_theme_help_default: '以后新建窗口默认使用这个皮肤。',
            appearance_density: '消息密度',
            appearance_density_help_current: '控制顶部栏、消息区和输入区的整体松紧。',
            appearance_density_help_default: '以后新建窗口默认使用这个密度。',
            appearance_comfortable: '舒适',
            appearance_compact: '紧凑',
            appearance_font_size: '字体大小',
            appearance_font_help_current: '控制聊天区和设置页主要文字大小。',
            appearance_font_help_default: '以后新建窗口默认使用这个字号。',
            appearance_small: '小',
            appearance_medium: '中',
            appearance_large: '大',
            appearance_language: '语言',
            appearance_language_label: '全局语言',
            appearance_language_help: '作用于整个产品，内置 prompt 默认模板也会跟随这个语言。',
            appearance_save: '保存外观设置',
            account_add: '添加',
            account_title: '账户',
            account_provider_added_all: '所有可用 provider 都已经添加过了。',
            account_empty: '还没有账户，先添加一个再开始创建 agent。',
            account_default: '默认',
            account_set_default: '设为默认',
            account_edit: '编辑',
            account_delete: '删除',
            account_used_none: '当前没有被任何 agent 使用',
            account_used_count: '已被 {count} 个 agent 使用',
            cli_ready: 'CLI 已就绪',
            cli_needs_setup: 'CLI 需要先完成设置',
            cli_not_installed: 'CLI 未安装',
            cli_status_unknown: 'CLI 状态未知',
            cli_detail_ready: 'CLI 已安装，并且这台机器上已经可以正常使用。',
            cli_detail_needs_setup: 'CLI 已安装，但还没有准备好。请先在这台 Mac 的 Terminal 中完成登录或初始化，并确认它能写入本地会话文件。',
            cli_detail_not_installed: '这台机器上还没有找到对应的 CLI。请先安装，再回来重新连接这个账户。',
            cli_detail_unknown: '暂时还无法确认本地 CLI 的状态。',
            account_added: '已添加。',
            account_added_chat: '已添加，现在可以开始聊天。',
            account_cli_not_installed: 'CLI 还没有安装在这台机器上。',
            account_cli_not_ready: 'CLI 已安装，但还没有准备好。请先完成本地登录或初始化。',
            memory_rules: '记忆规则',
            memory_n_help: '当前会话会保留最近的 N 条原始消息，用户和 assistant 消息都会计数。到大约 2N 时，较早的 N 条原始消息会被压缩成一条 milestone。',
            memory_m_help: '当 milestone 数量达到大约 2M 时，较早的 M 条 milestone 会被压缩成一条 progression。',
            memory_raw_prompt: '原始消息 -> Milestone Prompt',
            memory_progression_prompt: 'Milestone -> Progression Prompt',
            memory_injection_prompt: '记忆注入 Prompt',
            memory_prompt_template: 'Prompt 模板',
            memory_raw_prompt_help: '用于把较早的 N 条原始会话消息压缩成一条 milestone。可用占位符：{{raw_messages}}。',
            memory_progression_prompt_help: '用于把较早的 M 条 milestone 压缩成一条 progression。可用占位符：{{milestones}}。',
            memory_injection_prompt_help: '只有在 agent 缺少共享记忆时才会使用。可用占位符：{{memory_context}} 和 {{current_user_request}}。',
            memory_save_nm: '保存 N / M',
            memory_restore: '恢复默认',
            memory_save: '保存',
            compaction_runtime: '压缩运行时',
            compaction_mode: '模式',
            compaction_mode_account: '已有账户',
            compaction_mode_token: 'Token 模式',
            compaction_mode_help: '使用已连接账户，或直接配置 API Key 模式。',
            compaction_account: '账户',
            compaction_account_help: '使用一个已连接的账户来执行压缩任务。',
            compaction_select_account: '选择一个账户',
            compaction_provider: '提供方',
            compaction_provider_help: '在 Token 模式下选择托管 provider。',
            compaction_model: '模型',
            compaction_model_help: '账户模式下可选，Token 模式下必填。',
            compaction_select_model: '选择一个模型',
            compaction_base_url: 'Base URL',
            compaction_base_url_help: '可选，仅在 provider 需要自定义地址时填写。',
            compaction_api_key: 'API Key',
            compaction_api_key_help: '用于 Token 模式，会被安全保存。',
            compaction_api_key_add: '添加 API Key',
            compaction_api_key_update: '更新 API Key',
            compaction_save: '保存',
            modal_final_send_title: '最终发送稿',
            modal_final_send_help: '这里展示的是实际将发给当前 agent 的内容。',
            modal_final_send_label: '最终内容',
            modal_final_send_placeholder: '最终内容会显示在这里...',
            common_cancel: '取消',
            common_send: '发送',
            create_agent_title: '创建 Agent',
            create_agent_account: '账户',
            create_agent_empty: '还没有账户，先添加一个再创建 agent。',
            create_agent_name: '名称',
            create_agent_description: '描述',
            create_agent_optional: '可选',
            create_agent_add_account: '添加账户',
            create_agent_create: '创建',
            create_agent_created: 'Agent 已创建，现在可以开始聊天。',
            branch_conversation_tooltip: '从这里创建分支窗口',
            branch_conversation_title: '创建分支窗口',
            branch_conversation_help: '是否基于截至当前消息的全部对话历史，分叉创建一个新窗口？新窗口会继承此前的原始消息与压缩记忆，后续对话将独立进行。',
            branch_conversation_confirm: '创建分支',
          },
        };
        const table = dict[language] || dict.en;
        return table[key] || dict.en[key] || key;
      }

      function syncDraftAppearanceFromForm() {
        const windowSkinField = document.querySelector('[name="appearance-window-skin"]');
        const defaultSkinField = document.querySelector('[name="appearance-default-skin"]');
        const windowDensityField = document.querySelector('[name="appearance-window-density"]');
        const defaultDensityField = document.querySelector('[name="appearance-default-density"]');
        const windowFontSizeField = document.querySelector('[name="appearance-window-font-size"]');
        const defaultFontSizeField = document.querySelector('[name="appearance-default-font-size"]');
        const defaultLanguageField = document.querySelector('[name="appearance-default-language"]');
        ui.draftAppearance = {
          ...(ui.draftAppearance || createAppearanceDraft(state.data.appearance)),
          window: {
            skin: windowSkinField instanceof HTMLSelectElement ? windowSkinField.value : ui.draftAppearance?.window?.skin || 'default',
            density: windowDensityField instanceof HTMLSelectElement ? windowDensityField.value : ui.draftAppearance?.window?.density || 'default',
            fontSize: windowFontSizeField instanceof HTMLSelectElement ? windowFontSizeField.value : ui.draftAppearance?.window?.fontSize || 'default',
          },
          defaults: {
            skin: defaultSkinField instanceof HTMLSelectElement ? defaultSkinField.value : ui.draftAppearance?.defaults?.skin || 'dark',
            density: defaultDensityField instanceof HTMLSelectElement ? defaultDensityField.value : ui.draftAppearance?.defaults?.density || 'comfortable',
            fontSize: defaultFontSizeField instanceof HTMLSelectElement ? defaultFontSizeField.value : ui.draftAppearance?.defaults?.fontSize || 'medium',
            language: defaultLanguageField instanceof HTMLSelectElement ? defaultLanguageField.value : ui.draftAppearance?.defaults?.language || 'en',
          },
        };
      }

      function createAgentDraft() {
        const defaultAccount = state.data.accounts.find((account) => account.isDefault) || state.data.accounts[0];
        return { accountId: defaultAccount?.accountId || '', name: '', description: '' };
      }

      function rememberSettingsScroll() {
        if (ui.page !== 'settings') return;
        const section = document.querySelector('.settings-section');
        if (section instanceof HTMLElement) {
          ui.settingsScrollTop = section.scrollTop;
        }
      }

      function getCliProviderMeta(provider) {
        const normalizedProvider = ({
          claude: 'claudecode-cli',
          codex: 'codex-cli',
          copilot: 'copilot-cli',
          gemini: 'gemini-cli',
          opencode: 'opencode-cli',
        }[String(provider || '').trim().toLowerCase()] || provider);
        return (state.data.cliProviders || []).find((item) => item.id === normalizedProvider) || null;
      }

      function getDefaultAccountName(provider, connectionKind = 'cli') {
        const cliMeta = getCliProviderMeta(provider);
        if (cliMeta && connectionKind === 'cli') return cliMeta.defaultAccountName;
        return getProviderDisplayName(provider) + ' Account';
      }

      function getProviderDisplayName(provider) {
        const cliMeta = getCliProviderMeta(provider);
        if (cliMeta) return cliMeta.label;
        return provider ? String(provider) : 'CLI';
      }

      function getConnectionKindDisplayName(connectionKind) {
        if (connectionKind === 'cli') return 'CLI';
        return 'Connection';
      }

      function getAccountTypeDisplayName(provider, connectionKind) {
        if (getCliProviderMeta(provider) && connectionKind === 'cli') return getProviderDisplayName(provider);
        return getProviderDisplayName(provider) + ' ' + getConnectionKindDisplayName(connectionKind);
      }

      function getProviderShortName(provider) {
        const normalized = String(provider || '').trim().toLowerCase();
        if (normalized === 'claude' || normalized === 'claudecode-cli') return 'claude';
        if (normalized === 'codex' || normalized === 'codex-cli') return 'codex';
        if (normalized === 'opencode' || normalized === 'opencode-cli') return 'opencode';
        if (normalized === 'copilot' || normalized === 'copilot-cli') return 'copilot';
        if (normalized === 'gemini' || normalized === 'gemini-cli') return 'gemini';
        const cliMeta = getCliProviderMeta(provider);
        if (cliMeta?.defaultAgentName) {
          return cliMeta.defaultAgentName.replace(/\s+Agent$/i, '').trim().toLowerCase();
        }
        return getProviderDisplayName(provider).replace(/\s+CLI$/i, '').trim().toLowerCase();
      }

      function getAccountById(accountId) {
        return state.data.accounts.find((account) => account.accountId === accountId);
      }

      function getDefaultAgentName(accountId) {
        const account = getAccountById(accountId);
        if (account?.provider) return getProviderShortName(account.provider);
        return 'New Agent';
      }

      function isImageAttachmentPath(path) {
        return /\\.(png|jpe?g|gif|webp|bmp|svg|heic|heif|tiff?)$/i.test(String(path || ''));
      }

      function guessAttachmentKindFromMimeType(mimeType) {
        return String(mimeType || '').toLowerCase().startsWith('image/') ? 'image' : 'file';
      }

      function decodeFileUri(fileUri) {
        try {
          const trimmed = String(fileUri || '').trim();
          if (!trimmed || !trimmed.toLowerCase().startsWith('file://')) return null;
          const url = new URL(trimmed);
          return decodeURIComponent(url.pathname || '');
        } catch {
          return null;
        }
      }

      function readClipboardFileAsAttachment(file) {
        return new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onerror = () => reject(reader.error || new Error('Failed to read pasted attachment.'));
          reader.onload = () => {
            const result = typeof reader.result === 'string' ? reader.result : '';
            const commaIndex = result.indexOf(',');
            if (!result.startsWith('data:') || commaIndex === -1) {
              reject(new Error('Unsupported pasted attachment payload.'));
              return;
            }
            resolve({
              name: file.name || 'pasted-attachment',
              kind: guessAttachmentKindFromMimeType(file.type),
              mimeType: file.type || 'application/octet-stream',
              dataBase64: result.slice(commaIndex + 1),
            });
          };
          reader.readAsDataURL(file);
        });
      }

      function normalizeClipboardUriText(text) {
        return String(text || '')
          .split(/\\r?\\n/)
          .map((entry) => entry.trim())
          .filter((entry) => entry && !entry.startsWith('#'))
          .map((entry) => decodeFileUri(entry))
          .filter((entry) => !!entry)
          .map((entry) => {
            const path = String(entry);
            const name = path.split(/[\\\\/]/).pop() || path;
            return {
              path,
              name,
              kind: isImageAttachmentPath(path) ? 'image' : 'file',
            };
          });
      }

      async function readClipboardAttachmentsViaApi() {
        if (!navigator.clipboard || typeof navigator.clipboard.read !== 'function') {
          return [];
        }
        try {
          const items = await navigator.clipboard.read();
          const attachments = [];
          for (const item of items) {
            for (const type of item.types) {
              const lowerType = String(type || '').toLowerCase();
              if (lowerType.startsWith('image/')) {
                const blob = await item.getType(type);
                const file = new File([blob], 'pasted-image', { type: blob.type || type });
                attachments.push(await readClipboardFileAsAttachment(file));
                continue;
              }
              if (
                lowerType === 'text/uri-list' ||
                lowerType.includes('file-url') ||
                lowerType.includes('public.file-url') ||
                lowerType.endsWith('url')
              ) {
                const blob = await item.getType(type);
                const text = await blob.text();
                attachments.push(...normalizeClipboardUriText(text));
              }
            }
          }
          return attachments;
        } catch {
          return [];
        }
      }

      function getComposerPayload() {
        const textarea = document.querySelector('.composer textarea[name="message"]');
        const rawContent = textarea instanceof HTMLTextAreaElement
          ? textarea.value.trim()
          : String(ui.composerText || '').trim();
        const attachments = Array.isArray(ui.composerAttachments) ? ui.composerAttachments : [];
        return { rawContent, attachments };
      }

      function resetComposerAfterSend() {
        const textarea = document.querySelector('.composer textarea[name="message"]');
        ui.slashQuery = '';
        ui.slashIndex = 0;
        ui.slashMenuPinned = false;
        ui.composerText = '';
        ui.composerAttachments = [];
        ui.composerSelectionStart = 0;
        ui.composerSelectionEnd = 0;
        if (textarea instanceof HTMLTextAreaElement) {
          textarea.value = '';
        }
      }

      function resetFinalSendPreview() {
        ui.finalSendPreview = {
          loading: false,
          rawContent: '',
          draftContent: '',
          positionX: null,
          positionY: null,
        };
        ui.finalSendPreviewDrag = null;
      }

      function applyFinalSendPreviewPosition() {
        const dialog = document.querySelector('.final-send-dialog-window');
        if (!(dialog instanceof HTMLElement)) return;
        const { positionX, positionY } = ui.finalSendPreview || {};
        if (typeof positionX === 'number' && typeof positionY === 'number') {
          dialog.style.left = positionX + 'px';
          dialog.style.top = positionY + 'px';
          dialog.style.transform = 'none';
          return;
        }
        dialog.style.left = '50%';
        dialog.style.top = '50%';
        dialog.style.transform = 'translate(-50%, -50%)';
      }

      function openFinalSendPreview() {
        const { rawContent, attachments } = getComposerPayload();
        if (!rawContent && attachments.length === 0) return;
        if (!state.data.currentAgentId) {
          showToast('Create or switch to an agent before previewing the final message.', 'error');
          return;
        }
        const currentAgent = getCurrentAgent();
        const currentAccount = getCurrentAgentAccount();
        if (
          currentAgent &&
          currentAccount &&
          currentAccount.connectionKind === 'cli' &&
          currentAccount.cliStatus !== 'installed_authenticated'
        ) {
          const detail = getCliStatusDetail(currentAccount.provider, currentAccount.cliStatus);
          appendInlineSystemMessage(detail);
          showToast(detail, 'error');
          render();
          return;
        }
        ui.finalSendPreview = {
          loading: true,
          rawContent,
          draftContent: '',
          positionX: null,
          positionY: null,
        };
        ui.modal = 'finalSendPreview';
        render();
        post('chat/buildFinalSendPreview', {
          content: rawContent,
          attachments: attachments.map((attachment) => ({
            path: attachment.path,
            name: attachment.name,
            kind: attachment.kind,
          })),
        });
      }

      function getUserMessageDisplayContent(message) {
        const displayContent = typeof message?.meta?.displayContent === 'string'
          ? message.meta.displayContent
          : '';
        return displayContent || message.content;
      }

      function getUserMessageAttachments(message) {
        const attachments = message?.meta?.attachments;
        return Array.isArray(attachments) ? attachments.filter((item) => item?.path && item?.name) : [];
      }

      function appendOptimisticUserMessage(rawContent, attachments) {
        ui.optimisticMessages = [
          ...(ui.optimisticMessages || []),
          {
            id: -Date.now(),
            windowId: state.data.currentWindowId,
            role: 'user',
            kind: 'chat',
            content: rawContent,
            timestamp: new Date().toISOString(),
            meta: {
              displayContent: rawContent,
              attachments: attachments.map((attachment) => ({
                path: attachment.path,
                name: attachment.name,
                kind: attachment.kind,
              })),
            },
          },
        ];
      }

      function setData(next) {
        rememberSettingsScroll();
        ui.responseElapsedByMessageId = ui.responseElapsedByMessageId || {};
        const previousWindowId = state.data.currentWindowId;
        const previousMessageIds = new Set(state.data.messages.map((message) => message.id));
        const completedInstanceId = ui.streamingInstanceId || ui.awaitingInstanceId || null;
        const finalizedElapsedMs = Number(ui.responseStartedAt || 0) > 0
          ? Math.max(0, Date.now() - Number(ui.responseStartedAt || 0))
          : 0;
        const nextAssistantCount = ui.awaitingInstanceId
          ? next.messages.filter(
              (message) =>
                message.role === 'assistant' &&
                message.instanceId === ui.awaitingInstanceId
            ).length
          : 0;
        const hasStreamedAssistantMessage = ui.streamingInstanceId
          ? next.messages.some(
              (message) =>
                message.role === 'assistant' &&
                message.instanceId === ui.streamingInstanceId
            )
          : false;
        state.data = next;
        ui.optimisticMessages = [];
        if (next.initialScrollMode === 'bottom') {
          ui.pendingMessagesScrollMode = 'bottom';
          ui.pendingMessagesScrollTop = null;
        }
        if (next.currentWindowId !== previousWindowId) {
          ui.composerText = '';
          ui.composerAttachments = [];
          ui.composerSelectionStart = 0;
          ui.composerSelectionEnd = 0;
          ui.pendingMessagesScrollMode = 'bottom';
          ui.pendingMessagesScrollTop = null;
          ui.slashQuery = '';
          ui.slashIndex = 0;
          ui.slashMenuPinned = false;
        }
        if (hasStreamedAssistantMessage) {
          if (completedInstanceId && finalizedElapsedMs > 0) {
            const completedMessage = next.messages
              .filter(
                (message) =>
                  message.role === 'assistant' &&
                  message.instanceId === completedInstanceId &&
                  !previousMessageIds.has(message.id)
              )
              .slice(-1)[0];
            if (completedMessage) {
              ui.responseElapsedByMessageId[completedMessage.id] = finalizedElapsedMs;
            }
          }
          ui.streamingText = '';
          ui.streamingInstanceId = null;
          ui.runtimeStatuses = [];
          ui.awaitingReply = false;
          ui.awaitingInstanceId = null;
          ui.awaitingAssistantCount = 0;
          resetResponseElapsed();
        } else if (
          ui.awaitingReply &&
          ui.awaitingInstanceId &&
          nextAssistantCount > ui.awaitingAssistantCount
        ) {
          if (completedInstanceId && finalizedElapsedMs > 0) {
            const completedMessage = next.messages
              .filter(
                (message) =>
                  message.role === 'assistant' &&
                  message.instanceId === completedInstanceId &&
                  !previousMessageIds.has(message.id)
              )
              .slice(-1)[0];
            if (completedMessage) {
              ui.responseElapsedByMessageId[completedMessage.id] = finalizedElapsedMs;
            }
          }
          ui.awaitingReply = false;
          ui.awaitingInstanceId = null;
          ui.awaitingAssistantCount = 0;
          resetResponseElapsed();
        }
        const hasCurrentDraftAccount = next.accounts.some((account) => account.accountId === ui.draftAgent.accountId);
        if (!hasCurrentDraftAccount) {
          ui.draftAgent = createAgentDraft();
        } else if (!ui.draftAgent.accountId && next.accounts.length > 0) {
          ui.draftAgent = {
            ...ui.draftAgent,
            accountId: (next.accounts.find((account) => account.isDefault) || next.accounts[0]).accountId,
          };
        }
        if (ui.modal !== 'editCompressionProfile') {
          ui.draftPrimaryProfile = createPrimaryProfileDraft(next.memory.primaryProfile);
        } else if (!ui.draftPrimaryProfile) {
          ui.draftPrimaryProfile = createPrimaryProfileDraft(next.memory.primaryProfile);
        }
        ui.draftProgressionCompression = createProgressionCompressionDraft(next.memory.progressionCompression);
        ui.draftInjectionTemplate = createInjectionDraft(next.memory.config.memoryInjection);
        ui.draftCompactionRuntime = createCompactionRuntimeDraft(next.memory.compactionRuntime);
        ui.draftAppearance = createAppearanceDraft(next.appearance);
        if (ui.modal !== 'renameConversation') {
          ui.draftConversationTitle = next.snapshot.title ?? '';
        }
        syncOverlayIndex();
        render();
      }

      function post(type, payload = {}) {
        vscode.postMessage({ type, payload });
      }

      function focusComposerSoon() {
        ui.shouldFocusComposer = true;
      }

      function clearComposerImeJustFinishedSoon() {
        if (ui.composerImeResetTimer) {
          clearTimeout(ui.composerImeResetTimer);
        }
        ui.composerImeResetTimer = setTimeout(() => {
          ui.composerImeJustFinished = false;
          ui.composerImeResetTimer = null;
        }, 0);
      }

${CONVERSATION_TAB_OVERLAY_HELPERS}

      function showToast(message, tone = 'info') {
        if (ui.toastTimer) {
          clearTimeout(ui.toastTimer);
        }
        ui.toast = { message, tone };
        ui.toastTimer = setTimeout(() => {
          ui.toast = null;
          ui.toastTimer = null;
          render();
        }, 2200);
      }

      function getSlashCommands() {
        return [
          {
            command: '/create',
            detail: 'Open a new conversation tab',
            hint: 'New tab',
            run() {
              ui.slashQuery = '';
              post('conversation/create', {});
            },
          },
          {
            command: '/resume',
            detail: 'Open or reveal a saved conversation tab',
            hint: 'Saved chats',
            run() {
              ui.slashQuery = '';
              openOverlay('resume');
            },
          },
          {
            command: '/switch',
            detail: 'Switch to another agent',
            hint: 'Agents',
            run() {
              ui.slashQuery = '';
              openOverlay('agents');
            },
          },
          {
            command: '/accounts',
            detail: 'Open Settings → Accounts',
            hint: 'Settings',
            run() {
              ui.slashQuery = '';
              ui.page = 'settings';
              ui.settingsSection = 'accounts';
            },
          },
          {
            command: '/appearance',
            detail: 'Open Settings → Appearance',
            hint: 'Settings',
            run() {
              ui.slashQuery = '';
              ui.page = 'settings';
              ui.settingsSection = 'appearance';
            },
          },
          {
            command: '/memory',
            detail: 'Open Settings → Memory',
            hint: 'Settings',
            run() {
              ui.slashQuery = '';
              ui.page = 'settings';
              ui.settingsSection = 'memory';
            },
          },
          {
            command: '/compaction',
            detail: 'Open Settings → Compaction',
            hint: 'Settings',
            run() {
              ui.slashQuery = '';
              ui.page = 'settings';
              ui.settingsSection = 'compaction';
            },
          },
        ];
      }

      function getFilteredSlashCommands() {
        const query = (ui.slashQuery || '').toLowerCase();
        return getSlashCommands().filter((item) => item.command.toLowerCase().startsWith(query));
      }

      function updateSlashQueryFromComposer(target) {
        const value = target.value || '';
        const previousQuery = ui.slashQuery || '';
        const previousItems = getFilteredSlashCommands().map((item) => item.command).join('|');
        const previousIndex = ui.slashIndex;
        ui.composerSelectionStart = target.selectionStart ?? value.length;
        ui.composerSelectionEnd = target.selectionEnd ?? value.length;
        if (value.startsWith('/') && !value.includes('\\n')) {
          ui.slashMenuPinned = false;
          ui.slashQuery = value.trim();
          const items = getFilteredSlashCommands();
          ui.slashIndex = items.length === 0 ? 0 : Math.min(ui.slashIndex, items.length - 1);
        } else if (ui.slashMenuPinned) {
          ui.slashQuery = '';
          const items = getFilteredSlashCommands();
          ui.slashIndex = items.length === 0 ? 0 : Math.min(ui.slashIndex, items.length - 1);
        } else {
          ui.slashQuery = '';
          ui.slashIndex = 0;
        }
        const nextItems = getFilteredSlashCommands().map((item) => item.command).join('|');
        return (
          previousQuery !== ui.slashQuery ||
          previousItems !== nextItems ||
          previousIndex !== ui.slashIndex
        );
      }

      function executeSlashCommand(item) {
        if (!item) return;
        const textarea = document.querySelector('.composer textarea[name="message"]');
        if (textarea instanceof HTMLTextAreaElement) {
          textarea.value = '';
        }
        ui.composerText = '';
        ui.composerSelectionStart = 0;
        ui.composerSelectionEnd = 0;
        ui.slashMenuPinned = false;
        ui.slashQuery = '';
        ui.slashIndex = 0;
        item.run();
        render();
      }

      function openSlashMenuFromToolbar() {
        ui.slashMenuPinned = true;
        ui.slashQuery = '';
        ui.slashIndex = 0;
        focusComposerSoon();
        render();
      }

      function isReplyInFlight() {
        return Boolean(ui.awaitingReply || ui.streamingText || ui.runtimeStatuses.length > 0);
      }

      function insertComposerNewline(target) {
        const start = target.selectionStart ?? target.value.length;
        const end = target.selectionEnd ?? target.value.length;
        const nextValue = target.value.slice(0, start) + '\\n' + target.value.slice(end);
        target.value = nextValue;
        ui.composerText = nextValue;
        updateSlashQueryFromComposer(target);
        autosizeComposer();
        requestAnimationFrame(() => {
          const position = start + 1;
          target.setSelectionRange(position, position);
        });
      }

      function autosizeComposer() {
        const textarea = document.querySelector('.composer textarea[name="message"]');
        if (!(textarea instanceof HTMLTextAreaElement)) return;
        textarea.style.height = '40px';
        textarea.style.height = Math.min(textarea.scrollHeight, 132) + 'px';
      }

      function clearSettingsNotice() {
        if (ui.settingsNoticeTimer) {
          clearTimeout(ui.settingsNoticeTimer);
          ui.settingsNoticeTimer = null;
        }
        ui.settingsNotice = null;
      }

      function setSettingsNotice(message, tone = 'info', section = ui.settingsSection) {
        clearSettingsNotice();
        ui.settingsNotice = { message, tone, section };
        ui.settingsNoticeTimer = setTimeout(() => {
          ui.settingsNotice = null;
          ui.settingsNoticeTimer = null;
          render();
        }, 2200);
      }

      function appendInlineSystemMessage(content) {
        const text = String(content || '').trim();
        if (!text) return;
        const last = ui.inlineSystemMessages[ui.inlineSystemMessages.length - 1];
        if (last?.content === text) return;
        ui.inlineSystemMessages = [
          ...ui.inlineSystemMessages,
          { id: Date.now() + Math.random(), content: text },
        ].slice(-6);
      }

      function h(strings, ...values) {
        return strings.reduce((acc, part, index) => acc + part + (values[index] ?? ''), '');
      }

      function showFatalError(prefix, error) {
        const message =
          error instanceof Error
            ? error.stack || error.message
            : typeof error === 'string'
              ? error
              : JSON.stringify(error, null, 2);
        const root = document.getElementById('app');
        if (!root) return;
        root.innerHTML = '<div class="fatal-error">' + escapeHtml(prefix + '\\n\\n' + message) + '</div>';
      }

      window.addEventListener('error', (event) => {
        showFatalError('VS Plugin conversation tab frontend crashed.', event.error || event.message);
      });

      window.addEventListener('unhandledrejection', (event) => {
        showFatalError('VS Plugin conversation tab frontend rejected a promise.', event.reason);
      });

      function escapeHtml(value) {
        return String(value ?? '')
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;')
          .replace(/'/g, '&#39;');
      }

      function focusSelector(selector, options = {}) {
        requestAnimationFrame(() => {
          const element = document.querySelector(selector);
          if (!(element instanceof HTMLElement)) return;
          element.focus();
          if (
            options.cursorEnd &&
            (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement)
          ) {
            const length = element.value.length;
            element.setSelectionRange(length, length);
          }
        });
      }

      function syncFocusAfterRender() {
        const messagesEl = document.querySelector('.messages');
        if (messagesEl instanceof HTMLElement) {
          if (ui.pendingMessagesScrollMode === 'restore') {
            messagesEl.scrollTop = Number(ui.pendingMessagesScrollTop || 0);
          } else {
            messagesEl.scrollTop = messagesEl.scrollHeight;
          }
          ui.pendingMessagesScrollMode = null;
          ui.pendingMessagesScrollTop = null;
        }
        autosizeComposer();
        if (ui.modal === 'createAgent') {
          focusSelector('[name="agent-name"]');
          return;
        }
        if (ui.modal === 'editAgent') {
          focusSelector('[name="edit-agent-name"]', { cursorEnd: true });
          return;
        }
        if (ui.inlineConversationTitleEditing) {
          focusSelector('[name="conversation-title-inline-input"]', { cursorEnd: true });
          return;
        }
        if (ui.modal === 'renameConversation') {
          focusSelector('[name="conversation-title-input"]', { cursorEnd: true });
          return;
        }
        if (ui.modal === 'editAccount') {
          focusSelector('[name="account-name"]', { cursorEnd: true });
          return;
        }
        if (ui.modal === 'editCompressionProfile') {
          focusSelector('[name="compression-profile-name"]', { cursorEnd: true });
          return;
        }
        if (ui.modal === 'editCompactionApiKey') {
          focusSelector('[name="compaction-runtime-api-key"]', { cursorEnd: true });
          return;
        }
        if (ui.modal === 'finalSendPreview') {
          focusSelector('[name="final-send-preview-editor"]', { cursorEnd: true });
          applyFinalSendPreviewPosition();
          return;
        }
        if (ui.modal === 'branchConversation') {
          focusSelector(ui.confirmChoice === 'yes' ? '[data-action="branch-conversation-confirm"]' : '[data-action="close-modal"]');
          return;
        }
        if (
          ui.modal === 'deleteConversation' ||
          ui.modal === 'deleteCompressionProfile' ||
          ui.modal === 'deleteAgent' ||
          ui.modal === 'deleteAccount' ||
          ui.modal === 'restoreTemplate' ||
          ui.modal === 'branchConversation'
        ) {
          focusSelector(ui.confirmChoice === 'yes' ? '.active-choice.danger' : '.active-choice');
          return;
        }
        if (ui.overlay !== 'none') {
          if (ui.conversationMenu) {
            return;
          }
          focusSelector('[data-overlay-focus="true"]');
          return;
        }
        if (ui.page === 'chat') {
          requestAnimationFrame(() => {
            const textarea = document.querySelector('.composer textarea[name="message"]');
            if (!(textarea instanceof HTMLTextAreaElement)) return;
            textarea.focus();
            const start = Math.min(ui.composerSelectionStart ?? textarea.value.length, textarea.value.length);
            const end = Math.min(ui.composerSelectionEnd ?? start, textarea.value.length);
            textarea.setSelectionRange(start, end);
          });
        }
      }

      function closeModalState() {
        if (ui.modal === 'finalSendPreview') {
          resetFinalSendPreview();
        }
        ui.modal = 'none';
        ui.deleteAccountId = null;
        ui.deleteWindowId = null;
        ui.deleteProfileId = null;
        ui.deleteAgentId = null;
        ui.restoreTemplateTarget = null;
        ui.renameWindowId = null;
        ui.branchMessageId = null;
        ui.branchSourceInstanceId = null;
        ui.confirmChoice = 'no';
        ui.draftCompactionApiKey = '';
      }

      function applyRestoreTemplate(target) {
        if (target === 'rawToMilestone') {
          const promptTemplate = state.data.memory.defaults.rawToMilestonePromptTemplate;
          ui.draftPrimaryProfile = {
            ...(ui.draftPrimaryProfile || {}),
            promptTemplate,
          };
          const current = state.data.memory.primaryProfile;
          post('memory/savePrimaryProfile', {
            name: current.name,
            model: current.model,
            skillId: current.skillId,
            promptTemplate,
            provider: current.provider,
            baseUrl: current.baseUrl,
            apiKey: current.apiKey,
          });
          setSettingsNotice('Raw → milestone prompt restored to default.', 'success');
          showToast('Raw → milestone prompt restored.', 'success');
          return;
        }
        if (target === 'milestoneToProgression') {
          const promptTemplate = state.data.memory.defaults.milestoneToProgressionPromptTemplate;
          ui.draftProgressionCompression = {
            ...(ui.draftProgressionCompression || {}),
            promptTemplate,
          };
          const current = state.data.memory.progressionCompression;
          post('memory/saveProgressionCompression', {
            model: state.data.memory.compactionRuntime.model,
            skillId: current.skillId,
            promptTemplate,
            provider: state.data.memory.compactionRuntime.provider,
            baseUrl: state.data.memory.compactionRuntime.baseUrl,
            apiKey: state.data.memory.compactionRuntime.apiKey,
          });
          setSettingsNotice('Milestone → progression prompt restored to default.', 'success');
          showToast('Milestone → progression prompt restored.', 'success');
          return;
        }
        if (target === 'memoryInjection') {
          const promptTemplate = state.data.memory.defaults.memoryInjectionPromptTemplate;
          ui.draftInjectionTemplate = {
            ...(ui.draftInjectionTemplate || {}),
            promptTemplate,
          };
          post('memory/saveInjectionTemplate', { promptTemplate });
          setSettingsNotice('Memory injection template restored to default.', 'success');
          showToast('Memory injection template restored.', 'success');
        }
      }

      function syncDraftAccountFromForm() {
        const providerField = document.querySelector('[name="account-provider"]');
        const nameField = document.querySelector('[name="account-name"]');
        const descriptionField = document.querySelector('[name="account-description"]');
          ui.draftAccount = {
            ...ui.draftAccount,
            provider: providerField instanceof HTMLSelectElement ? providerField.value : ui.draftAccount.provider,
            displayName: nameField instanceof HTMLInputElement ? nameField.value : ui.draftAccount.displayName,
            credentialValue: '',
          description: descriptionField instanceof HTMLTextAreaElement ? descriptionField.value : ui.draftAccount.description,
        };
      }

      function syncDraftCompactionRuntimeFromForm() {
        const targetTypeField = document.querySelector('[name="compaction-target-type"]');
        const accountIdField = document.querySelector('[name="compaction-account-id"]');
        const modelField = document.querySelector('[name="compaction-model"]');
        const providerField = document.querySelector('[name="compaction-provider"]');
        const baseUrlField = document.querySelector('[name="compaction-base-url"]');
        const disableThinkingField = document.querySelector('[name="compaction-disable-thinking"]');
        const customModelField = document.querySelector('[name="compaction-model-custom"]');
        const selectedModel =
          modelField instanceof HTMLSelectElement
            ? (customModelField instanceof HTMLInputElement && customModelField.value.trim()
                ? customModelField.value
                : modelField.value)
            : modelField instanceof HTMLInputElement
              ? modelField.value
              : ui.draftCompactionRuntime?.model || '';
        const selectedTargetType =
          targetTypeField instanceof HTMLSelectElement
            ? targetTypeField.value
            : ui.draftCompactionRuntime?.targetType || 'direct';
        ui.draftCompactionRuntime = {
          ...(ui.draftCompactionRuntime || {}),
          targetType: selectedTargetType,
          accountId: accountIdField instanceof HTMLSelectElement ? accountIdField.value : ui.draftCompactionRuntime?.accountId || '',
          model: selectedTargetType === 'direct' ? selectedModel : getFallbackCompactionModel(),
          provider: providerField instanceof HTMLSelectElement ? providerField.value : ui.draftCompactionRuntime?.provider || 'openai',
          baseUrl: baseUrlField instanceof HTMLInputElement ? baseUrlField.value : ui.draftCompactionRuntime?.baseUrl || '',
          apiKey: '',
          hasDirectApiKey: Boolean(ui.draftCompactionRuntime?.hasDirectApiKey),
          disableThinking: disableThinkingField instanceof HTMLInputElement ? disableThinkingField.checked : Boolean(ui.draftCompactionRuntime?.disableThinking),
        };
      }

      function getDefaultCompactionModel(provider) {
        const options = typeof getCompactionModelOptions === 'function' ? getCompactionModelOptions(provider) : [];
        return options[0] || '';
      }

      function getFallbackCompactionModel() {
        return state.data.memory.compactionRuntime?.model || 'default-cheap-model';
      }

      function submitComposerMessage(finalContentOverride) {
        const { rawContent, attachments } = getComposerPayload();
        if (isReplyInFlight()) {
          showToast('Wait for the current reply to finish, or stop it first.', 'info');
          return;
        }
        if (!rawContent && attachments.length === 0) return;
        if (!state.data.currentAgentId) {
          showToast('Create or switch to an agent before sending a message.', 'error');
          return;
        }
        const currentAgent = getCurrentAgent();
        const currentAccount = getCurrentAgentAccount();
        if (
          currentAgent &&
          currentAccount &&
          currentAccount.connectionKind === 'cli' &&
          currentAccount.cliStatus !== 'installed_authenticated'
        ) {
          const detail = getCliStatusDetail(currentAccount.provider, currentAccount.cliStatus);
          appendInlineSystemMessage(detail);
          showToast(detail, 'error');
          render();
          return;
        }
        ui.runtimeStatuses = [];
        ui.awaitingReply = true;
        ui.awaitingInstanceId = state.data.currentAgentId;
        ui.awaitingAssistantCount = state.data.messages.filter(
          (message) =>
            message.role === 'assistant' &&
            message.instanceId === state.data.currentAgentId
        ).length;
        ui.responseStartedAt = Date.now();
        startResponseElapsedTimer();
        post('chat/sendMessage', {
          content: rawContent,
          displayContent: rawContent,
          finalContent: typeof finalContentOverride === 'string' ? finalContentOverride : undefined,
          attachments: attachments.map((attachment) => ({
            path: attachment.path,
            name: attachment.name,
            kind: attachment.kind,
          })),
        });
        appendOptimisticUserMessage(rawContent, attachments);
        resetComposerAfterSend();
        closeModalState();
        render();
      }

      function submitCurrentModal() {
        if (ui.modal === 'finalSendPreview') {
          if (ui.finalSendPreview.loading) {
            return;
          }
          submitComposerMessage(String(ui.finalSendPreview?.draftContent || ''));
          return;
        }
        if (ui.modal === 'createAgent') {
          const d = ui.draftAgent;
          const accountSelect = document.querySelector('[name="agent-account"]');
          const selectedAccountId = accountSelect instanceof HTMLSelectElement ? accountSelect.value : d.accountId;
          const selectedAccount = getAccountById(selectedAccountId);
          if (!selectedAccount) {
            showToast('Add an account before creating an agent.', 'error');
            return;
          }
          if (
            selectedAccount.connectionKind === 'cli' &&
            selectedAccount.cliStatus !== 'installed_authenticated'
          ) {
            showToast(getCliStatusLabel(selectedAccount.cliStatus) + '. Fix the CLI connection before creating an agent.', 'error');
            return;
          }
          const nameField = document.querySelector('[name="agent-name"]');
          const name =
            (nameField instanceof HTMLInputElement ? nameField.value.trim() : '') ||
            getDefaultAgentName(selectedAccount.accountId);
          const descField = document.querySelector('[name="agent-description"]');
          const description = descField instanceof HTMLTextAreaElement ? descField.value : '';
          if (selectedAccount.connectionKind === 'cli') {
            // Check CLI before creating — result handled via message event
            post('cli/check', { provider: selectedAccount.provider });
            ui._pendingCliCreate = {
              name,
              description,
              provider: selectedAccount.provider,
              accountId: selectedAccount.accountId,
            };
            ui.modal = 'none';
            showToast('Checking ' + getAccountTypeDisplayName(selectedAccount.provider, selectedAccount.connectionKind) + '...', 'info');
            render();
            return;
          }
          post('agent/create', {
            name,
            connectionKind: selectedAccount.connectionKind || 'cli',
            accountId: selectedAccount.accountId,
            description,
          });
          ui.modal = 'none';
          showToast(t('create_agent_created'), 'success');
          render();
          return;
        }
        if (ui.modal === 'editAgent') {
          const name = document.querySelector('[name="edit-agent-name"]').value.trim();
          const description = document.querySelector('[name="edit-agent-description"]').value;
          if (!name) {
            showToast('Agent name is required.', 'error');
            return;
          }
          post('agent/update', {
            instanceId: ui.draftAgentEdit.instanceId,
            name,
            description,
          });
          ui.modal = 'none';
          showToast('Agent updated.', 'success');
          render();
          return;
        }
        if (ui.modal === 'renameConversation') {
          const title = document.querySelector('[name="conversation-title-input"]').value.trim();
          if (!title) {
            showToast('Conversation title is required.', 'error');
            return;
          }
          post('conversation/rename', {
            windowId: ui.renameWindowId || state.data.currentWindowId,
            title,
          });
          showToast('Conversation renamed.', 'success');
          ui.modal = 'none';
          ui.renameWindowId = null;
          render();
          return;
        }
        if (ui.modal === 'branchConversation') {
          if (!ui.branchMessageId) {
            showToast('Branch point is missing.', 'error');
            return;
          }
          post('conversation/branchFromMessage', {
            messageId: ui.branchMessageId,
            instanceId: ui.branchSourceInstanceId || undefined,
          });
          showToast('Branch window created.', 'success');
          closeModalState();
          render();
          return;
        }
        if (ui.modal === 'editAccount') {
          syncDraftAccountFromForm();
          const accountId = ui.draftAccount.accountId;
          const provider = ui.draftAccount.provider;
          const connectionKind = 'cli';
          const displayName = ui.draftAccount.displayName.trim() || getDefaultAccountName(provider, connectionKind);
          const description = ui.draftAccount.description;
          post('account/save', { accountId, provider, connectionKind, displayName, credentialValue: '', description });
          ui.modal = 'none';
          const providerName = getAccountTypeDisplayName(provider, connectionKind);
          setSettingsNotice(
            accountId
              ? providerName + ' account updated.'
              : providerName + ' account connected.',
            'success'
          );
          showToast(
            accountId
              ? providerName + ' account updated.'
              : providerName + ' account connected.',
            'success'
          );
          render();
          return;
        }
        if (ui.modal === 'editCompressionProfile') {
          const profileId = ui.draftCompressionProfile.profileId;
          const name = document.querySelector('[name="compression-profile-name"]').value.trim();
          const model = document.querySelector('[name="compression-profile-model"]').value.trim();
          const skillId = document.querySelector('[name="compression-profile-skill-id"]').value;
          const provider = document.querySelector('[name="compression-profile-provider"]').value;
          const baseUrl = document.querySelector('[name="compression-profile-base-url"]').value;
          const apiKey = document.querySelector('[name="compression-profile-api-key"]').value;
          const promptTemplate = document.querySelector('[name="compression-profile-prompt-template"]').value;
          if (!name) {
            showToast('Compression profile name is required.', 'error');
            return;
          }
          if (!model) {
            showToast('Compression model is required.', 'error');
            return;
          }
          post('memory/saveProfile', { profileId, name, model, skillId, provider, baseUrl, apiKey, promptTemplate });
          ui.modal = 'none';
          setSettingsNotice(profileId ? 'Compression profile updated.' : 'Compression profile created.', 'success');
          showToast(profileId ? 'Compression profile updated.' : 'Compression profile created.', 'success');
          render();
        }
      }
${CONVERSATION_TAB_CHAT_HELPERS}

      function renderAgentOverlay() {
        const agents = state.data.snapshot.agents;
        return h\`
          <div class="overlay \${ui.overlay === 'agents' ? 'open' : ''}">
            <div class="overlay-header">Agents</div>
            <div class="overlay-subheader">\${agents.length} available • ↑ ↓ to move, Enter to switch, Esc to close</div>
            <div class="overlay-body">
              \${agents.length === 0 ? '<div class="empty">No agents in this conversation yet.</div>' : agents.map((agent) => h\`
                <button class="sidebar-item \${state.data.currentAgentId === agent.instanceId ? 'active' : ''} \${getOverlayItems()[ui.overlayIndex]?.type === 'agent' && getOverlayItems()[ui.overlayIndex]?.id === agent.instanceId ? 'active' : ''}" data-action="select-agent" data-instance-id="\${escapeHtml(agent.instanceId)}" \${getOverlayItems()[ui.overlayIndex]?.type === 'agent' && getOverlayItems()[ui.overlayIndex]?.id === agent.instanceId ? 'data-overlay-focus="true"' : ''}>
                  <div class="name"><span class="provider-icon">\${escapeHtml(providerInitial(agent.provider))}</span>\${escapeHtml(agent.displayName || agent.roleLabel)}</div>
                  <div class="detail">\${escapeHtml(agent.accountName || agent.provider)} • \${escapeHtml(getAgentStatusLabel(agent))}\${state.data.currentAgentId === agent.instanceId ? ' • Current agent' : ''}</div>
                  \${agent.description ? h\`<div class="detail">\${escapeHtml(agent.description)}</div>\` : ''}
                </button>
              \`).join('')}
              <button class="sidebar-item \${getOverlayItems()[ui.overlayIndex]?.type === 'create-agent' ? 'active' : ''}" data-action="open-create-agent" \${getOverlayItems()[ui.overlayIndex]?.type === 'create-agent' ? 'data-overlay-focus="true"' : ''}>
                <div class="name">+ Create New Agent</div>
              </button>
            </div>
          </div>
        \`;
      }

      function renderResumeOverlay() {
        const conversations = state.data.resumeConversations;
        const pinnedConversations = conversations.filter((conversation) => conversation.pinned);
        const regularConversations = conversations.filter((conversation) => !conversation.pinned);
        const renderConversationButton = (conversation) => h\`
          <button class="sidebar-item conversation-item \${state.data.currentWindowId === conversation.windowId ? 'current' : ''} \${getOverlayItems()[ui.overlayIndex]?.type === 'conversation' && getOverlayItems()[ui.overlayIndex]?.id === conversation.windowId ? 'focus' : ''}" data-action="select-conversation" data-window-id="\${escapeHtml(conversation.windowId)}" \${getOverlayItems()[ui.overlayIndex]?.type === 'conversation' && getOverlayItems()[ui.overlayIndex]?.id === conversation.windowId ? 'data-overlay-focus="true"' : ''}>
            <div class="name">\${escapeHtml(conversation.title)}</div>
            <div class="detail">\${state.data.currentWindowId === conversation.windowId ? 'Already open in this tab' : ''}\${state.data.currentWindowId === conversation.windowId && conversation.lastMessagePreview ? ' • ' : ''}\${escapeHtml(conversation.lastMessagePreview || '')}</div>
          </button>
        \`;
        return h\`
          <div class="overlay \${ui.overlay === 'resume' ? 'open' : ''}">
            <div class="overlay-header">Saved Conversations</div>
            <div class="overlay-subheader">\${conversations.length} saved • ↑ ↓ to move, Enter to open, Right click for more</div>
            <div class="overlay-body resume-overlay-body">
              \${conversations.length === 0 ? '<div class="empty">No conversations yet. Start a new one below.</div>' : ''}
              \${pinnedConversations.length > 0 ? h\`
                <div class="overlay-group-label">Pinned</div>
                \${pinnedConversations.map(renderConversationButton).join('')}
              \` : ''}
              \${regularConversations.length > 0 ? h\`
                <div class="overlay-group-label">\${pinnedConversations.length > 0 ? 'Recent' : 'Conversations'}</div>
                \${regularConversations.map(renderConversationButton).join('')}
              \` : ''}
              <button class="sidebar-item \${getOverlayItems()[ui.overlayIndex]?.type === 'create-conversation' ? 'active' : ''}" data-action="create-conversation" \${getOverlayItems()[ui.overlayIndex]?.type === 'create-conversation' ? 'data-overlay-focus="true"' : ''}>
                <div class="name">+ New Conversation Tab</div>
                <div class="detail">Open a fresh conversation tab.</div>
              </button>
            </div>
            \${ui.conversationMenu ? h\`
              <div class="overlay-context-menu" style="left:\${ui.conversationMenu.x}px; top:\${ui.conversationMenu.y}px;">
                <button type="button" class="overlay-context-item" data-action="rename-overlay-conversation" data-window-id="\${escapeHtml(ui.conversationMenu.windowId)}">Rename</button>
                <button type="button" class="overlay-context-item" data-action="toggle-pin-conversation" data-window-id="\${escapeHtml(ui.conversationMenu.windowId)}" data-pinned="\${ui.conversationMenu.pinned ? 'true' : 'false'}">\${ui.conversationMenu.pinned ? 'UnPin' : 'Pin'}</button>
                <button type="button" class="overlay-context-item destructive" data-action="delete-overlay-conversation" data-window-id="\${escapeHtml(ui.conversationMenu.windowId)}">Delete</button>
              </div>
            \` : ''}
          </div>
        \`;
      }

      function renderChatPage() {
        const currentAgent = getCurrentAgent();
        const currentAccount = getCurrentAgentAccount();
        const currentAgentCliIssue =
          currentAgent &&
          currentAccount &&
          currentAccount.connectionKind === 'cli' &&
          currentAccount.cliStatus !== 'installed_authenticated'
            ? {
                title: getCliStatusLabel(currentAccount.cliStatus),
                detail: getCliStatusDetail(currentAccount.provider, currentAccount.cliStatus),
              }
            : null;
        const composerPlaceholder = currentAgent
          ? currentAgentCliIssue
            ? currentAgentCliIssue.title + ' — fix the local CLI setup first…'
            : 'Message ' + (currentAgent.displayName || currentAgent.roleLabel) + '…'
          : state.data.accounts.length > 0
            ? 'Create an agent or choose a default account in Settings…'
            : 'Add an account in Settings first…';
        const slashItems = getFilteredSlashCommands();
        const replyInFlight = isReplyInFlight();
        const showSlashMenu = (ui.slashQuery || ui.slashMenuPinned) && slashItems.length > 0;
        const attachments = Array.isArray(ui.composerAttachments) ? ui.composerAttachments : [];
        return h\`
          <div class="chat-page">
            <div class="messages">
              \${renderMessages()}
            </div>
            <form class="composer" data-action="send-message">
              <div class="composer-main">
                \${showSlashMenu ? h\`
                  <div class="slash-menu">
                    \${slashItems.map((item, index) => h\`
                      <button type="button" class="slash-item \${ui.slashIndex === index ? 'active' : ''}" data-action="select-slash-command" data-command="\${escapeHtml(item.command)}">
                        <span class="slash-item-text">
                          <span class="slash-item-command">\${escapeHtml(item.command)}</span>
                          <span class="slash-item-detail">\${escapeHtml(item.detail)}</span>
                        </span>
                      </button>
                    \`).join('')}
                  </div>
                \` : ''}
                <div class="composer-shell">
                  \${attachments.length > 0 ? h\`
                    <div class="composer-attachments">
                      \${attachments.map((attachment, index) => h\`
                        <div class="attachment-chip">
                          <span class="attachment-chip-kind">\${escapeHtml(attachment.kind)}</span>
                          <span class="attachment-chip-name">\${escapeHtml(attachment.name)}</span>
                          <button type="button" class="attachment-chip-remove" data-action="remove-composer-attachment" data-attachment-index="\${index}" aria-label="Remove attachment">×</button>
                        </div>
                      \`).join('')}
                    </div>
                  \` : ''}
                  <textarea name="message" placeholder="\${escapeHtml(composerPlaceholder)}">\${escapeHtml(ui.composerText)}</textarea>
                  <div class="composer-toolbar">
                    <div class="composer-toolbar-left">
                      <button type="button" class="composer-tool-button" data-action="open-attachment-picker" aria-label="Attach local files or images">
                        <svg class="composer-tool-icon" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                          <path d="M8 3v10M3 8h10" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
                        </svg>
                      </button>
                      <button type="button" class="composer-tool-button" data-action="open-slash-menu" aria-label="Open quick commands">
                        <svg class="composer-tool-icon" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                          <rect x="2.2" y="2.2" width="11.6" height="11.6" rx="2.2" stroke="currentColor" stroke-width="1.3"/>
                          <path d="M6 5.5h4M5.5 8h5M6.5 10.5h3" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>
                        </svg>
                      </button>
                      <button type="button" class="composer-tool-button" data-action="open-final-send-preview" aria-label="Preview final send draft">
                        <svg class="composer-tool-icon" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                          <path d="M1.8 8s2.4-4 6.2-4 6.2 4 6.2 4-2.4 4-6.2 4S1.8 8 1.8 8Z" stroke="currentColor" stroke-width="1.2"/>
                          <circle cx="8" cy="8" r="1.9" stroke="currentColor" stroke-width="1.2"/>
                        </svg>
                      </button>
                    </div>
                    <div class="composer-toolbar-right">
                      \${replyInFlight
                        ? h\`<button type="button" class="composer-submit" aria-label="Stop response" data-action="stop-message"><span class="send-icon">■</span></button>\`
                        : h\`<button type="submit" class="composer-submit" aria-label="Send message" \${currentAgent && !currentAgentCliIssue ? '' : 'disabled'}><span class="send-icon">↑</span></button>\`}
                    </div>
                  </div>
                </div>
              </div>
            </form>
          </div>
        \`;
      }

${CONVERSATION_TAB_SETTINGS_HELPERS}

${CONVERSATION_TAB_MODAL_HELPERS}

${CONVERSATION_TAB_SHELL_HELPERS}

      function render() {
        const currentAgent = state.data.snapshot.agents.find((agent) => agent.instanceId === state.data.currentAgentId) || state.data.snapshot.agents[0];
        const currentAgentName = currentAgent
          ? (currentAgent.displayName || currentAgent.roleLabel)
          : state.data.accounts.length > 0
            ? 'Choose Agent'
            : 'Add Account';
        const currentProvider = currentAgent?.provider || state.data.accounts[0]?.provider || 'claudecode-cli';
        applyAppearance();
        const root = document.getElementById('app');
        root.innerHTML = renderAppShell(currentAgentName, currentProvider);
        if (ui.page === 'settings') {
          requestAnimationFrame(() => {
            const section = document.querySelector('.settings-section');
            if (section instanceof HTMLElement) {
              section.scrollTop = ui.settingsScrollTop;
            }
          });
        }
        if (ui.overlay === 'resume') {
          requestAnimationFrame(() => {
            const overlayBody = document.querySelector('.resume-overlay-body');
            if (overlayBody instanceof HTMLElement) {
              overlayBody.scrollTop = ui.overlayScrollTop;
            }
          });
        }
        if (ui.shouldFocusComposer && ui.page === 'chat' && ui.overlay === 'none' && ui.modal === 'none') {
          requestAnimationFrame(() => {
            const composer = document.querySelector('.composer textarea[name="message"]');
            if (composer instanceof HTMLTextAreaElement) {
              composer.focus();
              const valueLength = composer.value.length;
              composer.setSelectionRange(valueLength, valueLength);
            }
            ui.shouldFocusComposer = false;
          });
        } else {
          ui.shouldFocusComposer = false;
        }
        syncFocusAfterRender();
      }

      document.addEventListener('click', (event) => {
        const rawTarget = event.target;
        if (!(rawTarget instanceof Element)) return;
        const target = rawTarget.closest('[data-action]');
        if (
          ui.conversationMenu &&
          !rawTarget.closest('.overlay-context-menu') &&
          !rawTarget.closest('[data-action="select-conversation"]')
        ) {
          closeConversationMenu();
          render();
          if (!target) return;
        }
        if (
          ui.accountAddMenuOpen &&
          !rawTarget.closest('.settings-add-anchor') &&
          !rawTarget.closest('[data-action="toggle-add-account-menu"]')
        ) {
          ui.accountAddMenuOpen = false;
          render();
          if (!target) return;
        }
        if (
          ui.overlay !== 'none' &&
          ui.modal === 'none' &&
          rawTarget.closest('.chat-page') &&
          !rawTarget.closest('.overlay') &&
          !rawTarget.closest('[data-action="toggle-agents"]')
        ) {
          closeOverlay();
          render();
          if (!target) return;
        }
        if (!target) return;
        const action = target.getAttribute('data-action');
        if (action === 'toggle-agents') {
          if (ui.overlay === 'agents') {
            closeOverlay();
          } else {
            openOverlay('agents');
          }
          render();
          return;
        }
        if (action === 'toggle-resume') {
          if (ui.overlay === 'resume') {
            closeOverlay();
          } else {
            openOverlay('resume');
          }
          render();
          return;
        }
        if (action === 'open-settings') {
          ui.page = ui.page === 'settings' ? 'chat' : 'settings';
          closeOverlay();
          render();
          return;
        }
        if (action === 'open-new-conversation') {
          post('conversation/create', {});
          closeOverlay();
          render();
          return;
        }
        if (action === 'open-attachment-picker') {
          post('chat/pickAttachments');
          return;
        }
        if (action === 'open-slash-menu') {
          openSlashMenuFromToolbar();
          return;
        }
        if (action === 'open-final-send-preview') {
          openFinalSendPreview();
          return;
        }
        if (action === 'open-branch-conversation') {
          const messageId = Number(target.getAttribute('data-message-id'));
          if (!Number.isInteger(messageId) || messageId <= 0) {
            showToast('Unable to determine the branch point.', 'error');
            return;
          }
          ui.branchMessageId = messageId;
          ui.branchSourceInstanceId = target.getAttribute('data-instance-id') || null;
          ui.confirmChoice = 'yes';
          ui.modal = 'branchConversation';
          render();
          return;
        }
        if (action === 'open-message-attachment') {
          const path = target.getAttribute('data-attachment-path');
          if (path) {
            post('chat/openAttachment', { path });
          }
          return;
        }
        if (action === 'remove-composer-attachment') {
          const attachmentIndex = Number(target.getAttribute('data-attachment-index'));
          if (Number.isInteger(attachmentIndex) && attachmentIndex >= 0) {
            ui.composerAttachments = ui.composerAttachments.filter((_, index) => index !== attachmentIndex);
            render();
          }
          return;
        }
        if (action === 'stop-message') {
          post('chat/stopMessage');
          return;
        }
        if (action === 'select-slash-command') {
          const command = target.getAttribute('data-command');
          const item = getSlashCommands().find((entry) => entry.command === command);
          executeSlashCommand(item);
          return;
        }
        if (action === 'begin-inline-rename-conversation') {
          return;
        }
        if (
          ui.inlineConversationTitleEditing &&
          !rawTarget.closest('[name="conversation-title-inline-input"]')
        ) {
          submitInlineConversationRename();
          render();
          return;
        }
        if (action === 'show-settings-accounts') {
          clearSettingsNotice();
          ui.settingsSection = 'accounts';
          render();
          return;
        }
        if (action === 'show-settings-appearance') {
          clearSettingsNotice();
          ui.draftAppearance = createAppearanceDraft(state.data.appearance);
          ui.settingsSection = 'appearance';
          render();
          return;
        }
        if (action === 'show-settings-memory') {
          clearSettingsNotice();
          ui.settingsSection = 'memory';
          render();
          return;
        }
        if (action === 'show-settings-compaction') {
          clearSettingsNotice();
          ui.draftCompactionRuntime = createCompactionRuntimeDraft(state.data.memory.compactionRuntime);
          ui.settingsSection = 'compaction';
          render();
          return;
        }
        if (action === 'select-agent') {
          post('agent/select', { instanceId: target.getAttribute('data-instance-id') });
          closeOverlay();
          render();
          return;
        }
        if (action === 'open-create-agent') {
          ui.draftAgent = createAgentDraft();
          ui.modal = 'createAgent';
          closeOverlay();
          render();
          return;
        }
        if (action === 'open-settings-accounts') {
          ui.modal = 'none';
          ui.page = 'settings';
          ui.settingsSection = 'accounts';
          render();
          return;
        }
        if (action === 'open-edit-agent') {
          const instanceId = target.getAttribute('data-instance-id');
          const agent = state.data.snapshot.agents.find((item) => item.instanceId === instanceId);
          if (agent) {
            ui.draftAgentEdit = {
              instanceId: agent.instanceId,
              name: agent.displayName || agent.roleLabel,
              description: agent.description || '',
            };
            ui.modal = 'editAgent';
            showToast('Edit current agent.');
            render();
          }
          return;
        }
        if (action === 'open-delete-agent') {
          ui.deleteAgentId = ui.draftAgentEdit.instanceId;
          ui.confirmChoice = 'no';
          ui.modal = 'deleteAgent';
          render();
          return;
        }
        if (action === 'select-conversation') {
          const windowId = target.getAttribute('data-window-id');
          post('conversation/select', { windowId });
          const conversation = state.data.resumeConversations.find((item) => item.windowId === windowId);
          if (conversation) {
            showToast(\`Opened \${conversation.title}.\`, 'success');
          }
          closeConversationMenu();
          closeOverlay();
          render();
          return;
        }
        if (action === 'rename-overlay-conversation') {
          ui.renameWindowId = target.getAttribute('data-window-id');
          const conversation = state.data.resumeConversations.find((item) => item.windowId === ui.renameWindowId);
          ui.draftConversationTitle = conversation?.title || '';
          closeConversationMenu();
          ui.modal = 'renameConversation';
          render();
          return;
        }
        if (action === 'toggle-pin-conversation') {
          const windowId = target.getAttribute('data-window-id');
          const pinned = target.getAttribute('data-pinned') === 'true';
          post('conversation/pin', { windowId, pinned: !pinned });
          showToast(pinned ? 'Conversation unpinned.' : 'Conversation pinned.', 'success');
          closeConversationMenu();
          return;
        }
        if (action === 'delete-overlay-conversation') {
          ui.deleteWindowId = target.getAttribute('data-window-id');
          ui.confirmChoice = 'no';
          closeConversationMenu();
          ui.modal = 'deleteConversation';
          render();
          return;
        }
        if (action === 'create-conversation') {
          post('conversation/create', {});
          closeConversationMenu();
          closeOverlay();
          render();
          return;
        }
        if (action === 'close-modal') {
          closeModalState();
          render();
          return;
        }
        if (action === 'submit-final-send-preview') {
          submitCurrentModal();
          return;
        }
        if (action === 'branch-conversation-confirm') {
          submitCurrentModal();
          return;
        }
        if (action === 'set-default-account') {
          post('account/setDefault', { accountId: target.getAttribute('data-account-id') });
          setSettingsNotice('Default account updated.', 'success');
          showToast('Default account updated.', 'success');
          return;
        }
        if (action === 'toggle-add-account-menu') {
          ui.accountAddMenuOpen = !ui.accountAddMenuOpen;
          render();
          return;
        }
        if (action === 'add-account-provider') {
          const provider = target.getAttribute('data-provider');
          if (!provider) {
            return;
          }
          ui.accountAddMenuOpen = false;
          ui._pendingCliAccount = {
            provider,
            connectionKind: 'cli',
            displayName: getDefaultAccountName(provider, 'cli'),
            description: '',
          };
          showToast('Checking ' + getProviderDisplayName(provider) + '...', 'info');
          render();
          post('cli/check', { provider });
          return;
        }
        if (action === 'delete-account') {
          ui.deleteAccountId = target.getAttribute('data-account-id');
          ui.confirmChoice = 'no';
          ui.modal = 'deleteAccount';
          render();
          return;
        }
        if (action === 'delete-account-confirm') {
          post('account/delete', { accountId: ui.deleteAccountId });
          setSettingsNotice('Account deleted.', 'success');
          showToast('Account deleted.', 'success');
          ui.modal = 'none';
          ui.deleteAccountId = null;
          ui.confirmChoice = 'no';
          return;
        }
        if (action === 'edit-account') {
          const accountId = target.getAttribute('data-account-id');
          const account = state.data.accounts.find((item) => item.accountId === accountId);
          if (account) {
            ui.draftAccount = {
              accountId: account.accountId,
              provider: account.provider,
              connectionKind: 'cli',
              displayName: account.displayName,
              credentialKind: account.credentialKind,
              credentialValue: '',
              description: account.description || '',
            };
            ui.modal = 'editAccount';
            render();
          }
          return;
        }
        if (action === 'open-add-account') {
          ui.accountAddMenuOpen = true;
          render();
          return;
        }
        if (action === 'connection-cancel') {
          ui.page = 'settings';
          ui.settingsSection = 'accounts';
          ui.connectionFlow = null;
          render();
          return;
        }
        if (action === 'connection-retry-cli') {
          const flow = ui.connectionFlow;
          if (flow?.connectionKind === 'cli' && flow.provider) {
            ui._pendingCliAccount = {
              provider: flow.provider,
              connectionKind: flow.connectionKind,
              displayName: flow.displayName || getDefaultAccountName(flow.provider, flow.connectionKind),
              description: '',
            };
            ui.connectionFlow = {
              ...flow,
              step: 1,
              messages: [
                ...flow.messages,
                { role: 'system', content: 'Re-checking your local ' + getAccountTypeDisplayName(flow.provider, flow.connectionKind) + ' setup…' },
              ],
            };
            render();
            post('cli/check', { provider: flow.provider });
          }
          return;
        }
        if (action === 'connection-select-provider') {
          const provider = target.getAttribute('data-provider');
          const connectionKind = target.getAttribute('data-connection-kind') || 'cli';
          const providerLabel = getAccountTypeDisplayName(provider, connectionKind);
          const displayName = getDefaultAccountName(provider, connectionKind);
          ui.connectionFlow = {
            ...ui.connectionFlow,
            step: 1,
            provider,
            connectionKind,
            displayName,
            messages: [
              ...ui.connectionFlow.messages,
              { role: 'user', content: providerLabel },
              { role: 'system', content: 'Checking your local ' + providerLabel + ' setup…' },
            ],
          };
          ui._pendingCliAccount = {
            provider,
            connectionKind,
            displayName,
            description: '',
          };
          render();
          post('cli/check', { provider });
          return;
        }
        if (action === 'account-provider-changed') {
          const providerField = document.querySelector('[name="account-provider"]');
          const nextProvider = providerField instanceof HTMLSelectElement ? providerField.value : ui.draftAccount.provider;
          const previousDefault = getDefaultAccountName(ui.draftAccount.provider, ui.draftAccount.connectionKind);
          syncDraftAccountFromForm();
          if (!ui.draftAccount.accountId) {
            const trimmedName = ui.draftAccount.displayName.trim();
            if (!trimmedName || trimmedName === previousDefault) {
              ui.draftAccount.displayName = getDefaultAccountName(nextProvider, ui.draftAccount.connectionKind);
            }
          }
          render();
          return;
        }
        if (action === 'jump-to-settings-accounts') {
          ui.modal = 'none';
          ui.page = 'settings';
          ui.settingsSection = 'accounts';
          showToast('Add an account before creating an agent.', 'info');
          render();
          return;
        }
        if (action === 'save-memory-settings') {
          const historyRawBatchSize = Number(document.querySelector('[name="memory-n"]').value);
          const progressionCompactionThreshold = Number(document.querySelector('[name="memory-m"]').value);
          if (!Number.isInteger(historyRawBatchSize) || historyRawBatchSize <= 0) {
            showToast('Memory N must be a positive integer.', 'error');
            return;
          }
          if (!Number.isInteger(progressionCompactionThreshold) || progressionCompactionThreshold <= 0) {
            showToast('Memory M must be a positive integer.', 'error');
            return;
          }
          post('memory/updateSettings', { historyRawBatchSize, progressionCompactionThreshold });
          setSettingsNotice('Memory batching updated.', 'success');
          showToast('Memory batching updated.', 'success');
          return;
        }
        if (action === 'save-appearance') {
          syncDraftAppearanceFromForm();
          const windowDraft = ui.draftAppearance?.window || {};
          const defaultDraft = ui.draftAppearance?.defaults || {};
          post('appearance/saveWindow', {
            skin: windowDraft.skin === 'default' ? undefined : windowDraft.skin,
            density: windowDraft.density === 'default' ? undefined : windowDraft.density,
            fontSize: windowDraft.fontSize === 'default' ? undefined : windowDraft.fontSize,
          });
          post('appearance/saveDefaults', {
            skin: defaultDraft.skin,
            density: defaultDraft.density,
            fontSize: defaultDraft.fontSize,
            language: defaultDraft.language,
          });
          setSettingsNotice('Appearance updated.', 'success');
          showToast('Appearance updated.', 'success');
          return;
        }
        if (action === 'save-primary-profile') {
          const promptTemplate = document.querySelector('[name="profile-prompt"]').value;
          const current = state.data.memory.primaryProfile;
          post('memory/savePrimaryProfile', {
            name: current.name,
            model: current.model,
            skillId: current.skillId,
            promptTemplate,
            provider: current.provider,
            baseUrl: current.baseUrl,
            apiKey: current.apiKey,
          });
          setSettingsNotice('Raw → milestone prompt saved.', 'success');
          showToast('Raw → milestone prompt saved.', 'success');
          return;
        }
        if (action === 'restore-primary-profile-default') {
          ui.restoreTemplateTarget = 'rawToMilestone';
          ui.confirmChoice = 'no';
          ui.modal = 'restoreTemplate';
          render();
          return;
        }
        if (action === 'save-progression-compression') {
          const promptTemplate = document.querySelector('[name="progression-prompt"]').value;
          const current = state.data.memory.progressionCompression;
          post('memory/saveProgressionCompression', {
            model: state.data.memory.compactionRuntime.model,
            skillId: current.skillId,
            promptTemplate,
            provider: state.data.memory.compactionRuntime.provider,
            baseUrl: state.data.memory.compactionRuntime.baseUrl,
            apiKey: state.data.memory.compactionRuntime.apiKey,
          });
          setSettingsNotice('Milestone → progression prompt saved.', 'success');
          showToast('Milestone → progression prompt saved.', 'success');
          return;
        }
        if (action === 'restore-progression-prompt-default') {
          ui.restoreTemplateTarget = 'milestoneToProgression';
          ui.confirmChoice = 'no';
          ui.modal = 'restoreTemplate';
          render();
          return;
        }
        if (action === 'save-memory-injection') {
          const promptTemplate = document.querySelector('[name="memory-injection-prompt"]').value;
          post('memory/saveInjectionTemplate', { promptTemplate });
          setSettingsNotice('Memory injection template saved.', 'success');
          showToast('Memory injection template saved.', 'success');
          return;
        }
        if (action === 'restore-memory-injection-default') {
          ui.restoreTemplateTarget = 'memoryInjection';
          ui.confirmChoice = 'no';
          ui.modal = 'restoreTemplate';
          render();
          return;
        }
        if (action === 'restore-template-confirm') {
          applyRestoreTemplate(ui.restoreTemplateTarget);
          ui.modal = 'none';
          ui.restoreTemplateTarget = null;
          ui.confirmChoice = 'no';
          render();
          return;
        }
        if (action === 'save-compaction-runtime') {
          syncDraftCompactionRuntimeFromForm();
          const targetType = ui.draftCompactionRuntime.targetType;
          const model = targetType === 'direct'
            ? ui.draftCompactionRuntime.model.trim()
            : getFallbackCompactionModel();
          const accountId = ui.draftCompactionRuntime.accountId;
          const provider = ui.draftCompactionRuntime.provider;
          const baseUrl = ui.draftCompactionRuntime.baseUrl;
          if (targetType === 'direct' && !model) {
            showToast('Compaction model is required.', 'error');
            return;
          }
          if (targetType === 'account' && !accountId) {
            showToast(t('compaction_select_account'), 'error');
            return;
          }
          if (targetType === 'direct' && !provider) {
            showToast('Select a provider for compaction.', 'error');
            return;
          }
          if (targetType === 'direct' && !ui.draftCompactionRuntime.hasDirectApiKey) {
            ui.modal = 'editCompactionApiKey';
            render();
            return;
          }
          post('memory/saveCompactionRuntime', { targetType, accountId, model, provider, baseUrl, disableThinking: ui.draftCompactionRuntime.disableThinking });
          setSettingsNotice('Compaction runtime saved.', 'success');
          showToast('Compaction runtime saved.', 'success');
          return;
        }
        if (action === 'open-compaction-api-key') {
          syncDraftCompactionRuntimeFromForm();
          ui.modal = 'editCompactionApiKey';
          render();
          return;
        }
        if (action === 'save-compaction-api-key') {
          syncDraftCompactionRuntimeFromForm();
          const apiKeyField = document.querySelector('[name="compaction-runtime-api-key"]');
          const apiKey = apiKeyField instanceof HTMLInputElement ? apiKeyField.value.trim() : '';
          if (!apiKey) {
            showToast('API key is required.', 'error');
            return;
          }
          post('memory/saveCompactionRuntime', {
            targetType: 'direct',
            model: ui.draftCompactionRuntime.model.trim(),
            provider: ui.draftCompactionRuntime.provider,
            baseUrl: ui.draftCompactionRuntime.baseUrl,
            apiKey,
            disableThinking: ui.draftCompactionRuntime.disableThinking,
          });
          ui.draftCompactionRuntime = {
            ...ui.draftCompactionRuntime,
            hasDirectApiKey: true,
          };
          ui.modal = 'none';
          ui.draftCompactionApiKey = '';
          setSettingsNotice('Compaction runtime saved.', 'success');
          showToast('Compaction runtime saved.', 'success');
          render();
          return;
        }
        if (action === 'open-add-profile') {
          ui.draftCompressionProfile = { profileId: undefined, name: '', model: '', skillId: '', promptTemplate: '', provider: '', baseUrl: '', apiKey: '' };
          ui.modal = 'editCompressionProfile';
          showToast('Create a compression profile.');
          render();
          return;
        }
        if (action === 'edit-profile') {
          const profileId = target.getAttribute('data-profile-id');
          const profile = state.data.memory.profiles.find((item) => item.profileId === profileId);
          if (profile) {
            ui.draftCompressionProfile = {
              profileId: profile.profileId,
              name: profile.name,
              model: profile.model,
              skillId: profile.skillId,
              promptTemplate: profile.promptTemplate || '',
              provider: profile.provider || '',
              baseUrl: profile.baseUrl || '',
              apiKey: profile.apiKey || '',
            };
            ui.modal = 'editCompressionProfile';
            render();
          }
          return;
        }
        if (action === 'set-primary-profile') {
          post('memory/setPrimaryProfile', { profileId: target.getAttribute('data-profile-id') });
          setSettingsNotice('Primary compression profile updated.', 'success');
          showToast('Primary compression profile updated.', 'success');
          return;
        }
        if (action === 'open-delete-profile') {
          ui.deleteProfileId = target.getAttribute('data-profile-id');
          ui.confirmChoice = 'no';
          ui.modal = 'deleteCompressionProfile';
          render();
          return;
        }
        if (action === 'save-compression-profile-submit') {
          submitCurrentModal();
          return;
        }
        if (action === 'delete-compression-profile-confirm') {
          post('memory/deleteProfile', { profileId: ui.deleteProfileId });
          ui.modal = 'none';
          ui.deleteProfileId = null;
          ui.confirmChoice = 'no';
          setSettingsNotice('Compression profile deleted.', 'success');
          showToast('Compression profile deleted.', 'success');
          return;
        }
        if (action === 'create-agent-submit') {
          submitCurrentModal();
          return;
        }
        if (action === 'save-account-submit') {
          submitCurrentModal();
          return;
        }
        if (action === 'save-agent-edit-submit') {
          submitCurrentModal();
          return;
        }
        if (action === 'delete-conversation-confirm') {
          post('conversation/delete', { windowId: ui.deleteWindowId });
          showToast('Conversation deleted.', 'success');
          ui.modal = 'none';
          ui.deleteWindowId = null;
          ui.confirmChoice = 'no';
          return;
        }
        if (action === 'delete-agent-confirm') {
          post('agent/delete', { instanceId: ui.deleteAgentId });
          showToast('Agent deleted.', 'success');
          ui.modal = 'none';
          ui.deleteAgentId = null;
          ui.confirmChoice = 'no';
          return;
        }
        if (action === 'rename-conversation-submit') {
          submitCurrentModal();
          return;
        }
      });

      document.addEventListener('keydown', (event) => {
        if (event.isComposing || event.keyCode === 229) {
          return;
        }
        const target = event.target;
        const isInlineConversationTitleTarget =
          target instanceof HTMLInputElement &&
          target.matches('[name="conversation-title-inline-input"]');
        if (isInlineConversationTitleTarget) {
          if (event.key === 'Enter') {
            event.preventDefault();
            submitInlineConversationRename();
            return;
          }
          if (event.key === 'Escape') {
            event.preventDefault();
            cancelInlineConversationRename();
            render();
            return;
          }
        }
        if (event.key === 'Escape') {
          if (ui.modal !== 'none') {
            closeModalState();
            focusComposerSoon();
            render();
            return;
          }
          if (ui.slashMenuPinned || ui.slashQuery) {
            ui.slashMenuPinned = false;
            ui.slashQuery = '';
            ui.slashIndex = 0;
            focusComposerSoon();
            render();
            return;
          }
          if (ui.conversationMenu) {
            closeConversationMenu();
            focusComposerSoon();
            render();
            return;
          }
          if (ui.overlay !== 'none') {
            closeOverlay();
            focusComposerSoon();
            render();
            return;
          }
          if (ui.page === 'settings') {
            ui.page = 'chat';
            focusComposerSoon();
            render();
            return;
          }
        }
        if (
          ui.modal === 'deleteConversation' ||
          ui.modal === 'deleteCompressionProfile' ||
          ui.modal === 'deleteAgent' ||
          ui.modal === 'deleteAccount' ||
          ui.modal === 'restoreTemplate'
        ) {
          if (event.key === 'ArrowLeft' || event.key === 'ArrowRight' || event.key === 'Tab') {
            event.preventDefault();
            ui.confirmChoice = ui.confirmChoice === 'no' ? 'yes' : 'no';
            render();
            return;
          }
          if (event.key === 'Enter') {
            event.preventDefault();
            if (ui.confirmChoice === 'yes') {
              if (ui.modal === 'deleteConversation') {
                post('conversation/delete', { windowId: ui.deleteWindowId });
                showToast('Conversation deleted.', 'success');
                ui.deleteWindowId = null;
              } else if (ui.modal === 'deleteAccount') {
                post('account/delete', { accountId: ui.deleteAccountId });
                showToast('Account deleted.', 'success');
                ui.deleteAccountId = null;
              } else if (ui.modal === 'deleteAgent') {
                post('agent/delete', { instanceId: ui.deleteAgentId });
                showToast('Agent deleted.', 'success');
                ui.deleteAgentId = null;
              } else if (ui.modal === 'restoreTemplate') {
                applyRestoreTemplate(ui.restoreTemplateTarget);
                ui.restoreTemplateTarget = null;
              } else if (ui.modal === 'branchConversation') {
                if (ui.branchMessageId) {
                  post('conversation/branchFromMessage', {
                    messageId: ui.branchMessageId,
                    instanceId: ui.branchSourceInstanceId || undefined,
                  });
                  showToast('Branch window created.', 'success');
                }
                ui.branchMessageId = null;
                ui.branchSourceInstanceId = null;
              } else {
                post('memory/deleteProfile', { profileId: ui.deleteProfileId });
                showToast('Compression profile deleted.', 'success');
                ui.deleteProfileId = null;
              }
            }
            ui.modal = 'none';
            ui.confirmChoice = 'no';
            render();
            return;
          }
        }
        if (
          event.key === 'Enter' &&
          ui.modal !== 'none' &&
          ui.modal !== 'deleteConversation' &&
          ui.modal !== 'deleteCompressionProfile' &&
          ui.modal !== 'deleteAgent' &&
          ui.modal !== 'deleteAccount' &&
          ui.modal !== 'branchConversation'
        ) {
          const target = event.target;
          if (
            ui.modal === 'finalSendPreview' &&
            target instanceof HTMLTextAreaElement &&
            target.matches('[name="final-send-preview-editor"]')
          ) {
            if (event.shiftKey || event.metaKey || event.ctrlKey) {
              return;
            }
            event.preventDefault();
            submitCurrentModal();
            return;
          }
          if (target instanceof HTMLTextAreaElement && !event.metaKey && !event.ctrlKey) {
            return;
          }
          event.preventDefault();
          submitCurrentModal();
          return;
        }
        const isComposerTarget =
          target instanceof HTMLTextAreaElement &&
          target.matches('.composer textarea[name="message"]');
        if (ui.composerImeJustFinished && event.key !== 'Enter') {
          ui.composerImeJustFinished = false;
        }
        const slashItems = ui.slashQuery ? getFilteredSlashCommands() : [];
        const slashCandidates = (ui.slashQuery || ui.slashMenuPinned) ? getFilteredSlashCommands() : [];
        const slashMenuActive =
          ui.page === 'chat' &&
          ui.modal === 'none' &&
          ui.overlay === 'none' &&
          slashCandidates.length > 0;
        if (event.key === 'Enter' && (ui.composerImeActive || ui.composerImeJustFinished)) {
          event.preventDefault();
          return;
        }
        if (slashMenuActive) {
          if (event.key === 'ArrowDown') {
            event.preventDefault();
            ui.slashIndex = (ui.slashIndex + 1) % slashCandidates.length;
            render();
            return;
          }
          if (event.key === 'ArrowUp') {
            event.preventDefault();
            ui.slashIndex = (ui.slashIndex - 1 + slashCandidates.length) % slashCandidates.length;
            render();
            return;
          }
          if (event.key === 'Enter' && !event.shiftKey && !event.metaKey && !event.ctrlKey) {
            event.preventDefault();
            executeSlashCommand(slashCandidates[ui.slashIndex] || slashCandidates[0]);
            return;
          }
        }
        if (
          isComposerTarget &&
          event.key === 'Enter' &&
          event.metaKey
        ) {
          event.preventDefault();
          insertComposerNewline(target);
          return;
        }
        if (
          event.key === 'Enter' &&
          ui.modal === 'none' &&
          isComposerTarget &&
          !event.shiftKey
        ) {
          event.preventDefault();
          submitComposerMessage();
          return;
        }
        if (ui.overlay !== 'none' && ui.modal === 'none') {
          const items = getOverlayItems();
          if (items.length > 0 && event.key === 'ArrowDown') {
            event.preventDefault();
            closeConversationMenu();
            ui.overlayIndex = (ui.overlayIndex + 1) % items.length;
            render();
            return;
          }
          if (items.length > 0 && event.key === 'ArrowUp') {
            event.preventDefault();
            closeConversationMenu();
            ui.overlayIndex = (ui.overlayIndex - 1 + items.length) % items.length;
            render();
            return;
          }
          if (event.key === 'Enter') {
            event.preventDefault();
            closeConversationMenu();
            activateOverlayItem();
            return;
          }
        }
        if (event.key === 'Delete' && ui.overlay === 'resume') {
          const current = getOverlayItems()[ui.overlayIndex];
          if (current?.type === 'conversation') {
            ui.deleteWindowId = current.id;
            ui.confirmChoice = 'no';
            ui.modal = 'deleteConversation';
            render();
          }
        }
      });

      document.addEventListener('change', (event) => {
        const target = event.target;
        if (!(target instanceof HTMLElement)) return;
        const action = target.getAttribute('data-action');
        if (action === 'account-provider-changed') {
          syncDraftAccountFromForm();
          render();
          return;
        }
        if (action === 'agent-account-changed') {
          const previousDefault = getDefaultAgentName(ui.draftAgent.accountId);
          const accountField = document.querySelector('[name="agent-account"]');
          const nextAccountId = accountField instanceof HTMLSelectElement ? accountField.value : ui.draftAgent.accountId;
          const trimmedName = String(ui.draftAgent.name || '').trim();
          ui.draftAgent.accountId = nextAccountId;
          if (!trimmedName || trimmedName === previousDefault) {
            ui.draftAgent.name = '';
          }
          render();
          return;
        }
        if (action === 'compaction-target-type-changed') {
          const previousTargetType = ui.draftCompactionRuntime?.targetType || 'direct';
          syncDraftCompactionRuntimeFromForm();
          if (ui.draftCompactionRuntime.targetType === 'account' && previousTargetType !== 'account') {
            ui.draftCompactionRuntime.accountId = '';
          }
          if (ui.draftCompactionRuntime.targetType === 'direct' && !ui.draftCompactionRuntime.model) {
            ui.draftCompactionRuntime.model = getDefaultCompactionModel(ui.draftCompactionRuntime.provider);
          }
          render();
          return;
        }
        if (action === 'compaction-provider-changed') {
          syncDraftCompactionRuntimeFromForm();
          ui.draftCompactionRuntime.model = getDefaultCompactionModel(ui.draftCompactionRuntime.provider);
          render();
          return;
        }
        if (action === 'compaction-model-changed') {
          syncDraftCompactionRuntimeFromForm();
          render();
          return;
        }
        if (target.matches(
          '[name="appearance-window-skin"], [name="appearance-default-skin"], [name="appearance-window-density"], [name="appearance-default-density"], [name="appearance-window-font-size"], [name="appearance-default-font-size"], [name="appearance-default-language"]'
        )) {
          syncDraftAppearanceFromForm();
          render();
        }
      });

      document.addEventListener('input', (event) => {
        const target = event.target;
        if (
          target instanceof HTMLInputElement &&
          target.matches('[name="conversation-title-inline-input"]')
        ) {
          ui.draftConversationTitle = target.value;
          return;
        }
        if (
          target instanceof HTMLTextAreaElement &&
          target.matches('.composer textarea[name="message"]')
        ) {
          ui.composerText = target.value;
          const shouldRender = updateSlashQueryFromComposer(target);
          autosizeComposer();
          if (shouldRender) {
            render();
          }
          return;
        }
        if (
          target instanceof HTMLTextAreaElement &&
          target.matches('[name="final-send-preview-editor"]')
        ) {
          ui.finalSendPreview.draftContent = target.value;
          return;
        }
      });

      document.addEventListener('mousedown', (event) => {
        const target = event.target;
        if (!(target instanceof Element)) return;
        const handle = target.closest('[data-final-send-drag-handle="true"]');
        if (!handle || ui.modal !== 'finalSendPreview') return;
        const dialog = document.querySelector('.final-send-dialog-window');
        if (!(dialog instanceof HTMLElement)) return;
        const rect = dialog.getBoundingClientRect();
        ui.finalSendPreview.positionX = rect.left;
        ui.finalSendPreview.positionY = rect.top;
        ui.finalSendPreviewDrag = {
          offsetX: event.clientX - rect.left,
          offsetY: event.clientY - rect.top,
        };
        applyFinalSendPreviewPosition();
        event.preventDefault();
      });

      document.addEventListener('mousemove', (event) => {
        if (!ui.finalSendPreviewDrag || ui.modal !== 'finalSendPreview') return;
        ui.finalSendPreview.positionX = Math.max(12, event.clientX - ui.finalSendPreviewDrag.offsetX);
        ui.finalSendPreview.positionY = Math.max(12, event.clientY - ui.finalSendPreviewDrag.offsetY);
        applyFinalSendPreviewPosition();
      });

      document.addEventListener('mouseup', () => {
        if (!ui.finalSendPreviewDrag) return;
        ui.finalSendPreviewDrag = null;
      });

      document.addEventListener('paste', async (event) => {
        const target = event.target;
        if (
          !(target instanceof HTMLTextAreaElement) ||
          !target.matches('.composer textarea[name="message"]')
        ) {
          return;
        }
        const clipboard = event.clipboardData;
        if (!clipboard) {
          return;
        }
        const beforeValue = target.value;
        const selectionStart = target.selectionStart;
        const selectionEnd = target.selectionEnd;
        const uriAttachments = normalizeClipboardUriText(clipboard.getData('text/uri-list'));
        const files = Array.from(clipboard.files || []);
        if (uriAttachments.length === 0 && files.length === 0) {
          setTimeout(async () => {
            const attachments = await readClipboardAttachmentsViaApi();
            if (attachments.length === 0) {
              return;
            }
            target.value = beforeValue;
            target.setSelectionRange(selectionStart, selectionEnd);
            ui.composerText = beforeValue;
            const shouldRender = updateSlashQueryFromComposer(target);
            autosizeComposer();
            if (shouldRender) {
              render();
            }
            post('chat/importPastedAttachments', { attachments });
          }, 0);
          return;
        }
        event.preventDefault();
        try {
          const fileAttachments = await Promise.all(files.map((file) => readClipboardFileAsAttachment(file)));
          const attachments = [...uriAttachments, ...fileAttachments];
          if (attachments.length === 0) {
            return;
          }
          post('chat/importPastedAttachments', { attachments });
        } catch (error) {
          showToast(
            error instanceof Error ? error.message : 'Failed to import pasted attachments.',
            'error'
          );
        }
      });

      document.addEventListener('scroll', (event) => {
        const target = event.target;
        if (
          target instanceof HTMLElement &&
          target.matches('.resume-overlay-body')
        ) {
          ui.overlayScrollTop = target.scrollTop;
          if (ui.suppressNextOverlayScrollClose) {
            ui.suppressNextOverlayScrollClose = false;
            return;
          }
          if (ui.conversationMenu) {
            closeConversationMenu();
            render();
          }
        }
      }, true);

      document.addEventListener('compositionstart', (event) => {
        const target = event.target;
        if (
          target instanceof HTMLTextAreaElement &&
          target.matches('.composer textarea[name="message"]')
        ) {
          ui.composerImeActive = true;
          ui.composerImeJustFinished = false;
          if (ui.composerImeResetTimer) {
            clearTimeout(ui.composerImeResetTimer);
            ui.composerImeResetTimer = null;
          }
        }
      });

      document.addEventListener('compositionend', (event) => {
        const target = event.target;
        if (
          target instanceof HTMLTextAreaElement &&
          target.matches('.composer textarea[name="message"]')
        ) {
          ui.composerImeActive = false;
          ui.composerImeJustFinished = true;
          ui.composerText = target.value;
          const shouldRender = updateSlashQueryFromComposer(target);
          autosizeComposer();
          if (shouldRender) {
            render();
          }
          clearComposerImeJustFinishedSoon();
        }
      });

      document.addEventListener('contextmenu', (event) => {
        const target = event.target;
        if (!(target instanceof Element)) return;
        const conversationButton = target.closest('[data-action="select-conversation"]');
        if (!(conversationButton instanceof HTMLElement)) return;
        const overlayBody = document.querySelector('.resume-overlay-body');
        if (overlayBody instanceof HTMLElement) {
          ui.overlayScrollTop = overlayBody.scrollTop;
        }
        const conversation = state.data.resumeConversations.find(
          (item) => item.windowId === conversationButton.getAttribute('data-window-id')
        );
        if (!conversation) return;
        event.preventDefault();
        ui.overlay = 'resume';
        ui.overlayIndex = Math.max(
          0,
          state.data.resumeConversations.findIndex((item) => item.windowId === conversationButton.getAttribute('data-window-id'))
        );
        ui.conversationMenu = {
          windowId: conversation.windowId,
          pinned: conversation.pinned,
          x: event.clientX,
          y: event.clientY,
        };
        ui.suppressNextOverlayScrollClose = true;
        render();
      });

      document.addEventListener('dblclick', (event) => {
        const rawTarget = event.target;
        if (!(rawTarget instanceof Element)) return;
        const target = rawTarget.closest('[data-action]');
        if (!target) return;
        const action = target.getAttribute('data-action');
        if (action === 'begin-inline-rename-conversation') {
          event.preventDefault();
          beginInlineConversationRename();
          render();
        }
      });

      document.addEventListener('submit', (event) => {
        const form = event.target;
        if (!(form instanceof HTMLFormElement)) return;
        event.preventDefault();
        const formAction = form.getAttribute('data-action');
        if (formAction === 'send-message') {
          submitComposerMessage();
          return;
        }
        if (formAction === 'connection-submit-step') {
          const input = form.querySelector('[name="connection-input"]');
          const value = input instanceof HTMLInputElement ? input.value.trim() : '';
          const flow = ui.connectionFlow;
          if (!flow) return;
          if (flow.step !== 2) return;
          if (!value) {
            showToast('Connection info is required.', 'error');
            return;
          }
          const providerLabel = getAccountTypeDisplayName(flow.provider, flow.connectionKind);
          ui.connectionFlow = {
            ...flow,
            step: 3,
            credentialInput: value,
            messages: [
              ...flow.messages,
              { role: 'user', content: '••••••••' },
              { role: 'system', content: 'Connecting ' + providerLabel + '…' },
            ],
          };
          render();
          post('account/save', {
            provider: flow.provider,
            connectionKind: flow.connectionKind,
            displayName: flow.displayName,
            credentialValue: value,
          });
          return;
        }
      });

      window.addEventListener('message', (event) => {
        const message = event.data;
        if (message?.type === 'state/bootstrap') {
          try {
            setData(message.payload);
          } catch (error) {
            showFatalError('VS Plugin conversation tab failed while applying state.', error);
          }
          return;
        }
        if (message?.type === 'account/saved') {
          ui.page = 'settings';
          ui.settingsSection = 'accounts';
          ui.connectionFlow = null;
          ui.accountAddMenuOpen = false;
          const linkedAgent = state.data.snapshot.agents.find((agent) => agent.accountId === message.payload.accountId);
          setSettingsNotice(
            linkedAgent
              ? message.payload.displayName + ' added. You can start chatting now.'
              : message.payload.displayName + ' added.',
            'success',
            'accounts'
          );
          showToast(
            linkedAgent
              ? message.payload.displayName + ' added. You can start chatting now.'
              : message.payload.displayName + ' added.',
            'success'
          );
          render();
          return;
        }
        if (message?.type === 'cli/checkResult') {
          const { provider, status } = message.payload;
          const pendingAccount = ui._pendingCliAccount;
          const label = getProviderDisplayName(provider);
          if (status === 'not_installed') {
            if (pendingAccount) {
              ui._pendingCliAccount = null;
              ui.page = 'settings';
              ui.settingsSection = 'accounts';
              setSettingsNotice(label + ' CLI is not installed on this Mac yet.', 'error', 'accounts');
              showToast(label + ' CLI is not installed yet.', 'error');
              render();
              return;
            }
            showToast(label + ' CLI is not installed. Please install it first.', 'error');
            render();
            ui._pendingCliCreate = null;
            ui._pendingCliAccount = null;
          } else if (status === 'installed_not_authenticated') {
            if (pendingAccount) {
              ui._pendingCliAccount = null;
              ui.page = 'settings';
              ui.settingsSection = 'accounts';
              setSettingsNotice(label + ' ' + t('account_cli_not_ready'), 'error', 'accounts');
              showToast(label + ' ' + t('cli_needs_setup'), 'error');
              render();
              return;
            }
            ui.page = 'connection';
            ui.connectionFlow = {
              step: 0,
              provider,
              connectionKind: 'cli',
              displayName: '',
              credentialInput: '',
              messages: [
                {
                  role: 'system',
                  content:
                    label + ' ' + t('cli_detail_needs_setup'),
                },
              ],
            };
            render();
          } else {
            if (pendingAccount) {
              post('account/save', {
                provider: pendingAccount.provider,
                connectionKind: pendingAccount.connectionKind,
                displayName: pendingAccount.displayName,
                credentialValue: '',
              });
              ui._pendingCliAccount = null;
              return;
            }
            // installed_authenticated — create the agent directly
            const pending = ui._pendingCliCreate;
            if (pending) {
              post('agent/create', {
                name: pending.name,
                connectionKind: 'cli',
                accountId: pending.accountId,
                description: pending.description,
              });
              showToast(t('create_agent_created'), 'success');
              ui._pendingCliCreate = null;
            }
          }
          return;
        }
        if (message?.type === 'chat/attachmentsPicked') {
          const pickedAttachments = Array.isArray(message.payload?.attachments)
            ? message.payload.attachments
            : [];
          const existingPaths = new Set(ui.composerAttachments.map((item) => item.path));
          ui.composerAttachments = [
            ...ui.composerAttachments,
            ...pickedAttachments.filter((item) => item?.path && !existingPaths.has(item.path)),
          ];
          if (pickedAttachments.length > 0) {
            showToast(
              pickedAttachments.length === 1
                ? '1 attachment added.'
                : pickedAttachments.length + ' attachments added.',
              'success'
            );
          }
          focusComposerSoon();
          render();
          return;
        }
        if (message?.type === 'chat/finalSendPreviewReady') {
          if (ui.modal !== 'finalSendPreview') {
            return;
          }
          ui.finalSendPreview.loading = false;
          ui.finalSendPreview.draftContent = String(message.payload?.content || '');
          render();
          return;
        }
        if (message?.type === 'chat/streamChunk') {
          ui.streamingInstanceId = message.payload.instanceId;
          ui.awaitingReply = false;
          beginResponseElapsed();
          ui.streamingText += message.payload.chunk;
          render();
          return;
        }
        if (message?.type === 'chat/streamStatus') {
          ui.streamingInstanceId = message.payload.instanceId;
          ui.awaitingReply = false;
          beginResponseElapsed();
          const next = String(message.payload.message || '').trim();
          if (next) {
            ui.runtimeStatuses = [...ui.runtimeStatuses.filter((item) => item !== next), next].slice(-6);
          }
          render();
          return;
        }
        if (message?.type === 'chat/streamDone') {
          stopResponseElapsedTimer();
          render();
          return;
        }
        if (message?.type === 'chat/streamError') {
          ui.streamingText = '';
          ui.streamingInstanceId = null;
          ui.runtimeStatuses = [];
          ui.awaitingReply = false;
          ui.awaitingInstanceId = null;
          ui.awaitingAssistantCount = 0;
          resetResponseElapsed();
          appendInlineSystemMessage(message.payload.message || 'CLI execution failed');
          showToast(message.payload.message || 'CLI execution failed', 'error');
          render();
          return;
        }
        if (message?.type === 'chat/streamStopped') {
          ui.streamingText = '';
          ui.streamingInstanceId = null;
          ui.runtimeStatuses = [];
          ui.awaitingReply = false;
          ui.awaitingInstanceId = null;
          ui.awaitingAssistantCount = 0;
          resetResponseElapsed();
          appendInlineSystemMessage('Stopped.');
          showToast('Stopped.', 'info');
          render();
          return;
        }
        if (message?.type === 'ui/error') {
          if (ui.page === 'settings') {
            setSettingsNotice(message.payload?.message || 'Unknown error', 'error');
            render();
          }
          showToast(message.payload?.message || 'Unknown error', 'error');
        }
      });

      try {
        render();
        post('ui/ready');
      } catch (error) {
        showFatalError('VS Plugin conversation tab failed during initial render.', error);
      }
    </script>
  </body>
</html>`;
  }

  private renderLoadingHtml(): string {
    return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>VS Plugin</title>
    <style>
      body {
        margin: 0;
        background: var(--vscode-editor-background);
        color: var(--vscode-editor-foreground);
        font-family: var(--vscode-font-family, ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif);
        display: grid;
        place-items: center;
        height: 100vh;
      }
      .loading {
        color: var(--vscode-descriptionForeground);
        font-size: 14px;
      }
    </style>
  </head>
  <body>
    <div class="loading">Loading VS Plugin conversation tab…</div>
  </body>
</html>`
  }

  private renderFatalHtml(title: string, error: unknown): string {
    const message =
      error instanceof Error
        ? error.stack || error.message
        : typeof error === "string"
          ? error
          : JSON.stringify(error, null, 2)

    const escapedTitle = title
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;")
    const escapedMessage = message
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;")

    return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>VS Plugin</title>
    <style>
      body {
        margin: 0;
        background: #0f1115;
        color: #edf1f7;
        font-family: ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        min-height: 100vh;
      }
      .fatal {
        margin: 24px;
        border: 1px solid rgba(255, 133, 122, 0.45);
        background: rgba(42, 16, 18, 0.92);
        border-radius: 16px;
        padding: 18px;
      }
      .fatal h2 {
        margin: 0 0 12px;
        font-size: 16px;
      }
      .fatal pre {
        margin: 0;
        white-space: pre-wrap;
        word-break: break-word;
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        line-height: 1.5;
      }
    </style>
  </head>
  <body>
    <div class="fatal">
      <h2>${escapedTitle}</h2>
      <pre>${escapedMessage}</pre>
    </div>
  </body>
</html>`
  }
}
