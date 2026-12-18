# Hermes Design System — "Precision Studio" (v2.0.0)

> Global source of truth for Hermes Desktop CAT & QA Studio (Tauri + React 19 + Tailwind CSS v4 + CodeMirror 6).
> Token implementation: [src/styles/tokens.css](../../src/styles/tokens.css) and [src/index.css](../../src/index.css).
> Grounded in `ui-ux-pro-max` (`Minimalism & Swiss Style`, `Data-Dense Dashboard`, `variance=2`, `motion=2`, `density=9`, plus verified WCAG 2.2 AA & Tailwind 4.3 rules).

---

## 1. Visual Direction & Principles

- **Style:** Swiss minimalism + high-density desktop workbench. Studio Light (`[data-theme="light"]` / `:root`) is the default; Classic Dark (`[data-theme="dark"]`) maintains full semantic and contrast parity.
- **Information first:** Maximize visible segment rows and QA data; zero marketing padding or decorative chrome.
- **Single deliberate accent:** Architectural Cobalt (`#1849C6` light / `#265AD6` dark; `#8BB4FA` dark fg). No purple/pink gradients or competing accent hues.
- **Status never by color alone:** Every severity, QA flag, and segment state pairs color with an icon, border/rail, and explicit text or `aria-label`.
- **Hairlines over boxes:** Separate regions with 1px `border-line-subtle` hairlines rather than nested cards or drop shadows.
- **No shadows on in-flow surfaces:** `shadow-popover` and `shadow-modal` are reserved strictly for floating menus, popovers, toasts, and dialogs.

---

## 2. Typography

Single-family UI + heading stack (**Inter**, offline-bundled via `@fontsource/inter`, Latin + Latin-Extended for full Turkish diacritics) with OpenType features `cv11` and `ss01`. System monospace (`Consolas`, `SFMono-Regular`, `Menlo`, `Monaco`) is reserved strictly for inline tags, regex, key paths, unit IDs, and keyboard shortcuts.

| Role | Utility / Token | Size / Line-Height | Weight | Usage |
|---|---|---|---|---|
| Page title | `text-page` | 18px / 24px | 600 (`-0.01em`) | Top-level view titles (`AnalysisView`, `SettingsView`, etc.) |
| Section / panel title | `text-section` | 14px / 20px | 600 | Panel headers, modal titles, settings groups |
| Segment text (source & target) | `--lg-editor-font-size` / `text-body` | 14–14.5px / 1.57–1.62 | 400 | Source column & CodeMirror 6 `.cm-editor` (always linked to same token) |
| UI base | `text-ui` | 13px / 18px | 400–500 | Buttons, selects, menus, inputs, nav items |
| Meta / table / issue list | `text-meta` | 12px / 16px | 400–500 (`tabular-nums`) | Data tables, project tabs, counts, issue feed metadata |
| Micro label | `text-micro` | 11px / 14px | 600 (`+0.02em`) | Sticky column headers, menu group labels, compact chips |
| Monospace | `font-mono` | 11–12px / 14px | 500–600 | Atomic inline tags, `<kbd>`, regex, key paths, unit IDs |

**Rule:** Use `tabular-nums` on every numeric counter, segment `#`, percentage, CQS/RQS/NPT/APT/EWC metric, CPS/char counter, and CAT Grid cell. Avoid arbitrary `text-[Npx]` utilities.

---

## 3. Density, Spacing & Shell Geometry (4px Base Grid)

