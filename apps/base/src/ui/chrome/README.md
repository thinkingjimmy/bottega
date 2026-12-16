# Base navigation and actions

> L2 | Parent [Base](../../../README.md)

Each action sits on the object it changes: table actions in `TableHeader`, view actions on the view tab, column actions in `ColumnMenu`.

- `TableHeader.tsx` shows the table back button/switcher, the single-row `MobileTableBar` fallback for mobile browsers, the table actions menu (rename, statistics, CSV import and export, delete), and the purpose line (in an info popover inside the single-row desktop toolbar, or inside `MobileMoreSheet` on narrow touch screens).
- `MobileMoreSheet.tsx` consolidates table description, navigation pinning, table switching, and table actions into one bottom sheet for mobile web and hosts without a native table menu.
- `MobileActionDock.tsx` places view-specific toolbar controls and row creation in a floating bottom thumb dock on narrow touch screens, morphing into a bulk-selection bar while selecting table rows.
- `TablePicker.tsx` presents the grouped, searchable table catalog in the header picker and on narrow touch screens, while the switcher trigger shows only the active table name.
- `ViewToolbar.tsx` shows the view tabs, list sorting, table and board grouping, record search, filters, fields, and row creation; on desktop surfaces it merges table and view controls into one row, and on narrow touch screens it keeps only the full-width view tabs while `MobileActionDock` owns the actions.
- `ColumnMenu.tsx` provides field and schema actions for table headers and the Fields menu, including field visibility in tables and board cards.
- `Filters.tsx` builds filters for the selected view behind an icon button that shows a dot while filters apply.
- `mobileTables.css` styles the touch table catalog and the table view back control.

[PROTOCOL]: Update this header when making changes.
