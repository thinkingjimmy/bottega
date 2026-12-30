/**
 * [INPUT]: Uses the real locale snapshots, changelog images (PNG/WebP), parseImageSize and releaseYear
 * [OUTPUT]: Covers readEntries image attachment, universal header dimension parsing, locale parity, and release calendar boundaries
 * [POS]: Parser contract test for the changelog data layer
 * [PROTOCOL]: Update this header when making changes.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

import { releaseYear } from "./release-calendar.ts";

const { parseImageSize, readEntries } = await import("./changelog.ts");

test("the first release year starts on the first push and keeps same-day versions together", () => {
  const halves = releaseYear([
    { date: "2026-12-25", version: "v0.2.9" },
    { date: "2026-12-25", version: "v0.2.8" },
    { date: "2026-11-29", version: "v0.1.1" },
  ]);
  const days = halves.flat();
  assert.equal(days[0].iso, "2026-12-03");
  assert.equal(days[0].weekday, 3);
  assert.equal(halves[1][0].weekday, 0);
  assert.equal(days.at(-1).iso, "2027-12-02");
  assert.equal(new Set(days.map((day) => day.iso)).size, 365);
  assert.deepEqual(days.find((day) => day.iso === "2026-12-25").versions, ["v0.2.9", "v0.2.8"]);
  assert.equal(days.filter((day) => day.versions.length).length, 1);
});

test("the calendar follows newer releases beyond the first year, including leap days", () => {
  const days = releaseYear([{ date: "2028-03-01", version: "v1" }]).flat();
  assert.equal(days[0].iso, "2027-03-03");
  assert.equal(days.at(-2).iso, "2028-02-29");
  assert.deepEqual(days.at(-1).versions, ["v1"]);
});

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

  assert.equal(multiColumn.animated, true);
  const still = enEntries
    .flatMap((entry) => entry.items.flatMap((item) => item.images))
    .find((image) => image.src.endsWith("/base-chat.webp"));
  assert.equal(still.animated, false);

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
