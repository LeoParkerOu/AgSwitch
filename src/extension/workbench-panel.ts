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
  private static readonly HTML_VERSION = 17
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

    const cliStatus = app.services.windowRuntime.checkCli(agent.provider)
    if (cliStatus !== "installed_authenticated") {
      const providerLabel =
        agent.provider === "claude"
          ? "Claude"
          : agent.provider === "codex"
            ? "Codex"
            : "CLI"
      const message =
        cliStatus === "not_installed"
          ? `${providerLabel} CLI is not installed on this Mac yet. Install it first, then try again.`
          : `${providerLabel} CLI is not ready yet. Open Terminal on this Mac, finish the local sign-in/setup flow, and make sure it can write its local session files before chatting.`
      await this.panel.webview.postMessage({
        type: "chat/streamError",
        payload: {
          instanceId,
          message,
        },
      } satisfies import("./workbench-types").WebviewEvent)
      return
    }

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
      button, input, textarea, select {
        font: inherit;
      }
      .app {
        display: grid;
        grid-template-rows: 48px 1fr;
        height: 100vh;
      }
      .topbar {
        position: relative;
        display: grid;
        grid-template-columns: 1fr auto 1fr;
        align-items: center;
        padding: 0 12px;
        background: var(--bg);
        gap: 12px;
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
        gap: 8px;
        min-width: 0;
        max-width: 100%;
      }
      .agent-anchor {
        display: inline-flex;
        align-items: center;
        gap: 10px;
        color: var(--text);
        background: transparent;
        border: 0;
        padding: 0;
        font-size: 13px;
        min-width: 0;
        max-width: 100%;
      }
      .history-button {
        border: 0;
        background: transparent;
        color: var(--text);
        border-radius: 10px;
        width: 32px;
        height: 32px;
        padding: 0;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex: 0 0 auto;
      }
      .history-button:hover {
        background: rgba(255, 255, 255, 0.06);
      }
      .history-icon {
        display: block;
        width: 20px;
        height: 20px;
      }
      .provider-icon {
        width: 24px;
        height: 24px;
        border-radius: 50%;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        background: var(--panel-3);
        color: var(--accent);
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
        font-size: 13px;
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
        font-size: 13px;
        font-weight: 500;
        padding: 8px 12px;
        border-radius: 10px;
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
        border-radius: 10px;
        padding: 6px;
      }
      .topbar-icon-button:hover,
      .settings-button:hover {
        background: rgba(255, 255, 255, 0.06);
      }
      .topbar-icon-button {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 34px;
        height: 34px;
        font-size: 22px;
        line-height: 1;
      }
      .settings-icon {
        display: block;
        width: 22px;
        height: 22px;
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
        box-shadow: 0 12px 32px rgba(0, 0, 0, 0.28);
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
        background: rgba(17, 19, 25, 0.82);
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
        padding: 16px 20px;
        display: flex;
        flex-direction: column;
        gap: 10px;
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
        font-size: 13px;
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
        font-size: 13px;
        color: var(--text);
        font-family: var(--vscode-editor-font-family, var(--vscode-font-family, ui-monospace, SFMono-Regular, Menlo, monospace));
      }
      .agent-label {
        font-size: 11px;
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
      .agent-label-elapsed {
        color: var(--muted);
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
        font-size: 12px;
        line-height: 1.5;
        padding: 2px 0;
      }
      .runtime-status-line {
        width: min(100%, 920px);
        color: var(--muted);
        font-size: 12px;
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
        font-size: 12px;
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
        font-size: 12px;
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
        font-size: 12px;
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
        font-size: 11px;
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
        font-size: 10px;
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
        border-top: 1px solid var(--border);
        background: rgba(15, 17, 21, 0.95);
        padding: 10px 14px 12px;
      }
      .composer-main {
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: 0;
      }
      .composer-shell {
        border: 1px solid var(--vscode-input-border, var(--border));
        background: var(--vscode-input-background);
        border-radius: 16px;
        overflow: hidden;
      }
      .composer-attachments {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        padding: 10px 12px 0;
      }
      .attachment-chip {
        max-width: min(100%, 320px);
        border: 1px solid color-mix(in srgb, var(--border) 85%, transparent);
        background: color-mix(in srgb, var(--panel) 78%, transparent);
        color: var(--text);
        border-radius: 999px;
        padding: 6px 10px;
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
        font-size: 12px;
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
        background: rgba(255, 255, 255, 0.08);
        color: var(--text);
      }
      .composer textarea {
        width: 100%;
        min-height: 38px;
        max-height: 128px;
        resize: none;
        overflow-y: auto;
        border-radius: 0;
        background: transparent;
        color: var(--vscode-input-foreground);
        border: 0;
        padding: 12px 14px 10px;
        line-height: 1.45;
        outline: none;
      }
      .composer-toolbar {
        min-height: 42px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        padding: 8px 12px;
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
        border-radius: 10px;
        width: 32px;
        height: 32px;
        padding: 0;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex: 0 0 auto;
      }
      .composer-tool-button:hover {
        background: rgba(255, 255, 255, 0.06);
        color: var(--text);
      }
      .composer-tool-icon {
        display: block;
        width: 18px;
        height: 18px;
      }
      .composer-submit {
        width: 40px;
        height: 40px;
        border: 0;
        border-radius: 999px;
        background: var(--vscode-button-background);
        color: var(--vscode-button-foreground);
        font-weight: 700;
        padding: 0;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        font-size: 18px;
      }
      .composer-submit[disabled] {
        opacity: 0.5;
        cursor: default;
      }
      .composer-submit .send-icon {
        transform: translateX(0.5px);
      }
      .slash-menu {
        border: 1px solid rgba(255, 255, 255, 0.08);
        background: rgba(20, 23, 29, 0.98);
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
        background: rgba(255, 255, 255, 0.06);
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
        background: rgba(23, 26, 33, 0.85);
        padding: 20px 12px;
        display: flex;
        flex-direction: column;
        gap: 8px;
      }
      .settings-nav button {
        border: 1px solid var(--border);
        background: var(--panel);
        color: var(--text);
        text-align: left;
        border-radius: 12px;
        padding: 10px 12px;
        cursor: pointer;
      }
      .settings-nav button.active {
        background: var(--panel-3);
        border-color: var(--accent);
      }
      .settings-section {
        overflow: auto;
        padding: 24px;
      }
      .section-card {
        border: 1px solid var(--border);
        background: rgba(23, 26, 33, 0.9);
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
        background: rgba(20, 23, 29, 0.98);
        border-radius: 12px;
        box-shadow: 0 10px 30px rgba(0, 0, 0, 0.28);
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
        background: rgba(255, 255, 255, 0.06);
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
        background: rgba(0, 0, 0, 0.45);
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
        border-radius: 12px;
        border: 1px solid var(--vscode-input-border, var(--border));
        background: var(--vscode-input-background);
        color: var(--vscode-input-foreground);
        padding: 10px 12px;
      }
      .field textarea.prompt-template-editor {
        min-height: 260px;
        resize: vertical;
        line-height: 1.7;
        font-size: 13px;
        font-family: var(--vscode-editor-font-family, var(--vscode-font-family, ui-monospace, SFMono-Regular, Menlo, monospace));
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
    </style>
  </head>
  <body>
    <div id="app"></div>
    <script>
      const vscode = acquireVsCodeApi();
      const initialState = ${initialState};

      const ui = {
        page: 'chat', // 'chat' | 'settings' | 'connection'
        settingsSection: 'accounts',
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
        draftCompactionApiKey: '',
        settingsNotice: null,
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
          targetType: 'account',
          accountId: config?.accountId ?? '',
          model: config?.model ?? '',
          provider: config?.provider ?? '',
          baseUrl: config?.baseUrl ?? '',
          apiKey: '',
          hasDirectApiKey: Boolean(config?.hasDirectApiKey),
          disableThinking: Boolean(config?.disableThinking),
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
        return (state.data.cliProviders || []).find((item) => item.id === provider) || null;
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

      function getAccountById(accountId) {
        return state.data.accounts.find((account) => account.accountId === accountId);
      }

      function getDefaultAgentName(accountId) {
        const account = getAccountById(accountId);
        const cliMeta = account ? getCliProviderMeta(account.provider) : null;
        if (cliMeta) return cliMeta.defaultAgentName;
        if (account?.provider) return getProviderDisplayName(account.provider) + ' Agent';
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

      function setSettingsNotice(message, tone = 'info') {
        ui.settingsNotice = { message, tone };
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
        if (
          ui.modal === 'deleteConversation' ||
          ui.modal === 'deleteCompressionProfile' ||
          ui.modal === 'deleteAgent' ||
          ui.modal === 'deleteAccount' ||
          ui.modal === 'restoreTemplate'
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
            showToast('Connect an account before creating an agent.', 'error');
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
          showToast('Agent created. You can start chatting now.', 'success');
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
            : 'Connect an account in Settings first…';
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
            : 'Connect Account';
        const currentProvider = currentAgent?.provider || state.data.accounts[0]?.provider || 'claudecode-cli';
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
          ui.settingsSection = 'accounts';
          render();
          return;
        }
        if (action === 'show-settings-memory') {
          ui.settingsSection = 'memory';
          render();
          return;
        }
        if (action === 'show-settings-compaction') {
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
        if (action === 'set-default-account') {
          post('account/setDefault', { accountId: target.getAttribute('data-account-id') });
          setSettingsNotice('Default account updated.', 'success');
          showToast('Default account updated.', 'success');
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
          ui.page = 'connection';
          ui.connectionFlow = {
            step: 0,
            provider: '',
            connectionKind: 'cli',
            displayName: '',
            credentialInput: '',
            messages: [{ role: 'system', content: 'Choose which local CLI provider you want to connect.' }],
          };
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
            showToast('Select an account for compaction.', 'error');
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
          ui.modal !== 'deleteAccount'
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
          ui.page = 'chat';
          ui.connectionFlow = null;
          const linkedAgent = state.data.snapshot.agents.find((agent) => agent.accountId === message.payload.accountId);
          showToast(
            linkedAgent
              ? message.payload.displayName + ' connected. You can start chatting now.'
              : message.payload.displayName + ' connected.',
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
              ui.connectionFlow = {
                ...ui.connectionFlow,
                step: 1,
                displayName: pendingAccount.displayName,
                messages: [
                  ...(ui.connectionFlow?.messages ?? []),
                  {
                    role: 'system',
                    content:
                      label +
                      ' CLI was not found on this machine. Install it on this Mac, then press Continue again to retry this connection.',
                  },
                ],
              };
              ui._pendingCliAccount = null;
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
              ui.connectionFlow = {
                ...ui.connectionFlow,
                step: 1,
                displayName: pendingAccount.displayName,
                messages: [
                  ...(ui.connectionFlow?.messages ?? []),
                  {
                    role: 'system',
                    content:
                      label +
                      ' CLI is installed but not ready yet. Open Terminal on this Mac, finish the local sign-in/setup flow, and make sure it can write its local session files, then press Continue again.',
                  },
                ],
              };
              ui._pendingCliAccount = null;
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
                    label +
                    ' CLI is installed but not ready yet. Open Terminal on this Mac, complete the local sign-in/setup flow, and make sure it can write its local session files first.',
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
              showToast('Agent created. You can start chatting now.', 'success');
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
