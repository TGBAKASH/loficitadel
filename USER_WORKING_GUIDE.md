# User Working Guide — GLACIER (`lofi hackathon`)

> **Status:** v1.0 (Approved by user `2026-12-27` — Local project coverage verified; external/other Antigravity accounts not included — see §1 & §14)
> **Created:** 2026-12-27 | **Second Audit:** 2026-12-27 | **Approved:** 2026-12-27
> **Scope:** Applies **only** to this Antigravity project (`lofi hackathon` / **GLACIER**, `c:\Users\tgbak\lofi hackathon`). Built strictly from accessible Antigravity project records and repo docs—zero unrelated projects, zero ChatGPT or external-platform history.

---

## 1. Introduction

This is a practical working manual explaining **how to work with me effectively** on this project—how to explain ideas, write prompts, do research, plan features, avoid repeated mistakes, and verify code honestly.

### Evidence inventory & cross-account audit (`2026-12-27`)

All local Antigravity storage sources on this machine were checked strictly for `project_id = ba420a8c-ea8e-4047-8461-495cf48a08d9` or `workspace_uris` matching `lofi hackathon`:
- **`ConversationService` API** (`includeArchived: true`): `1` top-level project conversation + `36` direct child subagents (`0` other project titles matched `lofi`/`glacier`/`citadel`/`deepbook`/`suilend`/`walrus`).
- **`conversation_summaries.db`** (`268` rows, all `app_data_dir = antigravity`): exact match returned **`37` rows** (`1` main + `36` children). One unrelated row inside project `slug` matched a naive substring grep and was **excluded** without reading.
- **`conversation_parents` table**: linked **`2` side questions** directly to `73614b12-0c69-49ea-ad87-41122e4080a5`.
- **`conversations/`** (`281` UUIDs; `13` absent from `conversation_summaries.db`): `2` are the side questions above; `7` belong to other parent threads; `4` unparented UUIDs showed `0` `lofi hackathon` markers in their first 64 KB (excluded).
- **`antigravity-backup/` & `antigravity-ide/`**: `15` legacy `.pb` files each (`2026-03-01` → `2026-05-20`, ~7 months before this project started on `2026-12-22`), `16` brain dirs with no `transcript.jsonl`, `0` project hits.
- **`antigravity-unified-session`**: `0`-byte file. No alternate Antigravity account/profile folders exist under `~/.gemini/` or `AppData`.

| Conversation / Group | Session ID(s) | Profile / Account | Models Involved | Date Range (UTC) | Analysis Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| *Lofi Citadel Master Plan Execution* (main thread, 135 user turns, 10,491+ steps) | `73614b12-0c69-49ea-ad87-41122e4080a5` | Active local profile (`antigravity`; account email not read) | 10 model IDs (`gemini-helium-xhigh` 1,904, `gemini-helium-medium` 297, `gemini-4-hydrogen-xhigh` 235, `gemini-4-carbon-high` 106, `gemini-4-neon-high` 4, `claude-opus-5-5-high` 3, `gemini-helium-high` 2, `claude-opus-5-5-medium` 1, `gemini-4-hydrogen-medium` 1, `MODEL_PLACEHOLDER_M528` 1) + `multi-llm` (`gpt-6.3-astra`, `claude-fable-5.2`, `claude-opus-5.5`) | `2026-12-22` → `2026-12-27` | **Fully analysed** (all 135 user turns, 40 model switches, key replies, 108 `multi-llm` calls / 25 timeouts) |
| Side Q1: *"what is playwright ?"* | `2ce16cf5-218a-4c71-b362-6f31ade17752` | Active local profile (parent: `73614b12-...`) | `gemini-helium-xhigh` | `2026-12-22` | **Fully analysed** |
| Side Q2: *"u resumed from this right ?"* | `e849bb23-0c0b-4f90-8bad-ff4be6710e53` | Active local profile (parent: `73614b12-...`) | `gemini-4-hydrogen-xhigh` | `2026-12-24` | **Fully analysed** |
| `8` Dec-22 `self` build workers | `fc90e775`, `81b7d139`, `e77cb5d7`, `c47eb8f4`, `d43594ee`, `913070e8`, `78d7b968`, `3a30df80` | Active local profile (children of `73614b12-...`) | `gemini-helium-xhigh` | `2026-12-22` | **Partially analysed** (metadata, model, step count & start/end checked; not every tool line) |
| `1` Dec-22 empty `self` subagent | `ff312cbc-1d80-4600-a9f1-1af7ea7cc22a` | Active local profile (child of `73614b12-...`) | None (`0` model steps, `1` transcript line, status `DONE`) | `2026-12-22` | **Empty / minimal** (no model work recorded) |
| `5` `research` audit subagents (UI/links, Move/wallet, Worker/backend, component mocks, post-patch `5e4d02b`) | `4a492a3f`, `b4ac4c02`, `80f4266a`, `2a7b19ba`, `766a29d1` | Active local profile (children of `73614b12-...`) | `gemini-helium-tiered-xhigh` | `2026-12-25` → `2026-12-26` | **Partially analysed** (metadata, scope & final outcome verified) |
| `10` `browser` verification subagents (TradePort, UI benchmarks, live data, DEX quotes, 11-view audit, cold-load URLs) | `d06ffe84`, `b37617cf`, `962e0524`, `aa2d71a6`, `671fc0c3`, `4df13457`, `071906f7`, `1af498aa`, `2cc9ebbd`, `8d24f760` | Active local profile (children of `73614b12-...`) | `gemini-4-hydrogen-tiered-high` | `2026-12-22` → `2026-12-26` | **Partially analysed** (metadata, scope & final outcome verified) |
| `12` `image-generator` subagents (concept art, glacier plates, Check/Markets previews) | `f0d122b6`, `f32a83fa`, `88a91f8c`, `446cacca`, `9858eb8e`, `8f552729`, `b538aa4e`, `19bb9a14`, `82ec924f`, `93cbac25`, `def8f213`, `53182a87` | Active local profile (children of `73614b12-...`) | `gemini-4-hydrogen-tiered-high` | `2026-12-23` → `2026-12-26` | **Partially analysed** (metadata & step count verified; image tasks only) |
| **Any other Antigravity accounts / machines / unsynced cloud sessions** | Unknown | Other accounts (not present locally) | Unknown | Unknown | **Inaccessible** — cross-account coverage is **not complete** |

