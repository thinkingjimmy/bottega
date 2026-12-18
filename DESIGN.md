# Bottega — Quiet Neutral Workspace

<!--
[INPUT]: packages/shared/src/bottega/theme.ts, apps/web/src/index.css, and the primitives in apps/web/src/components/ui.
[OUTPUT]: The visual style of Bottega's own interface as tokens, component patterns, and things to avoid, for design work on Bottega.
[POS]: Project style file at the repository root; Bottega Design reads it as the default style for this workspace.
[PROTOCOL]: Update this header when making changes.
-->

Values here mirror the code. When they differ, the code is correct and this file is out of date. Keep this file below 10 KB; Bottega Design truncates a longer one.

## Aesthetic Direction

A calm, monochrome workspace where the user's content is the only loud thing on screen. The palette is the shadcn Neutral scale with no brand hue: the primary action is near-black on light and near-white on dark. Hue appears only to carry meaning (danger, success, warning, info). Surfaces are flat and separated by tone steps and 1px borders. Density is that of a desktop tool, with small type and compact controls, and the layout stays simple enough for a person who does not write code: one clear action per view, plain words, a working default instead of a setting.

Every design has a light and a dark version.

## Color Tokens

| Token         | Light     | Dark      | Use                                                     |
| ------------- | --------- | --------- | ------------------------------------------------------- |
| `bg`          | `#ffffff` | `#0a0a0a` | Main canvas                                             |
| `bg-subtle`   | `#fafafa` | `#171717` | Sidebar                                                 |
| `bg-elevated` | `#ffffff` | `#171717` | Cards, popovers, menus, dialogs                         |
| `bg-muted`    | `#f5f5f5` | `#262626` | Hover fill, secondary button, the user's message bubble |
| `bg-selected` | `#efefef` | `#2e2e2e` | Selected or pressed row                                 |
| `fg`          | `#0a0a0a` | `#fafafa` | Text                                                    |
| `fg-muted`    | `#6b6b6b` | `#a1a1a1` | Secondary text, placeholder, default icon color         |
| `border`      | `#e5e5e5` | `#262626` | Dividers, card and popover edges                        |
| `input`       | `#cfcfcf` | `#3c3c3c` | Border of inputs and outline buttons; switch track off  |
| `accent`      | `#171717` | `#e5e5e5` | Primary button, switch track on, focus ring             |
| `accent-fg`   | `#fafafa` | `#171717` | Text on `accent`                                        |
| `danger`      | `#c10007` | `#ff6467` | Destructive action, error text                          |
| `success`     | `#007a55` | `#00d492` | Success text                                            |
| `warning`     | `#bb4d00` | `#ffb900` | Warning text                                            |
| `info`        | `#1447e6` | `#51a2ff` | Informational text                                      |

- **Status surface**: the status color at 8% opacity on light and 16% on dark, with the status color as text. No solid status fills except the destructive button.
- **Island** (toasts): a dark surface on both appearances. Ground `#171717` light / `#262626` dark, border `#2e2e2e` / `#3a3a3a`, text `#fafafa`, secondary text `#a1a1a1`.

## Typography

- **Sans**: `"Katagami Round", "Avenir Next", "Segoe UI", system-ui, sans-serif`. Katagami Round is a rounded face built on Inter, with Simplified and Traditional Chinese companions.
- **Mono**: `"Geist Mono", ui-monospace, "SF Mono", Menlo, Consolas, monospace`, for code, paths, IDs, keyboard hints, and tabular numbers.
- **Font files** are bundled, not hosted: `apps/web/src/bottega/fonts/assets/katagami/` and `apps/web/src/bottega/fonts/assets/geist-mono.woff2`. Copy them into a design that can load local files; otherwise let the stack fall back. Do not load a different web font.
- **Scale** (desktop):
  - `11px`: metadata, counters, keyboard hints
  - `12px`: the most common size; sidebar meta, secondary labels, badges, tooltips
  - `14px`: buttons, inputs, menu items, body text
  - `16px`: the same controls on a touch screen, and the prompt on a phone
  - `17px` / `24px` line: empty-state title
  - `20px`, weight `600`, snug leading: dialog title
  - `24px–30px`: only the title of a full-page hero or onboarding step
- **Weight**: `400` for text, `500` for controls and labels, `600` for titles. No `700`.
- **Icons**: Lucide outline, stroke `1.75`, `16px` in controls (`14px` in compact ones, `18px` on touch), colored `fg-muted` unless the icon is the content.

## Spacing, Radii & Elevation

