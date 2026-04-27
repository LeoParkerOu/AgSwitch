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
                  <h3>\${escapeHtml(t('modal_final_send_title'))}</h3>
                  <div class="modal-hint">\${escapeHtml(t('modal_final_send_help'))}</div>
                </div>
                <button type="button" class="inline-button final-send-close-button" data-action="close-modal" aria-label="Close final send preview">×</button>
              </div>
              <div class="field">
                <label>\${escapeHtml(t('modal_final_send_label'))}</label>
                <textarea
                  class="final-send-editor"
                  name="final-send-preview-editor"
                  placeholder="\${escapeHtml(t('modal_final_send_placeholder'))}"
                  \${preview.loading ? 'disabled' : ''}
                >\${escapeHtml(preview.draftContent || '')}</textarea>
              </div>
              <div class="modal-actions">
                <button class="inline-button" data-action="close-modal">\${escapeHtml(t('common_cancel'))}</button>
                <button class="inline-button" data-action="submit-final-send-preview" \${preview.loading ? 'disabled' : ''}>\${escapeHtml(t('common_send'))}</button>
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
              <h3>\${escapeHtml(t('create_agent_title'))}</h3>
              <div class="field">
                <label>\${escapeHtml(t('create_agent_account'))}</label>
                \${hasAccounts
                  ? h\`<select name="agent-account" data-action="agent-account-changed">
                      \${accounts.map((a) => h\`
                        <option value="\${escapeHtml(a.accountId)}" \${(d.accountId ? d.accountId === a.accountId : selectedAccount?.accountId === a.accountId) ? 'selected' : ''}>
                          \${escapeHtml(getProviderDisplayName(a.provider).replace(/\\s+CLI$/i, ''))}
                        </option>
                      \`).join('')}
                    </select>\`
                  : h\`<div class="list-item-sub">\${escapeHtml(t('create_agent_empty'))}</div>\`}
              </div>
              \${selectedAccount && selectedAccount.connectionKind === 'cli'
                ? h\`
                    <div class="list-item-sub">\${escapeHtml(getCliStatusLabel(selectedAccount.cliStatus))}</div>
                    <div class="list-item-sub">\${escapeHtml(getCliStatusDetail(selectedAccount.provider, selectedAccount.cliStatus))}</div>
                  \`
                : ''}
              <div class="field">
                <label>\${escapeHtml(t('create_agent_name'))} <span class="modal-hint">(\${escapeHtml(t('create_agent_optional'))})</span></label>
                <input name="agent-name" placeholder="\${escapeHtml(defaultName)}" value="\${escapeHtml(d.name)}" />
              </div>
              <div class="field">
                <label>\${escapeHtml(t('create_agent_description'))} <span class="modal-hint">(\${escapeHtml(t('create_agent_optional'))})</span></label>
                <textarea name="agent-description">\${escapeHtml(d.description)}</textarea>
              </div>
              <div class="modal-actions">
                <button class="inline-button" data-action="close-modal">\${escapeHtml(t('common_cancel'))}</button>
                \${!hasAccounts
                  ? h\`<button class="inline-button" data-action="open-add-account">\${escapeHtml(t('create_agent_add_account'))}</button>\`
                  : h\`<button class="inline-button" data-action="create-agent-submit" \${selectedCliNotReady ? 'disabled' : ''}>\${escapeHtml(t('create_agent_create'))}</button>\`}
              </div>
            </div>
          </div>
        \`;
      }

      function renderBranchConversationModal() {
        if (ui.modal !== 'branchConversation') {
          return h\`<div class="modal-root"></div>\`;
        }
        return h\`
          <div class="modal-root open">
            <div class="modal">
              <h3>\${escapeHtml(t('branch_conversation_title'))}</h3>
              <p>\${escapeHtml(t('branch_conversation_help'))}</p>
              <div class="modal-actions">
                <button class="inline-button \${ui.confirmChoice === 'no' ? 'active-choice' : ''}" data-action="close-modal">\${escapeHtml(t('common_cancel'))}</button>
                <button class="inline-button \${ui.confirmChoice === 'yes' ? 'active-choice' : ''}" data-action="branch-conversation-confirm">\${escapeHtml(t('branch_conversation_confirm'))}</button>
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
              <h3>\${ui.draftAccount.accountId ? 'Edit Account' : 'Add Account'}</h3>
              <div class="field"><label>Provider</label><select name="account-provider" data-action="account-provider-changed">
                \${state.data.cliProviders.map((provider) => h\`<option value="\${provider.id}" \${ui.draftAccount.provider === provider.id ? 'selected' : ''}>\${escapeHtml(provider.label)}</option>\`).join('')}
              </select></div>
              <div class="field"><label>Name (optional)</label><input name="account-name" placeholder="\${escapeHtml(getDefaultAccountName(ui.draftAccount.provider, ui.draftAccount.connectionKind))}" value="\${escapeHtml(ui.draftAccount.displayName)}" /></div>
              <div class="list-item-sub">Choose a provider and give it a friendly name if helpful.</div>
              <div class="list-item-sub">This product uses local CLI accounts only.</div>
              <div class="field"><label>Description</label><textarea name="account-description">\${escapeHtml(ui.draftAccount.description)}</textarea></div>
              <div class="modal-actions">
                <button class="inline-button" data-action="close-modal">Cancel</button>
                <button class="inline-button" data-action="save-account-submit">\${ui.draftAccount.accountId ? 'Save' : 'Add'}</button>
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
