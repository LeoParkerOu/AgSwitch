export const CONVERSATION_TAB_MODAL_HELPERS = `
      function renderFinalSendPreviewModal() {
        if (ui.modal !== 'finalSendPreview') {
          return h\`<div class="modal-root"></div>\`;
        }
        const preview = ui.finalSendPreview || {};
        return h\`
          <div class="modal-root open final-send-preview-root">
            <div class="modal final-send-dialog-window">
              <div class="final-send-dialog-header">
                <div data-final-send-drag-handle="true" class="final-send-dialog-drag-region">
                  <h3>Final Send Draft</h3>
                  <div class="modal-hint">This is the actual content that will be sent to the current agent.</div>
                </div>
                <button type="button" class="inline-button final-send-close-button" data-action="close-modal" aria-label="Close final send preview">×</button>
              </div>
              <div class="field">
                <label>Final Content</label>
                <textarea
                  class="final-send-editor"
                  name="final-send-preview-editor"
                  placeholder="Final content will appear here..."
                  \${preview.loading ? 'disabled' : ''}
                >\${escapeHtml(preview.draftContent || '')}</textarea>
              </div>
              <div class="modal-actions">
                <button class="inline-button" data-action="close-modal">Cancel</button>
                <button class="inline-button" data-action="submit-final-send-preview" \${preview.loading ? 'disabled' : ''}>Send</button>
              </div>
            </div>
          </div>
        \`;
      }

      function renderCreateAgentModal() {
        if (ui.modal !== 'createAgent') {
          return h\`<div class="modal-root"></div>\`;
        }
        const d = ui.draftAgent;
        const accounts = state.data.accounts;
        const hasAccounts = accounts.length > 0;
        const selectedAccount = accounts.find((a) => a.accountId === d.accountId) || accounts.find((a) => a.isDefault) || accounts[0];
        const defaultName = selectedAccount ? getDefaultAgentName(selectedAccount.accountId) : 'Agent';
        const selectedCliNotReady =
          selectedAccount &&
          selectedAccount.connectionKind === 'cli' &&
          selectedAccount.cliStatus !== 'installed_authenticated';

        return h\`
          <div class="modal-root open">
            <div class="modal">
              <h3>Create Agent</h3>
              <div class="field">
                <label>Account</label>
                \${hasAccounts
                  ? h\`<select name="agent-account">
                      \${accounts.map((a) => h\`
                        <option value="\${escapeHtml(a.accountId)}" \${(d.accountId ? d.accountId === a.accountId : selectedAccount?.accountId === a.accountId) ? 'selected' : ''}>
                          \${escapeHtml(a.displayName)} — \${escapeHtml(getAccountTypeDisplayName(a.provider, a.connectionKind))}
                        </option>
                      \`).join('')}
                    </select>\`
                  : h\`<div class="list-item-sub">No accounts connected yet. Connect one first, then create an agent from it.</div>\`}
              </div>
              \${selectedAccount && selectedAccount.connectionKind === 'cli'
                ? h\`
                    <div class="list-item-sub">\${escapeHtml(getCliStatusLabel(selectedAccount.cliStatus))}</div>
                    <div class="list-item-sub">\${escapeHtml(getCliStatusDetail(selectedAccount.provider, selectedAccount.cliStatus))}</div>
                  \`
                : ''}
              <div class="field">
                <label>Name <span class="modal-hint">(optional)</span></label>
                <input name="agent-name" placeholder="\${escapeHtml(defaultName)}" value="\${escapeHtml(d.name)}" />
              </div>
              <div class="field">
                <label>Description <span class="modal-hint">(optional)</span></label>
                <textarea name="agent-description">\${escapeHtml(d.description)}</textarea>
              </div>
              <div class="modal-actions">
                <button class="inline-button" data-action="close-modal">Cancel</button>
                \${!hasAccounts
                  ? h\`<button class="inline-button" data-action="open-add-account">Connect Account</button>\`
                  : h\`<button class="inline-button" data-action="create-agent-submit" \${selectedCliNotReady ? 'disabled' : ''}>Create</button>\`}
              </div>
            </div>
          </div>
        \`;
      }

      function renderEditAgentModal() {
        return h\`
          <div class="modal-root \${ui.modal === 'editAgent' ? 'open' : ''}">
            <div class="modal">
              <h3>Edit Agent</h3>
              <div class="field"><label>Name</label><input name="edit-agent-name" value="\${escapeHtml(ui.draftAgentEdit.name)}" /></div>
              <div class="field"><label>Description</label><textarea name="edit-agent-description">\${escapeHtml(ui.draftAgentEdit.description)}</textarea></div>
              <div class="modal-actions">
                <button class="inline-button danger" data-action="open-delete-agent">Delete</button>
                <button class="inline-button" data-action="close-modal">Cancel</button>
                <button class="inline-button" data-action="save-agent-edit-submit">Save</button>
              </div>
            </div>
          </div>
        \`;
      }

      function renderDeleteConversationModal() {
        const target = state.data.resumeConversations.find((item) => item.windowId === ui.deleteWindowId);
        return h\`
          <div class="modal-root \${ui.modal === 'deleteConversation' ? 'open' : ''}">
            <div class="modal">
              <h3>Delete Conversation?</h3>
              <p>Deleting "\${escapeHtml(target?.title || '')}" cannot be undone.</p>
              <div class="modal-actions">
                <button class="inline-button \${ui.confirmChoice === 'no' ? 'active-choice' : ''}" data-action="close-modal">No</button>
                <button class="inline-button danger \${ui.confirmChoice === 'yes' ? 'active-choice' : ''}" data-action="delete-conversation-confirm">Yes</button>
              </div>
            </div>
          </div>
        \`;
      }

      function renderRenameConversationModal() {
        return h\`
          <div class="modal-root \${ui.modal === 'renameConversation' ? 'open' : ''}">
            <div class="modal">
              <h3>Rename Conversation</h3>
              <div class="field">
                <label>Title</label>
                <input name="conversation-title-input" value="\${escapeHtml(ui.draftConversationTitle)}" />
              </div>
              <div class="modal-actions">
                <button class="inline-button" data-action="close-modal">Cancel</button>
                <button class="inline-button" data-action="rename-conversation-submit">Save</button>
              </div>
            </div>
          </div>
        \`;
      }

      function renderAccountModal() {
        const providerLabel = ui.draftAccount.provider.charAt(0).toUpperCase() + ui.draftAccount.provider.slice(1);
        return h\`
          <div class="modal-root \${ui.modal === 'editAccount' ? 'open' : ''}">
            <div class="modal">
              <h3>\${ui.draftAccount.accountId ? 'Edit Account' : 'Connect ' + escapeHtml(providerLabel)}</h3>
              <div class="list-item-sub">This plugin connects accounts through the local CLI only.</div>
              <div class="field"><label>Provider</label><select name="account-provider" data-action="account-provider-changed">
                \${state.data.cliProviders.map((provider) => h\`<option value="\${provider.id}" \${ui.draftAccount.provider === provider.id ? 'selected' : ''}>\${escapeHtml(provider.label)}</option>\`).join('')}
              </select></div>
              <div class="field"><label>Name (optional)</label><input name="account-name" placeholder="\${escapeHtml(getDefaultAccountName(ui.draftAccount.provider, ui.draftAccount.connectionKind))}" value="\${escapeHtml(ui.draftAccount.displayName)}" /></div>
              <div class="list-item-sub">Choose the local CLI provider you want this account to use and give it a friendly name if helpful.</div>
              <div class="list-item-sub">CLI readiness is checked during connection. No API key or token is stored here.</div>
              <div class="field"><label>Description</label><textarea name="account-description">\${escapeHtml(ui.draftAccount.description)}</textarea></div>
              <div class="modal-actions">
                <button class="inline-button" data-action="close-modal">Cancel</button>
                <button class="inline-button" data-action="save-account-submit">\${ui.draftAccount.accountId ? 'Save' : 'Connect ' + escapeHtml(providerLabel)}</button>
              </div>
            </div>
          </div>
        \`;
      }

      function renderDeleteAccountModal() {
        const target = state.data.accounts.find((account) => account.accountId === ui.deleteAccountId);
        return h\`
          <div class="modal-root \${ui.modal === 'deleteAccount' ? 'open' : ''}">
            <div class="modal">
              <h3>Delete Account?</h3>
              <p>Deleting "\${escapeHtml(target?.displayName || '')}" cannot be undone.</p>
              <div class="modal-actions">
                <button class="inline-button \${ui.confirmChoice === 'no' ? 'active-choice' : ''}" data-action="close-modal">No</button>
                <button class="inline-button danger \${ui.confirmChoice === 'yes' ? 'active-choice' : ''}" data-action="delete-account-confirm">Yes</button>
              </div>
            </div>
          </div>
        \`;
      }

      function renderCompressionProfileModal() {
        return h\`
          <div class="modal-root \${ui.modal === 'editCompressionProfile' ? 'open' : ''}">
            <div class="modal">
              <h3>\${ui.draftCompressionProfile.profileId ? 'Edit Compression Profile' : 'Add Compression Profile'}</h3>
              <div class="field"><label>Name</label><input name="compression-profile-name" value="\${escapeHtml(ui.draftCompressionProfile.name)}" /></div>
              <div class="field"><label>Model</label><input name="compression-profile-model" value="\${escapeHtml(ui.draftCompressionProfile.model)}" /></div>
              <div class="field"><label>Skill ID</label><input name="compression-profile-skill-id" value="\${escapeHtml(ui.draftCompressionProfile.skillId)}" /></div>
              <div class="field"><label>Provider</label><input name="compression-profile-provider" value="\${escapeHtml(ui.draftCompressionProfile.provider)}" /></div>
              <div class="field"><label>Base URL</label><input name="compression-profile-base-url" value="\${escapeHtml(ui.draftCompressionProfile.baseUrl)}" /></div>
              <div class="field"><label>API Key</label><input name="compression-profile-api-key" value="\${escapeHtml(ui.draftCompressionProfile.apiKey)}" /></div>
              <div class="field"><label>Prompt Template</label><textarea name="compression-profile-prompt-template">\${escapeHtml(ui.draftCompressionProfile.promptTemplate)}</textarea></div>
              <div class="modal-actions">
                <button class="inline-button" data-action="close-modal">Cancel</button>
                <button class="inline-button" data-action="save-compression-profile-submit">Save</button>
              </div>
            </div>
          </div>
        \`;
      }

      function renderDeleteCompressionProfileModal() {
        const target = state.data.memory.profiles.find((profile) => profile.profileId === ui.deleteProfileId);
        return h\`
          <div class="modal-root \${ui.modal === 'deleteCompressionProfile' ? 'open' : ''}">
            <div class="modal">
              <h3>Delete Compression Profile?</h3>
              <p>Deleting "\${escapeHtml(target?.name || '')}" cannot be undone.</p>
              <div class="modal-actions">
                <button class="inline-button \${ui.confirmChoice === 'no' ? 'active-choice' : ''}" data-action="close-modal">No</button>
                <button class="inline-button danger \${ui.confirmChoice === 'yes' ? 'active-choice' : ''}" data-action="delete-compression-profile-confirm">Yes</button>
              </div>
            </div>
          </div>
        \`;
      }

      function renderDeleteAgentModal() {
        const target = state.data.snapshot.agents.find((agent) => agent.instanceId === ui.deleteAgentId);
        return h\`
          <div class="modal-root \${ui.modal === 'deleteAgent' ? 'open' : ''}">
            <div class="modal">
              <h3>Delete Agent?</h3>
              <p>Deleting "\${escapeHtml(target?.displayName || target?.roleLabel || '')}" cannot be undone.</p>
              <div class="modal-actions">
                <button class="inline-button \${ui.confirmChoice === 'no' ? 'active-choice' : ''}" data-action="close-modal">No</button>
                <button class="inline-button danger \${ui.confirmChoice === 'yes' ? 'active-choice' : ''}" data-action="delete-agent-confirm">Yes</button>
              </div>
            </div>
          </div>
        \`;
      }

      function renderRestoreTemplateModal() {
        const label =
          ui.restoreTemplateTarget === 'rawToMilestone'
            ? 'Raw → Milestone Prompt'
            : ui.restoreTemplateTarget === 'milestoneToProgression'
              ? 'Milestone → Progression Prompt'
              : 'Memory Injection Prompt';
        return h\`
          <div class="modal-root \${ui.modal === 'restoreTemplate' ? 'open' : ''}">
            <div class="modal">
              <h3>Restore Default Template?</h3>
              <p>Restore the default template for "\${escapeHtml(label)}"? Your current custom text will be replaced.</p>
              <div class="modal-actions">
                <button class="inline-button \${ui.confirmChoice === 'no' ? 'active-choice' : ''}" data-action="close-modal">No</button>
                <button class="inline-button danger \${ui.confirmChoice === 'yes' ? 'active-choice' : ''}" data-action="restore-template-confirm">Yes</button>
              </div>
            </div>
          </div>
        \`;
      }

      function renderCompactionApiKeyModal() {
        return h\`
          <div class="modal-root \${ui.modal === 'editCompactionApiKey' ? 'open' : ''}">
            <div class="modal">
              <h3>Enter API Key</h3>
              <p class="modal-hint">Save the hosted model settings first, then enter the API key used for compaction. The key is stored securely and is not shown again in the page.</p>
              <div class="field">
                <label>API Key</label>
                <input type="password" autocomplete="off" name="compaction-runtime-api-key" value="\${escapeHtml(ui.draftCompactionApiKey || '')}" />
              </div>
              <div class="modal-actions">
                <button class="inline-button" data-action="close-modal">Cancel</button>
                <button class="inline-button" data-action="save-compaction-api-key">Save</button>
              </div>
            </div>
          </div>
        \`;
      }
`
