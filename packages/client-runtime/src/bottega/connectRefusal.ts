/**
 * [INPUT]: Environment auth errors, supervisor states, mixed-route failures, catalog entries, and relay discovery status.
 * [OUTPUT]: Structured Connect refusal error mapping, mixed-route refusal retention, which connections a fresh online check tries again, presentation state, diagnosis copy, and live host version resolution.
 * [POS]: Bottega's Connect refusal and diagnosis helpers, kept out of inherited connection-runtime modules.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ConnectPeerRefusalReason } from "@t3tools/contracts/bottega";

import * as DateTime from "effect/DateTime";
import type { ConnectionRouteResult } from "./connectionRecovery.ts";
import { isHostCredentialRefusal } from "../connection/errors.ts";
import type { RelayEnvironmentStatusResponse } from "@t3tools/contracts/relay";
import { mSource, msg, type M } from "gt-i18n";

import type { RemoteEnvironmentAuthError } from "../authorization/remote.ts";
import type { ConnectionCatalogEntry } from "../connection/catalog.ts";
import {
  ConnectionBlockedError,
  ConnectionTransientError,
  type ConnectionAttemptError,
  type ConnectionFailureCause,
  type SupervisorConnectionState,
} from "../connection/model.ts";
import { hasRelayRoute } from "../connection/routes.ts";
import { translatableDetail } from "../errors/translatable.ts";

/** Maps a structured host Connect refusal into a blocked error without misleading clock-skew hints. */
export function mapConnectRefusalError(
  error: RemoteEnvironmentAuthError,
  connectionMethod: "relay" | "direct",
): ConnectionBlockedError | null {
  if (error._tag !== "EnvironmentAuthInvalidError" || error.connectRefusalReason === undefined) {
    return null;
  }
  if (error.connectRefusalReason === "signed_out") {
    return new ConnectionBlockedError({
      reason: "authentication",
      ...translatableDetail(
        msg(
          "This device was signed out on that computer. Sign out and sign in again on this device to reconnect.",
        ),
      ),
      traceId: error.traceId,
      hop: "server",
      via: connectionMethod,
      failureCause: "device_signed_out",
    });
  }
  return new ConnectionBlockedError({
    reason: "authentication",
    ...translatableDetail(
      msg(
        "This device was disconnected on that computer. Reconnect it there in Settings > Connect.",
      ),
    ),
    traceId: error.traceId,
    hop: "server",
    via: connectionMethod,
    failureCause: "device_disconnected",
  });
}

/**
 * True when a blocked refusal by the host is worth one retry per fresh online check. The host
 * answered and refused this device's credential — authentication or permission, never clock
 * skew — but the refusal is not a sign-out, which only a new sign-in repairs. A disconnect the
 * user has since allowed again accepts the retried session.
 */
export function isRetryableHostRefusal(error: ConnectionAttemptError | null | undefined): boolean {
  return (
    error !== null &&
    error !== undefined &&
    isHostCredentialRefusal(error) &&
    error.failureCause !== "device_signed_out"
  );
}

/**
 * True when a fresh online check of the account's listing tries the connection again now: it
 * waits in backoff, or it is blocked by remote control that was off and has its tunnel again,
 * or by a host refusal that can be over. A sign-out is not woken; its own backoff goes on.
 */
export function isWokenByOnlineCheck(
  state: Pick<SupervisorConnectionState, "phase" | "lastFailure"> | undefined,
  endpointProviderKind: string,
): boolean {
  const failure = state?.lastFailure;
  if (failure?.failureCause === "device_signed_out") return false;
  // Discovery cannot approve a device. Its health check must not restart the approval cadence.
  if (state?.phase === "backoff") return failure?.reason !== "approval-pending";
  if (state?.phase !== "blocked") return false;
  return failure?.failureCause === "tunnel_not_enabled"
    ? endpointProviderKind === "cloudflare_tunnel"
    : isRetryableHostRefusal(failure);
}

/** Returns the error when it is a structured host Connect sign-out or disconnect refusal. */
export function extractStructuredConnectRefusal(
  error: ConnectionAttemptError | undefined,
): ConnectionBlockedError | undefined {
  return error?._tag === "ConnectionBlockedError" &&
    (error.failureCause === "device_signed_out" || error.failureCause === "device_disconnected")
    ? error
    : undefined;
}

/**
 * Retains an explicit Connect refusal when every route in a mixed-route connection fails.
 * If another independent route failed transiently, returns a retryable error carrying the
 * refusal cause/detail so UI and diagnosis explain the refusal while independent routes keep
 * retrying; otherwise returns the blocked refusal unchanged.
 */
