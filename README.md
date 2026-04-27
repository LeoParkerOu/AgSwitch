# AgSwitch

AgSwitch is a VS Code extension for running long-lived, multi-agent coding conversations inside tabbed webviews.

It is designed around a simple product model:

- one conversation = one VS Code tab
- one conversation can contain multiple agents
- the main provider flow is local CLI-first
- long conversations are supported through memory loading and compression

## What It Does

AgSwitch lets you stay inside VS Code while working with different coding agents in the same project context.

Main capabilities:

- create one or more conversation tabs
- create and switch between agents inside a conversation
- support local CLI providers such as:
  - Claude Code
  - Codex
  - OpenCode
  - GitHub Copilot CLI
  - Gemini CLI
- resume saved conversations in the current extension session
- attach local files and images
- paste local files and images directly into the composer
- preview and edit the final prompt before sending
- keep chat display, memory, and final-send prompt separated correctly
- compress older history into milestones and progressions for long-running threads
- branch a conversation from a specific assistant message into a new window
- use a raw-history lookup command when an agent needs to inspect earlier uncompressed context
- configure appearance, language, accounts, memory, and compaction from Settings

## Core Product Model

### Conversation Tabs

Each conversation lives in its own VS Code webview tab. A conversation keeps:

- its own messages
- its own agents
- its own memory/compression state
- its own settings overrides where applicable

### Multi-Agent Flow

A single conversation can contain multiple agents. You can:

- create a new agent from a connected account
- switch between agents in the same conversation
- keep shared project history available through the memory loading mechanism

### CLI-First Providers

The main agent flow uses local CLI providers instead of a browser-style chat backend.

This means the extension expects the provider CLI to exist locally and to be correctly authenticated on the machine.

## Key Features

### 1. Final Send Preview

Before sending a message, you can open the eye icon to inspect the actual prompt that will be sent to the current agent.

Behavior:

- the composer keeps the raw user input
- the preview shows the final send draft
- the final send draft can include memory supplementation and attachment context
- editing the preview changes only what is sent
- chat display and stored memory still keep the raw original user input

### 2. Memory and Compression

AgSwitch supports long conversations through a layered memory system.

It keeps:

- recent raw messages
- milestone summaries made from older raw messages
- progression summaries made from older milestones

This allows the extension to reduce prompt size while still preserving retrievable project context.

### 3. Message-ID Anchored Memory

The memory system is now designed around `message id` instead of turn numbering.

That means:

- raw messages can be referenced by single message id
- compressed memory can reference message ranges such as `101-108`
- important events can point back to exact history locations

### 4. Raw History Lookup

When an agent receives memory supplementation and still needs more detail, it can use the bundled history lookup command to inspect raw history by:

- message range
- specific message ids
- file path

This is intended to reduce token waste while still keeping full history reachable when needed.

### 5. Conversation Branching

Any assistant message can become a branch point.

From the assistant message header, you can create a branch window based on the history up to that message.

The new branch window:

- opens as a new conversation tab
- keeps the original conversation tab untouched
- copies raw messages up to the selected message
- copies compatible compressed memory up to that cutoff
- resets runtime coverage so the new branch can rehydrate context through the normal memory-loading pipeline

### 6. Appearance and Language

The Settings page supports:

- light and dark themes
- density options
- font size options
- global language selection

Language affects both the visible UI and the built-in prompt template defaults.

## Settings Areas

Current main Settings sections:

- `Appearance`
- `Accounts`
- `Memory`
- `Compaction`

### Appearance

- current window theme
- default theme for new windows
- density
- font size
- global language

### Accounts

- connect supported CLI providers
- edit provider display names and descriptions
- choose a default account

### Memory

- configure raw-to-milestone prompt
- configure milestone-to-progression prompt
- configure memory injection prompt
- configure `N / M` compaction thresholds

### Compaction

- choose compaction runtime mode
- use an existing connected account
- or configure token/direct model settings when needed

## Repository Structure

- `src/` — extension source code
- `dist/` — built output used by the extension runtime
- `doc/` — design notes, implementation plans, QA reports, and feature documents
- `tools/` — helper scripts such as history lookup

## Local Installation and Development

### Requirements

Recommended local environment:

- Node.js 20+
- npm
- VS Code
- one or more supported local provider CLIs installed and authenticated

### Install Dependencies

```bash
npm install
```

### Build the Extension

```bash
npm run build
```

### Run Type Check

```bash
npm run check
```

### Run Tests

```bash
npm test
```

### Launch the Extension in VS Code

Use the standard VS Code extension development flow:

1. open this repository in VS Code
2. run `npm install`
3. run `npm run build`
4. press `F5`
5. VS Code will open an `Extension Development Host`
6. run the `AgSwitch: Open Conversation Tab` command

### Rebuild After Frontend Changes

This project runs from `dist/`, not directly from `src/`.

After changing webview code, styles, or extension logic:

```bash
npm run build
```

If you changed the webview shell structure, make sure the webview HTML version is updated so old cached HTML is not reused.

## Typical User Flow

1. Open a conversation tab
2. Add or select a CLI account
3. Create an agent
4. Send messages normally
5. Use the final-send preview when needed
6. Let memory/compression handle long-running context
7. Branch from an assistant message when you want to explore a new direction

## Current Status

This repository is an active product workspace, not just a demo scaffold.

The main conversation flow, settings flow, memory chain, final-send preview, and branching flow are all implemented in the extension codebase.

Some provider integrations may still benefit from additional real-machine validation depending on the local CLI environment, but the extension architecture is centered on the CLI-first model described above.
