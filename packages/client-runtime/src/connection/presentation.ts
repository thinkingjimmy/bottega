import type { ConnectPeerRefusalReason } from "@t3tools/contracts/bottega";
import type { ServerConfig } from "@t3tools/contracts/server";
import { isLocalLoopbackHost } from "@t3tools/shared/hostClassification";
import * as Option from "effect/Option";
import { mSource, msg } from "gt-i18n";
import type { M } from "gt-i18n";

// bottega: Expose host-enforced Connect refusals on the connection presentation.
import { connectRefusalFromState, isRetryableHostRefusal } from "../bottega/connectRefusal.ts";

import { type MarkedText, resolveMarkedText } from "../errors/translatable.ts";
import type { ConnectionCatalogEntry } from "./catalog.ts";
import type {
  // bottega: The structured cause marks remote-control-off refusals on the presentation.
  ConnectionFailureCause,
  ConnectionTarget,
  SupervisorConnectionState,
} from "./model.ts";
import { connectionRouteId, connectionRoutes, routeHttpBaseUrl } from "./routes.ts";

export type EnvironmentConnectionPhase =
  | "available"
  | "offline"
  | "connecting"
  | "reconnecting"
  | "connected"
  | "error"
  | "unsupported";

export interface EnvironmentConnectionPresentation {
  // bottega: Share route evidence across the device card, thread and composer.
  readonly recovery?: import("../bottega/connectionRecovery.ts").ConnectionRecovery;
  // bottega: Display only. Local network loss gives no new information about a remote computer.
  readonly lastKnown?: Omit<EnvironmentConnectionPresentation, "lastKnown">;
  readonly phase: EnvironmentConnectionPhase;
  readonly error: string | null;
  /** `error` as marked text, when the failure carries it. Read both through `connectionErrorText`. */
  readonly i18nError?: MarkedText;
  readonly traceId: string | null;
  /**
   * Set while reconnecting because the host has not approved this device yet. `error` then
   * says where to approve it and shows the code, and is not a failure.
   */
  readonly awaitingApproval?: true;
  // bottega: Set when the host refused this device because it was signed out or disconnected there.
  readonly connectRefusal?: ConnectPeerRefusalReason;
  // bottega: The failure's structured cause, so availability can tell a remote-control-off
  // refusal (tunnel_not_enabled) apart without parsing message text.
  readonly failureCause?: ConnectionFailureCause;
  // bottega: When the relay refused for an ended plan; a listing read after it can end the pause.
  readonly refusedAt?: number;
  // bottega: A blocked host refusal that a fresh listing can repair — never a sign-out, which
  // only pairing again fixes. The recovery watch of a displayed computer reads this.
  readonly retryableHostRefusal?: boolean;
  readonly signInMissing?: true;
}

/**
 * Provider statuses are pushed every few minutes with fresh `checkedAt` stamps, and every root
 * coordinator reads environment presentations. Leaving them out keeps a presentation stable
 * across those pushes; provider readers subscribe to the server's providers atom instead.
 */
export type EnvironmentServerConfig = Omit<ServerConfig, "providers">;

export interface EnvironmentPresentation {
  readonly entry: ConnectionCatalogEntry;
  readonly connection: EnvironmentConnectionPresentation;
  readonly serverConfig: EnvironmentServerConfig | null;
  /** See `SupervisorConnectionState.refusedRouteIds`. */
  readonly refusedRouteIds: ReadonlyArray<string>;
}

// bottega: Carry the failure's structured cause onto the presentation.
function failureError(
  failure: SupervisorConnectionState["lastFailure"],
): Pick<
  EnvironmentConnectionPresentation,
  "error" | "i18nError" | "traceId" | "failureCause" | "refusedAt" | "signInMissing"