| Region / Component | Spec | Token / Utility |
|---|---|---|
| Top header | **44px** solid surface + 1px bottom hairline (no backdrop blur) | `h-11` / `--lg-header-height: 44px` |
| Project tab strip | **32px** + 2px progress hairline | `h-8` + `h-[2px]` (`--lg-shell-offset: 78px`) |
| Sidebar rail | **48px** collapsed / **200px** expanded; 32px (`h-8`) nav rows | `sticky top-[var(--lg-header-height)]` |
| Editor toolbar | **36px** compact row with hairline-divided segmented groups | `min-h-9` |
| Grid / table column header | **28px** sticky header, `text-micro` | `h-7` |
| Control heights | `xs` 22px (`h-5.5`) · `sm` 24px (`h-6`) · **`md` 28px (`h-7`, default)** · `lg` 32px (`h-8`) | Uniform across header, toolbars, filters |
| Data table rows | **32px** standard (dense 28px) | CAT Grid, TM, Glossary, issue list |
| Non-editor views | Full-width `px-5 py-4 sm:px-6`, `space-y-4` (tables capped ~1280px where needed) | `src/App.tsx` |
| Icons | `lucide-react`: **14px** (`h-3.5 w-3.5`) inline/controls, **16px** (`h-4 w-4`) nav/headers; `aria-hidden="true"` beside visible text | — |

---

## 4. Color System & Contrast

All normal body and secondary text maintains **>= 4.5:1** contrast against both `bg-surface` and `bg-subtle`. Interactive control borders and focus rings maintain **>= 3:1** non-text contrast.

### Neutrals & Accent
| Role | Light (`[data-theme="light"]`) | Dark (`[data-theme="dark"]`) | Token |
|---|---|---|---|
| Canvas | `#F7F8FA` | `#121418` | `--lg-bg-canvas` / `bg-canvas` |
| Surface | `#FFFFFF` | `#171A21` | `--lg-bg-surface` / `bg-surface` |
| Subtle | `#F2F4F7` | `#14171D` | `--lg-bg-subtle` / `bg-subtle` |
| Muted | `#E4E7EC` | `#232834` | `--lg-bg-muted` / `bg-muted` |
| Hairline subtle / default / strong | `#E4E7EC` / `#D0D5DD` / `#8A94A6` | `#626C7E` / `#747F94` / `#8D98AC` | `--lg-border-*` / `border-line*` |
| Text primary / secondary / muted / subtle | `#0F172A` / `#344054` / `#475467` / `#5D6B82` | `#EAECEF` / `#CDD4DF` / `#9CA7B9` / `#8894A8` | `--lg-fg-*` / `text-fg*` |
| Primary Accent (Cobalt) | `#1849C6` (hover `#133BA3`, soft `#EEF4FF`) | `#265AD6` (fg `#8BB4FA`, soft `rgba(75,131,245,0.14)`) | `--lg-accent*` / `*-accent*` |
| Keyboard Focus Ring | `2px solid #1849C6` (`offset: 1px`) | `2px solid #8BB4FA` (`offset: 1px`) | `--lg-focus-ring` |

### MQM 2.0 / ISO 5060 Severity Ramp
Always pair color with its icon and label/weight (`×25`, `×5`, `×1`):

| Severity | Light Solid / Text | Dark Solid / Text | Icon | Token Alias |
|---|---|---|---|---|
| Critical (`×25`) | `#C81940` / `#B41338` | `#D91C48` / `#FDA4AF` | `AlertCircle` | `sev-critical` / `danger-*` |
| Major (`×5`) | `#B45309` / `#92400E` | `#C96A08` / `#FCD34D` | `AlertTriangle` | `sev-major` / `warning-*` |
| Minor (`×1`) | `#0284C7` / `#0369A1` | `#0EA5E9` / `#7DD3FC` | `Info` | `sev-minor` / `info-*` |
| Pass / Confirmed | `#047857` / `#047857` | `#0F9D72` / `#6EE7B7` | `CheckCircle2` | `sev-pass` / `success-*` |

