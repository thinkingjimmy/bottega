/**
 * [INPUT]: Two strokes, a partial eraser sweep, and the retained drawing history.
 * [OUTPUT]: Checks split ink, untouched elements, and reversible document changes.
 * [POS]: Unit tests for Sketch erasure and its history boundary.
 * [PROTOCOL]: Update this header when making changes.
 */

import { expect, it } from "vite-plus/test";
import { sourceBytes } from "../budget";
import { createDocument, type StrokeElement } from "../document";
import { SketchHistory } from "../history";
import { applyReplacements, ErasureGesture } from "./gesture";

it("splits only the crossed stroke and restores its original bytes on undo", () => {
  const stroke = (id: string, y: number): StrokeElement => ({
    id,
    kind: "stroke",
    color: "#000000",
    strokeWidth: 4,
    transform: { x: 0, y: 0, scaleX: 1, scaleY: 1 },
    points: Float64Array.of(20, y, 100, y),
  });
  const drawn = stroke("crossed", 30);
  const untouched = stroke("untouched", 90);
  const original = { ...createDocument("drawing"), elements: [drawn, untouched] };
  const history = new SketchHistory(original);
  const gesture = new ErasureGesture(sourceBytes(original), original.elements.length);
  gesture.addTargets(original.elements);
  gesture.apply(
    [
      { x: 60, y: 20 },
      { x: 60, y: 40 },
    ],
    5,
  );
  const ids = ["left", "right"].values();
  const erased = applyReplacements(
    original,
    gesture.replacements(true),
    true,
    () => ids.next().value!,
  );
  expect(erased.elements.map(({ id, kind }) => [id, kind])).toEqual([
    ["left", "ink"],
    ["right", "ink"],
    ["untouched", "stroke"],
  ]);
  expect(erased.elements[2]).toBe(untouched);
  expect(history.commit(erased).changed).toBe(true);
  expect(history.undo()).toBe(true);
  expect(history.document.elements[0]).toBe(drawn);
  expect(history.redo()).toBe(true);
  expect(history.document).toBe(erased);
});
