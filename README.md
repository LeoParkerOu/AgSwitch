# AgSwitch

AgSwitch is a VS Code multi-agent conversation tab plugin for working with coding agents through local CLI providers.

## Current Direction

This project is now CLI-first for main agent providers. The first batch of supported providers is:

- `claudecode-cli`
- `codex-cli`
- `copilot-cli`
- `gemini-cli`
- `opencode-cli`

For the main agent flow, the product is intentionally built around local CLI integrations instead of plugin bridges or direct API-key agent connections.

## Main Capabilities

- One conversation per VS Code conversation tab/webview
- Resume saved conversations inside the current tab
- Switch between different agent providers
- Attach local files and images
- Paste local files and images directly into the composer
- Memory and compaction pipeline for long-running conversations
- CLI-first provider registry and runtime model

## Project Structure

- `src/` — extension source code
- `doc/` — design notes, plans, QA checklists, and handoff docs
- `dist/` — built extension output

## Development

Install dependencies:

```bash
npm install
```

Run type checks:

```bash
npm run check
```

Run tests:

```bash
npm test
```

## Notes

- This repository is an active extension development workspace.
- Some provider integrations are already stable in the main flow, while others are currently at the first-batch CLI integration stage and still need more real-machine validation.
