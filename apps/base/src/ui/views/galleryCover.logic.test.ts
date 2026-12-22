/**
 * [INPUT]: Gallery view configurations, column definitions, and typed cell values.
 * [OUTPUT]: Verifies backward-compatible cover resolution, smart defaults with/without attachment columns, default card field picking, and compact metadata helpers.
 * [POS]: Unit test for apps/base/src/ui/views/galleryCover.logic.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

import { expect, it } from "vite-plus/test";
import type { BaseColumn } from "../../core/model/base-values";
import { readView } from "../../core/model/views";
import {
  attachmentMetaSummary,
  compactUrlLabel,
  defaultGalleryCover,
  defaultGalleryFields,
  hasGalleryFieldValue,
  initialGalleryCoverState,
  normalizeGalleryExcerpt,
  resolveGalleryCover,
} from "./galleryCover.logic";

const col = (overrides: Partial<BaseColumn> & { id: string; name?: string }): BaseColumn => ({
  name: overrides.name ?? overrides.id,
  type: "text",
  sqlType: "TEXT",
  notNull: false,
  primaryKey: false,
  hidden: false,
  options: [],
  ...overrides,
});

it("resolves legacy and new gallery cover configs without losing compatibility", () => {
  expect(resolveGalleryCover({ title: "name", image: "photo" })).toEqual({
    mode: "attachment",
    column: "photo",
  });
  expect(resolveGalleryCover({ title: "name", image: "" })).toEqual({ mode: "none" });
  expect(resolveGalleryCover({ title: "name" })).toEqual({ mode: "none" });
  expect(resolveGalleryCover({ title: "name", coverMode: "none", image: "photo" })).toEqual({
    mode: "none",
  });
  expect(resolveGalleryCover({ title: "name", coverMode: "text", coverColumn: "summary" })).toEqual(
    {
      mode: "text",
      column: "summary",
    },
  );
  expect(
    resolveGalleryCover({ title: "name", coverMode: "attachment", coverColumn: "media" }),
  ).toEqual({
    mode: "attachment",
    column: "media",
  });
  expect(resolveGalleryCover({ title: "name", coverMode: "attachment", image: "media" })).toEqual({
    mode: "attachment",
    column: "media",
  });
  expect(resolveGalleryCover({ title: "name", coverMode: "text", coverColumn: "" })).toEqual({
    mode: "none",
  });
  // Exact SQLite column identifiers (including leading/trailing whitespace) must not be trimmed.
  expect(resolveGalleryCover({ title: "name", image: " media" })).toEqual({
    mode: "attachment",
    column: " media",
  });
  expect(
    resolveGalleryCover({ title: "name", coverMode: "attachment", coverColumn: " media" }),
  ).toEqual({
    mode: "attachment",
    column: " media",
  });
  expect(resolveGalleryCover({ title: "name", coverMode: "text", coverColumn: " body " })).toEqual({
    mode: "text",
    column: " body ",
  });

  // Invalid coverMode is caught by readView and falls back to legacy image or none.
  const parsed = readView({
    id: "g1",
    name: "Gallery",
    kind: "gallery",
    config: { title: "name", coverMode: "future-mode", image: "media" },
  });
  expect(parsed?.kind).toBe("gallery");
  if (parsed?.kind === "gallery") {
    expect(resolveGalleryCover(parsed.config)).toEqual({ mode: "attachment", column: "media" });
  }
});

it("selects smart gallery cover defaults for attachment, long-text, and compact-only tables", () => {
  const mediaTable = [
    col({ id: "id", type: "number", primaryKey: true, hidden: true }),
    col({ id: "title" }),
    col({ id: "body" }),
    col({ id: "cover", type: "attachment" }),
  ];
  expect(defaultGalleryCover(mediaTable, "title")).toEqual({
    mode: "attachment",
    column: "cover",
  });

  const notesTable = [
    col({ id: "id", type: "number", primaryKey: true, hidden: true }),
    col({ id: "title" }),
    col({ id: "author" }),
    col({ id: "content" }),
    col({ id: "status", type: "select" }),
  ];
  expect(defaultGalleryCover(notesTable, "title")).toEqual({
    mode: "text",
    column: "content",
  });

  // Chinese body column is recognized as a text preview cover when no attachment exists.
  const zhNotesTable = [
    col({ id: "id", type: "number", primaryKey: true, hidden: true }),
    col({ id: "标题" }),
    col({ id: "正文" }),
  ];
  expect(defaultGalleryCover(zhNotesTable, "标题")).toEqual({
    mode: "text",
    column: "正文",
  });

  // Contacts-style short attributes without a body/excerpt column default cleanly to none.
  const contactsTable = [
    col({ id: "id", type: "number", primaryKey: true, hidden: true }),
    col({ id: "name" }),
    col({ id: "email" }),
    col({ id: "company" }),
  ];
  expect(defaultGalleryCover(contactsTable, "name")).toEqual({ mode: "none" });

  // Does not pick the title column itself as text preview even if named "summary".
  const singleTextTable = [col({ id: "summary" }), col({ id: "date", type: "date" })];
  expect(defaultGalleryCover(singleTextTable, "summary")).toEqual({ mode: "none" });
});

it("initializes ViewEditor gallery cover state cleanly for existing, legacy, and broken views", () => {
  const columns = [
    col({ id: "title" }),
    col({ id: "notes" }),
    col({ id: "media", type: "attachment" }),
  ];

  // Legacy attachment view opens in attachment mode bound to media.
  expect(
    initialGalleryCoverState(
      columns,
      { id: "v1", name: "Wall", kind: "gallery", config: { title: "title", image: "media" } },
      "title",
    ),
  ).toEqual({
    mode: "attachment",
    attachmentColumn: "media",
    textColumn: "notes",
  });

  // View referencing a deleted cover column falls back to none without trapping the editor.
  expect(
    initialGalleryCoverState(
      columns,
      {
        id: "v2",
        name: "Notes",
        kind: "gallery",
        config: { title: "title", coverMode: "text", coverColumn: "deleted_col" },
      },
      "title",
    ),
  ).toEqual({
    mode: "none",
    attachmentColumn: "media",
    textColumn: "notes",
  });
});

it("picks default gallery card fields prioritizing compact metadata while excluding title and cover", () => {
  const columns = [
    col({ id: "id", type: "number", primaryKey: true, hidden: true }),
    col({ id: "title" }),
    col({ id: "content" }),
    col({ id: "cover", type: "attachment" }),
    col({ id: "author" }),
    col({ id: "status", type: "select" }),
    col({ id: "tags", type: "multiselect" }),
    col({ id: "published_at", type: "date" }),
    col({ id: "link", type: "url" }),
  ];

  expect(defaultGalleryFields(columns, "title", "text", "content")).toEqual([
    "status",
    "tags",
    "published_at",
  ]);
  expect(defaultGalleryFields(columns, "title", "none", "")).toEqual([
    "status",
    "tags",
    "published_at",
  ]);
});

it("detects empty metadata values and formats compact URL and attachment labels", () => {
  expect(hasGalleryFieldValue(col({ id: "tags", type: "multiselect" }), "[]")).toBe(false);
  expect(hasGalleryFieldValue(col({ id: "tags", type: "multiselect" }), '["a"]')).toBe(true);
  expect(hasGalleryFieldValue(col({ id: "done", type: "checkbox" }), 0)).toBe(false);
  expect(hasGalleryFieldValue(col({ id: "done", type: "checkbox" }), 1)).toBe(true);
  expect(hasGalleryFieldValue(col({ id: "note" }), "   ")).toBe(false);
  expect(hasGalleryFieldValue(col({ id: "files", type: "attachment" }), "[]")).toBe(false);

  expect(compactUrlLabel("https://www.bottega.dev/docs/base")).toBe("bottega.dev");
  expect(compactUrlLabel("not-a-url")).toBe("not-a-url");
  expect(normalizeGalleryExcerpt("\n\nFirst paragraph.\n\n\nSecond paragraph.\n")).toBe(
    "First paragraph.\nSecond paragraph.",
  );
  expect(normalizeGalleryExcerpt("   \n  ")).toBe("");

  const attA = { id: `${"a".repeat(64)}.png`, name: "hero.png", type: "image/png", size: 120 };
  const attB = { id: `${"b".repeat(64)}.png`, name: "alt.png", type: "image/png", size: 120 };
  expect(attachmentMetaSummary(JSON.stringify([attA]), "hero.png")).toBe("hero.png");
  expect(attachmentMetaSummary(JSON.stringify([attA, attB]), "hero.png, alt.png")).toBe(
    "hero.png +1",
  );
});
