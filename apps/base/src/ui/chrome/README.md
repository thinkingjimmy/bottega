# Base navigation and actions

> L2 | Parent [Base](../../../README.md)

Each action sits on the object it changes: table actions in `TableHeader`, view actions on the view tab, column actions in `ColumnMenu`.

- `TableHeader.tsx` shows the table switcher, the table actions menu (rename, statistics, CSV import and export, delete), and the purpose line, which expands on click.
- `TablePicker.tsx` presents the grouped, searchable table catalog in the header picker and on narrow touch screens.
- `ViewToolbar.tsx` shows the view tabs, list sorting, table and board grouping, record search, filters, fields, and row creation. Row, column, and table actions share the same write check.
- `ColumnMenu.tsx` provides field and schema actions for table headers and the Fields menu, including field visibility in tables and board cards.
- `Filters.tsx` builds filters for the selected view behind an icon button that shows a dot while filters apply.
- `mobileTables.css` styles the touch table catalog and the table view back control.

[PROTOCOL]: Update this header when making changes.
