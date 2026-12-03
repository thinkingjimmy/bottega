# Base schema and CSV

> L2 | Parent [Base](../../../README.md)

- `structure.ts` builds table and column migrations. Board setup creates a select column, saves its options, and assigns it to the view in one migration.
- `csv.ts` preserves SQLite storage classes and checks the table version across export pages. Browser downloads and native shares use a filename of at most 255 UTF-8 bytes with the CSV extension. Imports use one transaction and refuse a file above the size limit before parsing it. Existing targets need a primary key and recompute generated columns.

[PROTOCOL]: Update this header when making changes.
