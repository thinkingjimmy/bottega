/**
 * [INPUT]: The Weekend Atlas download calculations and example connection data.
 * [OUTPUT]: Checks decimal MB accounting, time estimates and per-step conversion rates.
 * [POS]: Website logic tests for linked Sheets, Data and simulator examples.
 * [PROTOCOL]: Update this header when making changes.
 */

import assert from "node:assert/strict";
import test from "node:test";
import { biggestDrop, duration, initialRows, sessions, total } from "./weekend-atlas.ts";

test("sheet sums use the displayed precision for the cellular warning", () => {
  const [map, elevation] = initialRows[0];
  assert.equal(total([map, elevation, 10]), 32.8);
  assert.equal(total([map, elevation, 4]), 26.8);
  assert.equal(total([0.1, 0.2]), 0.3);
  assert.equal(total(initialRows.map(total)), 134);
});

test("download time converts megabytes to megabits before rounding to seconds", () => {
  assert.equal(duration(32.8, 2), "2m 11s");
  assert.equal(duration(22.8, 2), "1m 31s");
  assert.equal(duration(7.5, 1), "1m");
  assert.equal(duration(0.1, 10), "<1s");
  assert.equal(duration(0, 10), "0s");
});

test("the largest percentage drop depends on the selected connection", () => {
  const [all, wifi, cellular] = sessions;
  assert.equal(biggestDrop(all), 2);
  assert.equal(biggestDrop(wifi), 1);
  assert.equal(biggestDrop(cellular), 2);
});
