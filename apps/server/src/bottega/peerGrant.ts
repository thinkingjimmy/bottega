/**
 * [INPUT]: A peer bearer session, both environment identifiers and the original access.
 * [OUTPUT]: Confirmation for that exact direction or a scoped refusal.
 * [POS]: Receiving side of the read-only delegation check.
 * [PROTOCOL]: Update this header when making changes.
 */

import { PeerLinkRejected, type PeerLinkCheck } from "@t3tools/contracts/bottega";
import {
  EnvironmentHttpForbiddenError,
  EnvironmentHttpInternalServerError,
} from "@t3tools/contracts/environmentConnectHttp";
import * as Effect from "effect/Effect";
import * as HttpServerRequest from "effect/http/HttpServerRequest";

import * as EnvironmentAuth from "../auth/EnvironmentAuth.ts";
import type { ServerEnvironment } from "../environment/ServerEnvironment.ts";
import { runtimeModeRank } from "../mcp/delegatedTaskModes.ts";
import type { ServerSettingsService } from "../serverSettings.ts";

export const checkPeerGrant = (
  auth: EnvironmentAuth.EnvironmentAuth["Service"],
  noStore: Effect.Effect<void, never, HttpServerRequest.HttpServerRequest>,
  environment: ServerEnvironment["Service"],
  settings: ServerSettingsService["Service"],
) =>
  Effect.fn("PeerGrant.check")(function* ({ payload }: { readonly payload: PeerLinkCheck }) {
    yield* noStore;
    const request = yield* HttpServerRequest.HttpServerRequest;
    const refused = new EnvironmentHttpForbiddenError({ message: "Delegation is not allowed." });
    if (request.headers.origin !== undefined) return yield* refused;
    const target = yield* environment.getEnvironmentId;
    if (target !== payload.targetEnvironmentId || payload.sourceEnvironmentId === target) {
      return yield* refused;
    }
    const client = yield* auth.authenticateMcpClient(request, "check").pipe(
      Effect.catchIf(EnvironmentAuth.isServerAuthCredentialError, (error) =>
        Effect.fail(
          new PeerLinkRejected({
            reason:
              EnvironmentAuth.serverAuthCredentialFailureReason(error) === "session_revoked"
                ? "revoked"
                : "invalid",
          }),
        ),
      ),
      Effect.catchIf(EnvironmentAuth.isServerAuthInternalError, () =>
        Effect.fail(
          new EnvironmentHttpInternalServerError({ message: "Could not check the grant." }),
        ),
      ),
    );
    const limits = settings.managedPolicy?.limits;
    if (
      !client.peerLink ||
      client.peerEnvironmentId !== payload.sourceEnvironmentId ||
      client.access !== payload.access ||
      limits?.linkedEnvironments === false ||
      (limits?.maxRuntimeMode !== undefined &&
        client.access !== "read-only" &&
        runtimeModeRank(client.access) > runtimeModeRank(limits.maxRuntimeMode))
    )
      return yield* refused;
    return payload;
  });
