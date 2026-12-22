---
name: use-base
description: Record and organize structured project data in Base. Use when the user asks to save, update, browse, or organize rows such as expenses, tasks, or contacts. Use the project files for documents and source code.
---

# Use Base

<!--
[INPUT]: The project database MCP tools and the Base view contracts.
[OUTPUT]: Instructions for reusing tables, guarded single-row edits, atomic attachments, and creating views.
[POS]: Built-in skill for the Base entry in the chat composer.
[PROTOCOL]: Update this header when making changes.
-->

1. Call `bottega_base_list_tables`. Read the `tableId`, purposes, and columns. Reuse a table when it already describes the same kind of record. Create a table only when no table fits. The project here is the one for the current chat.
2. When creating a table, give it a stable SQL name, a primary key, stable English `snake_case` SQL column names, and a one-sentence purpose that tells another agent what rows belong in it. Use a group label if related tables belong together. Pass `fields` on `bottega_base_create_table` (or in `tables[].fields` on `bottega_base_migrate`) to set each column's human-friendly display `label` in the user's language, along with its `kind`, select `options`, and `hidden` flag when needed. Example purpose: "Record meal expenses in the currency used for this project."
3. Query with `bottega_base_query`. Whenever you plan to update a row or its attachments on a user table, pass `withRecordIdentity` (the table name) and select every primary key column from that single table (without `JOIN`, `UNION`, `INTERSECT`, or `EXCEPT`). The response's `recordIdentity` returns `tableId` and `rowRevisions`, where `rowRevisions[i]` is the `recordRevision` for `rows[i]`. For typed `key` and `expected` entries, set `storage` to the SQLite value type (`"integer"`, `"real"`, `"text"`, `"blob"` as Base64, or `"null"`; query `typeof(col)` if unsure).
4. For single-row edits on user tables with a primary key, call `bottega_base_exec` with `rowUpdate` (`table`, `tableId`, typed `key`, `recordRevision`, and `columns` with exact `expected` storage/value and `next` value; pass `kind: "attachment"` only when writing an attachment column, otherwise `"non_attachment"` is checked by default) instead of raw `UPDATE` SQL. The server constructs the conditional update, verifies row identity and field types, and prevents overwriting concurrent edits. Use parameterized SQL (`sql` + `params`) for `_base_fields` / `_base_views` metadata edits, `INSERT`, `DELETE`, and bulk writes, and `bottega_base_migrate` for schema changes.

## Attach media or files to a record

- **Live project file reference (`kind = 'file'`)**: When a row should point to an existing file in the project workspace (such as `.agents/skills/<slug>/SKILL.md`, a script, doc, or source file) without copying it, store the normalized POSIX project-relative path as plain `TEXT` in a column with `kind = 'file'` in `_base_fields` (or a `TEXT` column named `file_path`, `skill_path`, `script_path`, `doc_path`, `source_path`, `note_path`, or `prompt_path`). Do not store absolute paths or `..` segments.
- **Copied attachment (`kind = 'attachment'`)**: When saving uploaded media or generated images into `.bottega/files/`:

1. Make sure the target column has `kind = 'attachment'` in `_base_fields`.
2. Call `bottega_base_attach_file` with either a local project file `path` or a `threadAttachmentId` from an image generated in the current conversation (up to 50 MB), plus an optional display `name`. It sniffs the real media type and returns `{ id, name, type, size }`. Do not pass URLs, paths outside the project, or another conversation's `threadAttachmentId`.
3. Call `bottega_base_update_attachments` with `table`, `tableId`, typed `key`, `recordRevision`, `column`, optional `position` (`"append"` or `"prepend"`), and a unique `operationId` per logical change:
   - Immediate write: pass `add` and/or `remove`. Reusing the same `operationId` with the same payload replays safely without duplicating files.
   - Async generated-image writeback: when the user wants a newly generated image saved to a specific record, pass `onGeneratedImage: { name?, requestId? }` (without `add`/`remove`) before starting that single image generation. Arm one image at a time unless the generator supports a matching `requestId`. For candidate previews or multi-image batches without `requestId`, do not arm—let the images generate into the conversation first, then call `bottega_base_attach_file({ threadAttachmentId })` and `bottega_base_update_attachments({ add })` for the chosen image.

## Save a view

Views are stored in `_base_views`. They refer to the columns that already exist in a table. Read the table and field metadata before writing one. Base creates the metadata tables when a user first writes display settings or a view. If either is missing, run the following migration with `bottega_base_migrate` under any migration name, and include a description for each missing table in the migration's `tables` argument. Copy the definition exactly: the server rejects any other definition of these tables, any other table whose name starts with `_base_`, and every later change to their schema.

```sql
CREATE TABLE IF NOT EXISTS _base_fields (
  table_name TEXT NOT NULL,
  column_name TEXT NOT NULL,
  kind TEXT NOT NULL,
  options TEXT,
  position INTEGER,
  hidden INTEGER NOT NULL DEFAULT 0,
  label TEXT,
  PRIMARY KEY (table_name, column_name)
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS _base_views (
  id TEXT PRIMARY KEY,
  table_name TEXT NOT NULL,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  config TEXT NOT NULL,
  position INTEGER NOT NULL
);
```

- `_base_fields` describes how Base displays a column, including its human-readable display `label`, field type, and choices.
- `_base_views` stores the names and JSON settings of views for each table.

Use `bottega_base_exec` with an ID unique to the project and a JSON string for `config`. Give the view a short name. Order views with `position`.

```sql
INSERT INTO _base_views (id, table_name, name, kind, config, position)
VALUES (?, ?, ?, ?, ?, ?)
```

For example, insert a view for a task table with `kind = 'kanban'` and this configuration:

```json
{ "groupBy": "status", "cardTitle": "title", "cardFields": ["due_date"] }
```

| Kind      | Configuration                                                                                                                                                                                   |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `table`   | Optional `sort`, `hiddenColumns`, and `rowHeight` (`compact`, `medium`, `tall`, or `extraTall`)                                                                                                 |
| `list`    | `title`, optional `fields` and `sort`                                                                                                                                                           |
| `kanban`  | `groupBy`, `cardTitle`, optional `cardFields` and `sort`                                                                                                                                        |
| `chart`   | `chart` is `bar`, `line`, or `pie`. `x` is the category column. `y` has `column` and `aggregate` (`sum`, `count`, or `avg`).                                                                    |
| `gallery` | `title` names the title column. Optional cover: `coverMode` (`attachment`, `text`, or `none`) with `coverColumn` (or legacy `image` for an attachment field). `fields` and `sort` are optional. |
| `map`     | `location` names a location field. `title` names the title column. `fields` is optional.                                                                                                        |

All views accept an optional `filter` array. Each entry has `column`, `op`, and an optional `value`. Use `eq`, `neq`, `gt`, `lt`, `contains`, `empty`, or `not_empty`. Each `sort` entry has `column` and `dir` with `asc` or `desc`.