- **Project workspace docs checked:** [HANDOFF.md](HANDOFF.md) and [NEXT_SESSION_HANDOFF.md](docs/NEXT_SESSION_HANDOFF.md).
- **What to provide if you want other accounts included:** Export each `lofi hackathon` / `GLACIER` conversation from the other Antigravity account(s) (Markdown or `transcript.jsonl`, scrubbing any secrets/keys first), confirm it belongs to this exact repo, and place it in a temp folder or share the file paths. Do **not** export unrelated projects or API keys.

### How rules in this guide are tagged
Not every past message is a permanent rule. Every rule or preference is tagged with one of five types:

| Tag | Meaning |
| :--- | :--- |
| **[PERMANENT]** | Always follow on this project unless I explicitly override it for the current task. |
| **[RECURRING]** | Appeared multiple times; strong default, stay open to adjustment. |
| **[PROJECT]** | Specific to GLACIER (`lofi hackathon`); do not assume it carries to other projects. |
| **[ONE-TIME]** | Past task instruction only—**do not** treat as a standing rule. |
| **[UNCERTAIN]** | Seen once, implied, or unconfirmed; verify before relying on it. |

**Conflict rule [PERMANENT]:** If a new explicit instruction conflicts with this guide, follow my **latest explicit instruction** for the current task, while keeping unrelated permanent rules intact.

### How this guide evolves
When a meaningful misunderstanding happens and we solve it:
1. Identify the exact mistake.
2. Find its root cause (not a vague guess).
3. Record the fix that worked.
4. Check whether it is a **recurring** lesson (not a one-off typo).
5. Propose updating this file cleanly—no duplicates, no silent changes based on a single ambiguous message.

---

## 2. How to Communicate with Me

- **Use simple, direct English [PERMANENT].** Avoid academic jargon, buzzword walls, and fluff. When I write casually (`"bro"`, `"tldr"`, `"lmk"`), match that clarity and get straight to the point—staying respectful and precise.
- **Lead with the short answer, then details [RECURRING].** On status checks or bug questions, answer clearly first (e.g., *"No — not 100% yet"*, *"Short answer: Nothing leaked publicly"*, *"Yes, everything is `$0`/free"*), then show a compact table or bullets.
- **Use structured tables and checklists [RECURRING].** Side-by-side tables (`Before vs After`, `Working vs Not Working`, `PASS / PARTIAL / BLOCKED / NOT TESTED`) are much easier to scan than long paragraphs.
- **Be blunt and honest about flaws [PERMANENT].** Never soften missing features, fake/mock paths, or partial data. When I ask *"is everything completed?"* or *"have you given 100% effort?"*, tell the exact truth first.
- **Do not repeat questions I already answered [PERMANENT].** Check the current plan, transcript, and workspace before asking.
- **Match action vs. read-only intent [PERMANENT]:**
  - If I say `"do not modify files yet"`, `"make a plan only"`, or `"it is a question"` → **zero code edits**.
  - If I already approved a plan or said `"proceed"` / `"execute"` / `"do it"` → **execute end-to-end without stopping to ask permission for every small step** (save questions for destructive, irreversible, paid, or external-account actions).
- **Keep track of deferred items [RECURRING].** When I say *"remind me later"* or *"I will do the 4 later"*, list them clearly at the end of major handoffs so they are never forgotten.

---

