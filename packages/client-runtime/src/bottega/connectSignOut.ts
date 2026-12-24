/**
 * [INPUT]: Clerk client/wrapper, same-account Connect host candidates, target device identity, and host/relay action callbacks.
 * [OUTPUT]: Uncached Clerk session revocation, same-account Connect host filtering, and shared cross-host Connect device sign-out orchestration.
 * [POS]: Shared Bottega Connect account-wide device sign-out runtime used by web, desktop, and mobile.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type {
  AuthSignOutConnectDeviceInput,
  AuthSignOutConnectDeviceResult,
} from "@t3tools/contracts/bottega";
import { connectSignInId } from "@t3tools/shared/bottega/connectSignIn";
import * as Schema from "effect/Schema";

import { RemoteEnvironmentAuthUndeclaredStatusError } from "../rpc/http.ts";

const isUndeclaredStatusError = Schema.is(RemoteEnvironmentAuthUndeclaredStatusError);

/** True when a host predates `/api/auth/connect-devices/sign-out` and returns HTTP 404. */
export function isUnsupportedConnectSignOutEndpointError(error: unknown): boolean {
  return isUndeclaredStatusError(error) && error.status === 404;
}

export interface ActiveClerkSessionLike {
  readonly id: string;
}

export interface ClerkFapiResponseLike {
  readonly ok: boolean;
  readonly status?: number | undefined;
  readonly payload?: unknown;
}

export interface ClerkFapiClientLike {
  readonly request: (input: {
    readonly method: "GET" | "POST";
    readonly path: string;
    readonly sessionId?: string | undefined;
    readonly body?: Record<string, unknown> | undefined;
  }) => Promise<ClerkFapiResponseLike>;
}

export interface ClerkFapiClientProvider {
  readonly getFapiClient?: (() => ClerkFapiClientLike | null | undefined) | undefined;
}

/**
 * Matches either a direct `@clerk/clerk-js` `Clerk` instance or the `IsomorphicClerk` wrapper
 * returned by `useClerk()` in `@clerk/react`, `@clerk/electron`, and `@clerk/expo` (which holds
 * the underlying loaded `Clerk` instance on `.clerkjs` / `.Clerk`).
 */
export interface ClerkLikeForSignOut extends ClerkFapiClientProvider {
  readonly session?: { readonly id?: string | null | undefined } | null | undefined;
  readonly clerkjs?: ClerkFapiClientProvider | null | undefined;
  readonly Clerk?: ClerkFapiClientProvider | null | undefined;
}

export type ClerkSessionRevocationResult = "revoked" | "already_ended" | "failed";

function resolveClerkFapiClient(
  clerk: ClerkLikeForSignOut | null | undefined,
): ClerkFapiClientLike | null {
  return (
    clerk?.getFapiClient?.() ??
    clerk?.clerkjs?.getFapiClient?.() ??
    clerk?.Clerk?.getFapiClient?.() ??
    null
  );
}

/**
 * Finds active Clerk sessions belonging to the target device's opaque sign-in id,
 * never returning the current device's own session.
 */
function findClerkSessionsForSignInId<TSession extends ActiveClerkSessionLike>(
  sessions: ReadonlyArray<TSession>,
  targetSignInId: string | null | undefined,
  currentSessionId: string | null | undefined,
): ReadonlyArray<TSession> {
  const normalizedTarget = targetSignInId?.trim();
  if (!normalizedTarget) return [];
  const normalizedCurrent = currentSessionId?.trim();
  return sessions.filter(
    (session) =>
      session.id !== normalizedCurrent && connectSignInId(session.id) === normalizedTarget,
  );
}

/**
 * Queries Clerk's live active sessions endpoint through the underlying Clerk FAPI client
 * without using `user.getSessions()`'s sticky cache, then revokes every active session whose
 * `connectSignInId(session.id)` matches `targetSignInId` (skipping the current session).
 * Distinguishes already-ended sessions from lookup or revocation failures.
 */
export async function revokeClerkSignInSession(input: {
  readonly clerk: ClerkLikeForSignOut | null | undefined;
  readonly signedIn: boolean;
  readonly targetSignInId: string | null | undefined;
}): Promise<ClerkSessionRevocationResult> {
  const targetSignInId = input.targetSignInId?.trim();
  if (!targetSignInId) return "already_ended";
  if (!input.signedIn) return "failed";
  const fapiClient = resolveClerkFapiClient(input.clerk);
  if (!fapiClient) return "failed";

  const currentSessionId = input.clerk?.session?.id ?? undefined;
  try {
    const listResponse = await fapiClient.request({
      method: "GET",
      path: "/me/sessions/active",
      ...(currentSessionId ? { sessionId: currentSessionId } : {}),
    });
    if (!listResponse.ok || !Array.isArray(listResponse.payload)) {
      return "failed";
    }
    const activeSessions = listResponse.payload.filter(
      (item): item is ActiveClerkSessionLike =>
        typeof item === "object" &&
        item !== null &&
        typeof (item as { id?: unknown }).id === "string",
    );
    const matching = findClerkSessionsForSignInId(activeSessions, targetSignInId, currentSessionId);
    if (matching.length === 0) {
      return "already_ended";
    }
    let revokedAny = false;
    let failedAny = false;
    await Promise.all(
      matching.map(async (session) => {
        try {
          const revokeResponse = await fapiClient.request({
            method: "POST",
            path: `/me/sessions/${encodeURIComponent(session.id)}/revoke`,
            ...(currentSessionId ? { sessionId: currentSessionId } : {}),
            body: {},
          });
          if (revokeResponse.ok) {
            revokedAny = true;
          } else if (revokeResponse.status !== 404) {
            failedAny = true;
          }
        } catch {
          failedAny = true;
        }
      }),
    );
    if (failedAny) return "failed";
    return revokedAny ? "revoked" : "already_ended";
  } catch {
    return "failed";
  }
}

