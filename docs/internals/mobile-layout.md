# Mobile layout

The mobile app runs on phones, foldables, tablets and resizable iPad windows. One rule keeps
that manageable: each layer below makes one decision, and no layer makes another's. A feature
screen never asks which platform or window width it is on.

![Wide window as five stacked layers: router, workspace shell, feature screens, design system, native](./images/mobile-workspace-split.png)

![A compact Android screen as the same five layers](./images/mobile-layers.png)

## The layers

1. **Router.** The [root stack](../../apps/mobile/src/Stack.tsx) is the layout state: what is
   selected, what is pushed, which sheet is open. Rotating, folding or resizing renders the same
   stack differently. Nothing remembers which column a page was in. Each route declares what it
   is with a [preset](../../apps/mobile/src/features/layout/route-options.ts) (`pageRoute`,
   `sheetRoute`, `modalRoute`, `immersiveRoute`); the preset owns detents, corner radius, header
   appearance and the Android fallback. See [Mobile navigation](./mobile-navigation.md).
2. **Workspace shell.** [`features/layout`](../../apps/mobile/src/features/layout/) owns placement
   and widths, from the width class in [`layout.ts`](../../apps/mobile/src/lib/layout.ts):
   - _Expanded_: sidebar, content and inspector columns.
   - _Medium_ (600–720pt wide): the sidebar sits beside a list and floats over a page.
   - _Compact_ (under 600pt either way): the sidebar is the root, and pages push.
   - A regular-width iPhone Duo tiles the list beside the detail in either orientation. UIKit
     owns the fold transition and reserves space for its system bars.
   - Where the inspector column does not fit, the inspector is a sheet. In an Android thread
     workspace, the list can narrow while the inspector is open to make room for three columns.
     A list aligned to a hinge keeps its width.

   The workspace tabs, dock and toolbars live in `features/layout/workspace`. Stacks nested in a
   sheet or popover, and screens rendered under a route of their own, also come from here.

3. **Feature screens.** A screen places content by role. It draws one `AppBar` (or `SheetHeader`
   for a form sheet), renders its page, declares its inspector panes with `<Inspector>`, and asks
   for them with `showInspector()`. The shell decides between column and sheet. Choosing a route,
   a component, header options or an inset by width or platform here is the bug this structure
   exists to prevent.
4. **Design system.** Every pane, page, sheet and modal has an `AppBar` with the same contract on
   both platforms; a sheet or modal passes `onClose`.
   [`PaneContext`](../../apps/mobile/src/components/ui/Pane.tsx) tells the bar which column it is
   in, so it adds that column's controls, such as the sidebar toggle. Where content meets the bar
   comes from [`useBarInset`](../../apps/mobile/src/components/ui/useBarInset.ts). Chrome
   branches by platform only here.
5. **Native.** On iOS 26, the columns are `UISplitViewController` columns with a navigation bar
   each. On Android and on iPadOS 18–25, the shell draws the same columns in JS from the window
   and hinge metrics. Android never shows the native stack header; every bar is drawn in-tree.

Platform splits live in layers 1, 2 and 4, as `.ios` and `.android` files.

## Traps

- iPadOS 18–25 runs the JS columns, and the iOS deployment target is 18. Code that looks
  Android-only in the JS column path is still live on those iPads.
- Android renders `Home` twice: in the sidebar column and as the root of the content stack. The
  sidebar copy is never the focused route, so hooks that gate on focus (such as Back handling)
  must also accept `usePaneRole() === "sidebar"`.
- Modals and full-screen pages are presented over the columns and render with no pane role, so
  they get no column chrome.
- On iOS each pane in the inspector column is a native screen, and only the active one is attached.
  The compact sheet keeps one native root screen and swaps its content. Replacing the only screen
  in the sheet's native stack can end the app when switching from the launcher to Files.
- A route opened from the inspector sheet must wait for the sheet to close, through
  `InspectorSheetContext`. Presenting over a closing sheet races its dismissal on iOS.
