# Airbnb — Warm Consumer Marketplace & Soft Geometry

<!--
[INPUT]: Built-in aesthetic preset tokens and layout grammar for Bottega Design.
[OUTPUT]: Authoritative consumer-friendly, photography-first, soft-geometry guidance for Open Artifact Design artboards.
[POS]: Bundled style preset ("airbnb") under apps/server/skills/design-options/styles/.
[PROTOCOL]: Update this header when making changes.
-->

## Aesthetic Direction

Warm, human, photography-and-card-first consumer clarity. Anchored on a bright pure-white canvas (`#ffffff`), welcoming charcoal ink (`#222222`), softly rounded containers (`12px–16px` cards, pill search bars), generous open spacing, and a single vibrant coral-rose accent (`#ff385c`) reserved strictly for primary CTAs, search triggers, and key highlights. Designed for effortless discovery, browsing, booking, and zero-friction consumer flows.

Never copy proprietary logos, trademarks, or third-party photography. Apply only this visual grammar to the user's own product.

## Color Tokens

- **Canvas & Surfaces**:
  - `canvas`: `#ffffff` (primary browsing and detail surface)
  - `surface-soft`: `#f7f7f7` (footer, secondary grouped panels, subtle banners)
  - `surface-hover`: `#f2f2f2` (pill hover, icon button hover)
  - `surface-scrim`: `rgba(0, 0, 0, 0.45)` (modal overlays only)
- **Borders**:
  - `hairline-soft`: `#ebebeb` (header dividers, section rules)
  - `hairline`: `#dddddd` (search pills, card outlines, form fields)
  - `border-strong`: `#222222` (selected filter chip, focused input ring)
- **Ink & Contrast**:
  - `ink-primary`: `#222222` (titles, prices, active navigation)
  - `ink-body`: `#3f3f3f` (descriptions, reviews, supporting prose)
  - `ink-muted`: `#6a6a6a` (metadata, dates, secondary captions; >=5.3:1 on `#ffffff`)
- **Accent & Semantic**:
  - `accent`: `#ff385c` (primary CTA, search orb, key action; hover `#e00b41`)
  - `on-accent`: `#ffffff`
  - `ink-cta-alt`: `#222222` (secondary solid black action button for calm contrast)
  - `success`: `#008a05` | `warning`: `#b45309` | `danger`: `#c13515`

## Typography

- **Font Stack**: `"Plus Jakarta Sans", "Inter", -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif` (load `Plus+Jakarta+Sans:wght@400;500;600;700` via Google Fonts for warm geometric friendliness).
- **Scale & Weight**:
  - Page / Listing title: `26px–32px`, weight `600`, line-height `1.2`, letter-spacing `-0.02em`
  - Section heading: `20px–22px`, weight `600`, line-height `1.25`, letter-spacing `-0.015em`
  - Card title / price: `15px–16px`, weight `600`, line-height `1.3`, `font-variant-numeric: tabular-nums`
  - Body text: `14px–15px`, weight `400`, line-height `1.5`, color `#3f3f3f`
  - Subtitles & metadata: `13px–14px`, weight `400`, color `#6a6a6a`

## Spacing, Radii & Elevation

- **Radii**: `8px` form inputs and rectangular primary CTA buttons; `12px–16px` media thumbnails, listing cards, and booking summary panels; `9999px` search bar capsules, icon buttons, and filter pills.
- **Elevation**: Clean white cards rely on media boundaries and open gutters (`24px` grid gaps) rather than heavy card boxes. Reserve soft tactile shadows (`0 6px 20px rgba(0, 0, 0, 0.08)`) for the floating search pill, sticky booking/checkout card, and modals.
- **Whitespace & Touch Targets**: Generous `44px–48px` interactive targets, airy `24px–32px` margins, clear image-to-text breathing room (`10px–12px` below each thumbnail).

## Component Grammar

- **Media-First Grid Cards**: Frameless `4:3` or `1:1` rounded (`12px–14px`) visual block on top, clean 3-line typographic stack directly below on the white canvas (Title + Rating on line 1, muted subtitle on line 2, bold price/metric on line 3)—avoid wrapping every listing in a heavy gray box.
- **Search / Filter Capsule**: Elevated `#ffffff` pill (`border: 1px solid #dddddd`, `border-radius: 9999px`, soft shadow) with segmented fields separated by vertical `1px solid #ebebeb` hairlines and a circular `#ff385c` search button on the right.
- **Primary Button**: `#ff385c` (or `#222222` when coral would compete with photos), `#ffffff` text (`14px–15px`, weight `600`), `8px` radius, `12px 22px` padding.
- **Booking / Summary Side Card**: `#ffffff` card, `1px solid #dddddd`, `12px` radius, `24px` padding, soft shadow, clear itemized price rows with `tabular-nums`, and one full-width primary CTA.

## Avoid

- Avoid dark cyber/enterprise backgrounds, sharp `0px` corners, or dense cramped data tables.
- Avoid plastering coral `#ff385c` over headers, borders, or secondary badges—keep coral scarce so primary actions stand out effortlessly.
- Avoid stuffing 5+ metadata tags onto a single discovery card; keep card metadata scannable in 2–3 clean lines.
