# Bottega Design Cases & Benchmarks

<!--
[INPUT]: Shipped Bottega product UI modules, mobile features, and website comparison components.
[OUTPUT]: Concise catalog of benchmark designs with source anchors, non-negotiable invariants, and website Design Details curation status.
[POS]: On-demand reference catalog indexed by root DESIGN.md for agent implementation, upstream sync regression checks, and website /design-notes/ curation.
[PROTOCOL]: Update this header when making changes.
-->

Each entry captures a deliberate design improvement in Bottega—why it changed, where the reference implementation lives, what must not regress (especially during weekly upstream syncs), and whether it is published on the website's `/design-notes/` page.

**How to use this catalog**

- **Building or polishing UI**: Open the referenced source file to inherit exact primitives, tokens, spacing, and motion instead of reinventing them from prose.
- **Upstream syncs (`hand` commits)**: Treat the listed **Invariants** as protected Bottega design decisions during conflict resolution and capture review.
- **Adding a case**: Keep each entry to 4–5 tight lines (Problem → Solution, Reference code, Invariants, Website status). Store long-form copy and recordings in `apps/website/` or the planning repository, not here.

## Index

| Case                                                                                          | Surface                | Website `/design-notes/`    |
| --------------------------------------------------------------------------------------------- | ---------------------- | --------------------------- |
| [Single-column model picker & reasoning slider](#single-column-model-picker)                  | Desktop / Web          | Published (`#model-picker`) |
| [Stacked multi-image message attachments](#stacked-image-attachments)                         | Desktop / Web / Mobile | Published (`#image-stack`)  |
| [Permission mode slider (calm hover & glide-then-dismiss)](#permission-mode-slider)           | Desktop / Web          | Candidate                   |
| [In-place software update confirmations](#in-place-update-confirmations)                      | Desktop / Web          | Candidate                   |
| [Progressive-disclosure message PR card](#message-pr-card)                                    | Desktop / Web / Mobile | Candidate                   |
| [Opaque cascading filter & Design menus](#opaque-cascading-menus)                             | Desktop / Web          | Internal benchmark          |
| [Quiet sidebar pinned rows & aligned context menu](#sidebar-pinned-and-context-menu)          | Desktop / Web          | Internal benchmark          |
| [Unified Appearance settings with live previews](#unified-appearance-settings)                | Desktop / Web / Mobile | Candidate                   |
| [Mobile pull-down Pinned floor & editorial Track switcher](#mobile-pinned-and-track-header)   | Mobile                 | Candidate                   |
| [Theme-adaptive comparisons & abstract illustrations](#website-comparisons-and-illustrations) | Website                | Internal benchmark          |

---

## Product — Desktop & Web

### Single-column model picker

- **Problem → Solution**: Upstream split provider/model, reasoning effort, and speed across left-right-left zones, causing eye jumps. Bottega stacks provider strip, searchable model list, stepped reasoning slider, and speed along one vertical axis, using color for effort and subtle animated streaks for speed.
- **Reference code**: [`ModelPickerHeader.tsx`](../../apps/web/src/bottega/composer/modelOptions/ModelPickerHeader.tsx), [`ModelPickerProviderStrip.tsx`](../../apps/web/src/bottega/composer/modelOptions/ModelPickerProviderStrip.tsx), [`ComposerPickerFooter.tsx`](../../apps/web/src/bottega/composer/modelOptions/ComposerPickerFooter.tsx), [`ReasoningSlider.tsx`](../../apps/web/src/bottega/composer/ReasoningSlider.tsx)
- **Invariants**: Keep provider → model → reasoning → speed in one vertical flow; expanding search must preserve the active provider tab and scroll position; speed streaks must stop under `prefers-reduced-motion`.
- **Website status**: Published at `/design-notes/#model-picker`.

### Stacked image attachments

- **Problem → Solution**: Side-by-side multi-image thumbnails cropped key details and pushed the user's question downward. Bottega stacks multiple images in a message so the first image stays fully legible above the text, unfolding at a fixed size on click and collapsing cleanly after preview.
- **Reference code**: [`MessageImageStack.tsx`](../../apps/web/src/bottega/MessageImageStack.tsx), [`apps/mobile/src/features/apps/MessageImageStack.tsx`](../../apps/mobile/src/features/apps/MessageImageStack.tsx)
- **Invariants**: First image remains uncropped in collapsed stack; clicking expands the stack first before entering full-screen preview; keep stack layout consistent across desktop and mobile.
- **Website status**: Published at `/design-notes/#image-stack`.

### Permission mode slider

- **Problem → Solution**: Fixed-height permission popups left awkward whitespace around short descriptions, flickered aggressively on hover, and hard-closed before the thumb finished sliding. Bottega uses natural animated height, calm hover previews, and a short glide-then-dismiss pause so the selection visibly lands.
- **Reference code**: [`PermissionSlider.tsx`](../../apps/web/src/bottega/composer/sliders/PermissionSlider.tsx), [`SteppedSliderTrack.tsx`](../../apps/web/src/bottega/composer/sliders/SteppedSliderTrack.tsx)
- **Invariants**: Never lock to a tall fixed height; never hard-close on pointer click before the thumb reaches its stop; share `SteppedSliderTrack` with other stepped composer sliders.
- **Website status**: Candidate.

### In-place update confirmations

- **Problem → Solution**: Confirming a desktop or server upgrade inside `SoftwareUpdatesDialog` previously spawned a floating popover that occluded lower rows in the list. Bottega replaces nested popovers with inline confirmation controls directly inside the affected row.
- **Reference code**: [`SoftwareUpdatesDialog.tsx`](../../apps/web/src/bottega/sidebar/updates/SoftwareUpdatesDialog.tsx), [`UnifiedSidebarUpdateControl.tsx`](../../apps/web/src/bottega/sidebar/updates/UnifiedSidebarUpdateControl.tsx)
- **Invariants**: Never stack a popover or secondary confirmation dialog on top of the update list; guard against `Enter` key repeat on confirmation triggers.
- **Website status**: Candidate.

### Message PR card

- **Problem → Solution**: Raw PR links and noisy review dumps cluttered chat timelines. Bottega upgrades PR mentions into a border-light progressive-disclosure card with summarized CI checks, cleaned single-line review threads, and in-place merge actions.
- **Reference code**: [`MessagePullRequestCard.tsx`](../../apps/web/src/bottega/pullRequest/MessagePullRequestCard.tsx), [`apps/mobile/src/features/apps/pullRequest/MessagePullRequestCard.tsx`](../../apps/mobile/src/features/apps/pullRequest/MessagePullRequestCard.tsx)
- **Invariants**: Keep card divider-free with compact right-side actions; clean bot/noise comments before rendering; work cleanly at 390px narrow width and in both themes.
- **Website status**: Candidate.

### Opaque cascading menus

- **Problem → Solution**: Translucent glass menus became hard to read over colorful Space thumbnails, while chip-wall filter popovers felt heavy and disconnected from the sidebar menu language. Bottega unifies Space sort/filter and composer Design options on an opaque (`dropdown-solid`) cascading submenu grammar.
- **Reference code**: [`menuPopupSurface.ts`](../../apps/web/src/bottega/menus/menuPopupSurface.ts), [`SpaceSortFilterMenu.tsx`](../../apps/web/src/bottega/space/SpaceSortFilterMenu.tsx), [`DesignOptionsMenu.tsx`](../../apps/web/src/bottega/skills/DesignOptionsMenu.tsx)
- **Invariants**: Use `menuPopupSurfaceClassName("solid")` over artwork-rich surfaces; keep Design mode and style orthogonal inside cascading submenus with a compact default chip.
- **Website status**: Internal benchmark.

### Sidebar pinned and context menu

- **Problem → Solution**: Permanent left pin badges broke icon alignment across sidebar rows, and thread right-click menus suffered from misaligned left axes and awkward overflow placement. Bottega keeps the 18px icon column unbroken at rest, reveals `Unpin` on hover beside Snooze without shifting text, and aligns quick actions cleanly inside the context menu.
- **Reference code**: [`SidebarThreadUnpinButton.tsx`](../../apps/web/src/bottega/sidebar/rows/SidebarThreadUnpinButton.tsx), [`threadContextMenu.ts`](../../apps/web/src/bottega/menus/threadContextMenu.ts), [`contextMenuQuickActions.ts`](../../apps/web/src/bottega/menus/contextMenuQuickActions.ts)
- **Invariants**: Never reintroduce a persistent left pin icon that breaks the primary icon axis; hover actions must cause zero horizontal text shift; keep context menu labels compact and left-aligned on one grid.
- **Website status**: Internal benchmark.

### Unified Appearance settings

- **Problem → Solution**: Sidebar organization, row lanes, and mobile swipe settings previously risked fragmenting across Labs and extra top-level Settings tabs. Bottega consolidates them directly under Settings → Appearance with real interactive previews (and automatic conflict-swap on mobile swipes).
- **Reference code**: [`SidebarAppearanceSection.tsx`](../../apps/web/src/bottega/settings/sidebar/SidebarAppearanceSection.tsx), [`SidebarPreviewStage.tsx`](../../apps/web/src/bottega/settings/sidebar/SidebarPreviewStage.tsx), [`ThreadSwipeActionsSection.tsx`](../../apps/mobile/src/features/apps/settings/ThreadSwipeActionsSection.tsx)
- **Invariants**: Do not add new top-level Settings tabs for layout or row-interaction preferences; pair structural preferences with a live visual preview wherever space allows.
- **Website status**: Candidate.

---

## Product — Mobile

### Mobile pinned and track header

- **Problem → Solution**: Crowded mobile headers, stacked capsules, and discoverability-poor long-press gestures degraded phone navigation. Bottega keeps the home Threads bar uncluttered while revealing a clean two-column Pinned second floor on pull-down, and uses an editorial dual-title header switcher with a gliding hairline indicator for Track (`Pull requests / Issues`).
- **Reference code**: [`PinnedSecondFloorOverlay.tsx`](../../apps/mobile/src/features/apps/space/PinnedSecondFloorOverlay.tsx), [`TrackHeaderTitle.tsx`](../../apps/mobile/src/features/apps/workspace/TrackHeaderTitle.tsx)
- **Invariants**: Zero permanent pull-down hint banners on the home thread list; no stacked double-capsule controls in mobile top bars; degrade cleanly to a single plain title when only one Track capability is enabled.
- **Website status**: Candidate.

---

## Website

### Website comparisons and illustrations

- **Problem → Solution**: Static screenshots on marketing pages break across five locales and light/dark themes, and fail to communicate interaction feel. Bottega pairs interactive localized comparisons on `/design-notes/` with text-free, theme-adaptive abstract vector artwork on `/compare/t3-code/`.
- **Reference code**: [`design-notes-page.tsx`](../../apps/website/components/pages/design-notes-page.tsx), [`model-picker-comparison.tsx`](../../apps/website/components/design-notes/model-picker-comparison.tsx), [`image-stack-comparison.tsx`](../../apps/website/components/design-notes/image-stack-comparison.tsx)
- **Invariants**: Every interactive comparison must work cleanly in all five locales and both themes, and honor `prefers-reduced-motion`; conceptual teasers stay text-free so no locale needs separate raster exports.
- **Website status**: Internal benchmark.
