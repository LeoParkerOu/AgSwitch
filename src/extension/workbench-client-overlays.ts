export const CONVERSATION_TAB_OVERLAY_HELPERS = `
      function getOverlayItems() {
        if (ui.overlay === 'agents') {
          return [
            ...state.data.snapshot.agents.map((agent) => ({
              type: 'agent',
              id: agent.instanceId,
            })),
            { type: 'create-agent', id: 'create-agent' },
          ];
        }
        if (ui.overlay === 'resume') {
          return [
            ...state.data.resumeConversations.map((conversation) => ({
              type: 'conversation',
              id: conversation.windowId,
            })),
            { type: 'create-conversation', id: 'create-conversation' },
          ];
        }
        return [];
      }

      function syncOverlayIndex() {
        const items = getOverlayItems();
        if (items.length === 0) {
          ui.overlayIndex = 0;
          return;
        }
        ui.overlayIndex = Math.max(0, Math.min(ui.overlayIndex, items.length - 1));
      }

      function openOverlay(name) {
        ui.overlay = name;
        if (name === 'agents') {
          const activeIndex = state.data.snapshot.agents.findIndex((agent) => agent.instanceId === state.data.currentAgentId);
          ui.overlayIndex = activeIndex >= 0 ? activeIndex : 0;
        } else if (name === 'resume') {
          const activeIndex = state.data.resumeConversations.findIndex((conversation) => conversation.windowId === state.data.currentWindowId);
          ui.overlayIndex = activeIndex >= 0 ? activeIndex : 0;
        } else {
          ui.overlayIndex = 0;
        }
        syncOverlayIndex();
      }

      function closeOverlay() {
        ui.overlay = 'none';
        ui.overlayIndex = 0;
      }

      function activateOverlayItem() {
        const item = getOverlayItems()[ui.overlayIndex];
        if (!item) return;
        if (item.type === 'agent') {
          post('agent/select', { instanceId: item.id });
          closeOverlay();
          render();
          return;
        }
        if (item.type === 'create-agent') {
          ui.modal = 'createAgent';
          closeOverlay();
          render();
          return;
        }
        if (item.type === 'create-conversation') {
          post('conversation/create', {});
          showToast('New conversation tab opened.', 'success');
          closeOverlay();
          render();
          return;
        }
        if (item.type === 'conversation') {
          post('conversation/select', { windowId: item.id, source: 'resume' });
          closeOverlay();
          render();
          return;
        }
      }
`
