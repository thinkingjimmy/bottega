# Bottega — Quiet Neutral Workspace

<!--
[INPUT]: packages/shared/src/bottega/theme.ts, apps/web/src/index.css, and the primitives in apps/web/src/components/ui.
[OUTPUT]: The visual style of Bottega's own interface as design principles, tokens, component patterns, and things to avoid, for design work on Bottega.
[POS]: Project style file at the repository root; Bottega Design reads it as the default style for this workspace.
[PROTOCOL]: Update this header when making changes.
-->

Values here mirror the code. When they differ, the code is correct and this file is out of date. Keep this file below 10 KB; Bottega Design truncates a longer one.

## Aesthetic Direction

A calm, monochrome workspace where the user's content is the only loud thing on screen. The palette is the shadcn Neutral scale with no brand hue: primary actions are near-black on light and near-white on dark. Hue appears only for meaning (danger, success, warning, info). Surfaces stay flat, separated by whitespace and tone steps first. Density fits a desktop tool, yet stays approachable for non-coders: one clear action per view, minimal plain words, a working default over a setting.

Every design has a light and a dark version.

## Design Principles

- **No unnecessary borders or lines**: Separate sections and rows with whitespace and subtle tone steps (`bg`, `bg-subtle`, `bg-muted`) first. Add no dividers, hairline rules, or box outlines unless an edge is functionally necessary (inputs, outline buttons, floating surfaces, or a single outer group that cannot scan cleanly from spacing alone).
- **Minimal copy, simple information**: Use the fewest words possible. Cut subtitles, helper paragraphs, explanatory captions, and repeated labels whenever the title, control, or context is already clear. Show only what the current decision needs; omit extra metadata.
- **Clear hierarchy, flat uniform structure**: Separate primary from secondary cleanly—one clear focal point and primary action (`fg` / `accent`), with supporting detail receding in `fg-muted` and smaller type. Keep sibling sections, rows, and views on one consistent alignment and layout rhythm. Stay flat: at most one level of containment, with no multi-level nesting (never boxes inside boxes, cards inside cards, or bordered panels inside another container).

## Color Tokens

| Token         | Light     | Dark      | Use                                                   |
| ------------- | --------- | --------- | ----------------------------------------------------- |
| `bg`          | `#ffffff` | `#0a0a0a` | Main canvas                                           |
| `bg-subtle`   | `#fafafa` | `#171717` | Sidebar                                               |
| `bg-elevated` | `#ffffff` | `#171717` | Cards, popovers, menus, dialogs                       |
| `bg-muted`    | `#f5f5f5` | `#262626` | Hover fill, secondary button, user's message bubble   |
| `bg-selected` | `#efefef` | `#2e2e2e` | Selected or pressed row                               |
| `fg`          | `#0a0a0a` | `#fafafa` | Primary text                                          |
| `fg-muted`    | `#6b6b6b` | `#a1a1a1` | Secondary text, placeholder, default icon color       |
| `border`      | `#e5e5e5` | `#262626` | Popover/dialog edges, sparse borders only when needed |
| `input`       | `#cfcfcf` | `#3c3c3c` | Input and outline-button border; switch track off     |
| `accent`      | `#171717` | `#e5e5e5` | Primary button, switch track on, focus ring           |
| `accent-fg`   | `#fafafa` | `#171717` | Text on `accent`                                      |
| `danger`      | `#c10007` | `#ff6467` | Destructive action, error text                        |
| `success`     | `#007a55` | `#00d492` | Success text                                          |
| `warning`     | `#bb4d00` | `#ffb900` | Warning text                                          |
| `info`        | `#1447e6` | `#51a2ff` | Informational text                                    |

- **Status surface**: status color at 8% opacity on light and 16% on dark, with the status color as text. No solid status fills except the destructive button.
- **Island** (toasts): dark on both appearances. Ground `#171717` light / `#262626` dark, border `#2e2e2e` / `#3a3a3a`, text `#fafafa`, secondary `#a1a1a1`.

## Typography

- **Sans**: `"Katagami Round", "Avenir Next", "Segoe UI", system-ui, sans-serif` (rounded Inter-based face with Simplified and Traditional Chinese companions).
- **Mono**: `"Geist Mono", ui-monospace, "SF Mono", Menlo, Consolas, monospace`, for code, paths, IDs, keyboard hints, and tabular numbers.
- **Font files** are bundled, not hosted: `apps/web/src/bottega/fonts/assets/katagami/` and `apps/web/src/bottega/fonts/assets/geist-mono.woff2`. Copy locally when supported; otherwise let the stack fall back. Never load another web font.
- **Scale** (desktop):
  - `11px`: metadata, counters, keyboard hints
  - `12px`: most common size; sidebar meta, secondary labels, badges, tooltips
  - `14px`: buttons, inputs, menu items, body text
  - `16px`: controls on touch screens, phone prompt
  - `17px` / `24px` line: empty-state title
  - `20px`, weight `600`, snug leading: dialog title
  - `24px–30px`: full-page hero or onboarding title only
