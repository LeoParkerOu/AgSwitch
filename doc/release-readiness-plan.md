# Release Readiness Plan

This document captures the next-stage productization plan for the VS Plugin after the core chat, memory, compaction, and CLI provider chains became basically usable.

The goal of this phase is not to add one more isolated feature. The goal is to move the project from:

- "core chains mostly run"

to:

- "the plugin is coherent, recoverable, understandable, and ready to publish"

## Current Baseline

At the time of writing, these major foundations are already in place:

- Claude CLI chat chain works in the plugin
- Codex CLI chat chain works in the plugin
- runtime status feedback exists during waiting / running
- default agent can be auto-created when a usable default account exists
- account model supports provider + connection kind
- compaction and memory settings are implemented
- cross-agent shared memory has started to be injected into real agent prompts
- conversation-level project path exists and CLI agents inherit it

This means the next work should focus on product quality, missing platform integrations, durability, and release readiness.

## Guiding Principles

The next phase should continue following these rules:

1. Keep the current working Claude/Codex execution chains stable.
2. Improve user understanding before adding more hidden machinery.
3. Prefer one coherent system over special-case flows.
4. Treat settings such as Memory and Compaction as global product settings, not per-conversation tweaks.
5. Verify durable behavior with real reopen/recovery scenarios, not only isolated unit tests.

## Major Workstreams

## 1. UI Productization

Goal:
- make each conversation tab feel like a publishable product instead of an internal tool shell

Main areas:
- chat layout refinement
- settings information architecture refinement
- account / memory / compaction visual consistency
- better empty / loading / error states
- more intentional spacing, hierarchy, and typography
- less "engineering dashboard" feel

Concrete expectations:
- chat remains "user bubble + agent plain text"
- runtime feedback remains visible but lightweight
- settings pages become easier to scan and edit
- long prompt editing becomes more document-like and less cramped

Success criteria:
- a first-time user can understand chat, accounts, memory, and compaction without explanation
- the interface no longer has obvious internal-tool rough edges

## 2. Copilot Capability Verification

Goal:
- verify the real integration path for Copilot before implementing around assumptions

Questions to answer:
- what is the correct execution model for Copilot in this plugin?
- should Copilot be treated as CLI, account-backed API, built-in runtime, or something else?
- what authentication path is actually available?
- what limitations or session semantics exist?

Deliverables:
- a documented conclusion on the correct Copilot model
- a decision on whether to implement immediately or defer

Important rule:
- research first, implement second

## 3. Opencode Evaluation / Integration

Goal:
- determine whether Opencode should be treated as another provider/runtime in the same unified model

Questions to answer:
- what is the best account/runtime abstraction for Opencode?
- does it behave more like CLI, API, or a custom runtime?
- what project-path / session / recovery behavior does it require?

Deliverables:
- technical fit assessment
- recommended integration path
- implementation plan if approved

## 4. Conversation Tab Mechanism

Goal:
- support clearer conversation-tab / multi-project behavior

Current direction already aligned:
- each conversation tab owns a `projectPath`
- agents inherit the conversation path

What still needs to be improved:
- clearer conversation-tab product semantics
- better tab open/reveal behavior
- stronger separation between different project contexts
- more reliable restore behavior across many conversations

Success criteria:
- users can understand and trust that each conversation tab belongs to a project context
- switching tabs does not feel like switching random chat threads

## 5. Account Object Hardening

Goal:
- make account objects fully product-grade

Areas to improve:
- naming and display consistency
- lifecycle behavior
- account capability clarity
- relation to default agent creation
- relation to compaction runtime reuse
- relation to CLI readiness and fallback behavior

Special focus:
- account selection should feel intentional and predictable
- hidden fallback should be minimized unless explicitly part of the product behavior

## 6. Long-Term Conversation Recovery Verification

Goal:
- confirm that the plugin remains reliable after closing and reopening VS Code / Extension Host / the plugin window

Must verify:
- conversation list recovery
- agent recovery
- memory recovery
- project path recovery
- compaction settings recovery
- account reuse after reopen
- compaction direct-key persistence after reopen
- active/default account behavior after reopen

This is release-critical.

If the plugin only works in a continuous development session but not across reopen/restart, it is not publishable.

## 7. Full Release Validation

Goal:
- run a final cross-feature validation pass before publishing

This should include:
- manual QA walkthroughs
- multi-provider validation
- recovery validation
- compaction validation
- cross-agent memory validation
- settings persistence validation
- UI sanity pass

The release should only happen after the above chains are confirmed together, not in isolation.

## Recommended Execution Order

The recommended order is:

1. UI productization baseline
2. Copilot research
3. Opencode research
4. conversation-tab refinement
5. account object hardening
6. long-term recovery validation
7. final release validation

Reasoning:
- UI polish improves every later test and review session
- provider research should happen before building the wrong abstraction
- conversation-tab/account hardening should happen before recovery validation
- release QA should happen only after structural decisions settle

## Suggested Milestones

## Milestone A: Product Shell Cleanup

Scope:
- chat polish
- settings polish
- compaction / memory / account page cleanup
- remove obvious internal-tool rough edges

Exit criteria:
- conversation tabs feel coherent and stable for core daily use

## Milestone B: Provider Expansion Decisions

Scope:
- Copilot verification
- Opencode verification
- provider model decision write-up

Exit criteria:
- clear answer on whether and how to support each new runtime

## Milestone C: Workspace / Conversation Tab Durability

Scope:
- conversation-tab refinement
- account hardening
- persistent recovery validation

Exit criteria:
- open / close / restore behavior is trusted

## Milestone D: Release Candidate

Scope:
- full regression
- manual QA pass
- release docs / publish prep

Exit criteria:
- no critical chain remains unverified

## Things To Protect While Advancing

The following currently working chains must remain protected:

- Claude CLI chat execution
- Codex CLI chat execution
- runtime waiting/status feedback
- memory injection when missing context exists
- direct compaction runtime credential storage
- global Memory / Compaction settings persistence

Whenever possible, changes should be layered above these chains rather than rewriting them.

## Practical Working Rule

For the next phase, the team should evaluate every change against this question:

> Does this move the plugin closer to "publishable and trustworthy", or is it just adding another local feature?

If it only adds local complexity without improving release readiness, it should be deprioritized.

## Immediate Next Step

The immediate next step after this document is:

- continue refining the UI/product shell first

because that improves:
- usability
- testability
- clarity for every later provider / recovery / release check
