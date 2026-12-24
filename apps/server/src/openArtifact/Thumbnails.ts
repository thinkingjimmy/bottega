/**
 * [INPUT]: The revision-aware OpenArtifact thumbnail reader, EnvironmentAuth, AssetSigner, and HTTP requests.
 * [OUTPUT]: Authenticated HTTP endpoint serving Open Artifact JPEG thumbnails for Space cards.
 * [POS]: Mounted beside AppAssets in server.ts so web, desktop, and remote clients can display artifact previews.
 * [PROTOCOL]: Update this header when making changes.
 */

import { AuthOrchestrationReadScope } from "@t3tools/contracts/auth";
import { OPEN_ARTIFACT_THUMBNAIL_ROUTE_PREFIX, OpenArtifactId } from "@t3tools/contracts/bottega";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as HttpRouter from "effect/http/HttpRouter";
import * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import * as AssetSigner from "../assets/AssetSigner.ts";
import * as EnvironmentAuth from "../auth/EnvironmentAuth.ts";
import { requestUrl } from "../requestUrl.ts";
import { OpenArtifact } from "./Adapter.ts";
import { verifyThumbnailGrant } from "./Library.ts";

const isOpenArtifactId = Schema.is(OpenArtifactId);
const notFound = HttpServerResponse.text("Not Found", {
  status: 404,
  headers: { "cache-control": "no-store" },
});
const unauthorized = HttpServerResponse.text("Unauthorized", {
  status: 401,
  headers: { "cache-control": "no-store" },
});
const GRANT_URL_ROUTE_OPTIONS = { redactedParams: ["*"] };

function pathParts(url: URL) {
  try {
    if (!url.pathname.startsWith(`${OPEN_ARTIFACT_THUMBNAIL_ROUTE_PREFIX}/`)) return [];
    return url.pathname
      .slice(OPEN_ARTIFACT_THUMBNAIL_ROUTE_PREFIX.length + 1)
      .split("/")
      .map(decodeURIComponent);
  } catch {
    return [];
  }
}

export const layer = Layer.unwrap(
  Effect.gen(function* () {
    const artifacts = yield* OpenArtifact;
    const auth = yield* EnvironmentAuth.EnvironmentAuth;
    const signer = yield* AssetSigner.AssetSigner;
    return HttpRouter.add(
      "GET",
      `${OPEN_ARTIFACT_THUMBNAIL_ROUTE_PREFIX}/*`,
      Effect.gen(function* () {
        const request = yield* HttpServerRequest.HttpServerRequest;
        const url = requestUrl(request);
        if (Option.isNone(url)) return notFound;
        const segments = pathParts(url.value);
        const mount = segments[0]?.startsWith("~") ? segments.shift() : undefined;
        const [id] = segments;
        if (segments.length !== 1 || !isOpenArtifactId(id)) return notFound;
        if (mount === undefined) {
          const allowed = yield* auth.authenticateHttpRequest(request).pipe(
            Effect.match({
              onFailure: () => false,
              onSuccess: (session) => session.scopes.includes(AuthOrchestrationReadScope),
            }),
          );
          if (!allowed) return unauthorized;
        } else {
          const valid = yield* verifyThumbnailGrant(signer, mount, id);
          if (!valid) return unauthorized;
        }
        const version = url.value.searchParams.get("v") ?? undefined;
        const thumbnail = yield* artifacts.getThumbnail(id);
        if (!thumbnail) return notFound;
        return HttpServerResponse.uint8Array(thumbnail.bytes, {
          status: 200,
          contentType: "image/jpeg",
          headers: {
            "access-control-allow-origin": "*",
            "x-content-type-options": "nosniff",
            "referrer-policy": "no-referrer",
            "cache-control":
              version && version === thumbnail.version
                ? "private, max-age=31536000, immutable"
                : "no-store",
          },
        });
      }).pipe(Effect.orElseSucceed(() => notFound)),
      GRANT_URL_ROUTE_OPTIONS,
    );
  }),
);
