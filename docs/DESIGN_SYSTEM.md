# LOFI CITADEL — Minimal Glacial Design System

## 1. Visual Direction

**Calm, precise, neutral, and trustworthy.** Color communicates state and action — never decoration. Structure comes from layout, alignment, whitespace, and hairline dividers rather than stacked boxes or glowing borders.

## 2. Color Tokens

### Neutrals (Charcoal Foundation)
| Token | Hex | Usage |
|---|---|---|
| `--citadel-bg` | `#111315` | Primary application canvas |
| `--citadel-sidebar` | `#101214` | Left navigation rail |
| `--citadel-surface` | `#181B1F` | Primary surface (command bar, tables, drawers) |
| `--citadel-elevated` | `#1E2226` | Hover rows, active nav item, popovers, dialogs |
| `--citadel-inset` | `#14171A` | Text inputs, code wells, recessed bars |
| `--citadel-border` | `#2B3035` | Hairline structural borders and dividers |
| `--citadel-border-strong` | `#3A4148` | Focus/hover hairline, modal frame |

### Text Hierarchy (WCAG AA+ Verified)
| Token | Hex | Contrast on `#111315` | Contrast on `#181B1F` | Usage |
|---|---|---|---|---|
| `--citadel-text` | `#E8EBE8` | 15.4:1 | 13.7:1 | Headings, primary data, active labels |
| `--citadel-secondary` | `#9AA2A8` | 7.2:1 | 6.4:1 | Body text, descriptions, table values |
| `--citadel-muted` | `#7E8890` | 5.0:1 | 4.6:1 | Section labels, metadata, timestamps |

### Brand Accent (Restrained Glacier-Sage)
| Token | Hex | Usage |
|---|---|---|
| `--citadel-accent` | `#84ADA4` | Primary action fill, active hairline indicator, focused input ring |
| `--citadel-accent-hover` | `#96BEB5` | Hover state for primary actions |
| `--citadel-accent-soft` | `rgba(132, 173, 164, 0.12)` | Subtle active tint |
| `--citadel-accent-border` | `rgba(132, 173, 164, 0.34)` | Hairline accent border |
| `--citadel-on-accent` | `#111315` | High-contrast text on `#84ADA4` fills (7.6:1) |

### Semantic Status (Muted)
| Role | Hex | Usage |
|---|---|---|
| Success | `#6FA88B` | Verified checks, operational status, inflows |
| Warning | `#C99A5B` | Sandbox fallbacks, stale notices, cautions |
| Danger | `#C96A63` | Blocked transactions, tamper detection, paused breaker |
| Info | `#7398B8` | Read-only Mainnet indicators, technical metadata |

## 3. Typography

- **Sans:** `Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif`
- **Monospace:** `"JetBrains Mono", ui-monospace, SFMono-Regular, monospace` (`font-variant-numeric: tabular-nums`)
- **Scale:**
  - Page title: `24px / 1.2 / 600 / -0.025em`
  - Section heading: `14px–15px / 1.35 / 600 / -0.01em`
  - Body: `13px / 1.5 / 400`
  - Table / Control: `12px–13px / 1.4 / 500`
  - Metadata / Group label: `11px / 1.4 / 500` (uppercase tracked labels capped at `10px–11px`)

## 4. Spacing & Radii

- **Spacing scale:** `4 / 8 / 12 / 16 / 24 / 32 / 48px`
- **Control radius:** `6px`–`8px` (buttons, inputs, nav items, kbd chips)
- **Surface radius:** `8px`–`10px` (tables, panels, dialogs, drawers)
- **Pill radius:** Reserved strictly for tiny status dots/badges where semantic meaning helps — never for cards or oversized buttons.

## 5. Button Hierarchy

- **Primary (`.btn-primary` / `.gold-cta`):** Solid `#84ADA4` fill, `#111315` text, zero glow shadow. Max 1 dominant primary CTA per screen section.
- **Secondary (`.btn-secondary`):** `#181B1F` surface, `1px solid #2B3035`, `#E8EBE8` text, hover `#1E2226` / `#3A4148`.
- **Tertiary (`.btn-ghost`):** Transparent background, `#9AA2A8` text, hover `#E8EBE8` / subtle `#1E2226`.
- **Danger (`.btn-danger`):** Muted vermilion hairline & tint (`#C96A63`), used strictly for destructive or security-sensitive actions.

## 6. Motion

- Standard interactive transitions: `120–180ms cubic-bezier(0.16, 1, 0.3, 1)`.
- No continuous idle pulsing dots, ambient shimmer, or floating hero decorations.
- `prefers-reduced-motion: reduce` disables transitions and animations globally.

## 7. Legacy Compatibility Layer (Stage 1)

During Stage 1, `.ambrel-scope` in `apps/web/src/design-system/tokens.css` neutralizes legacy `#041418`/`#071E24`/`#0B272E`/`#38BDF8`/`#2DD4BF`/`#B6F92B` classes inside un-refactored district modules into the Minimal Glacial charcoal + glacier-sage palette. Stage 2 replaces those module styles directly and removes the override block.