export interface ConnectSignOutHostCandidate<THost = unknown> {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly isConnected: boolean;
  readonly isSameAccountConnect: boolean;
  readonly canWriteAccessAndSettings: boolean;
  readonly host: THost;
}

/**
 * Selects connected, writable hosts belonging to the same Connect account that should enforce a
 * device sign-out, excluding the target computer itself and any direct-only / SSH-only hosts
 * outside the Connect account.
 */
export function selectSameAccountConnectHosts<THost>(input: {
  readonly candidates: ReadonlyArray<ConnectSignOutHostCandidate<THost>>;
  readonly targetEnvironmentId: EnvironmentId | null;
}): ReadonlyArray<{
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly host: THost;
}> {
  const seen = new Set<EnvironmentId>();
  const selected: Array<{
    readonly environmentId: EnvironmentId;
    readonly label: string;
    readonly host: THost;
  }> = [];
  for (const candidate of input.candidates) {
    if (candidate.environmentId === input.targetEnvironmentId) continue;
    if (seen.has(candidate.environmentId)) continue;
    if (!candidate.isConnected) continue;
    if (!candidate.isSameAccountConnect) continue;
    if (!candidate.canWriteAccessAndSettings) continue;
    seen.add(candidate.environmentId);
    selected.push({
      environmentId: candidate.environmentId,
      label: candidate.label,
      host: candidate.host,
    });
  }
  return selected;
}

export interface HostSignOutAttemptResult {
  readonly ok: boolean;
  readonly updateRequired?: boolean | undefined;
  readonly result?: AuthSignOutConnectDeviceResult | undefined;
}

export interface ConnectDeviceSignOutSummary {
  readonly ok: boolean;
  readonly clerkStatus: ClerkSessionRevocationResult | "skipped";
  readonly identityUnresolved: boolean;
  readonly relayFailed: boolean;
  readonly failedHosts: ReadonlyArray<string>;
  readonly outdatedHosts: ReadonlyArray<string>;
  readonly resolvedProofKeyThumbprint: string | null;
  readonly resolvedSignInId: string | null;
}

/**
 * Orchestrates Connect device sign-out across same-account hosts and Clerk, mirroring any
 * peer-resolved proof key or sign-in id and keeping the target for retry until revocations succeed.
 */
