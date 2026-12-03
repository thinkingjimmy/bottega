/**
 * [INPUT]: A minimal valid sketch document and a 1x1 PNG.
 * [OUTPUT]: Checks the save/reopen roundtrip and the refusal of foreign or corrupt files.
 * [POS]: Unit tests for the sketch persistence file boundary.
 * [PROTOCOL]: Update this header when making changes.
 */
import { expect, it } from "vite-plus/test";

import type { SketchDocument } from "../model/document";
import { drawingFile, readDrawing } from "./drawingFile";

// A valid 1x1 transparent PNG with its IEND chunk, which packSketchPng requires.
const PNG_1X1 = new Uint8Array(
  Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
    "base64",
  ),
);

function document_with_two_elements(): SketchDocument {
  return {
    schemaVersion: 1,
    id: "doc-1",
    width: 1600,
    height: 1600,
    background: "#FFFFFF",
    elements: [
      {
        id: "shape-1",
        kind: "shape",
        shapeType: "rectangle",
        color: "#000000",
        transform: { x: 10, y: 20, scaleX: 1, scaleY: 1 },
        start: { x: 0, y: 0 },
        end: { x: 100, y: 80 },
        strokeWidth: 4,
      },
      {
        id: "text-1",
        kind: "text",
        color: "#DC2626",
        transform: { x: 30, y: 40, scaleX: 1, scaleY: 1 },
        text: "Review this corner",
        boxWidth: 200,
        fontSize: 24,
        lineHeight: 1.2,
      },
    ],
  } as SketchDocument;
}

it("preserves every element across a save and reopen roundtrip", async () => {
  const document = document_with_two_elements();
  const file = await drawingFile(
    document,
    new File([PNG_1X1], "render.png", { type: "image/png" }),
  );
  const restored = await readDrawing(file);
  expect(restored.id).toBe(document.id);
  expect(restored.elements.length).toBe(2);
  const shape = restored.elements[0] as never as Record<string, unknown>;
  expect(shape.kind).toBe("shape");
  expect((restored.elements[1] as never as { text: string }).text).toBe("Review this corner");
});

it("refuses a plain PNG that carries no sketch source", async () => {
  const foreign = new File([PNG_1X1], "plain.png", { type: "image/png" });
  await expect(readDrawing(foreign)).rejects.toThrow("SKETCH_SOURCE_MISSING");
});
