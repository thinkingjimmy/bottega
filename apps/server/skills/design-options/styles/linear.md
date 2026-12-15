# Linear — Dark Precision Craft

<!--
[INPUT]: Built-in aesthetic preset tokens and layout grammar for Bottega Design.
[OUTPUT]: Authoritative dark-mode software-craft design guidance for Open Artifact Design artboards.
[POS]: Bundled style preset ("linear") under apps/server/skills/design-options/styles/.
[PROTOCOL]: Update this header when making changes.
-->

## Aesthetic Direction

Ultra-crisp, dark-first precision software craft. Built around a deep obsidian canvas (`#08090a`), subtle charcoal elevation steps, razor-thin 1px borders, quiet monochrome typography, and a single disciplined lavender-indigo accent (`#5e6ad2`) reserved strictly for primary actions, active indicators, and focus states. Content density feels engineered and keyboard-fast—never theatrical or noisy.

Never copy proprietary logos, trademarks, or third-party artwork. Apply only this visual grammar to the user's own product.

## Color Tokens

- **Canvas & Surfaces**:
  - `canvas`: `#08090a` (primary dark page ground)
  - `surface-1`: `#0f1011` (sidebar, secondary rails, sunken panels)
  - `surface-2`: `#141516` (cards, interactive panels, popovers)
  - `surface-3`: `#1c1d1f` (hover fills, active list rows, segmented controls)
  - `surface-4`: `#23252a` (elevated pills, subtle button fills)
- **Borders**:
  - `hairline`: `#23252a` (default 1px structural divider)
  - `hairline-strong`: `#34343a` (focused inputs, interactive card hover)
- **Ink & Contrast** (WCAG AA compliant on `#08090a` / `#141516`):
  - `ink-primary`: `#f7f8f8`
  - `ink-secondary`: `#b4bcd0`
  - `ink-muted`: `#8a8f98`
  - `ink-subtle`: `#62666d` (icons/decorative metadata only; avoid for readable body copy)
- **Accent & Semantic**:
  - `accent`: `#5e6ad2` (primary CTA, selected focus, active step)
  - `accent-hover`: `#6e7be0`
  - `on-accent`: `#ffffff`
  - `success`: `#27a644` | `warning`: `#f2994a` | `danger`: `#eb5757`

## Typography

- **Font Stack**: `"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif` (load `Inter:wght@400;500;600` via Google Fonts); monospace `"JetBrains Mono", ui-monospace, monospace` only for IDs, keyboard shortcuts, or code tokens.
- **Scale & Tracking**:
  - Display / Hero: `40px–56px`, weight `600`, line-height `1.08`, letter-spacing `-0.035em`
  - Section heading: `24px–28px`, weight `600`, line-height `1.2`, letter-spacing `-0.02em`
  - UI title / card heading: `15px–16px`, weight `500`–`600`, line-height `1.35`, letter-spacing `-0.01em`
  - Body / UI rows: `13px–14px`, weight `400`–`500`, line-height `1.5`, `font-variant-numeric: tabular-nums`
  - Meta / shortcut caps: `12px`, weight `500`, color `#8a8f98`

## Spacing, Radii & Elevation

- **Radii**: `6px` small controls / rows / kbd hints, `8px` buttons and inputs, `12px` cards and popovers, `9999px` status dots only.
- **Elevation**: Prefer luminance steps + `1px solid #23252a` borders over heavy drop shadows. Reserve soft deep shadow (`0 12px 32px rgba(0, 0, 0, 0.55)`) strictly for floating menus and modals.
- **Rhythm**: Tight, deliberate alignment (`4px` / `8px` grid), compact `32px–36px` toolbar controls, generous breathing room between major sections (`32px–64px`).

## Component Grammar

- **Primary Button**: Solid `#5e6ad2` fill, `#ffffff` text (`13px–14px`, weight `500`), `8px` radius, subtle top inner highlight `inset 0 1px 0 rgba(255,255,255,0.12)`.
- **Secondary / Ghost Button**: `#1c1d1f` surface with `1px solid #2d2f36` border, `#f7f8f8` text; hover `#23252a`.
- **Lists & Tables**: Crisp single-line rows (`36px–40px` height), status icon on left, tabular timestamps and keyboard hints on right, subtle `1px solid #1b1c20` row separators.
- **Inputs & Command Bars**: `#0f1011` fill, `1px solid #23252a`, focus ring `0 0 0 2px rgba(94, 106, 210, 0.35)` with `#5e6ad2` border.

## Avoid

- Avoid bright neon purple background washes, glowing orbs, or multi-color rainbow gradients.
- Avoid thick borders (`>=2px`), oversized rounded pill cards, or playful illustration clutter.
- Never place low-contrast gray text (`< 4.5:1`) on charcoal cards.
