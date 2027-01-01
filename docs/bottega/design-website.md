# Bottega Website Design System — Editorial Workshop

<!--
[INPUT]: apps/website/app/styles/tokens.css, apps/website/app/styles/base.css, apps/website/app/styles/bands.css, apps/website/app/styles/motion.css, and apps/website/README.md.
[OUTPUT]: Visual grammar, page-frame geometry, palette roles, typography, motion, and localization rules for the public marketing website (apps/website).
[POS]: Website visual reference indexed by root DESIGN.md; loaded on demand when designing or editing apps/website.
[PROTOCOL]: Update this header when making changes.
-->

Values here mirror [`apps/website/app/styles/tokens.css`](../../apps/website/app/styles/tokens.css) and [`apps/website/app/styles/base.css`](../../apps/website/app/styles/base.css). When they differ, the stylesheets are correct and this file is out of date. For site architecture, static export, SEO, and analytics rules, see [`apps/website/README.md`](../../apps/website/README.md).

## Aesthetic Direction

A calm, structured editorial showcase built on the exact same shadcn Neutral scale as the Bottega product—never warm beige marketing paper. Placing white product windows (`--card` / `--app-bg`) on a one-step darker neutral page (`--ground`) echoes how the product's sidebar meets its main canvas, so embedded product demos feel like the same material as the page.

Every page ships in light and dark mode (`[data-theme="light"]` / `[data-theme="dark"]`) across all five locales (`en`, `zh-CN`, `ja`, `fr`, `es`).

## Page Frame & Shared Chrome

- **Continuous rail**: `body` is centered at `min(var(--site-max), 100% - 2 * var(--site-margin))` (`--site-max: 1280px`) with continuous `1px solid var(--line)` side borders from header to footer. Content insets use `--edge: clamp(12px, 2vw, 24px)`.
- **Full-bleed horizontal rules** extend past the page frame via `border-image` at the end of `.page-intro` and `#faq` and the start of `.site-footer`.
- **Shared footer** keeps the optional download invitation and navigation on one surface. Anchor the fading dots to the invitation so opening a navigation group on mobile leaves the background in place.
- **Sticky header & shared chrome**: `SiteHeader` (`52px` tall, `88%` `--ground` over `blur(16px)`) and `SiteFooter` are the only site chrome. The Bottega wordmark (`83px × 31px` mask) sits at the leading edge shifted `translate: 0 -2px` to center optically with nav links. Header menus use native `<details>/<summary>` so navigation works without client JS.
- **Narrow screens (`<=900px`)**: stack split sections to one column and hide secondary phone overlays. Never shrink embedded desktop window scale (`--z`) into unreadable thumbnails—narrow the frame so readable partial UI beats a tiny illegible whole window.

## Color System

Two realms share one Neutral ramp in [`tokens.css`](../../apps/website/app/styles/tokens.css):

| Realm & Token Group                           | Light                           | Dark                            | Role                                                                                                                           |
| --------------------------------------------- | ------------------------------- | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Page ground (`--ground`, `--ground-2`)        | `#f5f5f5`, `#ebebeb`            | `#0a0a0a`, `#1f1f1f`            | Outer page surface one step below cards                                                                                        |
| Cards & surfaces (`--card`, `--surface`)      | `#ffffff`                       | `#171717`                       | Content cards, framed figures, panels                                                                                          |
| Ink (`--ink`, `--ink-2`, `--ink-3`)           | `#0a0a0a`, `#525252`, `#737373` | `#fafafa`, `#a3a3a3`, `#737373` | Primary, secondary, and muted copy                                                                                             |
| Structural hairlines (`--line`, `--line-2`)   | `rgba(10,10,10,.10 / .18)`      | `rgba(255,255,255,.10 / .20)`   | Rail edges, section dividers, subtle strokes                                                                                   |
| Embedded product UI (`--app-*`)               | Matches product Neutral tokens  | Matches product Neutral tokens  | Live interactive product demos; `--app-shadow` lifts windows off `--wall`                                                      |
| Editorial accent (`--accent` / `--amber`)     | `#b45309`                       | `#fbbf24`                       | Sparse editorial markers (story numbers, eyebrows, subtle pinned/pricing highlights)—never primary buttons or decorative fills |
| Live/ready semantic (`--green`, `--app-ok-*`) | `#047857` (`10%` fill)          | `#34d399` (`16%` fill)          | Ready badges, terminal prompts, checkmarks                                                                                     |

- **First-party App surfaces** (`--dc-*` Design Canvas, `--fl-*` & `--h1c..h4c` Fitness Log) intentionally keep their own distinct palettes rather than inheriting site neutral tokens, proving Apps can look completely unlike Bottega's chrome.

## Typography & Localization

- **Plain CSS cascade**: `apps/website` uses plain CSS imported in order from `app/globals.css`, not Tailwind.
- **Type stacks**: system sans (`--font-sans`), tabular monospace (`--font-mono` via `.mono`), editorial serif (`--font-serif`), and local handwriting (`--font-hand`: bundled Latin Caveat + OS CJK cursive fallback; never ship multi-megabyte CJK handwriting fonts).
- **Headings**: `font-weight: 600` (page hero `h1` `clamp(36px, 4vw, 46px)` at `580`, `line-height: 1.08`, `-0.035em`), `letter-spacing: -0.018em`, `text-wrap: balance`.
- **Five-language resilience**: every layout must hold up in `en`, `zh-CN`, `ja`, `fr`, and `es` without overflow or clipped labels. For cross-page teasers or conceptual cards (such as `/compare/t3-code/`), prefer text-free, theme-adaptive abstract SVG artwork over language-locked screenshots.

## Motion & Progressive Enhancement

- Animate `transform` and `opacity` only.
- **SSR-safe scroll reveals**: `.reveal` content renders visible by default; JS sets `data-reveal="out"` before revealing to `"in"`, so sections stay readable if JS fails or observers never fire.
- **Reduced motion**: `@media (prefers-reduced-motion: reduce)` immediately shows `.reveal` blocks, stops shimmers/reels/auto-advance timers, and removes staging delays while keeping every click interaction working.

## Layout Stability

- **Intrinsic media and fixed chrome**: Set explicit `width`/`height` or `aspect-ratio` on every image, inline SVG, and figure container. Keep `SiteHeader` at a constant `52px` in-flow height; use `svh` (not `dvh`) for viewport heights and `width: 100%` (not `100vw`).
- **No hydration or font swaps**: Resolve `[data-theme]` before paint in `<head>` and drive responsive layout with CSS media queries (never client-only layout swaps). Match fallback metrics for any web font so headlines and body copy do not reflow on load.
- **Stable interactive demos**: Use `.mono` (`tabular-nums`) for live numbers and lock control widths across state label changes in interactive comparisons and download/pricing controls. Never mask a layout shift with entrance fades or delayed renders.
- **Verify cold and slow**: Check pages with cache disabled on a throttled connection at both desktop and phone (`390px`) widths, not only on warm local dev loads.

## Avoid

- Importing Tailwind or creating a second token layer outside `apps/website/app/styles/tokens.css`.
- Using `--accent` amber as a primary button fill, full-width banner, or decorative highlight outside sparse editorial markers.
- Inline `display` styles on `.img-light` / `.img-dark` assets (visibility is owned exclusively by CSS classes in `base.css`).
- Using product UI framing rules (`bg-subtle` sidebar + composer) when designing marketing pages, or vice versa.
- Embedding unlocalized screenshots or static text inside illustrations when an interactive localized component or text-free abstract SVG works across all five locales.