> {
  return {
    error: failure?.message ?? null,
    ...(failure?.i18nMessage !== undefined ? { i18nError: failure.i18nMessage } : {}),
    traceId: failure?.traceId ?? null,
    ...(failure?.failureCause !== undefined ? { failureCause: failure.failureCause } : {}),
    ...(failure?._tag === "ConnectionBlockedError" && failure.refusedAt !== undefined
      ? { refusedAt: failure.refusedAt }
      : {}),
    ...(failure?.failureCause === "sign_in_missing" ? { signInMissing: true } : {}),
  };
}

// bottega: The same outage evidence feeds every client.
export function presentConnectionState(
  state: SupervisorConnectionState,
  previous?: EnvironmentConnectionPresentation,
): EnvironmentConnectionPresentation {
  const result = connectionPhase(state);
  if (state.phase === "offline" && previous) {
    return previous.phase === "offline" ? previous : { ...result, lastKnown: previous };
  }
  return state.recovery ? { ...result, recovery: state.recovery } : result;
}

function connectionPhase(state: SupervisorConnectionState): EnvironmentConnectionPresentation {
  if (
    (state.phase === "connecting" || state.phase === "backoff") &&
    state.lastFailure?.reason === "approval-pending"
  ) {
    return {
      phase: "reconnecting",
      ...failureError(state.lastFailure),
      awaitingApproval: true,
    };
  }
  switch (state.phase) {
    case "available":
      return { phase: "available", error: null, traceId: null };
    case "offline":
      return { phase: "offline", error: null, traceId: null };
    case "connecting": {
      const connectRefusal = connectRefusalFromState(state);
      return {
        phase: state.attempt <= 1 && state.lastFailure === null ? "connecting" : "reconnecting",
        ...failureError(state.lastFailure),
        ...(connectRefusal !== undefined ? { connectRefusal } : {}),
      };
    }
    case "connected":
      return { phase: "connected", error: null, traceId: null };
    case "backoff": {
      const connectRefusal = connectRefusalFromState(state);
      return {
        phase: "reconnecting",
        ...failureError(state.lastFailure),
        ...(connectRefusal !== undefined ? { connectRefusal } : {}),
      };
    }
    case "blocked": {
      const connectRefusal = connectRefusalFromState(state);
      return {
        phase: state.lastFailure?.reason === "unsupported" ? "unsupported" : "error",
        ...failureError(state.lastFailure),
        ...(connectRefusal !== undefined ? { connectRefusal } : {}),
        ...(isRetryableHostRefusal(state.lastFailure) ? { retryableHostRefusal: true } : {}),
      };
    }
  }
}

/** The connection's error in the active language, or null when it has none. */
export function connectionErrorText(
  connection: Pick<EnvironmentConnectionPresentation, "error" | "i18nError">,
  resolve: M = mSource,
): string | null {
  if (connection.error === null) return null;
  return connection.i18nError !== undefined
    ? resolveMarkedText(connection.i18nError, resolve)
    : connection.error;
}

// bottega: Only the supervisor can decide that a host was silent for long enough.
export function connectionRecoveryText(
  connection: EnvironmentConnectionPresentation | null | undefined,
  resolve: M = mSource,
): string | null {
  if (!connection || connection.awaitingApproval || connection.connectRefusal) return null;
  if (connection.phase === "offline") return resolve(msg("This device is offline"));
  if (connection.phase !== "connecting" && connection.phase !== "reconnecting") return null;
  switch (connection.recovery?.issue) {
    case "unreachable":
      return resolve(msg("Temporarily unavailable"));
    case "authorization":
      return resolve(msg("Waiting for authorization"));
    case "restricted":
      return resolve(msg("No connection allowed on this network"));
    case "syncing":
      return resolve(msg("Updating progress"));
    default:
      return null;
  }
}

