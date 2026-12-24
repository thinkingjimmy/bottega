/**
 * [INPUT]: Inline HTML preview asset metadata (path or already-opened OpenMediaFile), headers, HTTP method, and conditional headers.
 * [OUTPUT]: maybeFilePreviewHtmlResponse consolidating preview eligibility, cache policy, bounded hashed responses, and oversized/exact-file streaming.
 * [POS]: Centralizes FILE_PREVIEW_SCROLL_SCRIPT injection for workspace, draft, media-file, and attachment HTML previews while keeping descriptor grants intact.
 * [PROTOCOL]: Update this header when making changes.
 */
import { FILE_PREVIEW_SCROLL_SCRIPT } from "@t3tools/shared/htmlRender";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import * as Stream from "effect/Stream";

import { readMcpAppHtml } from "../assets/AssetAccess.ts";
import { statMediaFile, streamMediaFile, type OpenMediaFile } from "../assets/MediaFile.ts";

const FILE_PREVIEW_SCRIPT_BYTES = new TextEncoder().encode(FILE_PREVIEW_SCROLL_SCRIPT);

const appendScriptBytes = (bytes: Uint8Array): Uint8Array => {
  const body = new Uint8Array(bytes.byteLength + FILE_PREVIEW_SCRIPT_BYTES.byteLength);
  body.set(bytes);
  body.set(FILE_PREVIEW_SCRIPT_BYTES, bytes.byteLength);
  return body;
};

const streamHtmlWithFilePreviewScript = Effect.fn("streamHtmlWithFilePreviewScript")(
  function* (input: {
    readonly path: string;
    readonly file?: OpenMediaFile;
    readonly headers: Record<string, string>;
    readonly method: "GET" | "HEAD";
  }) {
    if (input.method === "HEAD") {
      return HttpServerResponse.stream(Stream.empty, { status: 200, headers: input.headers });
    }
    if (input.file !== undefined) {
      const info = yield* statMediaFile(input.path, input.file);
      if (info.size === 0n) {
        return HttpServerResponse.stream(Stream.make(FILE_PREVIEW_SCRIPT_BYTES), {
          headers: input.headers,
        });
      }
      const mediaStream = streamMediaFile(input.file, 0n, info.size);
      if (!mediaStream) {
        return HttpServerResponse.text("File is too large to preview.", { status: 413 });
      }
      return HttpServerResponse.stream(
        mediaStream.pipe(Stream.concat(Stream.make(FILE_PREVIEW_SCRIPT_BYTES))),
        { headers: input.headers },
      );
    }
    const fs = yield* FileSystem.FileSystem;
    return HttpServerResponse.stream(
      fs.stream(input.path).pipe(Stream.concat(Stream.make(FILE_PREVIEW_SCRIPT_BYTES))),
      { headers: input.headers },
    );
  },
);

export const maybeFilePreviewHtmlResponse = Effect.fn("maybeFilePreviewHtmlResponse")(function* <
  E,
  R,
>(input: {
  readonly asset: {
    readonly path: string;
    readonly download?: boolean;
    readonly file?: OpenMediaFile;
    readonly renderIntent?: "mcp-app" | "file-preview";
    readonly forwardFilePreviewScript?: boolean;
  };
  readonly headers: Record<string, string>;
  readonly method: "GET" | "HEAD";
  readonly ifNoneMatch: string | undefined;
  readonly hashedResponse: (
    body: Uint8Array,
    headers: Record<string, string>,
    method: "GET" | "HEAD",
    ifNoneMatch: string | undefined,
  ) => Effect.Effect<HttpServerResponse.HttpServerResponse, E, R>;
}) {
  const { asset, headers, method, ifNoneMatch, hashedResponse } = input;
  if (asset.download || headers["Content-Type"] !== "text/html; charset=utf-8") {
    return null;
  }
  const isDirectoryPreview = asset.renderIntent === "file-preview";
  const isForwardedFramePreview =
    asset.forwardFilePreviewScript === true && asset.renderIntent !== "mcp-app";
  if (!isDirectoryPreview && !isForwardedFramePreview) {
    return null;
  }
  if (isDirectoryPreview && asset.file === undefined) {
    const bytes = yield* readMcpAppHtml(asset.path);
    if (bytes !== null) {
      return yield* hashedResponse(appendScriptBytes(bytes), headers, method, ifNoneMatch);
    }
  }
  const responseHeaders =
    !isDirectoryPreview && asset.file !== undefined
      ? { ...headers, "Cache-Control": "private, no-cache" }
      : headers;
  return yield* streamHtmlWithFilePreviewScript({
    path: asset.path,
    ...(asset.file !== undefined ? { file: asset.file } : {}),
    headers: responseHeaders,
    method,
  });
});
