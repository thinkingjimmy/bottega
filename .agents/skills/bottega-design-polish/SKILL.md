---
name: bottega-design-polish
description: Design, polish, or audit Bottega's own product UI (desktop, web, mobile, Base) and marketing website (apps/website) in a closed loop—routing through DESIGN.md, matching shipped code benchmarks, capturing before/after evidence, checking layout stability, and feeding new principles or Design Details candidates back into the docs. Use when asked to polish UI details, redesign a Bottega control/screen, audit layout shifts or visual consistency, or 打磨细节设计.
---

# Bottega design polish

<!--
[INPUT]: The user's polish, redesign, or UI audit request; root DESIGN.md; surface specs and case benchmarks in docs/bottega/; live clients via test-t3-app, test-t3-mobile, or /review-ui.
[OUTPUT]: Shipped polish or reviewed /design proposals, before/after visual evidence, verified layout stability, and incremental updates to DESIGN.md or docs/bottega/design-cases.md when warranted.
[POS]: Repository developer skill closing the loop between Bottega's static design docs, live verification skills, and website /design-notes/ curation.
[PROTOCOL]: Update this header when making changes.
-->

Use this workflow whenever you polish, redesign, or audit Bottega's own interfaces. Keep changes minimal, grounded in real shipped code, and verified in a real client.

## 1. Route through DESIGN.md first

1. Read `DESIGN.md` at the repo root.
2. Load only the matching surface docs—never mix product and website framing rules:
   - **Product UI** (`apps/web`, `apps/desktop`, `apps/mobile`, `apps/base`): read `docs/bottega/design-product.md`, plus `docs/internals/web-ui.md` (web/desktop) or `docs/internals/mobile-layout.md` & `docs/internals/mobile-navigation.md` (mobile).
   - **Marketing website** (`apps/website`): read `docs/bottega/design-website.md` and `apps/website/app/styles/tokens.css`.
3. Scan `docs/bottega/design-cases.md` for sibling benchmarks (menus, sliders, confirmations, cards, settings, mobile headers) and open their referenced source files so new edits inherit Bottega's exact primitives, tokens, and motion instead of re-inventing them from prose.

## 2. Capture Before evidence

Before changing visible UI or interaction feel—especially when the fix may go into a PR comparison or the website's `/design-notes/`—capture the current state so you never have to revert later:

- **Web / Desktop**: use the `test-t3-app` skill (or `record-feature-clip` when motion or timing is the point).
- **Mobile (iOS / Android)**: use the `test-t3-mobile` skill.
- **Website**: capture light/dark and desktop/390px views before editing.

Save temporary captures outside the repo in the directory `node scripts/bottega-work.ts artifacts <name>` prints. Never commit screenshots or videos.

## 3. Match depth to the change

Do not run a heavy multi-option design cycle for a one-line spacing or contrast fix, do not edit files during a review-only audit, and do not wing a structural redesign in code:

- **Read-only audit** (the user asks only to audit, inspect, or list visual/layout-shift defects): keep the repository read-only. Walk the live surface (Step 4 audit checks), report findings with file locations and evidence, and skip source edits, translation catalog generation, and Step 5 doc updates.
- **Direct polish** (alignment, stray borders/dividers, verbose copy, hover jitter, layout shift fixes, token mismatches): fix directly at the shared component or root cause using `DESIGN.md` and the nearest benchmark component in `docs/bottega/design-cases.md`.
- **Interaction or IA redesign** (multi-step flows, navigation changes, new control grammar, surface overhauls): design first with Bottega's built-in `/design` (`design-options` — 3 Options for visual/component directions, UI Journey for multi-step flows), presented inside the real Bottega frame across light/dark and desktop + `390px`. Wait for owner confirmation before implementing code.

## 4. Verify live, including layout stability

Walk the real shipped surfaces rather than trusting code inspection alone:

- **Surface walk**: verify every entry point, client (`web`, `desktop`, `mobile` as applicable), light + dark theme, desktop + `390px` narrow width, and way back out of each state. When editing copy or locales: run `vp run i18n:generate` and `vp run i18n:check` for product clients (`web`, `desktop`, `mobile`), or `pnpm --dir apps/website test:i18n` and `pnpm --dir apps/website build` (which runs `audit:i18n` and `audit:seo`) for `apps/website`. Use `/review-ui` (`ui-review`) when a multi-step polish or redesign benefits from an offline paired-theme journey review; exclude `/review-ui` from read-only audits since it writes under `.bottega/ui-reviews/`, and keep audit captures outside the repo via `node scripts/bottega-work.ts artifacts <name>`.
- **Layout stability pass** (backs the `No unexpected layout shift` principle in `DESIGN.md`):
  - Check initial load with cold/empty state and slow or delayed async data—verify images, avatars, SVGs, banners, and skeletons hold their final size.
  - Check interaction states: hover links/rows/tabs (no bold/border nudge, no horizontal text shift), click buttons whose label changes (`Save → Saving…`) or swaps to a spinner, trigger validation errors, watch live counters/timers (`tabular-nums`), open menus/dialogs (scrollbar stability), and prepend/scroll long lists.
  - When fixing, fix the cause in the shared component; never mask a shift with opacity fades or delayed renders.
  - When a whole-app cold-load slow-4G CLS video audit is explicitly needed, pair with a dedicated layout-shift audit workflow (such as `fix-layout-shift`).
- **Checks** (skip for read-only audits): run `vp run check:changed`, and run `bottega-pr-review` before opening a PR that changes behavior.

## 5. Close the documentation loop

For shipped edits (skip for read-only audits), answer two quick questions—skip edits when the answer is no so docs stay lean:

1. **New reusable principle?** Only if this change established a rule future UI work should follow, add 1–2 lines to `DESIGN.md` (keep `DESIGN.md` under 5 KB) or to `docs/bottega/design-product.md` / `docs/bottega/design-website.md`.
2. **New benchmark or `/design-notes/` candidate?** If this is a durable reference implementation or a strong before/after improvement, add a compact 4-line entry to `docs/bottega/design-cases.md` (Problem → Solution, verified Reference code paths, Invariants, and Website status: `Internal benchmark` / `Candidate` / `Published`).
