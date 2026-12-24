/**
 * [INPUT]: The website preview service and in-memory HTTP responses.
 * [OUTPUT]: Coverage for metadata, image bounds, caching, and public-address enforcement.
 * [POS]: The website preview service checks at its outbound HTTP boundary.
 * [PROTOCOL]: Update this header when making changes.
 */

import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientResponse from "effect/http/HttpClientResponse";

import * as WebsitePreview from "./WebsitePreview.ts";

const origin = "https://8.8.8.8";
const cover = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lXcAAAAASUVORK5CYII=",
  "base64",
);

const fixture = (respond: (url: URL) => Response) =>
  WebsitePreview.layer.pipe(
    Layer.provide(
      Layer.succeed(
        HttpClient.HttpClient,
        HttpClient.make((request, url) =>
          Effect.sync(() => HttpClientResponse.fromWeb(request, respond(url))),
        ),
      ),
    ),
  );

it.effect("uses Open Graph text and resolves the cover against the final page", () => {
  const paths: string[] = [];
  return Effect.gen(function* () {
    const preview = yield* WebsitePreview.WebsitePreview;
    const expected = {
      kind: "website",
      title: "Bottega & friends",
      description: "A short description.",
      image: { mimeType: "image/png", base64: cover.toString("base64") },
    };
    expect(yield* preview.read(`${origin}/start#section`)).toEqual(expected);
    expect(yield* preview.read(`${origin}/start`)).toEqual(expected);
    expect(paths).toEqual(["/start", "/docs/index.html", "/docs/cover.png"]);
  }).pipe(
    Effect.provide(
      fixture((url) => {
        paths.push(url.pathname);
        if (url.pathname === "/start") return Response.redirect(`${origin}/docs/index.html`, 302);
        if (url.pathname === "/docs/cover.png") {
          return new Response(cover, { headers: { "Content-Type": "image/png" } });
        }
        return new Response(
          `<title>Fallback title</title>
           <meta content="Bottega &amp; friends" property="og:title">
           <meta property="og:description" content="A short   description.">
           <meta property="og:image" content="cover.png">`,
          { headers: { "Content-Type": "text/html; charset=utf-8" } },
        );
      }),
    ),
  );
});

it.effect("keeps the website text when a cover exceeds the byte limit", () =>
  Effect.gen(function* () {
    const preview = yield* WebsitePreview.WebsitePreview;
    expect(yield* preview.read(origin)).toEqual({
      kind: "website",
      title: "Fallback title",
      description: "Fallback summary",
    });
  }).pipe(
    Effect.provide(
      fixture((url) =>
        url.pathname === "/"
          ? new Response(
              `<title>Fallback title</title>
               <meta name="description" content="Fallback summary">
               <meta property="og:image" content="/cover.png">`,
              { headers: { "Content-Type": "text/html" } },
            )
          : new Response(new Uint8Array(1_048_576), {
              headers: { "Content-Type": "image/png" },
            }),
      ),
    ),
  ),
);

it.effect(
  "requests only public destinations and returns image-only results for image links",
  () => {
    const paths: string[] = [];
    return Effect.gen(function* () {
      const preview = yield* WebsitePreview.WebsitePreview;
      expect(yield* preview.read("http://localhost/")).toBeNull();
      expect(yield* preview.read(`${origin}/redirect`)).toBeNull();
      expect(yield* preview.read(`${origin}/image.png`)).toEqual({
        kind: "image",
        image: { mimeType: "image/png", base64: cover.toString("base64") },
      });
      expect(paths).toEqual(["/redirect", "/image.png"]);
    }).pipe(
      Effect.provide(
        fixture((url) => {
          paths.push(url.pathname);
          return url.pathname === "/redirect"
            ? Response.redirect("http://localhost/", 302)
            : new Response(cover, { headers: { "Content-Type": "image/png" } });
        }),
      ),
    );
  },
);
