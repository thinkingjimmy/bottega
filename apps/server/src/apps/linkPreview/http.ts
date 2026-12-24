/**
 * [INPUT]: The authenticated environment API and website preview service.
 * [OUTPUT]: The read-scoped website preview endpoint.
 * [POS]: HTTP registration for chat link previews.
 * [PROTOCOL]: Update this header when making changes.
 */

import { AuthOrchestrationReadScope } from "@t3tools/contracts/auth";
import { EnvironmentHttpApi } from "@t3tools/contracts/environmentHttp";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as HttpApiBuilder from "effect/http-api/HttpApiBuilder";

import { requireEnvironmentScope } from "../../auth/http.ts";
import * as WebsitePreview from "./WebsitePreview.ts";

export const layer = HttpApiBuilder.group(
  EnvironmentHttpApi,
  "linkPreview",
  Effect.fnUntraced(function* (handlers) {
    const preview = yield* WebsitePreview.WebsitePreview;
    return handlers.handle(
      "read",
      Effect.fn("environment.linkPreview.read")(function* ({ payload }) {
        yield* requireEnvironmentScope(AuthOrchestrationReadScope);
        return yield* preview.read(payload.url);
      }),
    );
  }),
).pipe(Layer.provide(WebsitePreview.layerPublic));
