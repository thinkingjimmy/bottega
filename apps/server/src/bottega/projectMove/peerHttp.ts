/**
 * [INPUT]: Effect HttpRouter/HttpServerRequest/HttpServerResponse, EnvironmentAuth, ServerSettingsService, McpInvocationContext, allowLongUpload, and ProjectMoveReceiver.
 * [OUTPUT]: Dedicated A -> B Peer HTTP routes under `/api/peer-link/project-move/*` with strict per-request live peer authentication and access enforcement.
 * [POS]: Mounted in `apps/server/src/server.ts` alongside `LinkThreadHttp`. Never reuses `/api/attachments/upload/*` or short-lived HMAC URLs.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  PEER_LINK_PROJECT_MOVE_ROUTE_PREFIX,
  PROJECT_MOVE_CHUNK_BYTES,
  ProjectMoveError,
  ProjectMoveErrorCode,
  ProjectMoveId,
  ProjectMovePeerInitRequest,
} from "@t3tools/contracts/bottega";
import { ProviderInteractionMode, RuntimeMode } from "@t3tools/contracts/providerPolicy";
import * as ByteSize from "effect/ByteSize";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as HttpIncomingMessage from "effect/http/HttpIncomingMessage";
import * as HttpRouter from "effect/http/HttpRouter";
import * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import * as NodeHttpServerRequest from "@effect/platform-node/NodeHttpServerRequest";
import * as EnvironmentAuth from "../../auth/EnvironmentAuth.ts";
import { allowLongUpload } from "../../httpResponseErrorGuard.ts";
import * as McpInvocationContext from "../../mcp/McpInvocationContext.ts";
import * as ServerSettings from "../../serverSettings.ts";
import { ProjectMoveReceiver } from "./ProjectMoveReceiver.ts";

const NO_STORE = { "cache-control": "no-store" } as const;
/** Allow manifests up to 32 MiB (accommodates up to 100,000 file entries in JSON). */
const INIT_MAX_BODY_BYTES = 32 * 1024 * 1024;
const CHUNK_SHA256_HEADER = "x-chunk-sha256";

const decodeMoveId = Schema.decodeUnknownOption(ProjectMoveId);
const decodeInitRequest = Schema.decodeUnknownEffect(ProjectMovePeerInitRequest);
const decodeModeLimit = Schema.decodeUnknownOption(
  Schema.Struct({ runtimeMode: RuntimeMode, interactionMode: ProviderInteractionMode }),
);

function parseModeLimit(value: string) {
  const [runtimeMode, interactionMode, ...rest] = value.trim().split("/");
  return rest.length === 0 ? decodeModeLimit({ runtimeMode, interactionMode }) : Option.none();
}

const refusal = (status: number, error: string, message?: string) =>
  HttpServerResponse.jsonUnsafe(message === undefined ? { error } : { error, message }, {
    status,
    headers: NO_STORE,
  });

const withLinkExpiry = (
  response: HttpServerResponse.HttpServerResponse,
  linkExpiresAt: DateTime.Utc | undefined,
) =>
  linkExpiresAt === undefined
    ? response
    : HttpServerResponse.setHeader(
        response,
        McpInvocationContext.LINK_EXPIRES_AT_HEADER,
        DateTime.formatIso(linkExpiresAt),
      );

const jsonOk = (body: unknown, linkExpiresAt: DateTime.Utc | undefined, status = 200) =>
  withLinkExpiry(HttpServerResponse.jsonUnsafe(body, { status, headers: NO_STORE }), linkExpiresAt);

function httpStatusForProjectMoveError(code: ProjectMoveErrorCode): number {
  switch (code) {
    case "origin_not_allowed":
    case "link_revoked":
    case "read_only_link":
    case "mcp_forbidden":
      return 403;
    case "unauthorized":
      return 401;
    case "not_found":
    case "project_not_found":
      return 404;
    case "move_tombstoned":
    case "commit_in_progress":
    case "move_in_progress":
    case "project_move_in_progress":
    case "project_moved_out":
    case "invalid_state":
    case "workspace_modified":
      return 409;
    case "too_large":
      return 413;
    case "insufficient_space":
      return 507;
    case "incomplete_chunks":
    case "chunk_hash_mismatch":
    case "invalid_archive":
    case "invalid_manifest":
    case "invalid_request":
    case "preflight_stale":
    case "preflight_blocked":
      return 400;
    case "target_unsupported_version":
    case "target_unreachable":
      return 502;
    case "internal_error":
      return 500;
  }
}

