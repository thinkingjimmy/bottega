/**
 * [INPUT]: Managed daemon metadata, its JPEG store, and verified local editor ports.
 * [OUTPUT]: A lazy Space thumbnail reader that serializes reads and captures per artifact.
 * [POS]: Implements OpenArtifact.getThumbnail behind the authenticated asset route.
 * [PROTOCOL]: Update this header when making changes.
 */

import { isOpenArtifactTypeId, type OpenArtifactId } from "@t3tools/contracts/bottega";
import * as KeyedLock from "@t3tools/shared/KeyedLock";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as HttpBody from "effect/http/HttpBody";
import * as HttpClient from "effect/http/HttpClient";
import type { Daemon } from "./Daemon.ts";
import { DaemonArtifactView, daemonRequestJson, thumbnailVersions } from "./Library.ts";
import { makeThumbnailCapture } from "./ThumbnailCapture.ts";

const Preview = Schema.Struct({ page_url: Schema.String });

export interface Thumbnail {
  readonly bytes: Uint8Array;
  readonly version: string;
}

export const makeThumbnailReader = Effect.fn("OpenArtifact.makeThumbnailReader")(function* (
  daemon: Effect.Effect<Daemon | undefined>,
  isLiveServicePort: (port: number) => Effect.Effect<boolean>,
) {
  const http = yield* HttpClient.HttpClient;
  const capture = yield* makeThumbnailCapture();
  const renders = yield* Semaphore.make(2);

  const read = Effect.fn("OpenArtifact.readThumbnail")(
    function* (id: typeof OpenArtifactId.Type) {
      const current = yield* daemon;
      if (!current?.alive()) return;
      const { origin, token } = current;
      const view = yield* daemonRequestJson(http, origin, token, "artifact", DaemonArtifactView, {
        searchParams: { id },
      });
      if (view.id !== id || view.folderMissing || !isOpenArtifactTypeId(view.type)) return;
      const type = view.type;
      const { current: version, saved } = thumbnailVersions(view);
      const url = new URL("/api/open-artifacts.artifacts.thumbnail", origin);
      url.searchParams.set("id", id);
      const headers = { Authorization: `Bearer ${token}` };
      const stored = Effect.gen(function* () {
        const response = yield* http.get(url, { headers });
        if (response.status !== 200) return;
        return { bytes: new Uint8Array(yield* response.arrayBuffer), version: saved ?? "" };
      }).pipe(
        Effect.timeout("5 seconds"),
        Effect.orElseSucceed(() => undefined),
      );

      if (view.thumbnailPicked || saved === version) {
        const cached = yield* stored;
        if (cached || view.thumbnailPicked) return cached;
      }

      const render = Effect.gen(function* () {
        // Skip unfinished artifacts without scaffolding their first files or marking them open.
        const preview = yield* daemonRequestJson(
          http,
          origin,
          token,
          "artifacts.preview",
          Preview,
          {
            method: "POST",
            body: { id, thumbnail: true },
          },
        );
        const mount = URL.parse(preview.page_url);
        if (
          !mount ||
          mount.protocol !== "http:" ||
          mount.hostname !== "127.0.0.1" ||
          !mount.port ||
          mount.origin === origin ||
          mount.username ||
          mount.password ||
          /^\/([a-z-]+)\/[a-f0-9]{32}\/$/.exec(mount.pathname)?.[1] !== type ||
          !(yield* isLiveServicePort(Number(mount.port)))
        )
          return;
        const bytes = yield* capture(mount, type);
        // Only the daemon's content stamp can label the image, never the caller's query.
        const destination = new URL(url);
        destination.searchParams.set("v", version);
        yield* http
          .post(destination, {
            headers,
            body: HttpBody.uint8Array(bytes, "image/jpeg"),
          })
          .pipe(
            Effect.flatMap((response) => response.arrayBuffer),
            Effect.timeout("5 seconds"),
            Effect.ignore,
          );
        return { bytes, version };
      });
      const result = yield* renders.withPermit(render).pipe(Effect.orElseSucceed(() => undefined));
      return !result && saved ? yield* stored : result;
    },
    Effect.provideService(FetchHttpClient.RequestInit, { redirect: "error" }),
  );

  // Read the revision inside the lock. A later request can reuse the JPEG only if it is still current.
  const locks = yield* KeyedLock.make<typeof OpenArtifactId.Type>();
  return (id: typeof OpenArtifactId.Type) =>
    locks.withLock(id, read(id)).pipe(Effect.orElseSucceed(() => undefined));
});
