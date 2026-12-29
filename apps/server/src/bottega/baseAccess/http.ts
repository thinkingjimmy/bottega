/**
 * [INPUT]: A bounded JOSE POST with an already registered Base peer fingerprint.
 * [OUTPUT]: Encrypted Base responses or an opaque refusal.
 * [POS]: No cookies, CORS browser requests, bearer credentials or general RPCs on this route.
 * [PROTOCOL]: Update this header when making changes.
 */
import { basePath, envelopeLimit } from "@t3tools/shared/bottega/baseEnvelope";
import * as ByteSize from "effect/ByteSize";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as HttpIncomingMessage from "effect/http/HttpIncomingMessage";
import * as HttpRouter from "effect/http/HttpRouter";
import * as Request from "effect/http/HttpServerRequest";
import * as Response from "effect/http/HttpServerResponse";
import { BaseAccessService } from "./BaseAccessService.ts";
const denied = Response.empty({ status: 403, headers: { "cache-control": "no-store" } });
export const layer = Layer.unwrap(
  Effect.map(BaseAccessService, (service) =>
    HttpRouter.add(
      "POST",
      basePath,
      Effect.gen(function* () {
        const request = yield* Request.HttpServerRequest;
        const h = request.headers;
        if (
          h.origin !== undefined ||
          h.cookie !== undefined ||
          h.authorization !== undefined ||
          h["content-type"] !== "application/jose+json" ||
          Number(h["content-length"] ?? 0) > envelopeLimit ||
          request.url !== basePath
        )
          return denied;
        const raw = yield* request.text.pipe(
          Effect.provideService(HttpIncomingMessage.MaxBodySize, ByteSize.bytes(envelopeLimit)),
        );
        const packet = yield* service.peerPacket(raw);
        return Response.text(packet, {
          contentType: "application/jose+json",
          headers: { "cache-control": "no-store" },
        });
      }).pipe(Effect.orElseSucceed(() => denied)),
    ),
  ),
);