const errorResponse = (error: ProjectMoveError, linkExpiresAt: DateTime.Utc | undefined) =>
  withLinkExpiry(
    refusal(httpStatusForProjectMoveError(error.code), error.code, error.message),
    linkExpiresAt,
  );

interface AdmittedPeer {
  readonly sessionId: string;
  readonly label: string;
  readonly linkExpiresAt: DateTime.Utc | undefined;
}

/**
 * Live per-request admission guard for A -> B project move routes.
 * Rejects browser Origin requests, re-verifies the peer OAuth session on every request,
 * enforces linked-environment policy, and enforces write access & T3-Mode-Limit on write routes.
 */
const admitProjectMovePeer = Effect.fn("ProjectMovePeerHttp.admit")(function* (
  requiredAccess: "read" | "write",
) {
  const request = yield* HttpServerRequest.HttpServerRequest;
  if (request.headers.origin !== undefined) {
    return refusal(403, "origin_not_allowed", "Browser requests are not allowed on peer routes.");
  }
  const auth = yield* EnvironmentAuth.EnvironmentAuth;
  const settings = yield* ServerSettings.ServerSettingsService;

  const authResult = yield* auth.authenticateMcpClient(request).pipe(Effect.result);
  if (authResult._tag === "Failure") {
    if (EnvironmentAuth.isServerAuthCredentialError(authResult.failure)) {
      return refusal(401, "unauthorized", "A valid linked environment session is required.");
    }
    return refusal(500, "internal_error", "Could not verify linked environment session.");
  }

  const client = authResult.success;
  if (!client.peerLink) {
    return refusal(
      403,
      "not_a_link_session",
      "Only linked environment sessions are accepted here.",
    );
  }
  if (settings.managedPolicy?.limits?.linkedEnvironments === false) {
    return refusal(
      403,
      "linked_environments_off",
      "Linked environments are disabled by managed policy on this computer.",
    );
  }

  if (requiredAccess === "write") {
    if (client.access !== "full-access") {
      return refusal(
        403,
        "read_only_link",
        "Only linked environment sessions with full-access authority may move projects to this computer.",
      );
    }
    const maxRuntimeMode = settings.managedPolicy?.limits?.maxRuntimeMode;
    if (maxRuntimeMode !== undefined && maxRuntimeMode !== "full-access") {
      return refusal(
        403,
        "read_only_link",
        `Managed policy limits runtime mode to ${maxRuntimeMode}, below the full-access authority required for project imports.`,
      );
    }
    const modeLimitHeader = request.headers[McpInvocationContext.MODE_LIMIT_HEADER];
    if (modeLimitHeader !== undefined) {
      const parsed = parseModeLimit(modeLimitHeader);
      if (Option.isNone(parsed)) {
        return refusal(
          400,
          "invalid_mode_limit",
          "T3-Mode-Limit must be <runtimeMode>/<interactionMode>, e.g. full-access/default.",
        );
      }
      if (parsed.value.interactionMode === "plan" || parsed.value.runtimeMode !== "full-access") {
        return refusal(
          403,
          "read_only_link",
          "T3-Mode-Limit must allow full-access/default for project imports.",
        );
      }
    }
  }

  return {
    sessionId: client.sessionId,
    label: client.label,
    linkExpiresAt: client.linkExpiresAt,
  } satisfies AdmittedPeer;
});

function pathSegmentsAfterPrefix(request: HttpServerRequest.HttpServerRequest): string[] | null {
  try {
    const pathname = new URL(request.url, "http://localhost").pathname;
    if (!pathname.startsWith(`${PEER_LINK_PROJECT_MOVE_ROUTE_PREFIX}/`)) return null;
    const tail = pathname.slice(`${PEER_LINK_PROJECT_MOVE_ROUTE_PREFIX}/`.length);
    return tail.split("/").map((segment) => decodeURIComponent(segment));
  } catch {
    return null;
  }
}

function exemptSocketFromRequestTimeout(request: HttpServerRequest.HttpServerRequest): void {
  try {
    allowLongUpload(NodeHttpServerRequest.toIncomingMessage(request));
  } catch {
    // Non-Node test requests (e.g. HttpRouter.toWebHandler) do not expose an IncomingMessage socket.
  }
}

