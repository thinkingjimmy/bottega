# apps/web/src/bottega/sidebar/rows/

> L2 | Parent: [Bottega sidebar](../)

Draws a sidebar thread row by lanes for both Bottega's default Minimal layout (when `sidebarRowLayout` is empty) and any preset or custom layout chosen in Settings → Appearance. Upstream's items are supported; Bottega-only parts (the unsent-draft status, the Woke dismiss controls, the machine-load icon, the touch menu button, the sweep actions, selection, drag, the context menu and the hover card) are not layout items and keep their place.

- `laneRowModel.ts`: Pure model. Maps layout tokens to the item nodes the row built, combines details below folder titles and places card controls on the first visible line.
- `LaneRowContent.tsx`: Arranges the item nodes into each line once per row render and hands the pieces back for the row's shells, plus the text-line class the lines share.

Web and mobile share line folding in `packages/client-runtime/src/bottega/sidebarTemplates.ts`. Token forms and storage live in `packages/client-runtime/src/threadRowLayout.ts`. [`SidebarThreadRow.tsx`](../../../components/sidebar/SidebarThreadRow.tsx) branches into this module, and the Settings dialog preview draws through the same path.

[PROTOCOL]: Update this header when making changes.
