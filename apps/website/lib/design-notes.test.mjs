/**
 * [INPUT]: The English design notes, shared section metadata, and the dated sample used by both indexes.
 * [OUTPUT]: Checks category filtering, hash resolution, and that past days fold while today keeps per-turn marks.
 * [POS]: Functional coverage for the website's Design Details page logic.
 * [PROTOCOL]: Update this header when making changes.
 */

import assert from "node:assert/strict";
import test from "node:test";
import {
  DESIGN_NOTE_ITEMS,
  categoryForDesignNoteHash,
  directoryDays,
  directorySnapshot,
  filterDesignNoteIds,
  getActiveDesignNoteCategories,
  parseDesignNoteFilter,
} from "./design-notes.ts";
import { en } from "./i18n/catalogs/en.ts";

test("past days fold into one mark each while today's questions keep individual marks", () => {
  const days = directoryDays("en", en.designNotes);
  const { flat, daily, highlight } = directorySnapshot(days);
  assert.equal(flat.length, 13);
  assert.equal(daily.length, 5);
  assert.deepEqual(
    daily.flatMap((mark) => mark.turns),
    flat.flatMap((mark) => mark.turns),
  );
  assert.deepEqual(
    daily.filter((mark) => mark.grouped).map((mark) => mark.day),
    days.slice(0, -1),
  );
  assert.ok(daily[1].turns.includes(highlight));
  assert.ok(highlight.images && highlight.images.length === 2);
});

test("category filters normalize unknown queries, omit empty areas, and resolve section hashes", () => {
  assert.deepEqual(getActiveDesignNoteCategories([DESIGN_NOTE_ITEMS[0]]), ["composer"]);
  assert.equal(parseDesignNoteFilter("unknown"), "all");
  assert.equal(parseDesignNoteFilter("reading"), "reading");
  assert.deepEqual(filterDesignNoteIds(DESIGN_NOTE_ITEMS, "composer"), [
    "model-picker",
    "prompt-stash",
  ]);
  assert.deepEqual(filterDesignNoteIds(DESIGN_NOTE_ITEMS, "reading"), [
    "image-stack",
    "thread-directory",
  ]);
  assert.equal(categoryForDesignNoteHash("#model-picker"), "composer");
  assert.equal(categoryForDesignNoteHash("#prompt-stash"), "composer");
  assert.equal(categoryForDesignNoteHash("#thread-directory"), "reading");
  assert.equal(categoryForDesignNoteHash("#switching-agents"), null);
});
