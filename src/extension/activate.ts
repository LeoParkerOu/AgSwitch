import * as vscode from "vscode"
import { registerCommands } from "./commands"
import { ConversationTabPanel } from "./workbench-panel"

export function activate(context: vscode.ExtensionContext): void {
  registerCommands(context)

  if (context.extensionMode === vscode.ExtensionMode.Development) {
    setTimeout(() => {
      ConversationTabPanel.open(context)
      void vscode.window.showInformationMessage(
        "VS Plugin conversation tab opened automatically in development mode."
      )
    }, 0)
  }
}

export function deactivate(): void {
  // No-op for now.
}
