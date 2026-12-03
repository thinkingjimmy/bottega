/**
 * [INPUT]: Host attachment paths, bounded PNG bytes and the shared sketch format.
 * [OUTPUT]: Persists the rendered image and the editable variant under one attachment identity.
 * [POS]: Keeps editor data out of the image consumed by providers and shared previews.
 * [PROTOCOL]: Update this header when making changes.
 */
import { isSketchName, unpackSketchPng } from "@t3tools/shared/bottega/sketch";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";

export const editableSketchPath = (imagePath: string) => imagePath + ".sketch";

export const persistImage = Effect.fn("Sketch.persistImage")(function* (
  directory: string,
  path: string,
  bytes: Uint8Array,
  image: { readonly name: string; readonly mimeType: string },
) {
  const fs = yield* FileSystem.FileSystem;
  const sketch =
    image.mimeType === "image/png" && isSketchName(image.name) ? unpackSketchPng(bytes) : null;
  if (sketch) {
    yield* Effect.scoped(
      Effect.gen(function* () {
        const source = yield* fs.makeTempFileScoped({ directory });
        const pixels = yield* fs.makeTempFileScoped({ directory });
        yield* fs.writeFile(source, bytes);
        yield* fs.writeFile(pixels, sketch.pixels);
        // Readers may already have a URL for a retried upload under the same content-based ID.
        yield* fs.rename(source, editableSketchPath(path));
        yield* fs.rename(pixels, path);
      }),
    );
    return { sizeBytes: sketch.pixels.length, editableSketch: true as const };
  }
  yield* fs.writeFile(path, bytes);
  return { sizeBytes: bytes.length };
});
