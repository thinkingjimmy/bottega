/**
 * [INPUT]: The English design notes and the dated sample used by both indexes.
 * [OUTPUT]: Checks that changing the date folds only past turns and preserves the jump target.
 * [POS]: Functional coverage for the website's thread directory comparison.
 * [PROTOCOL]: Update this header when making changes.
 */

import assert from "node:assert/strict";
import test from "node:test";
import { directoryDays, directorySnapshot } from "./design-notes.ts";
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
