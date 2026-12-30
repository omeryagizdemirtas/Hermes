# Hermes Design System: "Editorial Studio" (v3.0.0)

> Source of truth for the Hermes CAT & QA Studio interface.
> Tokens: [src/styles/tokens.css](../../src/styles/tokens.css) · Components: [src/styles/components.css](../../src/styles/components.css) · Base and CodeMirror: [src/index.css](../../src/index.css)

A translator reads this screen for 6 to 8 hours a day. Source and target text are the interface; everything else stays quiet until it is needed.

## 1. Principles

1. **Text first.** Segment text is the largest and highest-contrast thing in the cockpit. Controls are smaller and lighter.
2. **Tone, then hairline, then nothing.** Separate regions by surface tone, then by a 1px hairline. Never put a card inside a card.
3. **One accent.** Cobalt marks the primary action, focus, selection and links.
4. **Colour means state.** Green, amber and red are only for real CAT/QA states (or a destructive action), always with an icon, shape or text.
5. **Sentence case.** No all-caps micro labels and no decorative badges.
6. **Shadows float.** Only menus, popovers, toasts and dialogs cast one.

## 2. Colour

| Role | Token | Light | Dark |
|---|---|---|---|
| Frame (header, sidebar, status bar) | `--hm-bg-canvas` | `#f3f3f0` | `#111318` |
| Working surface | `--hm-bg-surface` | `#ffffff` | `#16191f` |
| Side panel, hover | `--hm-bg-subtle` | `#f7f7f5` | `#1a1d24` |
| Tonal control | `--hm-bg-muted` | `#e8e8e4` | `#252932` |
| Floating layer | `--hm-bg-elevated` | `#ffffff` | `#1d2028` |
| Hairline | `--hm-border-subtle` | `#dfdfda` | `#69707d` |
| Field border | `--hm-border-default` | `#85878c` | `#7d8593` |
| Text | `--hm-fg-primary` | `#1a1c20` | `#e6e9ef` |
| Secondary / muted / subtle text | `--hm-fg-*` | `#3a3d44` / `#555962` / `#5f636c` | `#c8cdd7` / `#a4abb8` / `#959dab` |
| Accent (solid / text) | `--hm-accent` / `--hm-accent-fg` | `#1849c6` / `#1849c6` | `#2f62d9` / `#94b5f7` |
| Success / warning / danger text | `--hm-*-fg` | `#0b6b47` / `#844706` / `#a81d36` | `#7bd3a6` / `#ebc278` / `#f5a7b2` |

- Text is at least 4.5:1 and field borders at least 3:1 in both themes. Dark hairlines are also at least 3:1. Light hairlines are deliberately softer: they only separate rows and never carry meaning alone.
- Dark avoids pure black and pure white in the default palette to prevent halation.
- `prefers-contrast: more` strengthens text, hairlines and tag borders in both themes.
- CAT match bands use one ordinal blue ramp (`--hm-band-*`), not traffic-light colours.

## 3. Typography

Inter for everything readable, system monospace for tags, regex, keys and paths. Numbers use `tabular-nums`.

| Role | Utility / token | Size |
|---|---|---|
| Segment text (source, target, CodeMirror) | `--hm-editor-font-size`, `--hm-editor-line-height` | 15px, 1.6 light / 1.7 dark |
| Page title | `hm-page-title` | 20 / 28, 600 |
| Dialog title | `hm-dialog-title` | 15 / 28, 600 |
| Section title | `hm-section-title` | 14 / 20, 600 |
| Interface | `text-ui` | 13 / 18 |
| Metadata | `text-meta` | 12 / 16 |
| Smallest label | `text-micro` | 11 |

## 4. Shell

| Region | Size |
|---|---|
| Header with project tabs | 40px |
| Editor toolbar, panel tabs | 36px |
| Status bar | 26px |
| Sidebar | 48px collapsed, 196px expanded |

- At most two strips above the grid. The grid keeps at least 70% of the viewport height at 1280×720, also with find and replace open.
- Work modes (`Çeviri | Revizyon | Son Okuma`) are one `hm-seg` at the left of the editor toolbar; a mode never adds a strip. It swaps toolbar tools instead.
- Son Okuma has no columns: one text column of at most 72ch in `.hm-doc`, tools only on the sentence being edited, state as a small icon or a dotted underline.
- The live preview window shows the same `.hm-doc` column with one 36px header and no controls. The active sentence has accent-soft plus an underline.
- Predictive typing is `fg-subtle` text after the caret, drawn by CSS so it is never part of the text. No box, no icon, no motion.
- Screenshots: one thumbnail per picture in `Bağlam`, a small picture icon under the segment number. The full size opens in a `hm-dialog`.
- Tracked changes: deletion = strikethrough on danger-soft, insertion = underline on success-soft, each with a screen-reader word. Never colour alone.
- Reviewer approval is a double check, translator approval a single check.
- Grid order: `Kaynak | status spine | Hedef`. The spine is a 1px line with one glyph per state; shape alone identifies the state.
- Only the active row draws a target box. It also gets a soft tint and a 2px accent edge.
- The row action strip is opaque and sits on the row's bottom hairline, so it changes no row height and covers no text.
- Memories: the project's main memory is always visible above the TM search in `Bağlam`; references fold out below it. A suggestion names its memory only when there is more than one, and a reference entry has no delete button.
- Lists with shared content (`Sözlükçe`, `Çeviri Belleği`): 220px list on the left, the selected one on the right. Order is changed with an up arrow, only where it has an effect.
- The right panel opens on `Bağlam` (glossary, contextual AI, active segment QA, TM). `Proje QA & MQM` is the second tab.

## 5. Components

| Class | Use |
|---|---|
| `hm-btn` | Ghost by default. `-tonal` secondary, `-primary` one per view, `-danger`, `-icon`, `-sm`, `-lg` |
| `hm-field`, `hm-label`, `hm-check` | Form controls. Only fields have a resting border |
| `hm-seg` | Short exclusive modes, `aria-pressed` |
| `hm-choices` / `hm-choice` | Options that need a sentence, `aria-checked` or `aria-pressed` |
| `hm-switch`, `hm-tab`, `hm-menu`, `hm-table`, `hm-note`, `hm-kbd` | As named |
| `hm-scrim`, `hm-dialog-*` | Every modal: title, body, right-aligned actions |
| `hm-page-*` | Every secondary screen |
| `hm-tag` | The single inline tag chip, shared by source, target and CodeMirror |

Component state is styled from the ARIA attribute, so the visual and the accessible state cannot drift apart.

## 6. Motion and guards

- 100 to 140ms on named properties only; never `transition: all`. `prefers-reduced-motion` removes it.
- `src/styles/__tests__/tokens.test.ts` fails on an undefined `--hm-*` variable or an "all" transition.
- Tailwind scans `src` only (`source(none)` plus explicit `@source`).