- **Grid**: `4px` steps from `4px` to `32px`.
- **Radii**: `4px` menu items and badges; `6px` 24px-tall buttons and tooltips; `8px` buttons, inputs, sidebar rows, menus, grouped settings blocks; `14px` cards and settings rows; `18px` dialogs; full pill only for switches, floating glass buttons, and pill chips.
- **Control height** (desktop / touch): default `32px` / `36px`, small `28px` / `32px`, extra small `24px` / `28px`. A touch target is at least `44px`.
- **Elevation**: none for content in the flow. Controls carry `0 1px 2px rgb(0 0 0 / 5%)`. Menus and popovers: `0 8px 24px -8px rgb(0 0 0 / 10%), 0 1px 3px rgb(0 0 0 / 4%)`; on dark `0 12px 32px -8px rgb(0 0 0 / 48%), 0 2px 6px rgb(0 0 0 / 24%)`. Dialogs: `0 24px 64px -24px rgb(0 0 0 / 65%)`.
- **Glass**: floating surfaces (menus, dialogs, floating buttons) use their ground at 80% opacity over `blur(12px) saturate(1.14)`; on dark `blur(16px) saturate(1.08)`.
- **Focus**: a `2px` inset ring in `accent`. Inputs take the `accent` border plus a `3px` ring at 24%.
- **Disabled**: opacity `0.64`.
- **Motion**: `150ms` ease-out by default; `200ms` for dialogs and switches. Surfaces that pop in use `cubic-bezier(0.32, 0.72, 0, 1)` and enter from scale `0.97` with opacity `0`. Buttons press to scale `0.97`. With reduced motion, nothing moves.

## Component Grammar

- **Primary button**: `accent` fill, `accent-fg` text at `14px` / `500`, `8px` radius, `32px` tall, `12px` side padding, a 1px top inner highlight of white at 16%; hover is the fill at 90%. One per view.
- **Outline button**: `bg-elevated` fill, 1px `input` border, `fg` text; hover adds `bg-muted` at 50%. It is the default for a secondary action.
- **Ghost button**: no fill or border, `fg` text with a `fg-muted` icon; hover `bg-muted`. Used for toolbar and row actions.
- **Destructive button**: `danger` fill with white text for the final confirmation; elsewhere an outline button with `danger` text.
- **Input**: `bg` fill, 1px `input` border, `8px` radius, `32px` tall, `12px` side padding, `fg-muted` placeholder.
- **Switch**: a pill track, `accent` when on and `input` when off, with a `bg` thumb.
- **Menu and popover**: glass `bg-elevated`, 1px `border`, `8px` radius, `4px` inner padding. Items are at least `28px` tall with `4px` radius and `8px` side padding; the highlighted item is `bg-muted`. Icon on the left in `fg-muted`, shortcut on the right in `fg-muted` tabular numbers, a 1px `border` separator between groups.
- **Dialog**: glass surface, `18px` radius, up to `512px` wide, `24px` padding. Title, then body, then buttons aligned right with the primary button last. On a phone it can become a full-width sheet at the bottom with square corners.
- **Sidebar**: `bg-subtle` ground. Rows are `28px–32px` tall with `8px` radius and `10px` side padding; hover `bg-muted`, selected `bg-selected`. Icons are `16px` in `fg-muted`.
- **Settings**: rows of label and description on the left, control on the right, grouped in a block with a 1px `border` at 60%, `8px` radius, and 1px dividers between rows.
- **Badge**: `18px` tall, `4px` radius, `12px` / `500`. Neutral is `bg-muted` with `fg`; status uses the status surface.
- **Toast**: a solid card on the island surface, in the bottom-right corner of a wide window.
- **Empty state**: centered, at most `384px` wide: an icon in a `36px` bordered tile with `6px` radius, a `17px` title, a `13px` `fg-muted` description, one action.
- **Chat**: the user's turn is a `bg-muted` bubble.

## Presenting a Design

- Show a change inside the real Bottega frame: sidebar on the left on `bg-subtle`, main area on `bg`, composer at the bottom of the chat. A control shown alone on an empty page does not show how it fits.
- Cover desktop (`1280px` wide or more) and phone (`390px` wide) when the surface exists on both.
- Write copy in plain words and sentence case. The interface ships in eleven languages, so leave room for a label that is longer than the English one.

## Avoid

- A brand color, a tinted primary button, or any gradient used as decoration.
- Shadows on cards in the flow, borders of `2px` or more, and a card inside a card.
- Pill-shaped cards or inputs, and a radius outside the list above.
- A new typeface, weight `700`, or all-caps labels.
- Emoji or filled icons in place of Lucide outline icons.
- Solid colored banners for status. Use the status surface.
- A design shown in one appearance only.
