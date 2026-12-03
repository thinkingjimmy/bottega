/**
 * [INPUT]: A drawing with undo and redo history and an oversized edit.
 * [OUTPUT]: Checks that rejecting the edit leaves the existing drawing and history usable.
 * [POS]: Unit tests for the sketch history transaction boundary.
 * [PROTOCOL]: Update this header when making changes.
 */

import { expect, it } from "vite-plus/test";
import { retainedBytes } from "./budget";
import { createDocument, type SketchDocument, type StrokeElement } from "./document";
import { SketchHistory } from "./history";

function addStroke(document: SketchDocument, id: string, points: Float64Array): SketchDocument {
  const stroke: StrokeElement = {
    id,
    kind: "stroke",
    color: "#000000",
    strokeWidth: 4,
    transform: { x: 0, y: 0, scaleX: 1, scaleY: 1 },
    points,
  };
  return { ...document, elements: [...document.elements, stroke] };
}

it("keeps the drawing and redo history when a new edit exceeds the history budget", () => {
  const original = createDocument("sketch");
  const first = addStroke(original, "first", Float64Array.of(10, 20, 30, 40));
  const second = addStroke(first, "second", Float64Array.of(50, 60, 70, 80));
  const history = new SketchHistory(original, retainedBytes([original, first, second]));

  history.commit(first);
  history.commit(second);
  expect(history.undo()).toBe(true);

  const tooLarge = addStroke(
    first,
    "oversized",
    Float64Array.from({ length: 128 }, (_, i) => i),
  );
  expect(() => history.commit(tooLarge)).toThrow("SKETCH_BUDGET");
  expect(history.document).toEqual(first);
  expect(history.redo()).toBe(true);
  expect(history.document).toEqual(second);
});
