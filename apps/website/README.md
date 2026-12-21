# Bottega Website — the marketing site for [Bottega](https://github.com/thinkingjimmy/bottega)

Next.js 16 App Router + React 19 + TypeScript + plain CSS + static export

<directory>
app/ - Thirty static pages plus crawler and social-image endpoints: six unprefixed English pages and twenty-four prefixed translations
app/styles/ - Presentation split by tokens, base, the download control, shared/Agents features, the Base figures, hero (window and phone), the home sections, Apps, the Base reel, the page tail, and motion
components/ - Shared site chrome, the download control, the hero, feature navigation, chart shapes, and product-faithful visuals
components/apps/ - Four first-party App surfaces and the id-to-surface lookup
components/home/ - Homepage section components, shared stories and case lists, figures, and coloured tile and ring marks
components/features/ - Feature catalog, navigation, document article, and code-drawn Agents and Base figures
components/reels/ - The Base views reel and the shared playback hooks
components/window/ - Hero product shell, transcript, composer, model menu, Canvas Artifact panel, Apps page, and App Studio window
content/ - Five locale-specific build-time Changelog snapshots
lib/ - Typed i18n, shared SEO identity and structured data, the verified JSON release snapshot and URL contract, localized demos, body-map paths, and Changelog parsing
public/ - Brand assets, theme-aware hero backgrounds, product screenshots, and recommended font downloads
scripts/ - Explicit Changelog and release-snapshot synchronization, plus static i18n and SEO audits
.github/workflows/ - One scheduled job that repoints the downloads at the newest published release
</directory>

<config>
next.config.ts - Thirty-page static export with no request-time data
worker.ts - Cloudflare Worker for page URLs only: one 301 to the canonical https www, trailing-slash URL
wrangler.jsonc - Serves the static export from Cloudflare on the apex and www domains, with no workers.dev host and a real 404; files skip the Worker, so only page requests count against the Workers request limit
package.json - Development, i18n tests, typecheck, both syncs, and production builds with mandatory i18n/SEO audits
postcss.config.mjs - Empty PostCSS pipeline; the site uses plain CSS
tsconfig.json - Strict TypeScript with the `@/*` path alias
</config>

## Architecture

The website is a static marketing surface, not a second product implementation. Interactive
demonstrations reproduce the shipped product's visible contracts, while product behavior remains
owned by the Bottega desktop repository.

Each concept has one source of truth:

- `lib/release.ts` exposes the public repository and URLs from the verified `lib/release.json` snapshot.
- `lib/seo/site.ts` owns the production origin and default social image dimensions for metadata, crawler routes, and audits.
- `lib/i18n/catalogs/en.ts` defines the complete content shape; four translated catalogs must match it.
- `lib/pricing/prices.ts` holds the list prices of the Bottega Connect plans. The pricing page and `llms.txt` read it; no catalog, legal page, or FAQ repeats an amount, and a catalog test fails when one does. Pages that mention the plans link to `/pricing/`.
- `lib/agents.ts` combines stable Agent/App facts with the current locale's demonstration copy.
- `components/features/catalog.ts` combines stable feature identity with the current locale's content.
- `--site-max` caps the shared page frame at 1280px. Its side borders run from header to footer. `--edge` sets the header and content inset.
- `SiteHeader` and `SiteFooter` are the only site chrome implementations.
- `DownloadButton` supplies the header's short link and the hero's installer picker. Both use the same release snapshot.

The App Router serves six canonical English pages without a prefix and the same six logical pages
under `/zh-CN`, `/ja`, `/fr`, and `/es`. English and `x-default` share the unprefixed URLs; every
other language has a self-canonical URL. No route infers language from the browser, redirects by
language, or requires server data or client-side content fetching.

## Search and sharing

The production origin is `https://www.getbottega.app`, matching the destination of the apex domain's
redirect. Canonical URLs, hreflang, Open Graph, JSON-LD, and the sitemap all use that origin and retain
the existing trailing-slash route policy. The previous `bottega.app` origin is not the product website.

