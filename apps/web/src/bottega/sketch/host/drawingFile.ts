/**
 * [INPUT]: The drawing model, its binary codec and a rendered PNG.
 * [OUTPUT]: Reads and writes portable sketch attachments with bounded editable geometry.
 * [POS]: Browser file boundary shared with the bundled native editor.
 * [PROTOCOL]: Update this header when making changes.
 */
import { PROVIDER_SEND_TURN_MAX_IMAGE_BYTES } from "@t3tools/contracts/chatAttachment";
import { packSketchPng, unpackSketchPng } from "@t3tools/shared/bottega/sketch";
import { randomUUID } from "../../../lib/randomUUID";
import { admitDocument, SOURCE_BYTES } from "../model/budget";
import { decodeSource, encodeSource } from "../model/codec";
import { type SketchDocument, validateDocument } from "../model/document";

export async function drawingFile(document: SketchDocument, image: File) {
  const encoded = encodeSource(document);
  const compressed = new Blob([new Uint8Array(encoded)])
    .stream()
    .pipeThrough(new CompressionStream("gzip"));
  const source = new Uint8Array(await new Response(compressed).arrayBuffer());
  if (source.length + image.size + 12 > PROVIDER_SEND_TURN_MAX_IMAGE_BYTES)
    throw new Error("SKETCH_IMAGE_TOO_LARGE");
  return new File(
    [packSketchPng(new Uint8Array(await image.arrayBuffer()), source)],
    "sketch-" + randomUUID() + ".png",
    { type: "image/png" },
  );
}

export async function readDrawing(file: Blob) {
  if (file.size > PROVIDER_SEND_TURN_MAX_IMAGE_BYTES) throw new Error("SKETCH_IMAGE_TOO_LARGE");
  const packed = unpackSketchPng(new Uint8Array(await file.arrayBuffer()));
  if (!packed) throw new Error("SKETCH_SOURCE_MISSING");
  const reader = new Blob([new Uint8Array(packed.source)])
    .stream()
    .pipeThrough(new DecompressionStream("gzip"))
    .getReader();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.length;
      if (length > SOURCE_BYTES) throw new Error("SKETCH_BUDGET");
      chunks.push(new Uint8Array(value));
    }
  } finally {
    await reader.cancel();
  }
  const source = decodeSource(
    new Uint8Array(await new Blob(chunks).arrayBuffer()),
  ) as SketchDocument;
  validateDocument(source);
  admitDocument(source);
  return source;
}