- **Weight**: `400` text, `500` controls and labels, `600` titles. No `700`.
- **Icons**: Lucide outline, stroke `1.75`, `16px` in controls (`14px` compact, `18px` touch), `fg-muted` unless the icon is the content.

## Spacing, Radii & Elevation

- **Grid**: `4px` steps from `4px` to `32px`.
- **Radii**: `4px` menu items, badges; `6px` 24px buttons, tooltips; `8px` buttons, inputs, sidebar rows, menus, grouped settings blocks; `14px` cards, settings rows; `18px` dialogs; full pill only for switches, floating glass buttons, and pill chips.
- **Control height** (desktop / touch): default `32px` / `36px`, small `28px` / `32px`, extra small `24px` / `28px`. Min touch target `44px`.
- **Elevation**: none in flow. Controls: `0 1px 2px rgb(0 0 0 / 5%)`. Menus/popovers: `0 8px 24px -8px rgb(0 0 0 / 10%), 0 1px 3px rgb(0 0 0 / 4%)`; dark `0 12px 32px -8px rgb(0 0 0 / 48%), 0 2px 6px rgb(0 0 0 / 24%)`. Dialogs: `0 24px 64px -24px rgb(0 0 0 / 65%)`.
- **Glass**: floating surfaces (menus, dialogs, floating buttons) use ground at 80% opacity over `blur(12px) saturate(1.14)`; dark `blur(16px) saturate(1.08)`.
- **Focus**: `2px` inset `accent` ring; inputs add `accent` border plus `3px` ring at 24%.
- **Disabled**: opacity `0.64`.
- **Motion**: `150ms` ease-out (`200ms` dialogs, switches). Pop-ins use `cubic-bezier(0.32, 0.72, 0, 1)` from scale `0.97`, opacity `0`. Buttons press to `0.97`. Reduced motion: nothing moves.

## Component Grammar

- **Primary button**: `accent` fill, `accent-fg` `14px` / `500`, `8px` radius, `32px` tall, `12px` side padding, 1px top inner white highlight at 16%; hover 90%. One per view.
- **Outline button**: `bg-elevated`, 1px `input` border, `fg` text; hover `bg-muted` at 50%. Default secondary action.
- **Ghost button**: no fill or border, `fg` text, `fg-muted` icon; hover `bg-muted`. For toolbar and row actions.
- **Destructive button**: `danger` fill + white text for final confirmation; otherwise outline with `danger` text.
- **Input**: `bg`, 1px `input` border, `8px` radius, `32px` tall, `12px` side padding, `fg-muted` placeholder.
- **Switch**: pill track (`accent` on, `input` off), `bg` thumb.
- **Menu and popover**: glass `bg-elevated`, 1px `border`, `8px` radius, `4px` padding. Items `>=28px` tall, `4px` radius, `8px` side padding, `bg-muted` highlight; `fg-muted` icon left, tabular shortcut right; sparse 1px `border` separator between groups.
- **Dialog**: glass, `18px` radius, `<=512px` wide, `24px` padding. Title, optional brief body, right-aligned buttons (primary last)—no header or footer dividers. Phone: full-width bottom sheet with square corners.
- **Sidebar**: `bg-subtle` ground; rows `28px–32px` tall, `8px` radius, `10px` side padding (hover `bg-muted`, selected `bg-selected`); `16px` `fg-muted` icons.
- **Settings**: label left (short hint only if needed), control right, flat and uniform. Use one `8px` outer block (1px `border` at 60%) only when grouping needs a boundary; skip extra row dividers and nested boxes.
- **Badge**: `18px` tall, `4px` radius, `12px` / `500`. Neutral is `bg-muted` with `fg`; status uses the status surface.
- **Toast**: solid island card, bottom-right on wide windows.
- **Empty state**: centered, `<=384px` wide: `36px` icon tile (`6px` radius), short `17px` title, optional 1-line `13px` `fg-muted` copy, one action.
- **Chat**: user's turn is a `bg-muted` bubble.

## Presenting a Design

- Show changes inside the real Bottega frame: `bg-subtle` sidebar left, `bg` main area, composer at the bottom of chat. Never present a control isolated on a blank page.
- Cover desktop (`>=1280px`) and phone (`390px`) when the surface exists on both.
- Use minimal, plain sentence-case copy—every word earns its space, with room for the eleven shipped languages.

## Avoid

- Brand colors, tinted primary buttons, or decorative gradients.
- Unnecessary borders, decorative rules, section/row dividers, or borders `>=2px`.
- Multi-level nesting: cards inside cards, bordered panels inside panels, or stacked containers.
- Verbose copy: redundant subtitles, explanatory paragraphs, helper text on obvious controls, or cluttered metadata.
- Unclear hierarchy or mismatched layouts across sibling sections—every view needs one primary focus and a uniform structure.
- Shadows on cards in flow, pill-shaped cards or inputs, or radii outside the list above.
- New typefaces, weight `700`, or all-caps labels.
- Emoji or filled icons in place of Lucide outline icons.
- Solid colored status banners (use the status surface).
- Designs shown in one appearance only.
