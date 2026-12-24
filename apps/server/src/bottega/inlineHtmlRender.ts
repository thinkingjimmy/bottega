/**
 * [INPUT]: An inline HTML attachment ID, ServerConfig, FileSystem, and AssetAccess URL signing.
 * [OUTPUT]: Inline UTF-8 HTML bytes (for attachments within the RPC cap) or a signed fallback URL.
 * [POS]: Eliminates extra URL-mint and cold HTTPS round trips for small remote HTML renders over Connect.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  AssetAttachmentNotFoundError,
  AssetWorkspaceAssetInspectionError,
  type AssetResource,
} from "@t3tools/contracts/assets";
import {
  INLINE_HTML_RENDER_RPC_MAX_BYTES,
  type AssetReadInlineHtmlInput,
  type AssetReadInlineHtmlResult,
} from "@t3tools/contracts/bottega";
import { htmlRenderNeedsIndependentCsp } from "@t3tools/shared/bottega/htmlRenderCsp";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Stream from "effect/Stream";

import { issueAssetUrl } from "../assets/AssetAccess.ts";
import { parseAttachmentFileExtension, resolveAttachmentPathById } from "../attachmentStore.ts";
import * as ServerConfig from "../config.ts";

const INLINE_HTML_EXTENSIONS: ReadonlySet<string> = new Set(["html", "htm"]);

const htmlAttachmentResource = (input: AssetReadInlineHtmlInput): AssetResource => ({
  _tag: "attachment",
  attachmentId: input.attachmentId,
  ...(input.fileName !== undefined ? { fileName: input.fileName } : {}),
  mimeType: "text/html",
  disposition: "inline",
});

/**
 * Reads an immutable inline HTML attachment directly over the compressed WebSocket RPC
 * when it fits within `INLINE_HTML_RENDER_RPC_MAX_BYTES`; larger attachments immediately
 * return a signed HTTP URL in the same round trip so the caller avoids an extra RPC.
 */
export const readInlineHtmlAttachment = Effect.fn("bottega.assets.readInlineHtml")(function* (
  input: AssetReadInlineHtmlInput,
) {
  const resource = htmlAttachmentResource(input);
  const extension = parseAttachmentFileExtension(input.attachmentId);
  if (extension === null || !INLINE_HTML_EXTENSIONS.has(extension)) {
    return yield* new AssetAttachmentNotFoundError({ resource });
  }

  const config = yield* ServerConfig.ServerConfig;
  const attachmentPath = resolveAttachmentPathById({
    attachmentsDir: config.attachmentsDir,
    attachmentId: input.attachmentId,
  });
  if (attachmentPath === null) {
    return yield* new AssetAttachmentNotFoundError({ resource });
  }

  const fileSystem = yield* FileSystem.FileSystem;
  const info = yield* fileSystem.stat(attachmentPath).pipe(
    Effect.catchTags({
      PlatformError: (cause) =>
        cause.reason._tag === "NotFound"
          ? Effect.fail(new AssetAttachmentNotFoundError({ resource }))
          : Effect.fail(new AssetWorkspaceAssetInspectionError({ resource, cause })),
    }),
  );
  if (info.type !== "File") {
    return yield* new AssetAttachmentNotFoundError({ resource });
  }

  const fallbackSignedUrl = (kind: "too_large" | "external_resources", sizeBytes: number) =>
    issueAssetUrl({ resource }).pipe(
      Effect.map((issued): AssetReadInlineHtmlResult => ({
        kind,
        sizeBytes,
        relativeUrl: issued.relativeUrl,
        expiresAt: issued.expiresAt,
      })),
    );

  if (info.size > BigInt(INLINE_HTML_RENDER_RPC_MAX_BYTES)) {
    return yield* fallbackSignedUrl("too_large", Number(info.size));
  }

  const chunks = yield* Stream.runCollect(
    fileSystem.stream(attachmentPath, { bytesToRead: INLINE_HTML_RENDER_RPC_MAX_BYTES + 1 }),
  ).pipe(
    Effect.catchTags({
      PlatformError: (cause) =>
        cause.reason._tag === "NotFound"
          ? Effect.fail(new AssetAttachmentNotFoundError({ resource }))
          : Effect.fail(new AssetWorkspaceAssetInspectionError({ resource, cause })),
    }),
  );

  const sizeBytes = chunks.reduce((total, chunk) => total + chunk.byteLength, 0);
  if (sizeBytes > INLINE_HTML_RENDER_RPC_MAX_BYTES) {
    return yield* fallbackSignedUrl("too_large", sizeBytes);
  }

  const bytes = new Uint8Array(sizeBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  const html = new TextDecoder("utf-8").decode(bytes);
  // Pages referencing external scripts/styles/fonts need `/api/assets/*`'s sandbox-only CSP rather than `srcDoc`.
  if (htmlRenderNeedsIndependentCsp(html)) {
    return yield* fallbackSignedUrl("external_resources", sizeBytes);
  }

  return {
    kind: "inline",
    html,
    sizeBytes,
  } satisfies AssetReadInlineHtmlResult;
});
