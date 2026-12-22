---
name: storyboard-base
description: Build and maintain structured A-Roll / B-Roll video storyboards in Bottega Base with rich-media frames, dual table and gallery views, multi-script isolation, and concurrency-safe edits.
---

# Storyboard in Base

<!--
[INPUT]: Bottega Base MCP tools (bottega_base_*), Base field/view metadata contracts, and project or generated media files.
[OUTPUT]: A reusable Markdown skill for creating and editing video storyboards on Base's general rich-media table with zero custom code.
[POS]: Phase 1 reference example skill for Base rich-media tables.
[PROTOCOL]: Update this header when making changes.
-->

## 1. Create the table, first-screen layout, and dual views

1. Call `bottega_base_list_tables` first and check whether this script already has a storyboard table.
2. For a new script, run **one** `bottega_base_migrate` call that ensures `_base_fields` and `_base_views`, creates `storyboard_<slug>` with a table-specific `AFTER INSERT` trigger (`trg_<table>_default_pos`), and inserts field and view metadata using plain `INSERT` with view IDs derived from the table name (`<table>_table`, `<table>_gallery`) so a new script never overwrites another script's views. Declare every new table in `tables` (including the script title in the storyboard table's `description`).
3. Keep `frame`, `category`, and `content` as the first three columns in `_base_fields`. In the table view, set `rowHeight: "tall"`, `hiddenColumns: ["id", "position"]`, and `sort: [{ "column": "position", "dir": "asc" }]`. Do **not** hardcode `columnWidths` for the first three columns so desktop and mobile adaptive defaults render them without horizontal scroll. Hiding `id` and `position` leaves `duration_sec` as the sole visible number column, so Base sums total duration automatically.
4. Create a companion gallery view with `image: "frame"`, `title: "content"`, `fields: ["category", "method", "duration_sec"]`, and `sort: [{ "column": "position", "dir": "asc" }]`.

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

CREATE TABLE storyboard_launch_video (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  position REAL,
  frame TEXT,
  category TEXT,
  method TEXT,
  duration_sec REAL,
  content TEXT,
  notes TEXT,
  image_prompt TEXT,
  video_prompt TEXT
);

CREATE TRIGGER trg_storyboard_launch_video_default_pos
AFTER INSERT ON storyboard_launch_video
WHEN NEW.position IS NULL
BEGIN
  UPDATE storyboard_launch_video
  SET position = COALESCE(
    (SELECT MAX(position) FROM storyboard_launch_video WHERE id <> NEW.id),
    0
  ) + 1000
  WHERE id = NEW.id;
END;

INSERT INTO _base_fields (table_name, column_name, kind, options, position, hidden) VALUES
  ('storyboard_launch_video', 'frame', 'attachment', NULL, 0, 0),
  ('storyboard_launch_video', 'category', 'select', '[{"value":"A-ROLL","label":"A-ROLL","color":"blue"},{"value":"B-ROLL","label":"B-ROLL","color":"green"}]', 1, 0),
  ('storyboard_launch_video', 'content', 'text', NULL, 2, 0),
  ('storyboard_launch_video', 'duration_sec', 'number', NULL, 3, 0),
  ('storyboard_launch_video', 'method', 'select', '[{"value":"Image","label":"Image","color":"violet"},{"value":"Video","label":"Video","color":"teal"},{"value":"Motion","label":"Motion","color":"orange"},{"value":"Custom","label":"Custom","color":"gray"}]', 4, 0),
  ('storyboard_launch_video', 'notes', 'text', NULL, 5, 0),
  ('storyboard_launch_video', 'image_prompt', 'text', NULL, 6, 0),
  ('storyboard_launch_video', 'video_prompt', 'text', NULL, 7, 0),
  ('storyboard_launch_video', 'id', 'number', NULL, 8, 0),
  ('storyboard_launch_video', 'position', 'number', NULL, 9, 0);

INSERT INTO _base_views (id, table_name, name, kind, config, position) VALUES
  ('storyboard_launch_video_table', 'storyboard_launch_video', 'Storyboard', 'table', '{"rowHeight":"tall","hiddenColumns":["id","position"],"sort":[{"column":"position","dir":"asc"}]}', 0),
  ('storyboard_launch_video_gallery', 'storyboard_launch_video', 'Gallery', 'gallery', '{"image":"frame","title":"content","fields":["category","method","duration_sec"],"sort":[{"column":"position","dir":"asc"}]}', 1);
```

## 2. Isolate scripts and anchor shot identity

- Create one table per script (such as `storyboard_launch_video`, `storyboard_announcement`) and include the script name in the table description.
- Always resolve the target table by script name. Because `bottega_base_list_tables` sorts alphabetically and does not expose creation time, if the user refers to "the second script" without unambiguous context, list all storyboard script names and ask the user to confirm; never guess.
- Query shots with `bottega_base_query` using `withRecordIdentity: "<table>"` and `ORDER BY position ASC, id ASC`, selecting `id` and every column to inspect or change. Record `tableId`, typed `key` (`[{ "column": "id", "storage": "integer", "value": <id> }]`), and `recordRevision` (`recordIdentity.rowRevisions[i]`) before starting slow media generation so earlier shot insertions never misroute the writeback.

## 3. Break down scripts and write prompts

- Keep spoken dialogue in `content` verbatim; do not rewrite the user's words unless asked.
- Put one shot per row with `position` spaced at `1000, 2000, 3000, ...` (insert between shots with midpoint values such as `1500`).
- Classify each shot as `A-ROLL` (on-camera speaking: leave `method`, `image_prompt`, and `video_prompt` empty) or `B-ROLL` (pick `method`, fill concise prompts, and estimate `duration_sec`).

## 4. Ingest media and write back safely

- **Generated images for a shot**: when the user explicitly asks to generate an image and save it into a shot, automatic `onGeneratedImage` arming is supported only on providers with built-in image-generation hooks (currently Codex) and **without `requestId`**—arm `bottega_base_update_attachments({ onGeneratedImage })` serially (one image at a time, carrying `tableId`, typed `key`, `recordRevision`, and a unique `operationId`) before generating. On other providers, or whenever automatic arming is unavailable, generate the image first and attach it explicitly via `bottega_base_attach_file` (`threadAttachmentId` or workspace `path`) plus `bottega_base_update_attachments({ add })`.
- **Candidate previews only**: if the user asks to generate candidate images just to look at, never arm `onGeneratedImage`, never call `bottega_base_attach_file`, and never write to project files or Base tables.
- **Local or CLI-rendered MP4s (<= 50 MB)**: call `bottega_base_attach_file({ path })` for a file inside the project workspace, then call `bottega_base_update_attachments` with `tableId`, typed `key`, `recordRevision`, and a unique `operationId`. When a shot holds both reference images and a final clip, pass `position: "prepend"` for the final clip so it appears first and becomes the gallery cover.
- If a writeback fails after file ingestion, reuse the returned attachment `id` and original `operationId` to retry; if the shot was deleted (`row_not_found`), stop and report without recreating it.

## 5. Apply local edits with server-side guardrails

- For single-shot edits (dialogue, duration, category, notes, or prompts), always call `bottega_base_exec` with structured `rowUpdate` (`table`, `tableId`, typed `key`, `recordRevision`, and exact `expected` storage/value per changed column) instead of raw `UPDATE` SQL or rebuilding the table, preserving existing `frame` attachments.
- On `conflict`, `row_identity_changed`, or `row_not_found`, re-read the shot: if deleted, stop and inform the user; if the user saved newer text, keep the user's version and show your suggested revision in chat rather than overwriting.
