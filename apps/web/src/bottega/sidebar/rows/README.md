# apps/web/src/bottega/sidebar/rows/

> L2 | Parent: [Bottega sidebar](../)

Draws a sidebar thread row by lanes when the person customized the row layout in Settings → Appearance. While `sidebarRowLayout` is empty the row keeps Bottega's fixed design and this module is not involved. Upstream's items are supported; Bottega-only parts (the unsent-draft status, the Woke dismiss controls, the machine-load icon, the touch menu button, the sweep actions, selection, drag, the context menu and the hover card) are not layout items and keep their place.

- `laneRowModel.ts`: Pure model. Maps layout tokens to the item nodes the row built, merges and folds lines the way upstream's customizable row does (folder rows drop the project, title and time items and merge the remaining lines under the title's line), and reads which token the corner status slot shows.
- `LaneRowContent.tsx`: Arranges the item nodes into each line once per row render and hands the pieces back for the row's shells, plus the text-line class the lines share.

The engine (`resolveSidebarRowLines`, token forms, stored layouts) lives in `packages/client-runtime/src/threadRowLayout.ts`; item flex classes in `apps/web/src/components/sidebar/sidebarRowLayout.ts`. [`SidebarThreadRow.tsx`](../../../components/sidebar/SidebarThreadRow.tsx) branches into this module, and the Settings dialog preview draws through the same path.

[PROTOCOL]: Update this header when making changes.