export async function signOutConnectDeviceAcrossHosts<THost>(input: {
  readonly target: {
    readonly key?: string | null | undefined;
    readonly proofKeyThumbprint?: string | null | undefined;
    readonly environmentId?: EnvironmentId | null | undefined;
    readonly signInId?: string | null | undefined;
  };
  readonly hosts: ReadonlyArray<{
    readonly environmentId: EnvironmentId;
    readonly label: string;
    readonly host: THost;
  }>;
  readonly signOutOnHost: (
    host: THost,
    payload: AuthSignOutConnectDeviceInput,
  ) => Promise<HostSignOutAttemptResult>;
  readonly revokeClerkSignIn: (signInId: string) => Promise<ClerkSessionRevocationResult>;
  readonly deregisterRelay?: (() => Promise<boolean>) | undefined;
  readonly removeLocalEnvironment?: (() => Promise<void>) | undefined;
}): Promise<ConnectDeviceSignOutSummary> {
  const initialProofKey = input.target.proofKeyThumbprint?.trim() || undefined;
  const initialSignInId = input.target.signInId?.trim() || undefined;
  const key = input.target.key?.trim() || undefined;
  const environmentId = input.target.environmentId ?? undefined;

  const buildPayload = (
    proofKeyThumbprint: string | undefined,
    signInId: string | undefined,
  ): AuthSignOutConnectDeviceInput => ({
    ...(key !== undefined ? { key } : {}),
    ...(proofKeyThumbprint !== undefined ? { proofKeyThumbprint } : {}),
    ...(environmentId !== undefined ? { environmentId } : {}),
    ...(signInId !== undefined ? { signInId } : {}),
  });

  const failedHosts = new Map<EnvironmentId, string>();
  const outdatedHosts = new Map<EnvironmentId, string>();
  const resolvedProofKeys = new Set<string>(initialProofKey ? [initialProofKey] : []);
  const resolvedSignInIds = new Set<string>(initialSignInId ? [initialSignInId] : []);
  const appliedToHost = new Map<
    EnvironmentId,
    { readonly proofKey?: string | undefined; readonly signInId?: string | undefined }
  >();

  // Pass 1: apply atomic sign-out on every connected same-account host and gather any
  // target proof key / sign-in id known to peer hosts (e.g. outgoing-only computers).
  await Promise.all(
    input.hosts.map(async (entry) => {
      const attempt = await input.signOutOnHost(
        entry.host,
        buildPayload(initialProofKey, initialSignInId),
      );
      if (!attempt.ok) {
        if (attempt.updateRequired) {
          outdatedHosts.set(entry.environmentId, entry.label);
        } else {
          failedHosts.set(entry.environmentId, entry.label);
        }
        return;
      }
      const hostProofKey = attempt.result?.resolvedProofKeyThumbprint ?? initialProofKey;
      const hostSignInId = attempt.result?.resolvedSignInId ?? initialSignInId;
      appliedToHost.set(entry.environmentId, {
        proofKey: hostProofKey,
        signInId: hostSignInId,
      });
      if (attempt.result?.resolvedProofKeyThumbprint) {
        resolvedProofKeys.add(attempt.result.resolvedProofKeyThumbprint);
      }
      if (attempt.result?.resolvedSignInId) {
        resolvedSignInIds.add(attempt.result.resolvedSignInId);
      }
    }),
  );

  // Pass 2: if a peer resolved a proof key or sign-in id that other hosts did not apply
  // on pass 1, mirror those identifiers to the remaining hosts so every host records the rule.
  const discoveredProofKey = [...resolvedProofKeys][0];
  const discoveredSignInId = [...resolvedSignInIds][0];
  if (
    (discoveredProofKey !== undefined && discoveredProofKey !== initialProofKey) ||
    (discoveredSignInId !== undefined && discoveredSignInId !== initialSignInId)
  ) {
    await Promise.all(
      input.hosts.map(async (entry) => {
        if (failedHosts.has(entry.environmentId) || outdatedHosts.has(entry.environmentId)) return;
        const applied = appliedToHost.get(entry.environmentId);
        if (applied?.proofKey === discoveredProofKey && applied?.signInId === discoveredSignInId) {
          return;
        }
        const attempt = await input.signOutOnHost(
          entry.host,
          buildPayload(discoveredProofKey, discoveredSignInId),
        );
        if (!attempt.ok) {
          if (attempt.updateRequired) {
            outdatedHosts.set(entry.environmentId, entry.label);
          } else {
            failedHosts.set(entry.environmentId, entry.label);
          }
        }
      }),
    );
  }

  // An environment-ID-only sign-out that could not resolve any proof key or sign-in id from
  // connected hosts neither recorded a host sign-out rule nor ended any Clerk session.
  const allHostsErrored =
    input.hosts.length > 0 && failedHosts.size + outdatedHosts.size === input.hosts.length;
  const identityUnresolved =
    environmentId !== undefined &&
    initialProofKey === undefined &&
    resolvedProofKeys.size === 0 &&
    resolvedSignInIds.size === 0 &&
    !allHostsErrored;

  // Revoke live Clerk session(s) for every resolved sign-in id.
  let clerkStatus: ClerkSessionRevocationResult | "skipped" = "skipped";
  if (resolvedSignInIds.size > 0) {
    const clerkResults = await Promise.all(
      [...resolvedSignInIds].map((signInId) => input.revokeClerkSignIn(signInId)),
    );
    if (clerkResults.includes("failed")) {
      clerkStatus = "failed";
    } else if (clerkResults.includes("revoked")) {
      clerkStatus = "revoked";
    } else {
      clerkStatus = "already_ended";
    }
  }

  const revocationsSucceeded =
    !identityUnresolved &&
    clerkStatus !== "failed" &&
    failedHosts.size === 0 &&
    outdatedHosts.size === 0;

  // Keep the target visible in Connect for retry until every required revocation succeeds.
  let relayFailed = false;
  if (revocationsSucceeded) {
    if (input.deregisterRelay) {
      relayFailed = !(await input.deregisterRelay());
    }
    if (!relayFailed && input.removeLocalEnvironment) {
      await input.removeLocalEnvironment();
    }
  }

  const failedHostLabels = [...failedHosts.values()];
  const outdatedHostLabels = [...outdatedHosts.values()];
  return {
    ok: revocationsSucceeded && !relayFailed,
    clerkStatus,
    identityUnresolved,
    relayFailed,
    failedHosts: failedHostLabels,
    outdatedHosts: outdatedHostLabels,
    resolvedProofKeyThumbprint: discoveredProofKey ?? null,
    resolvedSignInId: discoveredSignInId ?? null,
  };
}
