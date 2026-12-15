# Apple — Gallery Minimalism & Tactile Clarity

<!--
[INPUT]: Built-in aesthetic preset tokens and layout grammar for Bottega Design.
[OUTPUT]: Authoritative gallery-white minimalism and tactile clarity design guidance for Open Artifact Design artboards.
[POS]: Bundled style preset ("apple") under apps/server/skills/design-options/styles/.
[PROTOCOL]: Update this header when making changes.
-->

## Aesthetic Direction

Quiet, gallery-grade minimalism where UI chrome recedes completely so content, photography, and primary actions carry the frame. Alternating crisp pure white (`#ffffff`) and soft cool alabaster (`#f5f5f7`) bands, confident negative-tracked display typography, generous negative space, subtle translucent surfaces, and one unmistakable Action Blue (`#0071e3`) reserved for primary interactive affordances.

Never copy proprietary logos, hardware silhouettes, or trademarked imagery. Apply only this visual grammar to the user's own product.

## Color Tokens

- **Light Mode (Primary)**:
  - `canvas`: `#ffffff`
  - `surface-subtle`: `#f5f5f7` (tinted panels, secondary cards, grouped tiles)
  - `surface-elevated`: `#fbfbfd` (top navigation, clean floating overlays)
  - `hairline`: `#e5e5ea` (ultra-light structural divider)
  - `hairline-strong`: `#d2d2d7` (inputs, subtle button outlines)
  - `ink-primary`: `#1d1d1f`
  - `ink-secondary`: `#424245`
  - `ink-muted`: `#6e6e73` (meets WCAG AA on `#ffffff` and `#f5f5f7`)
- **Dark Mode Counterpart** (when alternating showcase bands or dark screens):
  - `canvas-dark`: `#000000`
  - `surface-dark`: `#1d1d1f`
  - `ink-dark`: `#f5f5f7` | `ink-dark-muted`: `#a1a1a6`
  - `accent-dark`: `#2997ff`
- **Accent & Semantic**:
  - `accent`: `#0071e3` (hover `#0077ed`, pressed `#0062c4`)
  - `on-accent`: `#ffffff`
  - `success`: `#1e8e3e` | `warning`: `#b25000` | `danger`: `#d70015`

## Typography

- **Font Stack**: `-apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", "Inter", "PingFang SC", sans-serif` (load `Inter:wght@400;500;600;700` for consistent cross-platform fallback).
- **Scale & Tracking**:
  - Hero display: `48px–64px`, weight `600`, line-height `1.06`, letter-spacing `-0.03em`
  - Section headline: `32px–40px`, weight `600`, line-height `1.12`, letter-spacing `-0.022em`
  - Card / Sheet title: `20px–24px`, weight `600`, line-height `1.22`, letter-spacing `-0.015em`
  - Body copy: `15px–17px`, weight `400`, line-height `1.5`, max line length `60ch`
  - Controls & captions: `13px–14px`, weight `400`–`500`, line-height `1.38`

## Spacing, Radii & Elevation

- **Radii**: `10px` inputs and compact buttons, `12px–16px` grouped settings/cards, `20px–28px` hero showcase tiles, `9999px` primary pill CTAs and segmented pills.
- **Elevation**: Zero decorative drop shadows on static cards—separate hierarchy via `#ffffff` vs `#f5f5f7` tonal contrast. Use soft diffused elevation (`0 12px 36px rgba(0, 0, 0, 0.12)`) only on floating sheets and popovers.
- **Spacing**: Generous, calm whitespace (`24px–32px` card padding, `48px–80px` section breaks, clear margins around every headline).

## Component Grammar

- **Primary CTA**: Pill button (`border-radius: 9999px`), `#0071e3` fill, `#ffffff` text (`14px–15px`, weight `500`), `10px 20px` padding.
- **Secondary Action**: Text link in `#0066cc` (`Learn more ›`) or subtle outlined pill (`1px solid #0071e3`, `#0071e3` text).
- **Grouped Lists & Settings**: Rounded `#f5f5f7` or `#ffffff` containers with inset horizontal `1px solid #e5e5ea` dividers, generous `44px–52px` touch targets, right-aligned values and disclosure chevrons.
- **Navigation**: Single clean `48px–52px` translucent top bar (`rgba(255, 255, 255, 0.85)` + `backdrop-filter: blur(16px)`), zero visual clutter.

## Avoid

- Avoid harsh black borders, dense boxed-in grids, or cluttered multi-badge card headers.
- Avoid decorative background gradients behind body copy or tiny cramped `<12px` labels.
- Never paint fake iOS status bars or virtual keyboards inside phone artboards.
