/**
 * [INPUT]: Public-address HTTP transport, parse5, and website preview contracts.
 * [OUTPUT]: Bounded, cached website metadata and raster images.
 * [POS]: Reads the public resources behind chat link previews.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  WEBSITE_PREVIEW_MAX_IMAGE_BYTES,
  WebsitePreviewImageMimeType,
  type WebsitePreviewImage,
  type WebsitePreviewResult,
} from "@t3tools/contracts/bottega";
import { isPublicFaviconHost } from "@t3tools/shared/hostClassification";
import * as Cache from "effect/Cache";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";
import * as HttpClient from "effect/http/HttpClient";
import type * as HttpClientResponse from "effect/http/HttpClientResponse";
import { defaultTreeAdapter as html, parse } from "parse5";

import * as McpWebhookTransport from "../../mcp/McpWebhookTransport.ts";

const transport = McpWebhookTransport.make([]);
const MAX_HTML_BYTES = 256 * 1024;
const MAX_REDIRECTS = 4;
const IMAGE_ACCEPT = "image/avif,image/webp,image/png,image/jpeg,image/gif,image/bmp,image/x-icon";
const isImageMimeType = Schema.is(WebsitePreviewImageMimeType);

function publicUrl(raw: string, base?: URL): URL | null {
  if (raw.length > 4096) return null;
  try {
    const url = new URL(raw, base);
    if (
      (url.protocol !== "http:" && url.protocol !== "https:") ||
      url.username ||
      url.password ||
      url.port ||
      !isPublicFaviconHost(url.hostname)
    ) {
      return null;
    }
    url.hash = "";
    return url;
  } catch {
    return null;
  }
}

// Buffer at most the preview budget even when an origin omits Content-Length.
const readBody = Effect.fnUntraced(function* (
  response: HttpClientResponse.HttpClientResponse,
  limit: number,
) {
  const chunks: Uint8Array[] = [];
  let remaining = limit;
  let truncated = false;
  yield* Stream.runForEachWhile(response.stream, (chunk) =>
    Effect.sync(() => {
      const part = chunk.subarray(0, remaining);
      chunks.push(part);
      remaining -= part.length;
      truncated = part.length < chunk.length;
      return !truncated;
    }),
  );
  return { bytes: Buffer.concat(chunks), truncated };
});

function decodeHtml(bytes: Buffer, contentType: string) {
  const charset = /charset\s*=\s*["']?([^\s;"']+)/i.exec(contentType)?.[1];
  try {
    return new TextDecoder(charset).decode(bytes);
  } catch {
    return bytes.toString("utf8");
  }
}

function readMetadata(document: string) {
  const root = parse(document).childNodes.find(html.isElementNode);
  const head = root?.childNodes.find((node) => html.isElementNode(node) && node.tagName === "head");
  const metadata = new Map<string, string>();
  let documentTitle: string | undefined;
  if (head && html.isElementNode(head)) {
    for (const element of head.childNodes) {
      if (!html.isElementNode(element)) continue;
      if (element.tagName === "title") {
        documentTitle ??= element.childNodes.find(html.isTextNode)?.value;
      } else if (element.tagName === "meta") {
        const attributes = new Map(element.attrs.map(({ name, value }) => [name, value]));
        const key = (attributes.get("property") ?? attributes.get("name"))?.trim().toLowerCase();
        const value = attributes.get("content")?.trim();
        if (key && value && !metadata.has(key)) metadata.set(key, value);
      }
    }
  }
  const text = (value: string | undefined, limit: number) =>
    value?.replace(/\s+/gu, " ").trim().slice(0, limit).trimEnd() || undefined;
  return {
    title: text(metadata.get("og:title") ?? metadata.get("twitter:title") ?? documentTitle, 200),
    description: text(
      metadata.get("og:description") ??
        metadata.get("twitter:description") ??
        metadata.get("description"),
      400,
    ),
    image:
      metadata.get("og:image") ??
      metadata.get("og:image:secure_url") ??
      metadata.get("og:image:url") ??
      metadata.get("twitter:image"),
  };
}

export class WebsitePreview extends Context.Service<
  WebsitePreview,
  {
    readonly read: (url: string) => Effect.Effect<WebsitePreviewResult>;
  }
>()("bottega/apps/linkPreview/WebsitePreview") {}

const make = Effect.gen(function* () {
  const client = HttpClient.withScope(yield* HttpClient.HttpClient);
  const slots = yield* Semaphore.make(4);

  const request = Effect.fn("WebsitePreview.request")(function* (url: URL, imageOnly: boolean) {
    yield* transport.check(url);
    return yield* Effect.scoped(
      Effect.gen(function* () {
        const response = yield* client
          .get(url, {
            headers: {
              accept: imageOnly ? IMAGE_ACCEPT : `text/html,application/xhtml+xml,${IMAGE_ACCEPT}`,
              "accept-encoding": "identity",
            },
          })
          .pipe(Effect.withTracerEnabled(false));
        const location = response.headers.location;
        if (response.status >= 300 && response.status < 400 && location) {
          return { location };
        }
        if (response.status !== 200) return null;

        const contentType = response.headers["content-type"] ?? "";
        const mimeType = contentType.split(";", 1)[0]?.trim().toLowerCase();
        if (isImageMimeType(mimeType)) {
          if (Number(response.headers["content-length"]) > WEBSITE_PREVIEW_MAX_IMAGE_BYTES) {
            return null;
          }
          const body = yield* readBody(response, WEBSITE_PREVIEW_MAX_IMAGE_BYTES);
          if (body.truncated || body.bytes.length === 0) return null;
          const image: WebsitePreviewImage = { mimeType, base64: body.bytes.toString("base64") };
          return { image };
        }
        if (imageOnly || (mimeType !== "text/html" && mimeType !== "application/xhtml+xml")) {
          return null;
        }
        const body = yield* readBody(response, MAX_HTML_BYTES);
        return { document: decodeHtml(body.bytes, contentType) };
      }),
    );
  });

  const fetchPreview = Effect.fn("WebsitePreview.fetch")(function* (
    initial: URL,
    imageOnly: boolean,
  ) {
    let url: URL | null = initial;
    for (let redirects = 0; url !== null && redirects <= MAX_REDIRECTS; redirects++) {
      const result = yield* request(url, imageOnly);
      if (!result) return null;
      if (result.location === undefined) return { ...result, url };
      url = publicUrl(result.location, url);
    }
    return null;
  });

  const load = Effect.fn("WebsitePreview.load")(function* (
    href: string,
  ): Effect.fn.Return<WebsitePreviewResult> {
    const page = yield* fetchPreview(new URL(href), false).pipe(
      Effect.timeoutOrElse({ duration: "3 seconds", orElse: () => Effect.succeed(null) }),
      Effect.orElseSucceed(() => null),
    );
    if (!page) return null;
    if (page.image) return { kind: "image", image: page.image };
    const { title, description, image: imageReference } = readMetadata(page.document);
    const coverUrl = imageReference ? publicUrl(imageReference, page.url) : null;
    const cover = coverUrl
      ? yield* fetchPreview(coverUrl, true).pipe(
          Effect.timeoutOrElse({ duration: "2 seconds", orElse: () => Effect.succeed(null) }),
          Effect.orElseSucceed(() => null),
        )
      : null;
    if (!title && !description && !cover?.image) return null;
    return {
      kind: "website",
      ...(title ? { title } : {}),
      ...(description ? { description } : {}),
      ...(cover?.image ? { image: cover.image } : {}),
    };
  });

  const cache = yield* Cache.makeWith(
    (href: string) =>
      slots
        .withPermit(load(href))
        .pipe(Effect.timeoutOrElse({ duration: "5 seconds", orElse: () => Effect.succeed(null) })),
    {
      capacity: 32,
      timeToLive: (exit) =>
        Exit.isSuccess(exit) && exit.value !== null ? "10 minutes" : "30 seconds",
    },
  );
  return WebsitePreview.of({
    read: Effect.fn("WebsitePreview.read")(function* (raw) {
      const url = publicUrl(raw);
      return url ? yield* Cache.get(cache, url.href) : null;
    }),
  });
});

export const layer = Layer.effect(WebsitePreview, make);
export const layerPublic = layer.pipe(Layer.provide(transport.layerClient));
