# Claude — Warm Ivory Editorial Humanism

<!--
[INPUT]: Built-in aesthetic preset tokens and layout grammar for Bottega Design.
[OUTPUT]: Authoritative warm-paper editorial and humanist AI workspace guidance for Open Artifact Design artboards.
[POS]: Bundled style preset ("claude") under apps/server/skills/design-options/styles/.
[PROTOCOL]: Update this header when making changes.
-->

## Aesthetic Direction

Warm, calm, humanist editorial craft designed for thinking, reading, and conversation. Anchored on a soft ivory-linen canvas (`#faf9f5`), warm oat secondary surfaces (`#f4f1ea`), deep charcoal-ink text (`#141413`), an expressive serif voice for headlines and long-form headings paired with a clean humanist sans for UI chrome, and a single restrained terracotta-coral accent (`#c96442`) for primary actions.

Never copy proprietary logos, starburst marks, or third-party artwork. Apply only this visual grammar to the user's own product.

## Color Tokens

- **Canvas & Surfaces**:
  - `canvas`: `#faf9f5` (warm paper page background)
  - `surface-soft`: `#f4f1ea` (sidebar, secondary containers, composer tray)
  - `surface-elevated`: `#ffffff` (active composer, popovers, crisp input cards)
  - `surface-oat`: `#ebe6dc` (hover fills, subtle pill backgrounds)
  - `surface-dark-inset`: `#191816` (optional code blocks or dark media frames)
- **Borders**:
  - `hairline`: `#e6e1d6` (warm hairline divider and default card border)
  - `hairline-strong`: `#d5cfc2` (inputs, focused borders, subtle controls)
- **Ink & Contrast**:
  - `ink-primary`: `#141413`
  - `ink-body`: `#3d3c39`
  - `ink-muted`: `#6c6a64` (meets WCAG AA on `#faf9f5` and `#ffffff`)
  - `ink-on-dark`: `#faf9f5` | `ink-on-dark-muted`: `#a8a49c`
- **Accent & Semantic**:
  - `accent`: `#c96442` (WCAG-safe terracotta for primary buttons & highlights; hover `#b65434`)
  - `on-accent`: `#ffffff`
  - `success`: `#2f6f55` | `warning`: `#a16207` | `danger`: `#b91c1c`

## Typography

- **Font Pairing**:
  - Headings & editorial titles: `"Newsreader", Georgia, "Songti SC", serif` (load `Newsreader:opsz,wght@6..72,400;6..72,500;6..72,600` via Google Fonts)
  - Body prose & UI controls: `"Inter", -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif` (load `Inter:wght@400;500;600`)
  - Code blocks only: `"JetBrains Mono", ui-monospace, monospace`
- **Scale & Reading Measure**:
  - Display / Editorial H1: `36px–48px`, serif weight `500`, line-height `1.14`, letter-spacing `-0.025em`
  - Section H2: `24px–28px`, serif weight `500`, line-height `1.22`, letter-spacing `-0.015em`
  - UI title / card heading: `15px–16px`, sans weight `600`, line-height `1.35`
  - Prose body: `15px–16px`, sans weight `400`, line-height `1.65`, centered column `<= 64ch`
  - UI chrome & captions: `13px`, weight `400`–`500`, color `#6c6a64`

## Spacing, Radii & Elevation

- **Radii**: `8px` inputs and buttons, `12px` panels and popovers, `16px` primary composer cards, `9999px` small status/action pills only.
- **Elevation**: Ultra-quiet and paper-flat. Rely on warm tonal stepping (`#faf9f5` -> `#f4f1ea` -> `#ffffff`) and `1px solid #e6e1d6` edges; keep shadows whisper-soft (`0 4px 20px rgba(20, 20, 19, 0.06)`) on floating composers and menus only.
- **Pacing**: Generous vertical margins (`24px–40px`), single-column reading focus, zero cramped dashboard clutter.

## Component Grammar

- **Primary Button**: `#c96442` or `#141413` fill, `#ffffff` text (`14px`, weight `500`), `8px` radius, `8px 16px` padding.
- **Secondary Button**: Transparent or `#f4f1ea` fill, `1px solid #d5cfc2` border, `#141413` text; hover `#ebe6dc`.
- **Composer & Input Cards**: Crisp `#ffffff` card resting on `#faf9f5` canvas, `1px solid #e6e1d6`, `16px` radius, calm shadow, uncluttered bottom toolbar.
- **Sidebars & Navigation**: `#f4f1ea` ground, `1px solid #e6e1d6` right edge, quiet single-line rows (`32px–36px`), active row filled with `#ebe6dc`.

## Avoid

- Avoid cold blue-gray surfaces (`#f1f5f9`), harsh pure `#000000` drop shadows, or bright neon gradients.
- Avoid heavy boxed cards nested inside cards—use open paper rhythm and subtle dividers instead.
- Do not overuse terracotta across every icon or border; reserve it for one clear primary focal action per view.
