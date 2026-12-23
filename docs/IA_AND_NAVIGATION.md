# LOFI CITADEL — Information Architecture & Navigation

## 1. Consolidated Sidebar Groups

The previous 11-item flat list (`Core`, `Ecosystem`, `Create`) is reorganized into 4 developer-console groups totaling 10 focused destinations while keeping every existing `CitadelDistrictId`, deep link, and keyboard shortcut intact:

| Group | Sidebar Label | Route ID (`CitadelDistrictId`) | Shortcut | Consolidated Capabilities |
|---|---|---|---|---|
| **WORKSPACE** | Overview | `sanctuary` | `1` | System posture, unified inspect launcher, real session activity, deployed Testnet contracts, impact summary |
| **WORKSPACE** | Agents | `squad` | `2` | Contextual sub-nav: **AI Squad** (`2`), **Yeti Runway** (`4`), **Missions** (Command Center drawer); includes Yeti Tribunal inside AI Squad |
| **WORKSPACE** | Security | `shield` | `6` | Incinerator, Testnet Guardrail Vault, Deep Scan v2, Hot-Cap Shield, Advanced → Tx Firewall |
| **ECOSYSTEM** | Markets | `deepbook` | `5` | DeepBook V3 order book, multi-DEX route advisor, slippage curve, dry-run previews |
| **ECOSYSTEM** | Archive | `walrus` | `3` | Walrus blob storage, SHA-256 verification, sealed proofs |
| **ECOSYSTEM** | Impact | `wellspring` | `7` | Clean Water borehole model, donation records, regional breakdown |
| **STUDIO** | Creative Studio | `flurry` | `8` | Photo Studio lighting/export, quick link to Yeti Runway (`4`) |
| **STUDIO** | Arena | `trials` | `9` | Glacial Trials commit-reveal boss duels |
| **DEVELOPER** | SDK Hub | `sdk` | `0` | SDK docs, snippets, security grade |
| **DEVELOPER** | Operations | `ops` | `-` | Circuit breaker, runtime telemetry, isolation checks |

## 2. Contextual Sub-Navigation & Deep Links

- Navigating to `Agents` (`squad`) or `Yeti Runway` (`vault`) renders a compact 36px hairline sub-tab bar linking **AI Squad**, **Yeti Runway**, and **Missions**, keeping the full-bleed Runway carousel discoverable without crowding the primary sidebar.
- All keyboard shortcuts (`1–9`, `0`, `-`, `⌘K`, `H`, `P`, `M`, `?`, `Esc`) work globally regardless of whether the sidebar is expanded (`224px`) or collapsed (`56px`).
- Command Palette (`⌘K`) indexes every primary destination **and** direct sub-features (`Yeti Runway`, `Incinerator`, `Guardrail Vault`, `AI Squad`, `Missions`, `3D View`, `AI Copilot`).
- `?scan=<value>` URL parameters continue to route directly to `Security` (`shield`).

## 3. Global Header Consolidation

Previous header contained 7 competing items (`SquadLivePill`, `NetworkSwitchPill`, `3D View`, `Search`, `Simple/Pro`, `Locale`, lime `Guest`).

New `56px` Minimal Glacial header:
- **Left:** Mobile drawer toggle (`<lg`), breadcrumb (`Group / Page`), optional `PAUSED` alert when circuit breaker is active.
- **Right:**
  1. **Search (`⌘K`)** — compact neutral command trigger.
  2. **Network selector** — always-visible Testnet / Mainnet / Sandbox dropdown menu.
  3. **Activity popover** — Squad live state, active mission progress, recent `citadelBus` events.
  4. **Preferences popover** — Interface Mode (`Simple / Pro`), Language (`EN/ES/ZH/KO`), `3D View` toggle, Audio Mute + Mixer, AI Copilot, Keyboard Shortcuts.
  5. **Account / Wallet button** — neutral button displaying `Connect` / wallet name / `Guest`.

## 4. Mobile & Collapsed Sidebar

- **Desktop (`>=1024px`):** Collapsible rail (`224px` expanded ↔ `56px` collapsed with native tooltips and `aria-label`s, persisted in `localStorage`).
- **Tablet & Mobile (`<1024px`):** Slide-over drawer (`260px`) with keyboard `Esc` close and scrim backdrop. Zero horizontal overflow at `390×844` and `1024×768`.
