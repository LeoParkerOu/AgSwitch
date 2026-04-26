export const CONVERSATION_TAB_SETTINGS_HELPERS = `
      function renderAppearanceSection() {
        const draft = ui.draftAppearance || {
          window: { skin: 'default', density: 'default', fontSize: 'default' },
          defaults: { skin: 'dark', density: 'comfortable', fontSize: 'medium', language: 'en' },
        };

        return h\`
          <div class="settings-flow">
            <div class="settings-block">
              <div class="settings-block-title">\${escapeHtml(t('appearance_theme'))}</div>
              <div class="settings-row">
                <div>
                  <div class="settings-row-label">\${escapeHtml(t('appearance_current_window'))}</div>
                  <div class="settings-row-help">\${escapeHtml(t('appearance_theme_help_current'))}</div>
                </div>
                <select name="appearance-window-skin">
                  <option value="default" \${draft.window.skin === 'default' ? 'selected' : ''}>\${escapeHtml(t('appearance_follow_default'))}</option>
                  <option value="dark" \${draft.window.skin === 'dark' ? 'selected' : ''}>\${escapeHtml(t('appearance_dark'))}</option>
                  <option value="light" \${draft.window.skin === 'light' ? 'selected' : ''}>\${escapeHtml(t('appearance_light'))}</option>
                </select>
              </div>
              <div class="settings-row">
                <div>
                  <div class="settings-row-label">\${escapeHtml(t('appearance_new_window_default'))}</div>
                  <div class="settings-row-help">\${escapeHtml(t('appearance_theme_help_default'))}</div>
                </div>
                <select name="appearance-default-skin">
                  <option value="dark" \${draft.defaults.skin === 'dark' ? 'selected' : ''}>\${escapeHtml(t('appearance_dark'))}</option>
                  <option value="light" \${draft.defaults.skin === 'light' ? 'selected' : ''}>\${escapeHtml(t('appearance_light'))}</option>
                </select>
              </div>
            </div>

            <div class="settings-divider"></div>

            <div class="settings-block">
              <div class="settings-block-title">\${escapeHtml(t('appearance_density'))}</div>
              <div class="settings-row">
                <div>
                  <div class="settings-row-label">\${escapeHtml(t('appearance_current_window'))}</div>
                  <div class="settings-row-help">\${escapeHtml(t('appearance_density_help_current'))}</div>
                </div>
                <select name="appearance-window-density">
                  <option value="default" \${draft.window.density === 'default' ? 'selected' : ''}>\${escapeHtml(t('appearance_follow_default'))}</option>
                  <option value="comfortable" \${draft.window.density === 'comfortable' ? 'selected' : ''}>\${escapeHtml(t('appearance_comfortable'))}</option>
                  <option value="compact" \${draft.window.density === 'compact' ? 'selected' : ''}>\${escapeHtml(t('appearance_compact'))}</option>
                </select>
              </div>
              <div class="settings-row">
                <div>
                  <div class="settings-row-label">\${escapeHtml(t('appearance_new_window_default'))}</div>
                  <div class="settings-row-help">\${escapeHtml(t('appearance_density_help_default'))}</div>
                </div>
                <select name="appearance-default-density">
                  <option value="comfortable" \${draft.defaults.density === 'comfortable' ? 'selected' : ''}>\${escapeHtml(t('appearance_comfortable'))}</option>
                  <option value="compact" \${draft.defaults.density === 'compact' ? 'selected' : ''}>\${escapeHtml(t('appearance_compact'))}</option>
                </select>
              </div>
            </div>

            <div class="settings-divider"></div>

            <div class="settings-block">
              <div class="settings-block-title">\${escapeHtml(t('appearance_font_size'))}</div>
              <div class="settings-row">
                <div>
                  <div class="settings-row-label">\${escapeHtml(t('appearance_current_window'))}</div>
                  <div class="settings-row-help">\${escapeHtml(t('appearance_font_help_current'))}</div>
                </div>
                <select name="appearance-window-font-size">
                  <option value="default" \${draft.window.fontSize === 'default' ? 'selected' : ''}>\${escapeHtml(t('appearance_follow_default'))}</option>
                  <option value="small" \${draft.window.fontSize === 'small' ? 'selected' : ''}>\${escapeHtml(t('appearance_small'))}</option>
                  <option value="medium" \${draft.window.fontSize === 'medium' ? 'selected' : ''}>\${escapeHtml(t('appearance_medium'))}</option>
                  <option value="large" \${draft.window.fontSize === 'large' ? 'selected' : ''}>\${escapeHtml(t('appearance_large'))}</option>
                </select>
              </div>
              <div class="settings-row">
                <div>
                  <div class="settings-row-label">\${escapeHtml(t('appearance_new_window_default'))}</div>
                  <div class="settings-row-help">\${escapeHtml(t('appearance_font_help_default'))}</div>
                </div>
                <select name="appearance-default-font-size">
                  <option value="small" \${draft.defaults.fontSize === 'small' ? 'selected' : ''}>\${escapeHtml(t('appearance_small'))}</option>
                  <option value="medium" \${draft.defaults.fontSize === 'medium' ? 'selected' : ''}>\${escapeHtml(t('appearance_medium'))}</option>
                  <option value="large" \${draft.defaults.fontSize === 'large' ? 'selected' : ''}>\${escapeHtml(t('appearance_large'))}</option>
                </select>
              </div>
            </div>

            <div class="settings-divider"></div>

            <div class="settings-block">
              <div class="settings-block-title">\${escapeHtml(t('appearance_language'))}</div>
              <div class="settings-row">
                <div>
                  <div class="settings-row-label">\${escapeHtml(t('appearance_language_label'))}</div>
                  <div class="settings-row-help">\${escapeHtml(t('appearance_language_help'))}</div>
                </div>
                <select name="appearance-default-language">
                  <option value="en" \${draft.defaults.language === 'en' ? 'selected' : ''}>English</option>
                  <option value="zh" \${draft.defaults.language === 'zh' ? 'selected' : ''}>中文</option>
                  <option value="fr" \${draft.defaults.language === 'fr' ? 'selected' : ''}>Francais</option>
                  <option value="es" \${draft.defaults.language === 'es' ? 'selected' : ''}>Espanol</option>
                  <option value="ru" \${draft.defaults.language === 'ru' ? 'selected' : ''}>Russkiy</option>
                </select>
              </div>
            </div>

            <div class="settings-actions">
              <button class="inline-button" data-action="save-appearance">\${escapeHtml(t('appearance_save'))}</button>
            </div>
          </div>
        \`;
      }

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
        const connectedProviders = new Set(
          accounts.map((account) => getCliProviderMeta(account.provider)?.id || account.provider)
        );
        const availableProviders = state.data.cliProviders.filter((provider) => !connectedProviders.has(provider.id));
        const addMenu = ui.accountAddMenuOpen
          ? h\`
              <div class="settings-add-menu">
                \${availableProviders.length === 0
                  ? '<div class="settings-add-menu-empty">' + escapeHtml(t('account_provider_added_all')) + '</div>'
                  : availableProviders.map((provider) => h\`
                      <button class="settings-add-menu-item" data-action="add-account-provider" data-provider="\${escapeHtml(provider.id)}">
                        \${escapeHtml(provider.label)}
                      </button>
                    \`).join('')}
              </div>
            \`
          : '';
        const accountItems = accounts.map((account) => {
          const usageCount = getAccountUsageCount(account.accountId);
          const usageLabel = usageCount > 0
            ? t('account_used_count').replace('{count}', String(usageCount)).replace('{suffix}', usageCount === 1 ? '' : 's')
            : t('account_used_none');
          const cliStatusLabel = getCliStatusLabel(account.cliStatus);
          const cliStatusDetail = getCliStatusDetail(account.provider, account.cliStatus);

          return h\`
            <div class="account-row">
              <div class="account-row-main">
                <div class="account-row-title">
                  <span>\${escapeHtml(account.displayName)}</span>
                  \${account.isDefault ? '<span class="default-badge">' + escapeHtml(t('account_default')) + '</span>' : ''}
                </div>
                <div class="account-row-meta">\${escapeHtml(getProviderDisplayName(account.provider))}</div>
                \${account.description ? h\`<div class="account-row-meta">\${escapeHtml(account.description)}</div>\` : ''}
                <div class="account-row-meta">\${escapeHtml(cliStatusLabel)}</div>
                <div class="account-row-meta">\${escapeHtml(cliStatusDetail)}</div>
                <div class="account-row-meta">\${escapeHtml(usageLabel)}</div>
              </div>
              <div class="account-row-actions">
                \${!account.isDefault ? h\`<button class="inline-button" data-action="set-default-account" data-account-id="\${escapeHtml(account.accountId)}">\${escapeHtml(t('account_set_default'))}</button>\` : ''}
                <button class="inline-button" data-action="edit-account" data-account-id="\${escapeHtml(account.accountId)}">\${escapeHtml(t('account_edit'))}</button>
                <button class="inline-button" data-action="delete-account" data-account-id="\${escapeHtml(account.accountId)}" \${usageCount > 0 || account.isDefault ? 'disabled' : ''}>\${escapeHtml(t('account_delete'))}</button>
              </div>
            </div>
          \`;
        }).join('');

        return h\`
          <div class="settings-flow">
            <div class="settings-inline-header">
              <h3>\${escapeHtml(t('account_title'))}</h3>
              <div class="settings-add-anchor">
                <button class="inline-button" data-action="toggle-add-account-menu" \${availableProviders.length === 0 ? 'disabled' : ''}>\${escapeHtml(t('account_add'))}</button>
                \${addMenu}
              </div>
            </div>
            <div class="account-list">
              \${accounts.length === 0 ? '<div class="empty">' + escapeHtml(t('account_empty')) + '</div>' : accountItems}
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
          <div class="settings-flow">
          <div class="settings-block">
            <div class="settings-inline-header">
              <h3>\${escapeHtml(t('memory_rules'))}</h3>
            </div>
            <div class="field">
              <label>N</label>
              <div class="field-help">\${escapeHtml(t('memory_n_help'))}</div>
              <input name="memory-n" value="\${escapeHtml(state.data.memory.config.historyRawBatchSize)}" />
            </div>
            <div class="field">
              <label>M</label>
              <div class="field-help">\${escapeHtml(t('memory_m_help'))}</div>
              <input name="memory-m" value="\${escapeHtml(state.data.memory.config.progressionCompactionThreshold)}" />
            </div>
            <div class="modal-actions">
              <button class="inline-button" data-action="save-memory-settings">\${escapeHtml(t('memory_save_nm'))}</button>
            </div>
          </div>
          <div class="settings-divider"></div>
          <div class="settings-block">
            <div class="settings-inline-header">
              <h3>\${escapeHtml(t('memory_raw_prompt'))}</h3>
            </div>
            <div class="field">
              <label>\${escapeHtml(t('memory_prompt_template'))}</label>
              <div class="field-help">\${escapeHtml(t('memory_raw_prompt_help'))}</div>
              <textarea class="prompt-template-editor" name="profile-prompt">\${escapeHtml(draft.promptTemplate)}</textarea>
            </div>
            <div class="modal-actions">
              <button class="inline-button" data-action="save-primary-profile">\${escapeHtml(t('memory_save'))}</button>
              <button class="inline-button" data-action="restore-primary-profile-default">\${escapeHtml(t('memory_restore'))}</button>
            </div>
          </div>
          <div class="settings-divider"></div>
          <div class="settings-block">
            <div class="settings-inline-header">
              <h3>\${escapeHtml(t('memory_progression_prompt'))}</h3>
            </div>
            <div class="field">
              <label>\${escapeHtml(t('memory_prompt_template'))}</label>
              <div class="field-help">\${escapeHtml(t('memory_progression_prompt_help'))}</div>
              <textarea class="prompt-template-editor" name="progression-prompt">\${escapeHtml(progressionDraft.promptTemplate)}</textarea>
            </div>
            <div class="modal-actions">
              <button class="inline-button" data-action="save-progression-compression">\${escapeHtml(t('memory_save'))}</button>
              <button class="inline-button" data-action="restore-progression-prompt-default">\${escapeHtml(t('memory_restore'))}</button>
            </div>
          </div>
          <div class="settings-divider"></div>
          <div class="settings-block">
            <div class="settings-inline-header">
              <h3>\${escapeHtml(t('memory_injection_prompt'))}</h3>
            </div>
            <div class="field">
              <label>\${escapeHtml(t('memory_prompt_template'))}</label>
              <div class="field-help">\${escapeHtml(t('memory_injection_prompt_help'))}</div>
              <textarea class="prompt-template-editor" name="memory-injection-prompt">\${escapeHtml(injectionDraft.promptTemplate)}</textarea>
            </div>
            <div class="modal-actions">
              <button class="inline-button" data-action="save-memory-injection">\${escapeHtml(t('memory_save'))}</button>
              <button class="inline-button" data-action="restore-memory-injection-default">\${escapeHtml(t('memory_restore'))}</button>
            </div>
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
        const modelOptions = getCompactionModelOptions(draft.provider || 'openai');

        return h\`
          <div class="settings-flow">
          <div class="settings-block">
            <div class="settings-inline-header">
              <h3>\${escapeHtml(t('compaction_runtime'))}</h3>
            </div>
            <div class="field">
              <label>\${escapeHtml(t('compaction_mode'))}</label>
              <div class="field-help">\${escapeHtml(t('compaction_mode_help'))}</div>
              <select name="compaction-target-type" data-action="compaction-target-type-changed">
                <option value="account" \${draft.targetType === 'account' ? 'selected' : ''}>\${escapeHtml(t('compaction_mode_account'))}</option>
                <option value="direct" \${draft.targetType === 'direct' ? 'selected' : ''}>\${escapeHtml(t('compaction_mode_token'))}</option>
              </select>
            </div>
            <div class="settings-row">
              <div>
                <div class="settings-row-label">\${escapeHtml(t('compaction_mode'))}</div>
                <div class="settings-row-help">\${escapeHtml(draft.targetType === 'account' ? t('compaction_mode_account') : t('compaction_mode_token'))}</div>
              </div>
            </div>
            \${draft.targetType === 'account' ? h\`
            <div class="field">
              <label>\${escapeHtml(t('compaction_account'))}</label>
              <div class="field-help">\${escapeHtml(t('compaction_account_help'))}</div>
              <select name="compaction-account-id">
                \${draft.accountId ? '' : '<option value="">' + escapeHtml(t('compaction_select_account')) + '</option>'}
                \${accountOptions}
              </select>
            </div>
            \` : h\`
            <div class="field">
              <label>\${escapeHtml(t('compaction_provider'))}</label>
              <div class="field-help">\${escapeHtml(t('compaction_provider_help'))}</div>
              <select name="compaction-provider" data-action="compaction-provider-changed">
                <option value="openai" \${draft.provider === 'openai' ? 'selected' : ''}>OpenAI</option>
                <option value="anthropic" \${draft.provider === 'anthropic' ? 'selected' : ''}>Anthropic</option>
                <option value="openrouter" \${draft.provider === 'openrouter' ? 'selected' : ''}>OpenRouter</option>
                <option value="gemini" \${draft.provider === 'gemini' ? 'selected' : ''}>Gemini</option>
                <option value="deepseek" \${draft.provider === 'deepseek' ? 'selected' : ''}>DeepSeek</option>
                <option value="qwen" \${draft.provider === 'qwen' ? 'selected' : ''}>Qwen</option>
                <option value="moonshot" \${draft.provider === 'moonshot' ? 'selected' : ''}>Moonshot</option>
                <option value="minimax" \${draft.provider === 'minimax' ? 'selected' : ''}>MiniMax</option>
              </select>
            </div>
            <div class="field">
              <label>\${escapeHtml(t('compaction_model'))}</label>
              <div class="field-help">\${escapeHtml(t('compaction_model_help'))}</div>
              \${modelOptions.length > 0 ? h\`
                <select name="compaction-model" data-action="compaction-model-changed">
                  <option value="">\${escapeHtml(t('compaction_select_model'))}</option>
                  \${modelOptions.map((model) => h\`<option value="\${escapeHtml(model)}" \${draft.model === model ? 'selected' : ''}>\${escapeHtml(model)}</option>\`).join('')}
                </select>
              \` : h\`<input name="compaction-model-custom" value="\${escapeHtml(draft.model)}" placeholder="Model" />\`}
            </div>
            <div class="field">
              <label>\${escapeHtml(t('compaction_base_url'))}</label>
              <div class="field-help">\${escapeHtml(t('compaction_base_url_help'))}</div>
              <input name="compaction-base-url" value="\${escapeHtml(draft.baseUrl)}" placeholder="Optional" />
            </div>
            <div class="field">
              <label>\${escapeHtml(t('compaction_api_key'))}</label>
              <div class="field-help">\${escapeHtml(t('compaction_api_key_help'))}</div>
              <button class="inline-button" data-action="open-compaction-api-key">\${escapeHtml(draft.hasDirectApiKey ? t('compaction_api_key_update') : t('compaction_api_key_add'))}</button>
            </div>
            \`}
            <div class="settings-actions">
              <button class="inline-button" data-action="save-compaction-runtime">\${escapeHtml(t('compaction_save'))}</button>
            </div>
          </div>
          </div>
        \`;
      }

      function renderSettingsPage() {
        return h\`
          <div class="settings-page">
            <div class="settings-nav">
              <button class="\${ui.settingsSection === 'appearance' ? 'active' : ''}" data-action="show-settings-appearance">\${escapeHtml(t('settings_appearance'))}</button>
              <button class="\${ui.settingsSection === 'accounts' ? 'active' : ''}" data-action="show-settings-accounts">\${escapeHtml(t('settings_accounts'))}</button>
              <button class="\${ui.settingsSection === 'memory' ? 'active' : ''}" data-action="show-settings-memory">\${escapeHtml(t('settings_memory'))}</button>
              <button class="\${ui.settingsSection === 'compaction' ? 'active' : ''}" data-action="show-settings-compaction">\${escapeHtml(t('settings_compaction'))}</button>
            </div>
            <div class="settings-section">
              \${ui.settingsNotice && (!ui.settingsNotice.section || ui.settingsNotice.section === ui.settingsSection)
                ? h\`<div class="settings-notice \${escapeHtml(ui.settingsNotice.tone)}">\${escapeHtml(ui.settingsNotice.message)}</div>\`
                : ''}
              \${ui.settingsSection === 'appearance'
                ? renderAppearanceSection()
                : ui.settingsSection === 'accounts'
                ? renderAccountsSection()
                : ui.settingsSection === 'memory'
                  ? renderMemorySection()
                  : renderCompactionSection()}
            </div>
          </div>
        \`;
      }
`
