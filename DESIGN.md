# Bottega — Design Hub

<!--
[INPUT]: Bottega's shared principles, interaction rules, backing design skills, and links to surface specs and benchmarks.
[OUTPUT]: Lightweight design hub auto-injected by /design and read by UI/website coding agents.
[POS]: Root design index and rule hub; keep under 5 KB so /design never truncates it.
[PROTOCOL]: Update this header when making changes.
-->

Code is the source of truth when docs lag. Keep this file under 5 KB: `/design` injects it within a bounded budget, and detailed tokens live in the linked docs.

## Document Index

Read the matching doc(s) before designing or editing a surface:

- **Product UI** (desktop, web, mobile, Base): [`docs/bottega/design-product.md`](docs/bottega/design-product.md)
- **Website** (`apps/website`): [`docs/bottega/design-website.md`](docs/bottega/design-website.md), [`apps/website/app/styles/tokens.css`](apps/website/app/styles/tokens.css)
- **Benchmarks & invariants**: [`docs/bottega/design-cases.md`](docs/bottega/design-cases.md)
- **Web engineering** (primitives, Tailwind, RTL, pop-outs, React Compiler): [`docs/internals/web-ui.md`](docs/internals/web-ui.md)
- **Mobile engineering** (iOS / Android): [`docs/internals/mobile-layout.md`](docs/internals/mobile-layout.md), [`docs/internals/mobile-navigation.md`](docs/internals/mobile-navigation.md)

## Backing Skills

Rules prevent drift; skills run the work:

- **Polish & layout-stability loop**: [`.agents/skills/bottega-design-polish/SKILL.md`](.agents/skills/bottega-design-polish/SKILL.md)
- **Explore options / flows before coding**: `/design` ([`apps/server/skills/design-options/SKILL.md`](apps/server/skills/design-options/SKILL.md))
- **Live flow & design review**: `/review-ui` ([`apps/server/skills/ui-review/SKILL.md`](apps/server/skills/ui-review/SKILL.md)), `test-t3-app`, `test-t3-mobile`, `record-feature-clip`

## Shared Principles

Apply to both **Product** and **Website**:

- **No unnecessary borders**: Separate sections and rows with whitespace and tone steps first; add dividers or outlines only when functionally required.
- **Minimal copy**: Use the fewest plain words; cut redundant subtitles, helper prose, and decorative metadata. Leave room for localized copy.
- **Clear hierarchy, flat structure**: One primary focus and action per view; align siblings on one rhythm; at most one level of containment (never cards inside cards).
- **Both appearances & reduced motion**: Ship light and dark versions and respect `prefers-reduced-motion`.

## Interaction Principles

Distilled from shipped UI (see [`docs/bottega/design-cases.md`](docs/bottega/design-cases.md) for code anchors and invariants):

- **Single-axis scan**: Group coupled controls along one reading axis instead of left-right-left jumps (ref: single-column model picker).
- **Confirm in place**: Prefer inline expansion or in-place morphs over stacking another popover on a list (ref: `SoftwareUpdatesDialog`).
- **No unexpected layout shift**: Know final dimensions before content arrives or state changes—fix the cause (reserved space, explicit media/skeleton sizes, `tabular-nums`, widest-label buttons, unbroken resting axes, zero-shift hover), never mask jumps with fades or delays; only user-triggered movement right as they act is expected (ref: `SidebarThreadUnpinButton`, `threadContextMenu.ts`, backed by `bottega-design-polish`).
- **Absorb into existing IA**: Fold options into existing views with live preview instead of adding top-level Settings tabs, mobile header buttons, or hidden long-presses (ref: `SidebarAppearanceSection`, `ThreadSwipeActionsSection`, `TrackHeaderTitle`).
- **Let motion settle & fold noise**: Give stepped sliders a brief settle before dismissal; stack multi-item media until expanded (ref: `PermissionSlider`, `MessageImageStack`).
- **Match popup opacity to backdrop**: Use opaque menus (`dropdown-solid` via `menuPopupSurface.ts`) over colorful artwork cards (ref: `SpaceSortFilterMenu`, `DesignOptionsMenu`).

## Surface Baselines

Product and website share the shadcn Neutral ramp, with distinct framing rules:

- **Product** (`apps/web`, `apps/desktop`, `apps/mobile`, `apps/base`): Monochrome workspace (`#ffffff`/`#fafafa` light, `#0a0a0a`/`#171717` dark; near-black/near-white primary actions; hue for status only), `Katagami Round` + `Geist Mono`, Lucide outline icons; show inside the real frame at desktop (`>=1280px`) and phone (`390px`).
- **Website** (`apps/website`): Editorial frame (`1280px` side-bordered rail, `52px` sticky frosted header, `--ground` `#f5f5f5`/`#0a0a0a` under `--card` `#ffffff`/`#171717`, plain CSS, five locales); amber `--accent` is reserved for sparse editorial markers (story numbers, subtle eyebrows/tags), never primary buttons or decorative fills.
