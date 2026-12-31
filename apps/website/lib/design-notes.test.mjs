/**
 * [INPUT]: The English design notes, shared section metadata, and the dated sample used by both indexes.
 * [OUTPUT]: Checks picker playback, category filtering, hash resolution, and grouping of past turns.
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
  modelPickerSide,
  parseDesignNoteFilter,
} from "./design-notes.ts";
import { en } from "./i18n/catalogs/en.ts";

test("the picker follows the recorded paths unless the viewer selects a product", () => {
  assert.equal(modelPickerSide(1.8), "original");
  assert.equal(modelPickerSide(3.5), "original");
  assert.equal(modelPickerSide(3.7), "bottega");
  assert.equal(modelPickerSide(11.8), "bottega");
  assert.equal(modelPickerSide(1.8, "bottega"), "bottega");
  assert.equal(modelPickerSide(8, "original"), "original");
  assert.equal(modelPickerSide(0), "original");
});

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
