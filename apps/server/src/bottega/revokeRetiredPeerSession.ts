/**
 * [INPUT]: An access manager's request naming the original linking computer and issued session.
 * [OUTPUT]: Confirmation only after the receiver has ended that session or verified its absence.
 * [POS]: Receiver-side retry for a pending delegation removal, independent of any current link.
 * [PROTOCOL]: Update this header when making changes.
 */
import { PeerLinkError, type PeerRevocation } from "@t3tools/contracts/peerLink";
import * as Effect from "effect/Effect";
import type { EnvironmentAuth } from "../auth/EnvironmentAuth.ts";

// Only a local receipt identifier. A legacy reference never identifies a session to revoke.
export const LEGACY_PEER_REFERENCE_PREFIX = "unverified:";

export const revokeRetiredPeerSession = Effect.fn("revokeRetiredPeerSession")(
  function* (auth: EnvironmentAuth["Service"], { environmentId, sessionId }: PeerRevocation) {
    const sessions = yield* auth.listSessions();
    if (sessionId.startsWith(LEGACY_PEER_REFERENCE_PREFIX)) {
      // Only an empty receiver inventory proves that the unidentified grant is gone.
      return !sessions.some(
        (s) =>
          s.subject === "mcp-client" &&
          s.client.deviceType === "bot" &&
          (!s.client.environmentId || s.client.environmentId === environmentId),
      );
    }
    const session = sessions.find((s) => s.sessionId === sessionId);
    if (!session) return true;
    if (
      session.subject !== "mcp-client" ||
      session.client.deviceType !== "bot" ||
      session.client.peerLink !== true ||
      session.client.environmentId !== environmentId
    )
      return false;
    return yield* auth.revokeClient(sessionId);
  },
  Effect.mapError(
    (cause) =>
      new PeerLinkError({
        cause,
        reason: "storage",
        message: "Could not verify the old delegation.",
      }),
  ),
);