export function resolveMixedRouteConnectFailure(input: {
  readonly connectRefusal: ConnectionAttemptError | undefined;
  readonly firstTransient: ConnectionAttemptError | undefined;
}): ConnectionAttemptError | null {
  const refusal = extractStructuredConnectRefusal(input.connectRefusal);
  if (refusal === undefined) return null;
  if (input.firstTransient?._tag !== "ConnectionTransientError") {
    return refusal;
  }
  return new ConnectionTransientError({
    reason: input.firstTransient.reason,
    detail: refusal.detail,
    ...(refusal.i18nMessage !== undefined ? { i18nMessage: refusal.i18nMessage } : {}),
    ...(refusal.traceId !== undefined ? { traceId: refusal.traceId } : {}),
    ...(refusal.hop !== undefined ? { hop: refusal.hop } : {}),
    ...(refusal.via !== undefined ? { via: refusal.via } : {}),
    ...(refusal.failureCause !== undefined ? { failureCause: refusal.failureCause } : {}),
  });
}

/** Extracts a Connect refusal reason from a blocked or mixed-route retrying supervisor state. */
export function connectRefusalFromState(
  state: Pick<SupervisorConnectionState, "phase" | "lastFailure">,
): ConnectPeerRefusalReason | undefined {
  if (
    state.phase !== "blocked" &&
    state.phase !== "backoff" &&
    !(state.phase === "connecting" && state.lastFailure !== null)
  ) {
    return undefined;
  }
  const cause = state.lastFailure?.failureCause;
  if (cause === "device_signed_out") return "signed_out";
  if (cause === "device_disconnected") return "disconnected";
  return undefined;
}

/** Diagnosis headline for a Connect sign-out or disconnect refusal, or null for other causes. */
export function connectRefusalDiagnosisHeadline(
  cause: ConnectionFailureCause | "offline" | "session_pending" | "outdated" | "released" | null,
  host: string,
  resolve: M = mSource,
): string | null {
  if (cause === "device_signed_out") {
    return resolve(msg`This device was signed out on ${{ host }}`);
  }
  if (cause === "device_disconnected") {
    return resolve(msg`${{ host }} disconnected this device`);
  }
  // The relay gives no credential while the account's plan has ended. This copy reaches the
  // phone too, so it names no purchase.
  if (cause === "remote_control_paused") {
    return resolve(msg`Remote control is paused on ${{ host }}`);
  }
  return null;
}

/** Recovery steps for a Connect sign-out or disconnect refusal, or null for other causes. */
export function connectRefusalDiagnosisSteps(
  cause: ConnectionFailureCause | "offline" | "session_pending" | "outdated" | "released" | null,
  host: string,
  resolve: M = mSource,
): string[] | null {
  if (cause === "device_signed_out") {
    return [
      resolve(msg("Sign out of your account on this device and sign in again to reconnect.")),
    ];
  }
  if (cause === "device_disconnected") {
    return [
      resolve(msg`On ${{ host }}, open Settings > Connect, select this device, and reconnect it.`),
    ];
  }
  if (cause === "remote_control_paused") {
    return [resolve(msg("Open Bottega on a computer of your account to see why."))];
  }
  return null;
}

/** True when a saved entry includes a Connect relay route (including mixed direct + relay routes). */
export function hasConnectRelayRoute(
  entry: Partial<ConnectionCatalogEntry> | undefined,
  relayManaged?: boolean,
): boolean {
  if (!entry?.target) return relayManaged === true;
  return hasRelayRoute(entry as ConnectionCatalogEntry);
}

/** Prefers a live relay-discovered host version over a stale cached serverConfig version when disconnected. */
export function resolveDiagnosisServerVersion(input: {
  readonly cachedServerVersion?: string | null | undefined;
  readonly discoveredStatus?:
    | Partial<Pick<RelayEnvironmentStatusResponse, "descriptor">>
    | null
    | undefined;
  readonly useDiscovered: boolean;
}): string | null | undefined {
  return (
    (input.useDiscovered ? input.discoveredStatus?.descriptor?.serverVersion : undefined) ??
    input.cachedServerVersion
  );
}

/** Include only structured route evidence. Network responses can contain private addresses. */
export function addRecoveryDiagnostics(
  results: readonly ConnectionRouteResult[],
  add: (label: string, value: string) => void,
  connectName: string,
) {
  const counts = new Map<string, number>();
  for (const result of results) {
    const label = result.kind === "relay" ? connectName : result.kind.toUpperCase();
    const count = (counts.get(label) ?? 0) + 1;
    counts.set(label, count);
    add(
      count === 1 ? label : `${label} ${count}`,
      [
        result.stage,
        result.cause ?? result.reason ?? result.outcome,
        DateTime.formatIso(DateTime.makeUnsafe(result.checkedAt)),
      ].join(" · "),
    );
  }
}
