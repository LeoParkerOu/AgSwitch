export const CONVERSATION_TAB_SETTINGS_HELPERS = `
      function getCompactionModelOptions(provider) {
        if (provider === 'minimax') {
          return [
            'MiniMax-M2.7',
            'MiniMax-M2.5',
            'MiniMax-M2.5-highspeed',
            'MiniMax-M2.1',
            'MiniMax-M2.1-highspeed',
            'MiniMax-M2',
            'MiniMax-M2-her',
          ];
        }
        if (provider === 'openai') return ['gpt-4.1-mini', 'gpt-4.1', 'gpt-4o-mini', 'gpt-4o'];
        if (provider === 'anthropic') return ['claude-3-5-haiku-latest', 'claude-3-7-sonnet-latest', 'claude-sonnet-4-0'];
        if (provider === 'openrouter') return ['openai/gpt-4.1-mini', 'anthropic/claude-3.5-haiku', 'deepseek/deepseek-chat', 'google/gemini-2.0-flash-001'];
        if (provider === 'gemini') return ['gemini-2.0-flash', 'gemini-1.5-pro', 'gemini-1.5-flash'];
        if (provider === 'deepseek') return ['deepseek-chat', 'deepseek-reasoner'];
        if (provider === 'qwen') return ['qwen-plus', 'qwen-turbo', 'qwen-max'];
        if (provider === 'moonshot') return ['moonshot-v1-8k', 'moonshot-v1-32k', 'moonshot-v1-128k'];
        return [];
      }

      function renderAccountsSection() {
        const accounts = state.data.accounts;
        const accountItems = accounts.map((account) => {
          const usageCount = getAccountUsageCount(account.accountId);
          const usageLabel = usageCount > 0
            ? 'Used by ' + usageCount + ' agent' + (usageCount === 1 ? '' : 's')
            : 'Not currently used by any agent';
          const cliStatusLabel = account.connectionKind === 'cli'
            ? getCliStatusLabel(account.cliStatus)
            : null;
          const cliStatusDetail = account.connectionKind === 'cli'
            ? getCliStatusDetail(account.provider, account.cliStatus)
            : null;

          return h\`
            <div class="list-item">
              <div class="list-item-title">
                \${escapeHtml(account.displayName)}
                \${account.isDefault ? '<span class="default-badge">Default</span>' : ''}
              </div>
              <div class="list-item-sub">\${escapeHtml(getAccountTypeDisplayName(account.provider, account.connectionKind))}\${account.description ? ' · ' + escapeHtml(account.description) : ''}</div>
              \${cliStatusLabel ? h\`<div class="list-item-sub">\${escapeHtml(cliStatusLabel)}</div>\` : ''}
              \${cliStatusDetail ? h\`<div class="list-item-sub">\${escapeHtml(cliStatusDetail)}</div>\` : ''}
              <div class="list-item-sub">\${escapeHtml(usageLabel)}</div>
              <div class="list-item-actions">
                \${!account.isDefault ? h\`<button class="inline-button" data-action="set-default-account" data-account-id="\${escapeHtml(account.accountId)}">Set as Default</button>\` : ''}
                <button class="inline-button" data-action="edit-account" data-account-id="\${escapeHtml(account.accountId)}">Edit</button>
                <button class="inline-button danger" data-action="delete-account" data-account-id="\${escapeHtml(account.accountId)}" \${usageCount > 0 || account.isDefault ? 'disabled' : ''}>Delete</button>
              </div>
            </div>
          \`;
        }).join('');

        return h\`
          <div class="section-card">
            <div class="section-header">
              <h3>Accounts</h3>
              <button class="inline-button" data-action="open-add-account">+ Connect</button>
            </div>
            <div class="list">
              \${accounts.length === 0 ? '<div class="empty">No connected accounts yet. Connect one to start creating agents.</div>' : accountItems}
            </div>
          </div>
        \`;
      }

      function renderMemorySection() {
        const draft = ui.draftPrimaryProfile || {
          promptTemplate: '',
        };
        const progressionDraft = ui.draftProgressionCompression || {
          promptTemplate: '',
        };
        const injectionDraft = ui.draftInjectionTemplate || {
          promptTemplate: '',
        };
        return h\`
          <div class="section-card">
            <div class="section-header">
              <h3>Memory Rules</h3>
            </div>
            <div class="field">
              <label>N</label>
              <div class="field-help">The live session keeps the most recent <strong>N</strong> raw messages (counting both user and assistant messages, not turns). Once the session reaches about <strong>2N</strong>, the earlier N raw messages are compacted into one milestone.</div>
              <input name="memory-n" value="\${escapeHtml(state.data.memory.config.historyRawBatchSize)}" />
            </div>
            <div class="field">
              <label>M</label>
              <div class="field-help">When milestone count reaches about <strong>2M</strong>, the earlier M milestones are compacted into one progression entry.</div>
              <input name="memory-m" value="\${escapeHtml(state.data.memory.config.progressionCompactionThreshold)}" />
            </div>
            <div class="modal-actions">
              <button class="inline-button" data-action="save-memory-settings">Save N / M</button>
            </div>
          </div>
          <div class="section-card">
            <div class="section-header">
              <h3>Raw → Milestone Prompt</h3>
            </div>
            <div class="field">
              <label>Prompt Template</label>
              <div class="field-help">This template is used when compacting the older N raw session messages into one milestone. Available placeholder: <code>{{raw_messages}}</code>, which is replaced with the current batch of raw session content being compacted.</div>
              <textarea class="prompt-template-editor" name="profile-prompt">\${escapeHtml(draft.promptTemplate)}</textarea>
            </div>
            <div class="modal-actions">
              <button class="inline-button" data-action="save-primary-profile">Save</button>
              <button class="inline-button" data-action="restore-primary-profile-default">Restore</button>
            </div>
          </div>
          <div class="section-card">
            <div class="section-header">
              <h3>Milestone → Progression Prompt</h3>
            </div>
            <div class="field">
              <label>Prompt Template</label>
              <div class="field-help">This template is used when compacting the older M milestones into one progression. Available placeholder: <code>{{milestones}}</code>, which is replaced with the current batch of milestones being compacted.</div>
              <textarea class="prompt-template-editor" name="progression-prompt">\${escapeHtml(progressionDraft.promptTemplate)}</textarea>
            </div>
            <div class="modal-actions">
              <button class="inline-button" data-action="save-progression-compression">Save</button>
              <button class="inline-button" data-action="restore-progression-prompt-default">Restore</button>
            </div>
          </div>
          <div class="section-card">
            <div class="section-header">
              <h3>Memory Injection</h3>
            </div>
            <div class="field">
              <label>Prompt Template</label>
              <div class="field-help">When an agent is missing shared project memory, this template wraps the missing memory together with the current request before sending it. Available placeholders: <code>{{memory_context}}</code> for the missing shared memory, and <code>{{current_user_request}}</code> for the current user message. If nothing is missing, this template is not used.</div>
              <textarea class="prompt-template-editor" name="memory-injection-prompt">\${escapeHtml(injectionDraft.promptTemplate)}</textarea>
            </div>
            <div class="modal-actions">
              <button class="inline-button" data-action="save-memory-injection">Save</button>
              <button class="inline-button" data-action="restore-memory-injection-default">Restore</button>
            </div>
          </div>
        \`;
      }

function renderCompactionSection() {
        const draft = ui.draftCompactionRuntime || {
          targetType: 'account',
          accountId: '',
          model: '',
          provider: '',
          baseUrl: '',
          apiKey: '',
          hasDirectApiKey: false,
          disableThinking: false,
        };
        const accountOptions = state.data.accounts.map((account) =>
          h\`<option value="\${escapeHtml(account.accountId)}" \${draft.accountId === account.accountId ? 'selected' : ''}>\${escapeHtml(account.displayName)} · \${escapeHtml(getAccountTypeDisplayName(account.provider, account.connectionKind))}</option>\`
        ).join('');

        return h\`
          <div class="section-card">
            <div class="section-header">
              <h3>Compaction Runtime</h3>
            </div>
            <div class="field">
              <label>CLI Account</label>
              <div class="field-help">Compaction uses a connected CLI account only. Choose which local CLI account should run compaction tasks.</div>
              <select name="compaction-account-id">
                \${draft.accountId ? '' : '<option value="">Select an account</option>'}
                \${accountOptions}
              </select>
            </div>
            <div class="field">
              <label>Execution Model</label>
              <div class="field-help">Optional. Leave empty to use the selected CLI account's default model. Fill this only if that CLI supports a one-off model override for compaction tasks.</div>
              <input name="compaction-model" value="\${escapeHtml(draft.model)}" placeholder="Optional model override" />
            </div>
            <div class="modal-actions">
              <button class="inline-button" data-action="save-compaction-runtime">Save</button>
            </div>
          </div>
        \`;
      }

      function renderSettingsPage() {
        return h\`
          <div class="settings-page">
            <div class="settings-nav">
              <button class="\${ui.settingsSection === 'accounts' ? 'active' : ''}" data-action="show-settings-accounts">Accounts</button>
              <button class="\${ui.settingsSection === 'memory' ? 'active' : ''}" data-action="show-settings-memory">Memory</button>
              <button class="\${ui.settingsSection === 'compaction' ? 'active' : ''}" data-action="show-settings-compaction">Compaction</button>
            </div>
            <div class="settings-section">
              \${ui.settingsNotice ? h\`<div class="settings-notice \${escapeHtml(ui.settingsNotice.tone)}">\${escapeHtml(ui.settingsNotice.message)}</div>\` : ''}
              \${ui.settingsSection === 'accounts'
                ? renderAccountsSection()
                : ui.settingsSection === 'memory'
                  ? renderMemorySection()
                  : renderCompactionSection()}
            </div>
          </div>
        \`;
      }
`
