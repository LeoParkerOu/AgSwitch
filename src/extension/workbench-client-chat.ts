export const CONVERSATION_TAB_CHAT_HELPERS = `
      function providerInitial(provider) {
        return (provider || '?').slice(0, 1).toUpperCase();
      }

      function getCliStatusLabel(status) {
        if (status === 'installed_authenticated') return 'CLI ready';
        if (status === 'installed_not_authenticated') return 'CLI needs setup';
        if (status === 'not_installed') return 'CLI not installed';
        return 'CLI status unknown';
      }

      function getCliStatusDetail(provider, status) {
        const label = getProviderDisplayName(provider);
        if (status === 'installed_authenticated') {
          return label + ' CLI is installed and ready on this machine.';
        }
        if (status === 'installed_not_authenticated') {
          return label + ' CLI is installed, but it is not ready yet. Open Terminal on this Mac, finish the local sign-in/setup flow, and make sure it can write its local session files before using this account.';
        }
        if (status === 'not_installed') {
          return label + ' CLI was not found on this machine. Install it on this Mac first, then come back and connect this account again.';
        }
        return 'We could not confirm the local CLI state yet.';
      }

      function getAccountUsageCount(accountId) {
        return state.data.snapshot.agents.filter((agent) => agent.accountId === accountId).length;
      }

      function getAgentStatusLabel(agent) {
        const account = state.data.accounts.find((item) => item.accountId === agent.accountId);
        if (account?.connectionKind === 'cli') {
          return getCliStatusLabel(account.cliStatus);
        }
        if (agent.connectionKind === 'cli') {
          return 'CLI agent';
        }
        return 'Ready';
      }

      function getCurrentAgent() {
        return state.data.snapshot.agents.find((agent) => agent.instanceId === state.data.currentAgentId) || state.data.snapshot.agents[0] || null;
      }

      function getCurrentAgentAccount() {
        const agent = getCurrentAgent();
        if (!agent?.accountId) return null;
        return state.data.accounts.find((account) => account.accountId === agent.accountId) || null;
      }

      function getCurrentAgentCliIssue() {
        const agent = getCurrentAgent();
        const account = getCurrentAgentAccount();
        if (!agent || !account) return null;
        if (account.connectionKind !== 'cli') return null;
        if (account.cliStatus === 'installed_authenticated') return null;
        return {
          agent,
          account,
          status: account.cliStatus,
          title: getCliStatusLabel(account.cliStatus),
          detail: getCliStatusDetail(account.provider, account.cliStatus),
        };
      }

      function getNoAgentHint() {
        const accounts = state.data.accounts;
        if (accounts.length === 0) {
          return 'Connect an account in Settings to start chatting.';
        }

        const defaultAccount = accounts.find((account) => account.isDefault) || accounts[0];
        if (!defaultAccount) {
          return 'Connect an account in Settings to start chatting.';
        }

        if (defaultAccount.connectionKind === 'cli') {
          if (defaultAccount.cliStatus === 'installed_not_authenticated') {
            return 'Finish the local CLI setup in Terminal, then come back and start chatting.';
          }
          if (defaultAccount.cliStatus === 'not_installed') {
            return 'Install the local CLI on this Mac, then come back and start chatting.';
          }
        }

        return 'Create an agent or choose a different default account in Settings to start chatting.';
      }

      function renderMessages() {
        const messages = state.data.messages;
        const streaming = ui.streamingText;
        const runtimeStatuses = ui.runtimeStatuses || [];
        const showAwaiting = !!ui.awaitingReply && !streaming && runtimeStatuses.length === 0;
        const responseElapsedMs = Number(ui.responseStartedAt || 0) > 0
          ? Math.max(0, Date.now() - Number(ui.responseStartedAt || 0))
          : 0;
        const formatElapsed = (ms) => {
          const totalSeconds = Math.floor(ms / 1000);
          const minutes = Math.floor(totalSeconds / 60);
          const seconds = totalSeconds % 60;
          if (minutes > 0) {
            return minutes + 'm ' + String(seconds).padStart(2, '0') + 's';
          }
          return totalSeconds + 's';
        };
        const elapsedLabel = responseElapsedMs > 0 ? 'Elapsed ' + formatElapsed(responseElapsedMs) : '';
        const responseElapsedByMessageId = ui.responseElapsedByMessageId || {};
        const currentAgentCliIssue = getCurrentAgentCliIssue();
        const inlineSystemMessages = ui.inlineSystemMessages || [];
        const getDisplayAgentText = (content) => {
          const text = String(content || '');
          return text.replace(/^\\s+/, '');
        };

        if (messages.length === 0 && !streaming) {
          const noAgent = state.data.snapshot.agents.length === 0;
          if (noAgent) {
            const hasAccounts = state.data.accounts.length > 0;
            return h\`
              <div class="empty-state">
                <div class="empty-title">No active agent yet</div>
                <div class="empty-copy">\${escapeHtml(getNoAgentHint())}</div>
                <div class="empty-actions">
                  \${hasAccounts
                    ? h\`
                        <button class="inline-button" data-action="open-create-agent">Create Agent</button>
                        <button class="inline-button" data-action="open-settings">Settings</button>
                      \`
                    : h\`<button class="inline-button" data-action="open-add-account">Connect Account</button>\`}
                </div>
              </div>
            \`;
          }
          return h\`
            \${currentAgentCliIssue ? h\`
              <div class="empty-state">
                <div class="empty-title">\${escapeHtml(currentAgentCliIssue.agent.displayName || currentAgentCliIssue.agent.roleLabel)} needs setup</div>
                <div class="empty-copy">\${escapeHtml(currentAgentCliIssue.detail)}</div>
                <div class="empty-actions">
                  <button class="inline-button" data-action="open-settings">Settings</button>
                </div>
              </div>
            \` : '<div class="empty">This conversation is empty. Send the first message to start chatting.</div>'}
          \`;
        }

        const bubbles = messages.map((message) => {
          const agentState = message.role !== 'user'
            ? state.data.snapshot.agents.find((a) => a.instanceId === message.instanceId)
            : null;
          if (message.role === 'user') {
            const displayContent = getUserMessageDisplayContent(message);
            const attachments = getUserMessageAttachments(message);
            if (attachments.length === 0) {
              return '<div class="message-row user"><div class="user-bubble">' + escapeHtml(displayContent) + '</div></div>';
            }
            return (
              '<div class="message-row user"><div class="user-bubble">' +
              escapeHtml(displayContent) +
              '</div></div>' +
              '<div class="message-row user-attachments"><div class="message-attachments">' +
              attachments
                .map(
                  (attachment) =>
                    '<button type="button" class="message-attachment-link" data-action="open-message-attachment" data-attachment-path="' +
                    escapeHtml(attachment.path) +
                    '" title="' +
                    escapeHtml(attachment.path) +
                    '"><span class="message-attachment-label">' +
                    escapeHtml(attachment.kind) +
                    '</span><span class="message-attachment-name">' +
                    escapeHtml(attachment.name) +
                    '</span></button>'
                )
                .join('') +
              '</div></div>'
            );
          }
          return h\`
            <div class="message-row agent">
              <div class="agent-block">
                \${agentState ? h\`
                  <div class="agent-label">
                    <span>\${escapeHtml(agentState.displayName || agentState.roleLabel)}</span>
                    \${responseElapsedByMessageId[message.id] ? h\`
                      <span class="agent-label-elapsed">• \${escapeHtml('Elapsed ' + formatElapsed(Number(responseElapsedByMessageId[message.id] || 0)))}</span>
                    \` : ''}
                  </div>
                \` : ''}
                <div class="agent-text">\${escapeHtml(getDisplayAgentText(message.content))}</div>
              </div>
            </div>
          \`;
        }).join('');

        const streamingBubble = streaming ? h\`
          <div class="message-row agent">
            <div class="agent-block streaming">
              \${ui.streamingInstanceId ? h\`<div class="agent-label">\${escapeHtml(
                state.data.snapshot.agents.find((a) => a.instanceId === ui.streamingInstanceId)?.displayName || 'Agent'
              )}</div>\` : ''}
              <div class="agent-text">\${escapeHtml(getDisplayAgentText(streaming))}<span class="stream-cursor">▋</span></div>
            </div>
          </div>
        \` : '';

        const runtimeStatusNotes = runtimeStatuses.map((item) => h\`
          <div class="message-row system">
            <div class="runtime-status-line">
              <span class="runtime-status-spinner" aria-hidden="true"></span>
              <div>\${escapeHtml(item)}\${elapsedLabel ? h\` <span class="runtime-status-elapsed">• \${escapeHtml(elapsedLabel)}</span>\` : ''}</div>
            </div>
          </div>
        \`).join('');

        const awaitingNote = showAwaiting ? h\`
          <div class="message-row system">
            <div class="awaiting-line">
              <span class="awaiting-spinner" aria-hidden="true"></span>
              <span>Writing…\${elapsedLabel ? h\` <span class="runtime-status-elapsed">• \${escapeHtml(elapsedLabel)}</span>\` : ''}</span>
            </div>
          </div>
        \` : '';

        const issueBanner = currentAgentCliIssue ? h\`
          <div class="message-row system">
            <div class="system-note">
              <div class="system-note-title">\${escapeHtml(currentAgentCliIssue.title)}</div>
              <div>\${escapeHtml(currentAgentCliIssue.detail)}</div>
            </div>
          </div>
        \` : '';

        const inlineSystemNotes = inlineSystemMessages.map((item) => h\`
          <div class="message-row system">
            <div class="system-note">
              <div>\${escapeHtml(item.content)}</div>
            </div>
          </div>
        \`).join('');

        return issueBanner + bubbles + runtimeStatusNotes + awaitingNote + inlineSystemNotes + streamingBubble;
      }
`
