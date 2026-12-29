/**
 * [INPUT]: Named icons and files in a temporary App snapshot.
 * [OUTPUT]: Checks local file boundaries, PNG limits and stable catalog fallbacks.
 * [POS]: Tests for the icon resolver shared by App listings.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Exercise the same file boundaries as the App registry.
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { packSketchPng } from "@t3tools/shared/bottega/sketch";
import { expect, it } from "vite-plus/test";
import { readAppIcon } from "./AppIcon.ts";

const pixel = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  "base64",
);

it("keeps named icons and only reads PNGs inside the snapshot", async () => {
  await using root = await NodeFSP.mkdtempDisposable(NodePath.join(NodeOS.tmpdir(), "app-icon-"));
  const directory = NodePath.join(root.path, "files");
  await NodeFSP.mkdir(directory);
  await NodeFSP.writeFile(NodePath.join(root.path, "other.png"), pixel);
  await NodeFSP.symlink("../other.png", NodePath.join(directory, "linked.png"));
  expect(await readAppIcon(directory, "globe")).toBe("globe");
  expect(await readAppIcon(directory, undefined)).toBe("app-window");
  for (const icon of ["linked.png", "../other.png", "missing.png"]) {
    expect(await readAppIcon(directory, icon, "notebook-pen")).toBe("notebook-pen");
  }
});

it("rejects malformed, truncated, oversized and non-square App icons", async () => {
  await using root = await NodeFSP.mkdtempDisposable(NodePath.join(NodeOS.tmpdir(), "app-icon-"));
  const tooLarge = Buffer.from(pixel);
  tooLarge.writeUInt32BE(257, 16);
  tooLarge.writeUInt32BE(257, 20);
  const rectangle = Buffer.from(pixel);
  rectangle.writeUInt32BE(2, 20);
  for (const bytes of [
    Buffer.from("not a png"),
    pixel.subarray(0, -1),
    packSketchPng(pixel, Buffer.alloc(24 * 1024)),
    tooLarge,
    rectangle,
  ]) {
    await NodeFSP.writeFile(NodePath.join(root.path, "icon.png"), bytes);
    expect(await readAppIcon(root.path, "icon.png")).toBe("app-window");
  }
});
