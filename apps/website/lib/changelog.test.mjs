/**
 * [INPUT]: Uses the real locale snapshots, changelog images (PNG/WebP), and parseImageSize
 * [OUTPUT]: Covers readEntries image attachment, universal header dimension parsing, and locale parity
 * [POS]: Parser contract test for the changelog data layer
 * [PROTOCOL]: Update this header when making changes.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const { parseImageSize, readEntries } = await import("./changelog.ts");

test("an entry carries the images written under its bullets, with their real size", () => {
  const entries = readEntries("en");
  const v012 = entries.find((entry) => entry.title.includes("v0.1.2"));
  assert.ok(v012, "v0.1.2 entry exists");
  const withImages = v012.items.filter((item) => item.images.length > 0);
  assert.equal(withImages.length, 2);
  const composer = withImages[0].images[0];
  assert.equal(composer.src, "/changelog/v0.1.2/composer-menu.png");
  assert.ok(composer.alt.length > 10, "alt text describes the image");
  assert.equal(composer.width, 1363);
  assert.equal(composer.height, 743);
  const annotation = withImages[1].images[0];
  assert.equal(annotation.width, 1371);
  assert.equal(annotation.height, 1002);
  // Every item keeps its text alongside its images.
  assert.ok(withImages[0].text.startsWith("In chat, type"));
});

test("an entry without image lines keeps its text and no images", () => {
  const entries = readEntries("en");
  const v011 = entries.find((entry) => entry.title.includes("v0.1.1"));
  assert.ok(v011, "v0.1.1 entry exists");
  assert.ok(v011.items.every((item) => item.images.length === 0));
  assert.ok(v011.paragraphs.some((paragraph) => paragraph.includes("first version of Bottega")));
});

test("every locale keeps the same image lines and every image resolves dimensions", () => {
  for (const locale of ["en", "es", "fr", "ja", "zh-CN"]) {
    const entries = readEntries(locale);
    const v012 = entries.find((entry) => entry.title.includes("v0.1.2"));
    const count = v012.items.reduce((sum, item) => sum + item.images.length, 0);
    assert.equal(count, 2, `${locale} holds both v0.1.2 images`);

    const allImages = entries.flatMap((entry) => entry.items.flatMap((item) => item.images));
    assert.ok(allImages.length >= 17, `${locale} changelog lists all release images`);
    for (const image of allImages) {
      assert.ok(
        typeof image.width === "number" && image.width > 0,
        `${locale} ${image.src} has numeric width`,
      );
      assert.ok(
        typeof image.height === "number" && image.height > 0,
        `${locale} ${image.src} has numeric height`,
      );
    }
  }

  const enEntries = readEntries("en");
  const multiColumn = enEntries
    .flatMap((entry) => entry.items.flatMap((item) => item.images))
    .find((image) => image.src === "/changelog/v0.2.4/multi-column.webp");
  assert.deepEqual(
    { width: multiColumn?.width, height: multiColumn?.height },
    { width: 960, height: 600 },
  );

  const slider = enEntries
    .flatMap((entry) => entry.items.flatMap((item) => item.images))
    .find((image) => image.src === "/changelog/v0.1.3/permission-slider.webp");
  assert.deepEqual({ width: slider?.width, height: slider?.height }, { width: 700, height: 242 });
});

test("parseImageSize reads JPEG and GIF headers in addition to PNG and WebP", () => {
  const coverPath = join(import.meta.dirname, "..", "public", "blog", "why-i-built-bottega.jpg");
  assert.deepEqual(parseImageSize(readFileSync(coverPath)), { width: 1280, height: 720 });

  const gifHeader = Buffer.alloc(10);
  gifHeader.write("GIF89a", 0, "ascii");
  gifHeader.writeUInt16LE(640, 6);
  gifHeader.writeUInt16LE(480, 8);
  assert.deepEqual(parseImageSize(gifHeader), { width: 640, height: 480 });
});