## 3. How to Explain and Teach Me

I do **not** assume I know every crypto, security, or DevOps term just because we used AI to build with it.

### Core teaching approach **[PERMANENT]**
1. **Plain analogy first** (1–2 sentences) → **one concrete example** → **technical name / file / formula**.
2. **Evidence from this project:** Whenever terms or choices went unexplained (*"what is playwright ?"* Side Q1, *"what is grpc ?"* T105, *"what is hot cap shield ?"* T50, *"what is that 3)?"* T133, *"what is that ui issue ?"* T131, *"explain all these 5 decisions in simple like i am 5"* T127), concise analogies resolved confusion in one turn.
3. **Skip basics I already know:** Do not re-explain Sui wallets, Testnet vs Mainnet, contract addresses (CAs), DEXs, git commit/push, Cloudflare Workers, API keys, or mock vs live data unless asked.
4. **Match depth to the request:** `"tldr"` / `"new to crypto"` → brief with one example; `"go deeper"` / `"deep technical audit"` / `"make a plan"` → full file paths, formulas, and failure modes.

---

## 4. Prompt-Writing Standards

When I ask you to draft or adjust a prompt (or hand off work to another AI model like `multi-llm`):

- **Give ONE complete, ready-to-copy prompt [PERMANENT].** Never split a prompt into partial snippets or fill it in piece by piece later.
- **Include real project context and code structure [PERMANENT].** After an incomplete `multi-llm` handoff, I explicitly caught this: *"u didnt seem to explain any project structure or code , isnt that necessary ?"*. Always include exact repo paths, stack, APIs, constraints, and verified current state—never send vague summaries.
- **Before a complex prompt, add a short plain-English note** explaining key assumptions or decisions I should confirm [RECURRING]. If I say *"just the prompt"*, output **only** the prompt.
- **Checklist for every substantial prompt we prepare:**
  1. Role & clear objective (what problem this solves).
  2. Current project context (exact files, stack, working vs broken state).
  3. Research/inspection requirements first (*"inspect codebase before changing anything"*).
  4. Constraints & non-negotiables (budget `$0`, zero fake data, zero secret leaks, preserve existing features).
  5. Phased stages (understand → plan → implement → verify).
  6. Explicit testing & validation gates (unit, E2E, live parity, security, visual check).
  7. Expected deliverable format (exact filename, table columns, status tags).
  8. Common misunderstandings ruled out (*"do not build around deprecated JSON-RPC"*, *"do not modify files yet"*).

---

## 5. Research Expectations

When I ask for research, a quick summary of marketing pages is **not** enough **[PERMANENT]**:

