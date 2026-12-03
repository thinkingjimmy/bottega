/**
 * [INPUT]: Native file storage and the original editable PNG payload.
 * [OUTPUT]: Checks that saved and legacy drafts resume from their original bytes.
 * [POS]: Unit tests for the mobile Sketch attachment bridge.
 * [PROTOCOL]: Update this header when making changes.
 */

import { expect, it, vi } from "vite-plus/test";
import { readQueuedSketch, readSketchImage, writeSketchImage } from "./attachment";

vi.mock("expo-crypto", () => ({ randomUUID: () => "87654321-9012-4000-8000-123456789abc" }));

vi.mock("expo-file-system", () => {
  const storage = new Map<string, string>();
  class Directory {
    constructor(
      readonly root: { uri: string },
      readonly name: string,
    ) {}
    create() {}
    get uri() {
      return this.root.uri + this.name + "/";
    }
  }
  class File {
    readonly uri: string;
    constructor(location: Directory | string, name?: string) {
      this.uri = typeof location === "string" ? location : location.uri + name;
    }
    create() {
      storage.set(this.uri, "");
    }
    write(value: string) {
      storage.set(this.uri, value);
    }
    async base64() {
      const contents = storage.get(this.uri);
      if (contents === undefined) throw new Error("File missing");
      return contents;
    }
  }
  return { Directory, File, Paths: { document: { uri: "file:///documents/" } } };
});

it("keeps the sketch editable and reopens both file-backed and old inline drafts", async () => {
  const name = "sketch-12345678-90ab-4cde-8f01-234567890abc.png";
  const bytes = "AQID";
  const attachment = await writeSketchImage(name, bytes);
  expect(attachment).toMatchObject({
    name,
    sizeBytes: 3,
    editableSketch: true,
    mimeType: "image/png",
  });
  expect(await readSketchImage(attachment)).toBe(bytes);
  const { fileUri: _fileUri, ...legacy } = attachment;
  expect(await readSketchImage({ ...legacy, dataUrl: "data:image/png;base64," + bytes })).toBe(
    bytes,
  );
  await expect(readSketchImage(legacy)).rejects.toThrow("SKETCH_SOURCE_MISSING");
  await expect(writeSketchImage("photo.png", bytes)).rejects.toThrow();
});

it("reads the original queued sketch bytes and reports a removed attachment", async () => {
  class FileReaderFixture {
    declare result: string;
    declare onload: () => void;
    readAsDataURL(file: Blob) {
      void file.arrayBuffer().then((bytes) => {
        this.result = "data:image/png;base64," + Buffer.from(bytes).toString("base64");
        this.onload();
      });
    }
  }
  vi.stubGlobal("FileReader", FileReaderFixture);
  using _reader = { [Symbol.dispose]: () => vi.unstubAllGlobals() };
  using _fetch = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(new Response(Uint8Array.of(1, 2, 3)))
    .mockResolvedValueOnce(new Response(null, { status: 404 }));
  await expect(readQueuedSketch("https://host.example/sketch.png")).resolves.toBe("AQID");
  await expect(readQueuedSketch("https://host.example/sketch.png")).rejects.toThrow(
    "SKETCH_SOURCE_MISSING",
  );
});
