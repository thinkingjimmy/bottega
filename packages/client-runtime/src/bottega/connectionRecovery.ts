/**
 * [INPUT]: Eligible route checks, typed connection errors and supervisor time.
 * [OUTPUT]: Address-free route results and the current interruption for one computer.
 * [POS]: Recovery state shared by the connection supervisor and all clients.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ConnectionAttemptError, ConnectionFailureCause } from "../connection/model.ts";
import type { ConnectionRouteKind } from "../connection/routes.ts";

export interface ConnectionRouteResult {
  readonly kind: ConnectionRouteKind;
  readonly managed: boolean;
  readonly target: "unknown" | "matched" | "mismatch";
  readonly stage: "probe" | "authorization" | "opening" | "synchronizing";
  readonly outcome: "silent" | "failed" | "blocked" | "ready";
  readonly reason?: ConnectionAttemptError["reason"];
  readonly cause?: ConnectionFailureCause;
  readonly checkedAt: number;
}

export interface ConnectionRecovery {
  readonly startedAt: number | null;
  readonly silentRounds: number;
  readonly retryAt: number | null;
  readonly issue: "unreachable" | "authorization" | "restricted" | "syncing" | null;
  readonly results: ReadonlyArray<ConnectionRouteResult>;
}