### Segment Status (Left 3px Rail + Gutter Icon + Accessible Label)
- **Active / Selected:** `bg-active-row-bar` (cobalt) + `bg-accent-row`
- **Confirmed:** `bg-status-confirmed` (emerald) + confirmed gutter badge
- **MT Draft (`machine_draft`):** dashed cobalt `MT` badge + `bg-status-draft`
- **Locked (read-only):** `bg-status-locked` + `Lock` icon + `bg-row-locked`
- **QA-flagged / Critical / Overflow:** `bg-sev-critical` / `bg-sev-major` rail + severity count chip
- **Untranslated:** neutral gutter `#` (no alarming red unless QA explicitly flags it)

### 9-Band CAT Grid Match Palette (Ordinal, Color-Blind Safe)
Render as **8×8 squares (`rounded-xs`)** next to band text labels and reuse in distribution bars:
- Key Match (%103): `bg-band-key` (`#3730A3` / `#A5B4FC`)
- Context Match (%101–102): `bg-band-context` (`#4F46E5` / `#818CF8`)
- Exact (%100): `bg-band-exact` (`#047857` / `#34D399`)
- Repetitions: `bg-band-repetition` (`#0D9488` / `#2DD4BF`)
- Fuzzy 95–99 / 85–94 / 75–84 / 50–74: 4-step blue ramp (`bg-band-fuzzy-95` → `bg-band-fuzzy-50`)
- No Match: `bg-band-none` (`#98A2B3` / `#64748B`)

---

## 5. Shape, Motion, Z-Index & Accessibility

- **Radii:** tag chip / swatch `2px` (`rounded-xs`) · controls / badges `4px` (`rounded-control` / `rounded-badge`) · popovers / cards `6px` (`rounded-card`) · modals `8px` (`rounded-modal`). **No pill shapes or `rounded-full` status dots.**
- **Motion:** `120ms` (`--lg-duration-fast`) hover/press, `160ms` (`--lg-duration-base`) panels/drawers, `cubic-bezier(0.22, 1, 0.36, 1)` (`--lg-ease-out`). Explicit properties only (`.ui-transition`, never `transition-all`). Zero transforms on segment rows. Honor `prefers-reduced-motion: reduce`.
- **Z-Index Scale:** base `0` · sticky headers `10` · sidebar `20` · top header `30` · menus/popovers/tooltips `40` · modals & drag overlay `50` · toasts `60` · inline editor autocomplete `70`.
- **Keyboard & Focus (WCAG 2.2 AA):**
  - Global `:focus-visible` 2px solid ring (`--lg-focus-ring`, 1px offset); `.cm-content` uses its target container border instead.
  - `scroll-padding-top: var(--lg-header-height)` on `:root` so sticky headers never obscure keyboard focus.
  - Compact flex rows use `min-w-0 whitespace-nowrap truncate` for labels and `shrink-0` for icons/dismiss buttons (never clip fixed-height rows with `overflow-hidden`).

---

## 6. Anti-Patterns to Avoid

- Glass / `backdrop-blur` on top bars, toasts, or in-flow containers.
- Marketing-scale padding (`p-6`/`py-6`/`space-y-6`) inside the desktop workbench.
- `rounded-full` status dots or pill chips.
- Color-only status indicators (faint row tints without a rail + icon/label).
- Arbitrary `text-[Npx]` sizes outside the defined scale.
- Decorative gradients, card-in-card nesting, or emojis as UI icons.

---

## 7. Protected Selectors & Invariants (Playwright E2E & Accessibility)

Never remove or rename:
- `[data-segment-source-id]`, `[data-segment-target-id]`, `[data-atomic-tag]`, `.cm-content`, `.cm-editor` (strictly 1 mounted at a time), `#goto-segment-input`, `html[data-theme]`
- Landmarks: single `<header>`, QA panel as the last `<aside>`
- Accessible names & roles: `"Dışa Aktar"`, `"Denetle"`, `"Ayarlar"`, export `menuitem`s, `"Görünüm teması"` `radiogroup`, `dialog` / `alertdialog`, `"Git"`, `"Boş bırak"`, and all `aria-*` / `role` / `id` / `title` / `tabIndex` / keyboard shortcut bindings.
