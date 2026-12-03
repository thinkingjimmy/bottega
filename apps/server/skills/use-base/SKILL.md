---
name: use-base
description: Record and organize structured project data in Base. Use when the user asks to save, update, browse, or organize rows such as expenses, tasks, or contacts. Use the project files for documents and source code.
---

# Use Base

<!--
[INPUT]: The project database MCP tools and the Base view contracts.
[OUTPUT]: Instructions for reusing tables, describing new tables, and creating views.
[POS]: Built-in skill for the Base entry in the chat composer.
[PROTOCOL]: Update this header when making changes.
-->

1. Call `bottega_base_list_tables`. Read the purposes and columns. Reuse a table when it already describes the same kind of record. Create a table only when no table fits. The project here is the one for the current chat.
2. When creating a table, give it a stable SQL name, a primary key, and a one-sentence purpose that tells another agent what rows belong in it. Use a group label if related tables belong together. Example purpose: "Record meal expenses in the currency used for this project."
3. Query with `bottega_base_query`, use `bottega_base_exec` for row mutations, and use `bottega_base_migrate` for schema changes. Bind input values through parameters. Inspect existing rows when choosing a filter or labels.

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

- `_base_fields` describes how Base displays a column, including its field type and choices.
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

| Kind      | Configuration                                                                                                                |
| --------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `table`   | Optional `sort` and `hiddenColumns`                                                                                          |
| `list`    | `title`, optional `fields` and `sort`                                                                                        |
| `kanban`  | `groupBy`, `cardTitle`, optional `cardFields` and `sort`                                                                     |
| `chart`   | `chart` is `bar`, `line`, or `pie`. `x` is the category column. `y` has `column` and `aggregate` (`sum`, `count`, or `avg`). |
| `gallery` | `image` names an attachment field. `title` names the title column. `fields` is optional.                                     |
| `map`     | `location` names a location field. `title` names the title column. `fields` is optional.                                     |

All views accept an optional `filter` array. Each entry has `column`, `op`, and an optional `value`. Use `eq`, `neq`, `gt`, `lt`, `contains`, `empty`, or `not_empty`. Each `sort` entry has `column` and `dir` with `asc` or `desc`.
