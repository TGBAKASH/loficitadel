---
description: Project-level working rules for GLACIER (lofi hackathon). Points to USER_WORKING_GUIDE.md as the single source of truth.
---

# Project Instructions — GLACIER (`lofi hackathon`)

The single source of truth for how to communicate, explain concepts, draft prompts, conduct research, plan, build, and verify work on this project is:

- **[USER_WORKING_GUIDE.md](./USER_WORKING_GUIDE.md)**

## Always-on requirement

Before starting any substantive task in this repository — planning, explaining unfamiliar concepts, drafting prompts/handovers, researching APIs/repos, modifying files, or reporting completion — **read `./USER_WORKING_GUIDE.md` first** using `read_file` and follow it throughout the task.

*(We intentionally reference `./USER_WORKING_GUIDE.md` instead of inlining it via `@[...]` because `USER_WORKING_GUIDE.md` exceeds Antigravity's `24,000`-byte per-rule-file cap and would be truncated.)*

## Highest-priority pointers (details live in `USER_WORKING_GUIDE.md`)

- Follow my **latest explicit instruction** if it conflicts with any earlier note; do not treat `[ONE-TIME]` past requests as permanent rules.
- If I ask a question or say `"plan only"` / `"do not modify files yet"`, make zero code edits.
- Never print, copy, or commit API keys, tokens, or secrets (never inspect `.env` values).
- Never claim a task passed or is complete without verifying end-to-end execution and labeling partial, simulated, or blocked items honestly.
- When updating preferences after a resolved misunderstanding, update **`USER_WORKING_GUIDE.md`** directly (keep it as the single source of truth — do not duplicate rules here).
