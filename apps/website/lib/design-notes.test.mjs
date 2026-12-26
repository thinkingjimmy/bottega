/**
 * [INPUT]: The English design notes, category helpers, and the dated sample used by both indexes.
 * [OUTPUT]: Checks category filtering, hash resolution, and that changing the date folds only past turns.
 * [POS]: Functional coverage for the website's Design Details page logic.
 * [PROTOCOL]: Update this header when making changes.
 */

import assert from "node:assert/strict";
import test from "node:test";
import {
  DESIGN_NOTE_ITEMS,
  categoryForDesignNoteHash,
  countDesignNotesByCategory,
  directoryDays,
  directorySnapshot,
  filterDesignNoteIds,
  getActiveDesignNoteCategories,
  parseDesignNoteFilter,
} from "./design-notes.ts";
import { en } from "./i18n/catalogs/en.ts";

test("each past day takes one mark while today's questions keep their own marks", () => {
  const days = directoryDays("en", en.designNotes);
  const frames = days.map((_, step) => directorySnapshot(days, step));
  assert.deepEqual(
    frames.map(({ flat, daily }) => [flat.length, daily.length]),
    [
      [5, 5],
      [10, 6],
      [13, 5],
    ],
  );
  for (const [step, { flat, daily }] of frames.entries()) {
    assert.deepEqual(
      daily.flatMap((mark) => mark.turns),
      flat.flatMap((mark) => mark.turns),
    );
    assert.deepEqual(
      daily.filter((mark) => mark.grouped).map((mark) => mark.day),
      days.slice(0, step),
    );
  }
  const question = frames[1].highlight;
  assert.equal(frames[2].highlight, question);
  assert.ok(frames[2].daily[1].turns.includes(question));
});

test("category filters count active areas, ignore unknown values, and resolve section hashes", () => {
  assert.deepEqual(countDesignNotesByCategory(DESIGN_NOTE_ITEMS), {
    all: 3,
    composer: 1,
    reading: 2,
  });
  assert.deepEqual(getActiveDesignNoteCategories(DESIGN_NOTE_ITEMS), ["composer", "reading"]);
  assert.deepEqual(getActiveDesignNoteCategories([DESIGN_NOTE_ITEMS[0]]), ["composer"]);

  assert.equal(parseDesignNoteFilter(null), "all");
  assert.equal(parseDesignNoteFilter(""), "all");
  assert.equal(parseDesignNoteFilter("unknown"), "all");
  assert.equal(parseDesignNoteFilter("composer"), "composer");
  assert.equal(parseDesignNoteFilter("reading"), "reading");

  assert.deepEqual(filterDesignNoteIds(DESIGN_NOTE_ITEMS, "all"), [
    "model-picker",
    "image-stack",
    "thread-directory",
  ]);
  assert.deepEqual(filterDesignNoteIds(DESIGN_NOTE_ITEMS, "composer"), ["model-picker"]);
  assert.deepEqual(filterDesignNoteIds(DESIGN_NOTE_ITEMS, "reading"), [
    "image-stack",
    "thread-directory",
  ]);

  assert.equal(categoryForDesignNoteHash("#model-picker"), "composer");
  assert.equal(categoryForDesignNoteHash("#thread-directory"), "reading");
  assert.equal(categoryForDesignNoteHash("#switching-agents"), null);
  assert.equal(categoryForDesignNoteHash(""), null);
});