export function connectionStatusText(
  connection: EnvironmentConnectionPresentation,
  resolve: M = mSource,
): string {
  // bottega: Keep route failures in diagnostics while automatic recovery continues.
  const recovery = connectionRecoveryText(connection, resolve);
  if (recovery !== null) return recovery;
  const error = connectionErrorText(connection, resolve);
  switch (connection.phase) {
    case "available":
      return resolve(msg({ context: "connection status" })`Available`);
    case "offline":
      return resolve(msg({ context: "connection status" })`Offline`);
    case "connecting":
      return resolve(msg("Connecting..."));
    case "reconnecting":
      if (connection.awaitingApproval) {
        return error ?? resolve(msg("Waiting for approval on the host"));
      }
      // bottega: A previous failed route says nothing about the next one.
      return resolve(msg("Reconnecting..."));
    case "connected":
      return resolve(msg({ context: "connection status" })`Connected`);
    case "unsupported":
      return resolve(msg("Client not supported"));
    case "error":
      return error
        ? resolve(msg`Connection failed. Reason: ${{ error }}`)
        : resolve(msg("Connection failed"));
  }
}

export function connectionStatusTitle(
  connection: EnvironmentConnectionPresentation,
  resolve: M = mSource,
): string {
  if (connection.awaitingApproval) {
    return resolve(msg("Waiting for approval"));
  }
  // bottega: Use the same status in titles and in the active session.
  return connectionStatusText({ ...connection, error: null }, resolve);
}

/**
 * The T3 Connect address wins whenever it is known: it works for agents anywhere, while the
 * connected route is often a LAN or loopback address. SSH routes ride a local forward that
 * disappears with the client, so they have no stable address.
 */
export function environmentMcpUrl(input: {
  readonly entry: ConnectionCatalogEntry;
  readonly relayHttpBaseUrl?: string | undefined;
  readonly connectedTarget?: ConnectionTarget | null | undefined;
}): string | null {
  const relayMcpUrl = input.relayHttpBaseUrl ? mcpUrlFromBase(input.relayHttpBaseUrl) : null;
  if (relayMcpUrl !== null) return relayMcpUrl;
  const connectedRouteId = input.connectedTarget ? connectionRouteId(input.connectedTarget) : null;
  const routes = connectionRoutes(input.entry);
  const connectedRoute = routes.find(
    (route) => connectionRouteId(route.target) === connectedRouteId,
  );
  for (const route of connectedRoute ? [connectedRoute, ...routes] : routes) {
    const httpBaseUrl = routeHttpBaseUrl(route);
    const mcpUrl = httpBaseUrl === null ? null : mcpUrlFromBase(httpBaseUrl);
    if (mcpUrl !== null) return mcpUrl;
  }
  return null;
}

/**
 * The MCP address for the environment this app runs. Agents only sign in over https or
 * loopback, so a plain-http LAN address is not offered.
 */
export function localEnvironmentMcpUrl(input: {
  readonly entry: ConnectionCatalogEntry;
}): string | null {
  const mcpUrl = environmentMcpUrl({ entry: input.entry });
  return mcpUrl !== null && isAgentSignInMcpUrl(mcpUrl) ? mcpUrl : null;
}

function isAgentSignInMcpUrl(mcpUrl: string): boolean {
  const url = new URL(mcpUrl);
  return url.protocol === "https:" || isLocalLoopbackHost(url.hostname);
}

function mcpUrlFromBase(httpBaseUrl: string): string | null {
  let url: URL;
  try {
    url = new URL(httpBaseUrl);
  } catch {
    return null;
  }
  url.pathname = "/mcp";
  url.search = "";
  url.hash = "";
  return url.toString();
}

export function connectionCatalogDisplayUrl(entry: ConnectionCatalogEntry): string | null {
  switch (entry.target._tag) {
    case "PrimaryConnectionTarget":
      return entry.target.httpBaseUrl;
    case "RelayConnectionTarget":
      return null;
    case "BearerConnectionTarget":
      return Option.isSome(entry.profile) && entry.profile.value._tag === "BearerConnectionProfile"
        ? entry.profile.value.httpBaseUrl
        : null;
    case "SshConnectionTarget":
      return Option.isSome(entry.profile) && entry.profile.value._tag === "SshConnectionProfile"
        ? `${entry.profile.value.target.username}@${entry.profile.value.target.hostname}`
        : null;
  }
}
