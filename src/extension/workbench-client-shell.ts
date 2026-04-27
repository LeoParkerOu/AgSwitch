export const CONVERSATION_TAB_SHELL_HELPERS = `
      function renderConnectionPage() {
        const flow = ui.connectionFlow;
        if (!flow) return '';
        const connectionOptions = state.data.cliProviders.map((provider) => ({
          provider: provider.id,
          connectionKind: 'cli',
          label: provider.label,
        }));
        const selectedLabel = getAccountTypeDisplayName(flow.provider, flow.connectionKind);
        return h\`
          <div class="connection-page">
            <div class="connection-messages">
              \${flow.messages.map((msg) => h\`
                <div class="connection-msg connection-msg-\${escapeHtml(msg.role)}">
                  \${escapeHtml(msg.content)}
                </div>
              \`).join('')}
              \${flow.step === 0 ? h\`
                <div class="connection-choices">
                  \${connectionOptions.map((option) => h\`
                    <button
                      class="inline-button connection-choice"
                      data-action="connection-select-provider"
                      data-provider="\${option.provider}"
                      data-connection-kind="\${option.connectionKind}">
                      \${escapeHtml(option.label)}
                    </button>
                  \`).join('')}
                </div>
              \` : ''}
            </div>
            \${flow.step === 1 && flow.connectionKind === 'cli' ? h\`
              <div class="list-item-sub" style="padding: 0 16px 12px 16px;">
                We will check the local \${escapeHtml(selectedLabel)} setup on this Mac.
              </div>
              <div style="padding: 0 16px 16px 16px;">
                <button class="inline-button" data-action="connection-retry-cli">Check Again</button>
              </div>
            \` : ''}
            \${flow.step === 2 ? h\`
              <div class="list-item-sub" style="padding: 0 16px 12px 16px;">
                Enter the login or access info this provider asks for during setup. We will save it securely and add a \${escapeHtml(selectedLabel)} account for you.
              </div>
            \` : ''}
            \${flow.step === 2 ? h\`
              <form class="composer" data-action="connection-submit-step">
                <input
                  class="connection-input"
                  name="connection-input"
                  type="password"
                  placeholder="\${escapeHtml('Enter the connection info this provider needs')}"
                  value=""
                  autocomplete="off"
                  autofocus
                />
                <button type="submit">\${'Add ' + escapeHtml(selectedLabel)}</button>
              </form>
            \` : ''}
          </div>
        \`;
      }

      function renderAppShell(currentAgentName, currentProvider) {
        const isConnection = ui.page === 'connection';
        return h\`
          <div class="app">
            <div class="topbar">
              \${isConnection ? h\`
                <button class="agent-anchor" data-action="connection-cancel">
                  <span>← Cancel</span>
                </button>
                <div class="conversation-title"><span class="conversation-title-button">Add Account</span></div>
                <div></div>
              \` : h\`
                <div class="topbar-left">
                  <button class="history-button" data-action="toggle-resume" aria-label="Open recent conversations">
                    <svg class="history-icon" viewBox="0 0 24 24" aria-hidden="true">
                      <circle cx="12" cy="12" r="7.25" fill="none" stroke="currentColor" stroke-width="1.8"></circle>
                      <path d="M12 8.4v4.1l2.7 1.6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"></path>
                    </svg>
                  </button>
                  <button class="agent-anchor" data-action="toggle-agents">
                    <span>\${escapeHtml(currentAgentName)}</span>
                  </button>
                </div>
                <div class="conversation-title ${'${ui.inlineConversationTitleEditing ? "editing" : ""}'}">
                  \${ui.inlineConversationTitleEditing ? h\`
                    <input
                      class="conversation-title-input"
                      name="conversation-title-inline-input"
                      value="\${escapeHtml(ui.draftConversationTitle)}"
                    />
                  \` : h\`
                    <button class="conversation-title-button" data-action="begin-inline-rename-conversation">\${escapeHtml(state.data.snapshot.title)}</button>
                  \`}
                </div>
                <div class="topbar-actions">
                  <button class="topbar-icon-button" data-action="open-new-conversation" aria-label="New conversation">+</button>
                  <button class="settings-button" data-action="open-settings" aria-label="Open settings">
                    <svg class="settings-icon" viewBox="0 0 24 24" aria-hidden="true">
                      <path d="M19.14 12.94c.04-.31.06-.62.06-.94s-.02-.63-.06-.94l2.03-1.58a.5.5 0 0 0 .12-.64l-1.92-3.32a.5.5 0 0 0-.6-.22l-2.39.96a7.03 7.03 0 0 0-1.63-.94l-.36-2.54a.5.5 0 0 0-.5-.42h-3.84a.5.5 0 0 0-.5.42l-.36 2.54c-.58.23-1.13.54-1.63.94l-2.39-.96a.5.5 0 0 0-.6.22L2.71 8.84a.5.5 0 0 0 .12.64l2.03 1.58c-.04.31-.06.62-.06.94s.02.63.06.94l-2.03 1.58a.5.5 0 0 0-.12.64l1.92 3.32a.5.5 0 0 0 .6.22l2.39-.96c.5.4 1.05.71 1.63.94l.36 2.54a.5.5 0 0 0 .5.42h3.84a.5.5 0 0 0 .5-.42l.36-2.54c.58-.23 1.13-.54 1.63-.94l2.39.96a.5.5 0 0 0 .6-.22l1.92-3.32a.5.5 0 0 0-.12-.64l-2.03-1.58ZM12 15.5A3.5 3.5 0 1 1 12 8.5a3.5 3.5 0 0 1 0 7Z" fill="currentColor"></path>
                    </svg>
                  </button>
                </div>
              \`}
            </div>
            <div class="content">
              \${ui.page === 'chat' ? renderChatPage() : ui.page === 'connection' ? renderConnectionPage() : renderSettingsPage()}
              \${!isConnection ? h\`
                \${renderAgentOverlay()}
                \${renderResumeOverlay()}
                \${renderFinalSendPreviewModal()}
                \${renderCreateAgentModal()}
                \${renderBranchConversationModal()}
                \${renderEditAgentModal()}
                \${renderDeleteConversationModal()}
                \${renderRenameConversationModal()}
                \${renderAccountModal()}
                \${renderDeleteAccountModal()}
                \${renderCompressionProfileModal()}
                \${renderDeleteCompressionProfileModal()}
                \${renderDeleteAgentModal()}
                \${renderRestoreTemplateModal()}
                \${renderCompactionApiKeyModal()}
              \` : ''}
              \${ui.toast ? h\`<div class="toast \${escapeHtml(ui.toast.tone)}">\${escapeHtml(ui.toast.message)}</div>\` : ''}
            </div>
          </div>
        \`;
      }
`
