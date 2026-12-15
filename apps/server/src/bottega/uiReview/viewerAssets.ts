/**
 * [INPUT]: Optional packaged staticDir and source module directory.
 * [OUTPUT]: Resolved filesystem directory containing the bundled UI Journey viewer runtime, stylesheet, and Mona Sans font.
 * [POS]: Locates bundled UI Review viewer assets consistently across dev, built server, desktop, and CLI archive runs.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Used by both the server runtime and build packaging scripts.
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";

const UI_REVIEW_VIEWER_DIR_NAME = "ui-review-viewer";
const UI_REVIEW_VIEWER_FILES = [
  "runtime.js",
  "viewer.css",
  "mona-sans.woff2",
  "THIRD_PARTY_NOTICES.md",
] as const;

async function hasViewerAssets(dir: string): Promise<boolean> {
  try {
    const checks = await Promise.all(
      UI_REVIEW_VIEWER_FILES.map((file) =>
        NodeFSP.stat(NodePath.join(dir, file)).then((info) => info.isFile()),
      ),
    );
    return checks.every(Boolean);
  } catch {
    return false;
  }
}

export function sourceViewerDir(): string {
  return NodePath.join(import.meta.dirname, "viewer");
}

export async function resolveViewerDir(staticDir?: string): Promise<string> {
  const candidates = [
    ...(staticDir === undefined
      ? []
      : [NodePath.join(NodePath.dirname(staticDir), UI_REVIEW_VIEWER_DIR_NAME)]),
    NodePath.join(import.meta.dirname, UI_REVIEW_VIEWER_DIR_NAME),
    NodePath.join(import.meta.dirname, "..", UI_REVIEW_VIEWER_DIR_NAME),
    sourceViewerDir(),
  ];
  for (const candidate of candidates) {
    if (await hasViewerAssets(candidate)) return candidate;
  }
  throw new Error(
    `UI Review viewer assets (${UI_REVIEW_VIEWER_FILES.join(", ")}) could not be found.`,
  );
}