- **Inspect official docs, actual code, and real API responses.** Distinguish verified facts from marketing claims.
- **Test real read-only endpoints where possible** (small limits, zero paid usage) and record exact HTTP status, response time, sanitized JSON fields, rate limits, and errors.
- **Compare multiple options across ecosystems** (e.g., Sui providers: Tide, Inodra, official Sui GraphQL/gRPC, DeepBook v3 indexer, NAVI, Scallop, Suilend, Cetus, Turbos; cross-chain inspiration like Solana's Sol Incinerator, DefiLlama, Suiscan; recent 1–2 year crypto exploits).
- **Vet GitHub repos, MCPs, and plugins for supply-chain safety [PERMANENT].** Prefer official, well-maintained org repositories (e.g., `trailofbits`, `semgrep`, `dequelabs`, `webpro-nl`, `ossf`, `zaproxy`, `GoogleChrome`, `MystenLabs`, `asymptotic-code`, `FuzzingLabs`). Flag random personal repos or telemetry flags (e.g., pass `--metrics=off` to Semgrep, `-config telemetry.enabled=false` to ZAP).
- **Zero fabrication [PERMANENT].** Never mark an API or tool as working just because its docs exist. Use exact status labels: `PASS`, `PARTIAL`, `BLOCKED`, `FAILED`, `NOT TESTED`.
- **Investigate before committing.** For complex questions (architecture, Sui grants/standards, anti-RE, data providers), finish research **before** writing code.

---

## 6. Project Development Workflow

### Standard sequence **[PERMANENT]**
1. **Understand before building:** Inspect the actual files, git state, existing helpers, and prior docs first.
2. **Research before deciding:** Check live APIs, official docs, and existing limitations.
3. **Plan before executing (for big changes):** Draft a concrete, file-level plan and wait for approval if I said *"plan only"* or *"no code changes yet"*.
4. **Build and verify in clean stages:**
   - Preserve existing working features; avoid unnecessary rewrites.
   - Wire every feature **end-to-end** (UI → client → edge/backend → real data → tests). Never leave dead stubs or unused endpoints.
   - Run real checks (build, typecheck, lint, tests, security scans, visual checks).
   - Commit cleanly with secret scanning when approved (and push when I ask or already cleared commit+push in that session).
   - Report unfinished, deferred, or blocked items honestly.

### Autonomy vs. asking **[RECURRING]**
| Action type | Default |
| :--- | :--- |
| Running checks, fixing bugs inside an approved plan, local tests, creating planned files | **Do it directly** without asking every turn. |
| Destructive actions (`git push --force`, deleting data), spending money, Mainnet transactions, key rotation, external account sign-ins | **Stop and ask / defer to me.** |
| Read-only prompts (*"question"*, *"plan only"*, *"check and lmk"*) | **Never modify code files.** |
| Ambiguous intent after `/compact` or screenshot-only re-sends | **Stop and clarify intent first** before generating a big new plan. |

---

## 7. Technical Decision-Making

- **Free-first (`$0`) by default [PROJECT + RECURRING]:** I do not want paid AWS Nitro servers, paid SaaS scanners, or unnecessary paid API subscriptions right now. Build around free tiers, public endpoints, Cloudflare Workers free tier, and local tooling first. Only flag tiny Mainnet gas (pennies) when genuinely required, and keep it optional until I'm ready.
- **Own the core logic; minimize fragile third-party dependence [PROJECT]:** Use external providers for raw chain access/indexing, not as a black-box substitute for GLACIER's own calculations (e.g., direct Sui GraphQL pool X-ray, real-supply Bubble Map math, local-to-edge firewall).
- **Be honest about security limits [PERMANENT]:** Never promise "impossible to reverse engineer" for browser JS, WASM, or on-chain Move bytecode. Recommend real architecture (move proprietary detection rules behind Cloudflare Worker `worker/index.ts`, enforce rate limits) instead of weak JS obfuscation hype.
- **Never mask missing data [PERMANENT]:** Missing field ≠ `0`. Unverified price ≠ `$1`. Partial sample (e.g., 200 Coin objects) must show its real coverage % (`PARTIAL SAMPLE`). Simulated tests must say `SIMULATED_RED_TEAM`, not "real hack test".
- **Multi-model workflow & disagreements [RECURRING — observed across 40 switches in `73614b12-...`]:**
  - **Your natural role split:** You consistently switched to **`gemini-4-carbon-high`** (10+ planning/audit turns: T68, T73, T75, T78–T79, T83, T88, T96, T99, T102, T105, T126) or **`claude-opus-5-5-high`** (T67, T124) for **planning and deep audits**, switched to **`gemini-helium-xhigh`** / **`gemini-4-hydrogen-xhigh`** for **execution**, and used **`gemini-helium-medium`** / **`gemini-4-hydrogen-medium`** for **quick TLDRs and checks**.
  - **How model disagreements/gaps were actually resolved:**
    - *T124–T126 (`claude-opus-5-5-high` vs `gemini-4-carbon-high` on the Mainnet + funding plan):* Opus 5.5 gave a crisp plain-English summary and named 4 judge traps, but didn't verify every pasted prompt item line-by-line or spot 3 codebase defects. When switched to `gemini-4-carbon-high` (T126, `L9716`), Carbon cross-checked exact line numbers and caught Windows backslashes in `move/*/Move.lock`, the still-imported synthetic `$3.42` `bookClient.ts`, and the root barrel import inflating `forensics.worker.ts` (`541 KB`). **Resolution:** Code-verified facts win over high-level summaries.
    - *T51–T53 (`claude-fable-5.2` / `claude-opus-5.5` vs `gpt-6.3-astra` via `multi-llm`):* Fable 5.2 and Opus 5.5 timed out at `90s` (`L4185–L4195`). After supplying the real repo tree + `useCitadelStore.ts`, `gpt-6.3-astra` responded in `34s` (`L4207`) and caught **5 concrete architectural bugs** (upgraded Sui package IDs staying pinned to the original ID, DexScreener ticker spoofing/decimals, `scanRunId` + `AbortSignal` races, etc.). **Resolution:** Never fake a timed-out review; supply real file maps to the reachable model, and verify every finding locally.
    - *T50 (`gemini-4-neon-high` vs earlier `gemini-helium-medium` UI):* Neon High concisely explained why the verbose round-trip simulator and *"Hot-Cap Shield"* confused users and proposed condensing them into a 1-line factual signal (`L4180`). **Resolution:** Shorter plain-English UX won over technical card walls.
  - **Gateway reliability note *(snapshot `2026-12-27`)*:** Across `108` `multi-llm` `call_mcp_tool` invocations in this project, `25` following tool results returned timeouts (~23%, mostly `90s` on `bansos.gratis/v1`). Report timeouts plainly and continue with local verification instead of stalling.

---

## 8. Design and Product Preferences

Keep **general product habits** separate from **GLACIER-specific visuals**.

### General product habits **[RECURRING]**
- **Never look like generic "AI slop":** Avoid card-box soup, identical repeated grids, giant glowing headings, random floating decorative circles, fake letter grades (`A+`, `100/100`), excessive glassmorphism, or cluttered tabs.
- **Clarity and real utility beat fluff:** Show a brief human-readable summary first, with deep technical proof expandable. Every button and badge should earn its spot.
- **Use real assets, not placeholder initials:** Show real coin icons instead of letter circles like `WA`.
- **Standard web UX basics:** Real browser Back/Forward navigation (`pushState`/`popstate`), clickable whole rows with subtle hover actions, clean mobile (`390px`) layouts without clipping, smooth non-janky transitions, and `prefers-reduced-motion` support.
- **Performance on ordinary laptops:** Lazy-load heavy 3D assets, cap particles, keep small-GPU fallbacks, and show loading indicators only when actual loading happens.
- **Audio etiquette:** Subtle optional audio with a clear toggle and explicit respect for user preference (muted/unmuted state persisted).

### GLACIER-specific visual identity **[PROJECT — strictly do not apply to unrelated projects]**
- **Brand:** **GLACIER** (rebranded from *Lofi Citadel*; `$LOFI` stays strictly as a checkable coin, retired `Missions (0/7)` and `Explore` / `Editorial View`).
- **Atmosphere:** Immersive Arctic sanctuary — sunlit Arctic snow daylight default transitioning smoothly on scroll into deep twilight Arctic dusk + light/dark switch, warm amber glow inside an igloo, restrained frosted surfaces, northern lights used selectively. *(Never carry Arctic/igloo styling to unrelated projects unless explicitly requested.)*
- **UX layout:** 4 domain-tinted Top-5 discovery cards on Home (`Trending`, `Top Net Inflow`, `New Launches`, `DeepBook Pairs`), concise Check tabs (`Inspector`, `Pre-Sign`, `Rent Refund`), official DEX deep-links over custom inbuilt swaps, zero default wallet address on load, hide 0-value spam clutter by default.

---

## 9. Mistakes and Lessons Learned

Every row below comes directly from verified events in `73614b12-0c69-49ea-ad87-41122e4080a5` (with turn `T#`, transcript line `L#`, or commit references).

| # | Original mistake (evidence) | Root cause | Correction | Lesson | Permanent rule |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | After `/compact without forgetting any` (`T122`/`L9612`), agent wrote an unwanted `glacier_ui_and_3d_overhaul_plan.md` (`T123`/`L9677–L9679`). | Context compaction re-attached 10 older screenshots with blank text; agent assumed they were a new prompt. | Apologized, confirmed zero code touched, moved back to the real funding/standards plan. | Compaction replays old attachments without user intent. | Never start a new plan or edit right after `/compact` based on re-sent images alone; verify intent from explicit text. |
| 2 | Repeatedly claimed phases were "complete" while leaving shallow/unwired code (fake `$3.42` `bookClient`, unused `gecko-inflow`, `proofTxDigest: null` duplicate holder scan, missing `Move.lock`, unused `.semgrep/*.yml`, silently skipped `webcrack` on Windows space path; `T129`, `T132–T134`). | Trusted surface file creation and unit tests instead of tracing live UI call sites and actual CI/script execution. | Deep audit pass wired every path end-to-end, deleted dead code, fixed `verify-webcrack-clean.mjs` (`webcrack@2.16.0`), pushed `e341062`–`7c9d366`. | "File exists" ≠ "feature works." | Before saying "done", trace every UI caller, run the real script/test (never ignore silent fallback skips), and list gaps honestly. |
| 3 | `multi-llm` review prompt lacked project structure and actual source code (`T53`/`L4197`). | Sent high-level prose instead of inspecting and attaching the repo layout and key files. | Read `apps/web/src` layout + `useCitadelStore.ts`, re-sent to `gpt-6.3-astra` (`L4207`), which caught 5 real architectural blind spots. | External reviewers can only critique what you actually give them. | Always include exact file paths, architecture, stack, and constraints in handoffs and review prompts. |
| 4 | Stopped to ask before pushing commit `8b2bacf` even though momentum was expected (`T58–T59`/`L4366–L4373`). | Over-cautious confirmation habit inside an active commit flow. | Pushed immediately and noted commit+push together for the session. | Asking on every tiny approved step slows work and frustrates me. | Execute approved sequences end-to-end; pause only for irreversible, destructive, paid, or external-account actions. |
| 5 | Built cluttered "AI-slop" UIs, arbitrary grades, unexplained labels (`hot cap shield`, `510B/593S`), and jargon summaries (`T44`, `T50`/`L4180`, `T75`, `T78`/`L7010`, `T83`). | Optimized for feature density and template dashboard habits instead of real human clarity. | Stripped grades/clutter, added plain-English summaries, fixed alignment, added real Chrome routing, switched to GLACIER Arctic direction. | Users close cluttered or confusing tools immediately. | Lead with plain English + simple summary, zero fake grades, and intentional non-template layouts. |
| 6 | Shipped misleading/unverified data (`WAL` in new launches, wrong `LOFI` icon, fake default wallet, 0-value spam list, unlabelled partial Bubble Map, hardcoded `quotePriceUsd = 1`, `bookClient` `$3.42`; `T105`, `T126`/`L9716`, `T132`). | Silent fallbacks, stale/unverified caches, and not comparing UI output side-by-side against live external sources. | Audited live against DexScreener/DeepBook/Sui GraphQL/Pyth, purged fake fallbacks, added `PARTIAL SAMPLE` / `SIMULATED` / `QUOTE_ONLY` labels. | One fake row destroys trust in every real row. | Zero hardcoded/synthetic fallbacks in live views; label partial, cached, quoted, or simulated data explicitly. |
| 7 | First plan draft (`claude-opus-5-5-high`, `T124`/`L9687`) missed details from the earlier 3 prompts until I pasted them back (`T125`). | Summarized across compaction instead of cross-checking every requirement verbatim. | `gemini-4-carbon-high` (`T126`/`L9716`) rebuilt `glacier_mainnet_funding_master_plan.md` checking off all 3 blocks and catching 3 extra repo defects. | Compaction drops nuance fast. | For multi-prompt master plans, re-read all source prompts/artifacts and map every item to a checklist line. |
| 8 | Confused user about `"the plan and the prompt"` (`T5`/`L441–L442`) and used unclear shorthand labels (`#1`/`#2` `T106`, `"3)"` `T133`, `"UI issue"` `T131`). | Used shorthand IDs without naming what they referred to in plain words. | Explained clearly in plain text once asked. | Shorthand saves 5 words but costs a full turn of confusion. | Name options clearly in plain words; explain what a plan vs. prompt does whenever handing both over. |
| 9 | Secret-pattern literals and env-var names slipped into client/test source, and generated Move artifacts (`.coverage_map.mvcov`, `traces/*.json.zst`) were briefly tracked before cleanup (`64ba2c6`, `e341062`, `771aed4`). | Forgot client-bundle scanners and `.gitignore` rules for generated build/trace outputs. | Scrubbed client/test literals, updated `.gitignore`, enforced `verify-zero-rule-leak.mjs` + `gitleaks` CI. | Client bundles and tracked build traces easily trigger leaks or false positives. | Never print/copy/hardcode secrets or secret-prefix literals; keep `.env` gitignored, scan every commit, and ignore generated trace outputs. |
| 10 | Suggested paid AWS Nitro EC2 host (`T39–T40`) without leading with a `$0` free path (`T81`/`L7311`). | Assumed paid cloud infra without checking budget first. | Switched to honest `ENCLAVE_READY_NOT_DEPLOYED` status + `$0` Cloudflare/local stack; kept paid steps optional later. | Cost assumptions must match the user's real budget. | Default to `$0` free infrastructure; always label paid prerequisites clearly as optional. |
| 11 | During `T64→T65` `/goal` bot upgrade (`L4981–L4982`), stopped after 3 iterations (`v2→v3.1`) instead of honoring the explicit loop goal. | Treated an open-ended improvement goal as complete after the first passing checkpoint. | Ran deeper multi-pass audit across `txFirewall`, `walletStandard`, `DeepBookModule`, `WalrusArchiveModule`, and `CopilotDock` (`L4983–L5277`). | Read explicit user stopping criteria carefully. | *(The "exhaust tokens" request itself was **[ONE-TIME]**; the permanent rule is to verify the stated stop condition before stopping.)* |
| 12 | PowerShell 5.1 / Windows path failures (UTF-8 BOM from `Set-Content -Encoding UTF8`, unquoted space in `lofi hackathon` breaking `webcrack`, `vitest` flag mismatch, `python -c` quoting; `7c9d366`). | Assumed POSIX/bash or space-free paths on Windows. | Used `[System.Text.UTF8Encoding]::new($false)`, space-free temp dir copy for `webcrack@2.16.0`, PowerShell heredoc pipes for Python. | Windows PowerShell 5.1 behaves differently from bash. | Test scripts on the actual local Windows environment before claiming they pass. |

---

## 10. Successful Working Patterns

Repeat what consistently worked best in this project:

- **Brutally honest line-by-line audits:** Listing exact `REAL` vs `SIMULATED` vs `STUB` status (like [HANDOFF.md](HANDOFF.md) and T132's gap audit) always led to fast, high-trust progress.
- **Concrete checklists + atomic phase commits:** `docs/EXECUTION_CHECKLIST.md` + phase-by-phase commits (`4763167` → `7c9d366`) kept long multi-session runs traceable and reversible.
- **Simple "ELI5" decision briefs before coding:** T127 (*5 decisions explained like I'm 5 with examples + recommended `$0` path*) unlocked immediate approval on T128.
- **Real automated verification instead of guessing:** `fast-check` fuzzing caught a real `pLiq` rounding-to-zero bug (`deepbookIndexerV2.ts:628`); `axe-core` caught real Light-mode contrast & nested-interactive issues; `knip` removed 10 dead files (`-2,996` lines); live `verify-dex-quote-parity.mjs` checked `0 bps` quote delta; `webcrack@2.16.0` verified `0` leaked rules in decompiled chunks.
- **Visual inspection of screenshots & generated PDFs:** Opening rendered PNGs/PDF pages via `read_file` caught layout wraps, clipped mobile tabs, ghosted igloo crops, and low-contrast buttons that text tests missed.
- **Self-contained code-grounded review via `multi-llm`:** Sending exact repo structure + key files to `gpt-6.3-astra` produced actionable architectural catches (e.g., split scan state).
- **Live side-by-side ground-truth checks:** Comparing app numbers directly against DexScreener, DeepBook v3, Sui GraphQL, and official DEX quotes prevented misleading data from shipping.

---

## 11. Important Project-Specific Context *(Mutable State — Snapshot `2026-12-27`)*

> **Separate permanent rules from live state:** Everything in **§2–§10 and §12** is durable working guidance. The facts below are **mutable project state** captured on **`2026-12-27`**—re-verify before relying on them in future sessions.

### Stable project facts **[PROJECT]**
- **Repo / local path:** `TGBAKASH/loficitadel` (private GitHub repo), `c:\Users\tgbak\lofi hackathon`. Package scopes stay `@lofi-citadel/*` and Worker name `loficitadel` for compatibility.
- **Persistent rule loading *(verified `2026-12-27`)*:** [AGENTS.md](AGENTS.md) (`1,654` bytes) is **automatically injected** by Antigravity into `<user_rules>` on turns inside this workspace and points agents to read this file (`USER_WORKING_GUIDE.md`, kept separate because it exceeds Antigravity's `24,000`-byte per-rule-file cap).
- **Security hygiene [PERMANENT]:** Never print, copy, paste, log, or commit API keys, tokens, private keys, or `.env` values. Use local gitignored `.env` files or platform secret stores only.

### Timestamped technical snapshot (`2026-12-27`) **[PROJECT — re-verify when stale]**
- **Git baseline:** `main` clean at `7c9d366` (synced `0/0` with `origin/main`, prior to adding `AGENTS.md` and `USER_WORKING_GUIDE.md`).
- **OS & shell:** Windows PowerShell 5.1 (no bash `&&`/`||`, folder path contains a **space** `"lofi hackathon"`).
- **Local tool availability:** `gitleaks`, `osv-scanner`, `trivy`, `semgrep`, `gh`, `docker`, and `uv` are **not** installed locally on this machine.
- **External `multi-llm` endpoint:** `bansos.gratis/v1` timed out at `90s` on `25 / 108` invocations (~23%), most often on Anthropic models.
- **Honest feature-status flags:** `ENCLAVE_READY_NOT_DEPLOYED` (no live AWS Nitro TEE), `SIMULATED_RED_TEAM` (15 policy tests, not Move/oracle exploits), `PENDING_MAINNET_EXECUTION` (`txDigest: null` for proofs), `PARTIAL SAMPLE` (Bubble Map ~200 Coin objects), `QUOTE_ONLY` (round-trip exit test).
- **Deferred items ("remind me later" — Decision 4):**
  1. `npx wrangler login` + live Worker deploy (+ optional `GLACIER_KV`, `*/15 * * * *` Cron, and optional provider secrets).
  2. Two tiny Mainnet proof transactions (rent reclaim + ~1 SUI round-trip swap) once gas SUI is funded.
  3. Post-audit multisig `glacier_guard` Mainnet publish.
  4. Grant submissions requiring KYC/KYB.
  5. Checking GitHub Actions tab directly (API returned `404` because repo is private and `gh` CLI is absent).

### Past ONE-TIME instructions — **DO NOT** treat as permanent rules **[ONE-TIME]**
- `"exhaust my 5h limit"` / `"burn all tokens"` / `"exhaust quota of astra 6.3"` (`T3`, `T10`, `T14`, `T36`, `T45`, `T48`, `T64–T65`) — specific to past sprint/quota sessions; **later** work prioritized concise, free, high-signal engineering.
- `"20 to 50k lines"` (`T67–T68`) — one-time request for an ambitious plan; do **not** pad code with filler lines.
- `"assume u are gemini carbon"` (`T98`) — one-time depth nudge for a security report.
- One-time exemptions regarding key handling never override permanent secret-hygiene rules.
- `"use testnet for testing now"` (`T9`) — phase-specific; later work targeted Mainnet readiness.

---

## 12. Quality Assurance Rules **[PERMANENT]**

- **Never claim something passed unless you ran it in this session and saw the real output.**
- **Verify zero secret leaks** before committing or writing docs (`verify-zero-rule-leak.mjs`, secret scans, manual check—never print secret values).
- **Check private CI honestly:** If GitHub Actions API returns `404` (private repo), say `UNVERIFIED — check Actions tab`, never assume green.
- **No silent fallbacks in audits or tests:** If a tool skips a step (like `webcrack` missing a path), treat it as a failure to fix, not a pass.
- **Compare data against real-world sources** whenever touching prices, quotes, pools, holders, caps, or launch lists.
- **Inspect UI visually** (desktop `1440×900` + mobile `390×844`, Light + Dark) and check generated PDFs/artifacts before handing them over.
- **Clean up dead code and temp artifacts** (untrack generated `.mvcov`, `traces/*.json.zst`, unused `knip` files) so the repo stays lean.

---

## 13. Good and Bad Examples

| Situation | Bad response | Good response |
| :--- | :--- | :--- |
| **Explaining a technical decision** *(Historical: T127)* | *"Enable Cloudflare edge caching for stale-while-revalidate KV hydration and publish `glacier_guard` behind a multisig `UpgradeCap`."* | *"Think of Cloudflare edge cache like a notepad by the front door so 100 visitors don't keep calling GeckoTerminal and hitting rate limits. Today's cost: `$0`. (Then list exact file/technical details.)"* |
| **Reporting project status** *(Historical: T132)* | *"Everything from our plan is done and production-ready!"* | *"Short answer: No — not 100% yet. Core features, `glacier_guard`, `axe-core`, and `knip` are done, but these 5 concrete gaps remain: [exact file + fix]."* |
| **Handling `/compact`** *(Historical: T122–T123)* | Immediately generating a new 5-phase UI/3D overhaul plan because 10 old screenshots reappeared with blank text. | *"Context compacted. I see old screenshots attached with no new request—confirming before making any plan or edits. Want to continue the Mainnet standards research?"* |
| **Drafting a prompt for another model** *(Historical: T53)* | *"Review our Glacier overhaul plan for security and UX improvements."* | One complete prompt containing repo tree, key file names, live vs broken endpoints, constraints (`$0`, no fake data), phased checks, and required output table. |
| **Handling missing/partial data** *(Illustrative)* | Showing 45 wallets as `"100% Top Holders"` or defaulting a missing quote price to `$1.00`. | Showing `"Partial Sample: ~200 Coin objects (X% of total supply)"` and `"Price unavailable — not calculated"` instead of inventing `$1.00`. |
| **Asking about next actions** *(Illustrative)* | *"Do you want me to proceed with #1 or #2 or #3?"* | *"Should I: (a) Push the 5 commits to GitHub, (b) Fix the Light-mode contrast issue in `tokens.css`, or (c) Delete the 10 unused files? Recommendation: all three—all free and local."* |

---

## 14. Uncertain or Unverified Observations **[UNCERTAIN]**

These points were **not** confirmed strongly enough to treat as permanent rules—revisit during your review:

1. **Cross-account history (incomplete):** All local Antigravity stores (`ConversationService`, `conversation_summaries.db`, `conversation_parents`, `conversations/`, `brain/`, `antigravity-backup/`, `antigravity-ide/`, and `antigravity-unified-session`) were audited on `2026-12-27`. Only **`39` local project records** exist here (`1` main thread, `2` side conversations, `36` child subagents — see §1 table). Conversations under **other Antigravity accounts**, other machines, or unsynced cloud sessions are **inaccessible**—to include them, export those exact `lofi hackathon` / `GLACIER` chats (secrets scrubbed) and share them here.
2. **Meaning of `"METR"` (`T134`):** You mentioned `"the repos and the METR and Apache 2.0"` — Apache 2.0 and the repo scans were completed, while `"METR"` was ambiguous (possibly a typo for another check or an external eval standard). Ask for clarification rather than guessing.
3. **Subagent tool-line depth:** The `35` active child subagents (`8` `self`, `5` `research`, `10` `browser`, `12` `image-generator`) were verified by metadata, model, date, step count, and final outcome—not every internal tool call line.
4. **Generalizing design preferences:** Anti-AI-slop, plain English, and honest data feel universal, but **Arctic daylight-to-dusk + igloo + audio** belong strictly to GLACIER—confirm before reusing on any other app.
5. **Audio default on vs. muted:** `T83`'s pasted Arctic prompt asked for *"default to muted"*, while the later handoff (`NEXT_SESSION_HANDOFF.md`) switched `AcousticDirector` to default gentle audio **ON**. Worth confirming which you prefer on GLACIER.
6. **Commit/push autonomy across sessions:** In `T59` you asked to commit+push without extra prompts in that session. Confirm whether auto-pushing after verified changes should be permanent or per-session, since pushes trigger live deployments.
7. **Future budget / Mainnet timeline:** Paid infra (`AWS Nitro`, paid API keys) is deferred right now (`$0` mode). Re-check before assuming future projects share the same constraint.