All thirty-five pages have localized search titles and descriptions. Feature metadata has its own catalog
fields, so descriptive search snippets do not change the visible headlines or short navigation labels.
Each page includes a large Open Graph/Twitter preview: existing feature screenshots where available,
otherwise a 1200 x 630 branded PNG generated locally at `/og.png` during the build.

`/robots.txt` permits crawling and points to `/sitemap.xml`. Normal pages permit indexing and large
image previews; the generated 404 remains `noindex`. Static JSON-LD describes the website and each
localized page, the downloadable application on home pages, and breadcrumbs on feature and Changelog
pages. Application facts reuse the release snapshot and the public source repository and bundled-component license disclosure; no ratings are invented.

`pnpm build` runs catalog tests, Next.js compilation/typechecking, and audits against the fresh export.
The audits verify all thirty-five URLs, reciprocal HTML/XML alternates, unique metadata per locale,
social image files and dimensions, JSON-LD parity, internal link targets, and the 404 policy.
To inspect an existing export, run `pnpm audit:i18n` and `pnpm audit:seo`.

After deploying, submit `https://www.getbottega.app/sitemap.xml` in the site's Google Search Console
property and inspect representative English and translated URLs. Local export checks do not measure
index coverage. Public marketing pages load Google Analytics (`G-D852HRD2JY` via Google Tag); the
desktop OAuth return page (`/auth/desktop/`) omits it so sign-in callback parameters never reach
third-party scripts. The page where the checkout of a Bottega Connect plan returns the buyer
(`/purchase/done/`, in the five languages) omits it for the same reason: its query holds the purchase
id. That page has its own root layouts without the Google Tag, is `noindex`, sends no referrer, and is
not in the sitemap. It reads `purchase` and `state` in the browser and opens the desktop app with
`bottega://connect/purchase`, passing only a purchase id and a state in the forms the billing service
sends (`lib/purchase/return-link.ts`). It says that a payment was received only for a valid purchase id
with no state; for anything the checkout does not send it says only to go back to Bottega. The exported
file holds that neutral sentence, and `worker.ts` never converts the page to Markdown and answers it
with `Referrer-Policy: no-referrer`, so the page's first requests carry no address either. SoftwareApplication
markup describes the product; eligibility for app rich results also requires a genuine published rating
or review under
[Google's software app guidelines](https://developers.google.com/search/docs/appearance/structured-data/software-app).

## Styling

The site uses plain CSS because its visual system is already expressed as custom properties.
Styles are imported in a deliberate cascade from `app/globals.css`; module ownership is documented
in `app/styles/README.md`.

One neutral ramp serves both the page and the product demonstrations, copied by value from the
product's `packages/ui/src/styles/globals.css`:

- `--ground`, `--card`, `--ink`, and `--line` describe the page: it sits one step below the cards
  (`--secondary` under `--background`), exactly as the product's sidebar sits beside its main column,
  and lines are 10% ink so a white card's border is the product's `--border`.
- `--app-*` describes the product UI inside demonstrations with the same values, so a product window
  on the page is the same material as the page.
- `--accent` is the amber story accent; it numbers the
  stories and nothing else. The product preview uses the app's colors for thread and readiness
  states, Agent marks, and charts. Home figures share the hero wallpaper (`--wall`).

Motion uses transform or opacity, starts only when its argument enters the viewport, and has a
complete `prefers-reduced-motion` fallback.

## Shared chrome

`SiteHeader` stays at the top of every page. The production App icon anchors the left edge,
with navigation centered on wide screens. The language selector and sun or moon toggle share
the navigation's hover styles. Download sits at the right edge. Narrow screens use a compact
Features icon.

The Features, download, and language controls use native `details/summary`. Their entries remain in
the initial DOM, so the menu works with pointer, keyboard, and assistive technology without a client
state machine. `open` is the single switch: the download menu's hover opening writes it rather than
running beside it, because a parallel `:hover` opener makes clicking the trigger closed impossible
while the pointer is still on it. Hover is claimed only where a real pointer exists. The header
language selector uses explicit alternate links, preserves the current logical page, query, and
hash, and derives its selected state from the current route.

## Hero and home narrative

The first screen puts the homepage heading, download control, and interactive workspace on one
backdrop. The card aligns with the header and keeps its width as it scrolls with the page. The
sidebar follows the desktop app's default thread cards, with the project and status above the
title and Agent icon. The Composer opens the searchable model picker.

The hero uses the shared desktop onboarding sky. It pauses outside the viewport, in a hidden tab,
or with reduced motion enabled. Theme-aware stills cover the
initial paint, serve browsers without WebGL, and supply the home figures and Canvas artboards. Auto
mode follows system appearance. Manual theme choices are stored in the browser.

Wide screens place the desktop thread and phone alongside each other. Both show the same request,
Canvas attachment, and reply. The Artifacts tab fades the phone while expanding the desktop,
holds the wider layout, then presses the thread's attachment to open the third column. The Canvas
shows the Bottega homepage in desktop, mobile, and dark versions. Play lets the visitor change the
artboard's theme. Narrow windows give the Canvas the entire workspace, and reduced-motion
preferences switch directly to the final layout. The surface controls sit below the preview.

The desktop shows one of two surfaces. Chat is the default. The Apps surface opens on the product's
own Apps page — one card per first-party App — and then plays a single beat: the leading card takes a
press, and that App opens in its own window stacked over the desktop, crossing the first window's
right edge because a second window must read as a second window. The window runs the same surface the
Apps home section uses, drawn at its natural width and scaled as one block. Any card opens its own
App, the red traffic light closes it, and the Apps chip replays the sequence. Reduced motion skips the
beat and the movement, never the result.

The home narrative starts below the hero. A hairline separates adjacent sections.

1. Agents opens with its heading and Agent roster. The Handoff reel sends a Chat request,
   focuses the parent thread, and opens the Codex subagent conversation. A replay button appears
   at the bottom right when the sequence ends. Artifacts lets visitors select Canvas,
   Slides, Sheets, or Docs to see the corresponding Bottega editor beside a muted Chat skeleton.
   Its copy credits Open Artifact. Data space closes with the Base reel and its case list.
2. The trust section explains local storage, telemetry, accounts, and open source. It marks
   end-to-end encryption as coming soon. Remote control shows a Chat running on a computer
   and controlled from a phone. The Android preview unfolds once when it enters view,
   revealing the Chat list beside the same conversation. The corner control replays the movement.
   Open source closes with the build terminal and source links.
3. FAQ: a heading column beside seven native disclosures, the first one open.

The homepage visibility flag hides the Apps, Dock, and Widgets section until the product supports it.

Every story figure sits in the same figure card, backed by the hero wallpaper. Stories with a feature
documentation route use the shared `FeatureLink` action. Decorative demonstrations
are hidden from the accessibility tree; the surrounding copy carries the argument in reading order.

## Feature documentation

`app/(english)/features/[slug]/page.tsx` and `app/[locale]/features/[slug]/page.tsx` generate Agents,
Apps, Customizable, and Base from one localized catalog and one wiki-style shell with a
current-page-aware icon sidebar. Agents has a dedicated article:
three code-built visuals explain official CLI support, conversation capabilities, and delegation
across Agents. The picker uses the Home Hero `ProductWindow` with its menu pinned open and the
capability matrix stands alone. The collaboration story shares the homepage's localized transcript.
It shows Claude replying to the user's request and assigning two parallel tasks to Codex and Kimi.
The first task opens by default. The selected conversation appears in the right pane on wide
layouts or below the transcript on narrow screens.

Apps, Customizable, and Base share one prose article whose opening screenshot and per-section figures
are both optional. Apps and Customizable open on a screenshot; Base opens on its first section and
carries three figures instead. The first draws a receipt sent into a Chat and the row Base records
from it in the column beside the conversation. The second is the only animated surface outside the
home narrative: one Base panel whose six view tabs cycle on their own and stop when clicked, each tab
drawing the same eighteen rows as a table, list, Kanban board, a map of central Washington, a
three-card chart dashboard, and a gallery. The third uses staggered frames and handwritten notes
to show one Chat filing the receipt, the Project Base where the row lands, and a second Chat reading
the month's total. Every column type, view type, tool name, and owner-key prefix in them is copied from the
desktop repository rather than approximated, down to the list and Kanban row titles, which come from
the ledger's first column because that is what the product's own projections do. The Apps and
Customizable screenshots
under `public/features/` were captured from the local Bottega development build with private sidebar
content collapsed. All claims were cross-checked against current GTM notes, public feature
documentation, production source contracts, and the corresponding running product surface. Copy
must describe shipped behavior; roadmap language does not belong on these pages.

## Product fidelity

The hero and feature reels use the same dimensions, typography hierarchy, logos, and interaction
states as their desktop counterparts where those details carry meaning. Intentional deviations must
remain visible in code comments and serve framing or legibility, never invent capability.

Interactive controls only receive hover or pressed states when they perform the advertised action.
Screenshot dimensions are declared to prevent layout shift. The one runtime dependency is
`thinking-orbs@0.1.1`, shared with the product's streaming status treatment; icons and model marks
otherwise come from local primitives.

## Downloads

The download button uses the verified `lib/release.json` snapshot. Its macOS action points directly to
the installer; a visitor whose platform has no published installer sees **View release** instead.
The menu lists available installers and links to release notes and installation instructions.
macOS downloads are for Apple silicon. All three platform actions remain in the initial DOM so the
prepaint platform selection and the native disclosure still work without a client-side data request.

The snapshot is checked in. Static builds validate release, platform, version, and installer links against it.

The changelog starts at v0.1.1, the first version of Bottega (2026-11-29). The download button and structured data use `lib/release.json`. Update this snapshot from the published GitHub Release as described in `docs/operations/release.md`. The published GitHub Release and synchronized snapshot identify actual availability. macOS downloads are for Apple silicon on the official stable release channel; Windows and Linux installers are x64. Releases of the earlier product line from 0.2.6 onward use the stable update channel. The 0.2.5 personal build needs a manual installation. Upgrade instructions do not certify a completed installed upgrade.

Bottega first-party code uses the MIT License. Bundled components retain their own terms; the modified Canvas, Slides and Design System editors retain the BaoCut Community License. Commercial distribution, inclusion in commercial software supplied to others, or commercial hosted access to covered editor code requires a separate written license from the applicable rights holders. The application JSON-LD points to the complete component disclosure instead of describing the entire product as MIT.

The menu links to the current release's installation instructions, and the footer continues to link to
the full release archive. Changelog dates identify development milestones; the GitHub Release is the
source for the actual publication timestamp.

Ordinary Codex Chat uses its native App Server and checks actual protocol and required capabilities. Quota queries and optional updates are independent. Native title generation and isolated editing retain separate CLI 0.163.0-alpha.10.2 qualification. All five Agents pages explain
native approval, network and temporary-directory access, ordinary reads outside the workspace,
and the removal of Bottega's previous credential-path denials and internal read-only fences.
Bottega Dock requires macOS 26.x or 27.x on Apple silicon.
Controlled-version checks do not certify physical macOS 26. Signed replacement, recovery across logout or
restart, and display/fullscreen combinations retain separate validation. These plugin requirements do not
change the main application's requirements.

## Changelog

English and Simplified Chinese are synchronized from Bottega's public Changelog documentation.
Japanese, French, and Spanish are maintained by this repository. Five snapshots under `content/`
let the site clone and build independently; tests enforce matching dates, order, and item counts.

Builds read the committed snapshots and check catalog parity.

## Development

From the workspace root:

```bash
pnpm install --frozen-lockfile
pnpm --filter bottega-website dev
pnpm --filter bottega-website build
```

The Webpack build runs the catalog tests, typechecks the site, and audits the static export in `out/`.
Use `pnpm --filter bottega-website typecheck` for a source check.

## Deployment

Cloudflare serves the static export through the `bottega-website` Worker. The root
`.github/workflows/website.yml` builds and deploys it when `main` changes the website, the shared
package, or the production web icons. It can also be started by hand from `main`. It uses the `CLOUDFLARE_ACCOUNT_ID` and
`CLOUDFLARE_API_TOKEN` repository secrets; the token must be able to edit Workers scripts, and Workers
routes and DNS on the `getbottega.app` zone. The first deployment moves both hostnames to the Worker:
in CI, wrangler replaces any DNS record that already holds one of these names. Files under
`/_next/static/` and the fonts are cached for a year, a 404 included.

## License

MIT
