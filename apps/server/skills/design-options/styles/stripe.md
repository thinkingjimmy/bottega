# Stripe — Precision Financial Clarity & Depth

<!--
[INPUT]: Built-in aesthetic preset tokens and layout grammar for Bottega Design.
[OUTPUT]: Authoritative fintech/SaaS clarity, crisp hierarchy, and layered depth guidance for Open Artifact Design artboards.
[POS]: Bundled style preset ("stripe") under apps/server/skills/design-options/styles/.
[PROTOCOL]: Update this header when making changes.
-->

## Aesthetic Direction

High-trust, financial-grade commercial clarity. Anchored by deep marine-navy ink (`#0a2540`) instead of flat black, cool mist surfaces (`#f6f9fc`) paired with crisp white cards, surgical hairline borders, disciplined tabular numbers, and a single electric indigo accent (`#635bff`) for primary interactive voltage. Feels authoritative, calm, and meticulously engineered—ideal for SaaS workflows, billing, pricing, dashboards, and high-stakes forms.

Never copy proprietary logos, trademarks, or third-party marketing graphics. Apply only this visual grammar to the user's own product.

## Color Tokens

- **Canvas & Surfaces**:
  - `canvas`: `#ffffff` (primary page and form surfaces)
  - `surface-cool`: `#f6f9fc` (alternating bands, dashboard ground, side rails)
  - `surface-card`: `#ffffff` (elevated data/checkout/pricing cards)
  - `surface-dark-band`: `#0a2540` (optional high-contrast showcase or summary band)
- **Borders**:
  - `hairline`: `#e3e8ee` (default card, table, and divider border)
  - `hairline-input`: `#cbd5e1` (form controls at rest)
- **Ink & Contrast**:
  - `ink-primary`: `#0a2540` (headings, key figures, active labels)
  - `ink-body`: `#425466` (readable body prose and descriptions)
  - `ink-muted`: `#697386` (secondary captions, column headers, helper text)
  - `ink-on-dark`: `#ffffff` | `ink-on-dark-muted`: `#adbdcc`
- **Accent & Semantic**:
  - `accent`: `#635bff` (hover `#5348f5`, pressed `#4338ca`)
  - `on-accent`: `#ffffff`
  - `link`: `#635bff` or `#0073e6`
  - `success`: `#00875a` (tint `#e6f7f0`) | `warning`: `#b45309` (tint `#fef3c7`) | `danger`: `#df1b41` (tint `#fde8ec`)

## Typography

- **Font Stack**: `"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif` (load `Inter:wght@400;500;600;700`); monospace `"JetBrains Mono", ui-monospace, monospace` for API keys, amounts/codes, and transaction IDs.
- **Scale & Tracking**:
  - Hero display: `44px–56px`, weight `600`, line-height `1.08`, letter-spacing `-0.03em`
  - Page / section heading: `28px–34px`, weight `600`, line-height `1.18`, letter-spacing `-0.02em`
  - Card / panel title: `16px–18px`, weight `600`, line-height `1.35`, letter-spacing `-0.01em`
  - Body text: `14px–15px`, weight `400`, line-height `1.55`, color `#425466`
  - Metrics & prices: `24px–36px`, weight `600`, `font-variant-numeric: tabular-nums`, tight `-0.02em` tracking
  - Table headers & labels: `12px–13px`, weight `500`–`600`, color `#425466`

## Spacing, Radii & Elevation

- **Radii**: `6px` inputs, compact buttons, and status pills; `8px` primary buttons and dropdowns; `12px` content cards and panels.
- **Elevation**: Signature multi-layered cool navy shadows that feel airy rather than muddy:
  - Card subtle: `0 2px 5px rgba(10, 37, 64, 0.05), 0 1px 1px rgba(10, 37, 64, 0.04)`
  - Floating / featured card: `0 14px 32px rgba(10, 37, 64, 0.08), 0 2px 6px rgba(10, 37, 64, 0.04)`
- **Grid & Rhythm**: Crisp 12-column alignment, clean hairline vertical/horizontal rules, generous `20px–28px` internal card padding.

## Component Grammar

- **Primary Button**: `#635bff` fill, `#ffffff` text (`14px`, weight `500`), `8px` radius, `9px 16px` padding, subtle bottom shadow; crisp focus halo `0 0 0 3px rgba(99, 91, 255, 0.28)`.
- **Secondary Button**: `#ffffff` fill, `1px solid #d8dee4` border, `#0a2540` text, faint drop shadow (`0 1px 2px rgba(10, 37, 64, 0.06)`).
- **Forms & Inputs**: White surface, `1px solid #cbd5e1`, `6px` radius, `38px–40px` height, clear top label (`13px`, `#0a2540`), crisp inline validation message in `#df1b41` directly below.
- **Data Tables & Summary Cards**: Right-aligned numeric columns with `tabular-nums`, muted `#f6f9fc` header row, subtle semantic status pills (light pastel fill + high-contrast dark ink).

## Avoid

- Avoid garish full-page rainbow mesh gradients behind dense UI forms or tables—keep `#f6f9fc` and `#ffffff` calm and legible.
- Avoid heavy black shadows (`rgba(0,0,0,0.3)`) or overly chunky pill buttons inside structured B2B workflows.
- Never omit clear hierarchy between primary totals, secondary metadata, and action buttons.
