# Conversation Branching Design

Date: 2026-04-28

## Goal

Allow the user to branch from a specific assistant message into a brand-new conversation window.

The new window should represent the source conversation **up to and including the selected message id**, while all later history is excluded.

This is not a visual duplicate. It is a new independent conversation that inherits historical context and then continues on its own.

## User Interaction

### Entry point

Add a small branch/fork icon to the right side of the assistant message header row:

- agent display name
- elapsed time
- branch icon

The entry only appears on assistant messages.

### Confirmation modal

Clicking the branch icon opens a confirmation modal.

Suggested behavior:

- title: `Create Branch Window`
- body:
  - `Create a new conversation window using all history up to this message?`
  - `The new window will inherit raw conversation and compressed memory up to this point, then continue independently.`
- actions:
  - `Cancel`
  - `Create Branch`

Cancel closes the modal with no side effects.

Confirm creates the new window and immediately switches the UI to it.

## Branch Cutoff

Branching is defined strictly by `message id`.

If the selected assistant message id is `N`, the new window contains only data whose effective source is `<= N`.

## Data Copy Rules

### 1. Messages

Copy all raw messages from source window where:

- `message.id <= cutoffMessageId`

Messages keep their original per-window ids in the new window.

This is safe because message ids are only unique within a window.

### 2. Raw history refs

Copy raw entry refs only for:

- `message_id <= cutoffMessageId`

### 3. Background

Copy background if:

- it has no source ranges, or
- all of its source ranges end at or before the cutoff

Do not partially trim background.

### 4. Milestones / Events / Progressions

Copy only entries whose `sourceMessageRanges` are fully contained within the cutoff.

That means:

- every source range must satisfy `endMessageId <= cutoffMessageId`

Entries that cross the cutoff are excluded entirely.

This keeps branching simple and avoids inventing partially-trimmed summaries.

### 5. Agents

Copy agent definitions from the source window:

- provider
- connection kind
- role label / display name
- description
- account binding

But do **not** copy runtime state:

- coverage
- load progress
- cli session id
- last interaction runtime continuity

Each cloned agent becomes a fresh agent in the new window.

This ensures the new window uses the existing memory loading/injection pipeline naturally.

### 6. Window metadata

The new window gets:

- a new `windowId`
- source project path
- a derived title, for example `Original Title Branch`

The new conversation is independent after creation.

### 7. Config

The new window should inherit the source window's current effective config snapshot, including:

- memory settings
- prompt templates
- appearance overrides
- compaction settings
- bridge config

This makes the branch behave like a continuation of the same working mode.

## Runtime Behavior After Branching

In the new branch window:

- historical raw messages already exist
- compressed history entries already exist
- cloned agents start with empty coverage

Therefore, when the user sends a message to any agent in the new window:

- loading detects missing context
- memory injection supplements the needed history
- the branch resumes naturally using the existing mechanism

This is the desired behavior.

## Selection Behavior

After branch creation:

- switch UI to the new window
- if the source assistant message had an `instanceId`, select the corresponding cloned agent in the new window
- otherwise leave the current agent unset

## Non-goals

This feature does **not**:

- preserve live CLI session continuity
- copy messages after the cutoff
- partially split milestone/progression entries
- merge branches back together

## Implementation Plan

### Backend

Add a branch creation operation in project/window runtime services:

- input:
  - `sourceWindowId`
  - `cutoffMessageId`
- output:
  - new conversation summary
  - selected cloned agent id if available

### UI

Add:

- assistant header branch button
- confirmation modal
- webview command: `conversation/branchFromMessage`

### Testing

Must cover:

- messages copied only through cutoff
- later messages excluded
- raw refs copied correctly
- only fully-contained milestone/progression/background entries copied
- cloned agents have fresh coverage and no cli session id
- new branch window selects the expected cloned agent
- sending in the branch causes missing context to be loaded
