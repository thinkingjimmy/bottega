/**
 * [INPUT]: Uses the real locale snapshots and the v0.1.2 changelog images
 * [OUTPUT]: Covers readEntries image attachment: entries with images, entries without
 * [POS]: Parser contract test for the changelog data layer
 * [PROTOCOL]: Update this header when making changes.
 */

import assert from "node:assert/strict";
import test from "node:test";

const { readEntries } = await import("./changelog.ts");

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

test("every locale keeps the same image lines", () => {
  for (const locale of ["es", "fr", "ja", "zh-CN"]) {
    const entries = readEntries(locale);
    const v012 = entries.find((entry) => entry.title.includes("v0.1.2"));
    const count = v012.items.reduce((sum, item) => sum + item.images.length, 0);
    assert.equal(count, 2, `${locale} holds both images`);
  }
});