const makeRoutes = (receiver: ProjectMoveReceiver["Service"]) => {
  const capabilitiesRoute = HttpRouter.add(
    "GET",
    `${PEER_LINK_PROJECT_MOVE_ROUTE_PREFIX}/capabilities`,
    Effect.gen(function* () {
      const admitted = yield* admitProjectMovePeer("write");
      if (HttpServerResponse.isHttpServerResponse(admitted)) return admitted;
      return yield* receiver.capabilities.pipe(
        Effect.match({
          onFailure: (error) => errorResponse(error, admitted.linkExpiresAt),
          onSuccess: (body) => jsonOk(body, admitted.linkExpiresAt),
        }),
      );
    }),
  );

  const initRoute = HttpRouter.add(
    "POST",
    `${PEER_LINK_PROJECT_MOVE_ROUTE_PREFIX}/init`,
    Effect.gen(function* () {
      const admitted = yield* admitProjectMovePeer("write");
      if (HttpServerResponse.isHttpServerResponse(admitted)) return admitted;
      const request = yield* HttpServerRequest.HttpServerRequest;
      const rawBody = yield* request.json.pipe(Effect.option);
      if (Option.isNone(rawBody)) {
        return withLinkExpiry(
          refusal(400, "invalid_request", "Expected a JSON project move init payload."),
          admitted.linkExpiresAt,
        );
      }
      const decoded = yield* decodeInitRequest(rawBody.value).pipe(Effect.option);
      if (Option.isNone(decoded)) {
        return withLinkExpiry(
          refusal(400, "invalid_manifest", "Invalid project move init payload or manifest."),
          admitted.linkExpiresAt,
        );
      }
      return yield* receiver.init(decoded.value).pipe(
        Effect.match({
          onFailure: (error) => errorResponse(error, admitted.linkExpiresAt),
          onSuccess: (body) => jsonOk(body, admitted.linkExpiresAt),
        }),
      );
    }).pipe(
      Effect.provideService(HttpIncomingMessage.MaxBodySize, ByteSize.bytes(INIT_MAX_BODY_BYTES)),
    ),
  );

  const chunkRoute = HttpRouter.add(
    "PUT",
    `${PEER_LINK_PROJECT_MOVE_ROUTE_PREFIX}/:moveId/chunks/:index`,
    Effect.gen(function* () {
      const admitted = yield* admitProjectMovePeer("write");
      if (HttpServerResponse.isHttpServerResponse(admitted)) return admitted;
      const request = yield* HttpServerRequest.HttpServerRequest;
      const segments = pathSegmentsAfterPrefix(request);
      if (segments === null || segments.length !== 3 || segments[1] !== "chunks") {
        return withLinkExpiry(refusal(400, "invalid_request"), admitted.linkExpiresAt);
      }
      const moveId = decodeMoveId(segments[0]);
      if (Option.isNone(moveId)) {
        return withLinkExpiry(
          refusal(400, "invalid_request", "Invalid moveId path parameter."),
          admitted.linkExpiresAt,
        );
      }
      const rawIndex = segments[2] ?? "";
      if (!/^\d+$/.test(rawIndex)) {
        return withLinkExpiry(
          refusal(400, "invalid_request", "Chunk index must be a non-negative integer."),
          admitted.linkExpiresAt,
        );
      }
      const index = Number(rawIndex);
      const expectedSha256 = request.headers[CHUNK_SHA256_HEADER];
      if (expectedSha256 === undefined || expectedSha256.trim().length === 0) {
        return withLinkExpiry(
          refusal(400, "invalid_request", "Missing X-Chunk-Sha256 header."),
          admitted.linkExpiresAt,
        );
      }

      const contentLengthHeader = request.headers["content-length"];
      let contentLength: number | undefined;
      if (contentLengthHeader !== undefined) {
        if (!/^\d+$/.test(contentLengthHeader.trim())) {
          return withLinkExpiry(
            refusal(400, "invalid_request", "Invalid Content-Length header."),
            admitted.linkExpiresAt,
          );
        }
        contentLength = Number(contentLengthHeader.trim());
        if (contentLength > PROJECT_MOVE_CHUNK_BYTES) {
          return withLinkExpiry(
            refusal(413, "too_large", `Chunk exceeds ${PROJECT_MOVE_CHUNK_BYTES} bytes.`),
            admitted.linkExpiresAt,
          );
        }
      }

      exemptSocketFromRequestTimeout(request);
      return yield* receiver
        .receiveChunk({
          moveId: moveId.value,
          index,
          expectedSha256,
          ...(contentLength === undefined ? {} : { contentLength }),
          bodyStream: request.stream.pipe(
            Stream.mapError(
              (cause) =>
                new ProjectMoveError({
                  code: "invalid_request",
                  message: `Failed reading chunk upload body: ${cause instanceof Error ? cause.message : String(cause)}`,
                  moveId: moveId.value,
                }),
            ),
          ),
        })
        .pipe(
          Effect.match({
            onFailure: (error) => errorResponse(error, admitted.linkExpiresAt),
            onSuccess: (body) => jsonOk(body, admitted.linkExpiresAt),
          }),
        );
    }).pipe(
      Effect.provideService(
        HttpIncomingMessage.MaxBodySize,
        ByteSize.bytes(PROJECT_MOVE_CHUNK_BYTES),
      ),
    ),
  );

  const commitRoute = HttpRouter.add(
    "POST",
    `${PEER_LINK_PROJECT_MOVE_ROUTE_PREFIX}/:moveId/commit`,
    Effect.gen(function* () {
      const admitted = yield* admitProjectMovePeer("write");
      if (HttpServerResponse.isHttpServerResponse(admitted)) return admitted;
      const request = yield* HttpServerRequest.HttpServerRequest;
      const segments = pathSegmentsAfterPrefix(request);
      const moveId =
        segments !== null && segments.length === 2 ? decodeMoveId(segments[0]) : Option.none();
      if (Option.isNone(moveId)) {
        return withLinkExpiry(
          refusal(400, "invalid_request", "Invalid moveId path parameter."),
          admitted.linkExpiresAt,
        );
      }
      return yield* receiver.commit(moveId.value).pipe(
        Effect.match({
          onFailure: (error) => errorResponse(error, admitted.linkExpiresAt),
          onSuccess: ({ httpStatus, response }) =>
            jsonOk(response, admitted.linkExpiresAt, httpStatus),
        }),
      );
    }),
  );

  const statusRoute = HttpRouter.add(
    "GET",
    `${PEER_LINK_PROJECT_MOVE_ROUTE_PREFIX}/:moveId/status`,
    Effect.gen(function* () {
      const admitted = yield* admitProjectMovePeer("read");
      if (HttpServerResponse.isHttpServerResponse(admitted)) return admitted;
      const request = yield* HttpServerRequest.HttpServerRequest;
      const segments = pathSegmentsAfterPrefix(request);
      const moveId =
        segments !== null && segments.length === 2 ? decodeMoveId(segments[0]) : Option.none();
      if (Option.isNone(moveId)) {
        return withLinkExpiry(
          refusal(400, "invalid_request", "Invalid moveId path parameter."),
          admitted.linkExpiresAt,
        );
      }
      return yield* receiver.getStatus(moveId.value).pipe(
        Effect.match({
          onFailure: (error) => errorResponse(error, admitted.linkExpiresAt),
          onSuccess: (body) => jsonOk(body, admitted.linkExpiresAt),
        }),
      );
    }),
  );

  const abortRoute = HttpRouter.add(
    "POST",
    `${PEER_LINK_PROJECT_MOVE_ROUTE_PREFIX}/:moveId/abort`,
    Effect.gen(function* () {
      const admitted = yield* admitProjectMovePeer("write");
      if (HttpServerResponse.isHttpServerResponse(admitted)) return admitted;
      const request = yield* HttpServerRequest.HttpServerRequest;
      const segments = pathSegmentsAfterPrefix(request);
      const moveId =
        segments !== null && segments.length === 2 ? decodeMoveId(segments[0]) : Option.none();
      if (Option.isNone(moveId)) {
        return withLinkExpiry(
          refusal(400, "invalid_request", "Invalid moveId path parameter."),
          admitted.linkExpiresAt,
        );
      }
      return yield* receiver.abort(moveId.value).pipe(
        Effect.match({
          onFailure: (error) => errorResponse(error, admitted.linkExpiresAt),
          onSuccess: (body) => jsonOk(body, admitted.linkExpiresAt),
        }),
      );
    }),
  );

  return Layer.mergeAll(
    capabilitiesRoute,
    initRoute,
    chunkRoute,
    commitRoute,
    statusRoute,
    abortRoute,
  );
};

/** Dedicated A -> B peer HTTP endpoints for Bottega project move. */
export const layer = Layer.unwrap(
  Effect.gen(function* () {
    const receiver = yield* ProjectMoveReceiver;
    return makeRoutes(receiver);
  }),
);
