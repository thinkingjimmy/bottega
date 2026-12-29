/**
 * [INPUT]: A validated App manifest icon and the directory of its active snapshot.
 * [OUTPUT]: A named glyph or a small inline PNG for App listings, with no second asset request.
 * [POS]: Shared by published Apps and both kinds of installed Apps.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Read only a bounded file from the active snapshot.
import * as NodeFSP from "node:fs/promises";
import { AppRelativePath } from "@t3tools/contracts/bottega";
import * as Schema from "effect/Schema";
import { readImageDimensions } from "@t3tools/shared/imageDimensions";
import { extractPng } from "@t3tools/shared/png";
import { appFile } from "./AppPaths.ts";

// Icons travel with every catalog response, including over a relay.
const MAX_BYTES = 24 * 1024;
const isRelativePath = Schema.is(AppRelativePath);

export async function readAppIcon(
  directory: string,
  icon: string | undefined,
  fallback = "app-window",
): Promise<string> {
  if (!icon?.endsWith(".png")) return icon ?? fallback;
  if (!isRelativePath(icon)) return fallback;
  try {
    const file = await appFile(directory, icon);
    if (!file) return fallback;
    await using handle = await NodeFSP.open(file, "r");
    const { size } = await handle.stat();
    if (size === 0 || size > MAX_BYTES) return fallback;
    const png = Buffer.alloc(size);
    const { bytesRead } = await handle.read(png);
    if (bytesRead !== size || extractPng(png)?.length !== size) return fallback;
    const dimensions = readImageDimensions(png);
    if (!dimensions || dimensions.width !== dimensions.height || dimensions.width > 256) {
      return fallback;
    }
    return `data:image/png;base64,${png.toString("base64")}`;
  } catch {
    // A missing or unreadable icon must not hide the App.
    return fallback;
  }
}
