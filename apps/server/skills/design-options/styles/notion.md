# Notion — Calm Modular Document Workspace

<!--
[INPUT]: Built-in aesthetic preset tokens and layout grammar for Bottega Design.
[OUTPUT]: Authoritative low-noise modular document and workspace guidance for Open Artifact Design artboards.
[POS]: Bundled style preset ("notion") under apps/server/skills/design-options/styles/.
[PROTOCOL]: Update this header when making changes.
-->

## Aesthetic Direction

Calm, frictionless, document-first workspace ergonomics. Anchored on a crisp pure-white page canvas (`#ffffff`), warm light-stone sidebar (`#f7f6f3`), soft charcoal ink (`#37352f`) that stays gentle during long reading sessions, whisper-quiet borders, and modular block-based structure. Color arrives intentionally through soft pastel semantic property tags and a single clear interactive blue (`#2383e2`)—never through loud chrome.

Never copy proprietary logos, mascots, or third-party illustrations. Apply only this visual grammar to the user's own product.

## Color Tokens

- **Canvas & Surfaces**:
  - `canvas`: `#ffffff` (main document, table, and board surface)
  - `surface-sidebar`: `#f7f6f3` (navigation rail, callout blocks, subtle containers)
  - `surface-hover`: `#efefec` (row hover, inline icon button hover, active sidebar item)
  - `surface-subtle`: `#fbfbfa` (table headers, quiet input backgrounds)
- **Borders**:
  - `hairline`: `#e9e9e7` (table gridlines, sidebar edge, horizontal rules)
  - `hairline-strong`: `#d3d1cb` (inputs, secondary buttons, focused controls)
- **Ink & Contrast**:
  - `ink-primary`: `#37352f` (headings, primary body text)
  - `ink-secondary`: `#5c5a54` (secondary descriptions, sidebar items)
  - `ink-muted`: `#787774` (metadata, timestamps, placeholders; >=4.5:1 on `#ffffff`)
- **Accent & Semantic Property Tints**:
  - `accent`: `#2383e2` (primary CTA, active tab underline, focus ring; hover `#1b6ec2`)
  - `on-accent`: `#ffffff`
  - Soft property tag fills (paired with dark legible ink):
    - Blue `#d3e5ef` / `#183347` | Green `#dbeddb` / `#1c3829` | Yellow `#fdecc8` / `#402c1b` | Pink `#f5e0e9` / `#4c2337` | Gray `#e3e2e0` / `#32302c`
  - `danger`: `#d44c47`

## Typography

- **Font Stack**: `"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", sans-serif` (load `Inter:wght@400;500;600;700` via Google Fonts); monospace `"JetBrains Mono", ui-monospace, monospace` for inline code badges only.
- **Scale & Hierarchy**:
  - Page title (H1): `32px–40px`, weight `700`, line-height `1.2`, letter-spacing `-0.025em`, color `#37352f`
  - Section H2: `22px–24px`, weight `600`, line-height `1.3`, letter-spacing `-0.015em`
  - Block H3 / Database view title: `16px–18px`, weight `600`, line-height `1.35`
  - Document body: `15px–16px`, weight `400`, line-height `1.6`, centered readable column (`720px–900px`)
  - Compact UI / properties / tables: `13px–14px`, weight `400`–`500`, line-height `1.45`

## Spacing, Radii & Elevation

- **Radii**: `4px` inline tags, small hover targets, and checkboxes; `6px` buttons, inputs, and sidebar rows; `8px–10px` callout boxes, database cards, and popovers.
- **Elevation**: Nearly flat. Structure comes from alignment, whitespace, and `1px solid #e9e9e7` rules rather than heavy card walls. Floating popovers use crisp light elevation (`0 8px 24px rgba(15, 15, 15, 0.08), 0 0 0 1px rgba(15, 15, 15, 0.06)`).
- **Density**: Compact, efficient vertical rhythm (`28px–32px` sidebar/menu rows, `34px–38px` table rows) contrasted with generous page margins (`48px–96px` horizontal padding on wide documents).

## Component Grammar

- **Primary Button**: `#2383e2` fill (or `#37352f` neutral ink for quiet flows), `#ffffff` text (`13px–14px`, weight `500`), `6px` radius, `6px 12px` padding.
- **Secondary / Inline Controls**: Transparent fill at rest, subtle `#efefec` hover background, `1px solid #e3e2de` border only where an explicit form control boundary is needed.
- **Property Rows & Databases**: Clean label-value pairs (`120px` muted label column on left, interactive value/tag on right); view switcher tabs (`Table`, `Board`, `List`) using understated active bottom border (`2px solid #37352f`).
- **Callout Blocks**: `#f7f6f3` background, `6px` radius, `14px 16px` padding, concise icon on left and direct plain-language copy on right (never decorative left-accent bars).

## Avoid

- Avoid thick shadows, large decorative hero gradients, or glossy glassmorphism panels.
- Avoid wrapping every paragraph or property in its own bordered card—keep pages open and scannable like a clean document.
- Avoid emoji clutter; use clean outline SVG icons with consistent `1.6px–1.8px` stroke weight.
