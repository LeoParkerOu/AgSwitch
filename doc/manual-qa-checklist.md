# Manual QA Checklist

## Goal

Validate the first interactive conversation-tab flow before wider testing.

## Preconditions

- Open a conversation tab with `VS Plugin: Open Conversation Tab`
- Keep the command palette available for fallback inspection

## First-Time Setup

1. Start from a state with no connected accounts.
2. Verify chat offers a direct `Connect Account` action instead of sending you hunting through settings.
3. Open the connect flow and verify the first step offers explicit connection options such as:
   - `Claude CLI`
   - `Claude Token`
   - `Codex CLI`
   - `Codex Token`
4. Verify Chinese input composition does not submit the modal when pressing `Enter` to confirm characters.
5. For a CLI option like `Claude CLI`, verify the flow checks the local CLI instead of asking for a token.
6. If the CLI is missing or not signed in, verify the UI clearly tells the user to install it or finish sign-in in Terminal on this Mac.
7. If the CLI is ready, complete the flow and verify a success message clearly says the account is connected.
8. Verify that, if the current conversation has no agents yet and the connected account is usable, a default agent appears automatically so chat can start immediately.

## Chat Flow

1. Open a conversation tab and verify the chat composer is focused.
2. Type a normal message with an active agent and confirm it is appended to the conversation.
3. Press `Enter` in the composer to send.
4. Press `Shift+Enter` in the composer to insert a newline instead of sending.
5. Verify the message list scrolls to the newest message after sending.
6. Verify the composer is disabled when no current agent exists.
7. If there is no active agent, verify the empty state offers direct next-step actions such as `Connect Account`, `Create Agent`, or `Settings`.

## Agent Switching

1. Click the top-left agent anchor and confirm the agent overlay opens.
2. Verify the current agent is marked as `Current agent`.
3. Use `ArrowUp` / `ArrowDown` to move selection.
4. Press `Enter` to switch agents.
5. Type `/switch` in the composer and confirm the same overlay opens.
6. Create a new agent from the overlay and confirm the conversation switches to it automatically.

## Saved Conversations

1. Type `/resume` in the composer and confirm the resume overlay opens.
2. Verify the current conversation is marked as `Already open in this tab`.
3. Use keyboard navigation and `Enter` to open or reveal another saved conversation tab.
4. Create a new conversation from the overlay and confirm a new conversation tab opens immediately.
5. Select a conversation in the overlay, press `Delete`, and verify the confirmation modal defaults to `No`.
6. Confirm deletion only happens after actively switching to `Yes`.

## Conversation Tabs

1. Click the top-right `+` button and confirm a new plugin tab opens instead of replacing the current conversation.
2. Type `/create` in the composer and confirm it opens a new conversation tab with the same behavior as `+`.
3. Verify untitled conversations are named `Untitled` with no numeric suffix.
4. Switch between two open conversation tabs and confirm each tab preserves its own scroll position and composer draft.
5. Open a saved conversation from `/resume` and confirm it opens or reveals a plugin tab and lands at the newest content.

## Settings

1. Open settings from the top-right button.
2. Verify the page opens to the expected section and shows inline save/delete notices.
3. Connect an account from `Accounts` and confirm both toast + inline notice appear.
4. Edit an existing account without re-entering the credential and confirm it saves.
5. Try deleting an in-use account and verify deletion is blocked.
6. Update `N / M` and save.
7. Update the primary compression profile and save.
8. Add, edit, set-primary, and delete a secondary compression profile.
9. Return to chat and verify focus goes back to the composer.

## Conversation and Agent Editing

1. Rename the current conversation from the top bar.
2. Verify the new name appears in both the title bar and `/resume` list.
3. Open `Edit Agent`, change the name/description, and save.
4. Delete an agent and verify the confirmation modal defaults to `No`.

## Claude CLI Happy Path

1. Connect a `Claude CLI` account.
2. Confirm the account appears in `Settings → Accounts` with:
   - `Claude CLI`
   - `CLI ready` (or the appropriate CLI status)
3. Create an agent from that CLI account.
4. Send a normal chat message.
5. Verify the Claude CLI response streams back into the conversation as raw text blocks rather than chat bubbles and is saved as a normal assistant message.

## Empty States

1. With no accounts configured, verify chat prompts the user to connect an account and offers a direct `Connect Account` action.
2. With accounts but no usable default agent, verify chat prompts the user to create/select an agent and offers direct actions.
3. With no saved conversations, verify `/resume` shows the empty-state guidance.
4. With no accounts, verify settings show the account empty state.

## Keyboard and Focus

1. Confirm focus moves into newly opened overlays.
2. Confirm focus lands on the first useful field when opening create/edit modals.
3. Confirm focus returns to the chat composer after closing overlays/modals and when returning from settings.
4. Confirm `Esc` closes modal first, then overlay, then exits settings back to chat.

## Expected Outcome

- All high-frequency flows feel coherent without requiring mouse-only recovery
- No destructive action triggers without an explicit confirmation change
- Chat remains a plain message container: what the agent outputs is what the user sees
