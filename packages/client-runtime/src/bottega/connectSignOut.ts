/**
 * [INPUT]: Clerk client/wrapper, same-account Connect host candidates, target device identity, and host/relay action callbacks.
 * [OUTPUT]: Uncached session revocation, exact target resolution and a durable per-account sign-out queue.
 * [POS]: Shared Bottega Connect account-wide device sign-out runtime used by web, desktop, and mobile.
 * [PROTOCOL]: Update this header when making changes.
 */

import { CLOUD_CONNECT_SUBJECT, type AuthAccessSnapshot } from "@t3tools/contracts/auth";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import {
  ConnectRevocationProgress,
  ConnectRevocationTarget,
  type ConnectRevocationSubmission,
} from "@t3tools/contracts/bottega";
import { connectSignInId } from "@t3tools/shared/bottega/connectSignIn";
import * as Schema from "effect/Schema";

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
    if (
      activeSessions.length !== listResponse.payload.length ||
      activeSessions.some((session) => !session.id.trim())
    )
      return "failed";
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
  readonly snapshot?: AuthAccessSnapshot | null | undefined;
}

export function selectSameAccountConnectHosts<THost>(input: {
  readonly candidates: ReadonlyArray<ConnectSignOutHostCandidate<THost>>;
  readonly targetEnvironmentId: EnvironmentId | null;
}) {
  const seen = new Set<EnvironmentId>();
  return input.candidates.filter((candidate) => {
    if (
      !candidate.isSameAccountConnect ||
      candidate.environmentId === input.targetEnvironmentId ||
      seen.has(candidate.environmentId)
    )
      return false;
    seen.add(candidate.environmentId);
    return true;
  });
}

const Target = Schema.Struct({
  proofKeyThumbprint: Schema.optionalKey(Schema.NonEmptyString),
  signInId: Schema.optionalKey(Schema.NonEmptyString),
  environmentId: Schema.optionalKey(EnvironmentId),
});
type Target = typeof Target.Type;
const isTarget = Schema.is(ConnectRevocationTarget);
const isProgress = Schema.is(ConnectRevocationProgress);

function resolveLogin(target: Target, hosts: ReadonlyArray<ConnectSignOutHostCandidate>): Target {
  if (isTarget(target)) return target;
  const matches = new Map<string, ConnectRevocationTarget>();
  for (const { snapshot } of hosts) {
    if (!snapshot) continue;
    for (const { client, proofKeyThumbprint } of [
      ...(snapshot.connectDevices ?? []),
      ...snapshot.clientSessions.filter((s) => s.subject === CLOUD_CONNECT_SUBJECT),
    ]) {
      if (
        !proofKeyThumbprint ||
        !client?.signInId ||
        (target.proofKeyThumbprint && target.proofKeyThumbprint !== proofKeyThumbprint) ||
        (target.signInId && target.signInId !== client.signInId) ||
        (target.environmentId && target.environmentId !== client.environmentId) ||
        (!target.environmentId && !target.signInId && !target.proofKeyThumbprint)
      )
        continue;
      const signInId = client.signInId;
      matches.set(JSON.stringify([proofKeyThumbprint, signInId]), {
        ...target,
        proofKeyThumbprint,
        signInId,
      });
    }
  }
  // Never combine a key from one snapshot with a session from another.
  return matches.size === 1 ? [...matches.values()][0]! : target;
}

const PendingSignOut = Schema.Struct({
  target: Target,
  delivery: Schema.Literals(["unsent", "unverified", "accepted"]),
  version: Schema.optionalKey(Schema.Number),
  hosts: Schema.Array(
    Schema.Struct({
      environmentId: EnvironmentId,
      status: Schema.Literals([
        "pending",
        "failed",
        "offline",
        "permission",
        "outdated",
        "unknown",
      ]),
    }),
  ),
  clerk: Schema.Literals(["pending", "failed", "ended"]),
  link: Schema.Literals(["pending", "failed", "removed", "replaced", "unverified", "skip"]),
  cleanup: Schema.Literals(["pending", "failed", "account", "account-failed", "done", "skip"]),
});
export type PendingSignOut = typeof PendingSignOut.Type;
const decodePending = Schema.decodeUnknownSync(Schema.fromJsonString(Schema.Array(PendingSignOut)));
const keyOf = ({ target }: Pick<PendingSignOut, "target">) =>
  JSON.stringify([target.proofKeyThumbprint, target.signInId, target.environmentId]);

interface SignOutSession {
  readonly userId: string;
  readonly submit: (request: ConnectRevocationSubmission) => Promise<ConnectRevocationProgress>;
  readonly revoke: (signInId: string) => Promise<ClerkSessionRevocationResult>;
  readonly remove: (environmentId: EnvironmentId) => Promise<void>;
}
interface Start<THost> {
  readonly userId: string;
  readonly target: Target;
  readonly hosts: ReadonlyArray<ConnectSignOutHostCandidate<THost>>;
  readonly apply?: (host: THost, target: ConnectRevocationTarget) => Promise<boolean>;
  readonly removeLink?: boolean;
  readonly own?: boolean;
}
function hostStatus(host: ConnectSignOutHostCandidate) {
  if (!host.isConnected) return "offline";
  if (!host.canWriteAccessAndSettings) return "permission";
  if (!host.snapshot) return "unknown";
  if (host.snapshot.connectRevocationVersion !== 1) return "outdated";
  return "pending";
}

function finished(job: PendingSignOut) {
  return (
    job.delivery === "accepted" &&
    !job.hosts.length &&
    job.clerk === "ended" &&
    (job.link === "skip" || job.link === "removed" || job.link === "replaced") &&
    (job.cleanup === "skip" || job.cleanup === "done")
  );
}

/** The account owns the journal. No credential or display name is persisted. */
export function makeConnectSignOutQueue(storage: {
  readonly read: (userId: string) => string | null;
  readonly write: (userId: string, value: string) => void;
  readonly changed?: (jobs: ReadonlyArray<PendingSignOut>) => void;
}) {
  let active: SignOutSession | null = null;
  let jobs: ReadonlyArray<PendingSignOut> = [];
  const flights = new Map<string, Promise<PendingSignOut | null>>();
  const publish = (next: ReadonlyArray<PendingSignOut>) => {
    jobs = next;
    storage.changed?.(jobs);
  };
  function read(userId: string) {
    const stored = storage.read(userId);
    return stored ? decodePending(stored) : [];
  }
  const save = (
    userId: string,
    job: PendingSignOut,
    hosts?: ReadonlyArray<ConnectSignOutHostCandidate>,
  ) => {
    const id = keyOf(job);
    const next = read(userId).filter((existing) => {
      if (keyOf(existing) === id) return false;
      // Only fresh same-account evidence can supersede an unresolved request.
      if (
        !hosts ||
        !isTarget(job.target) ||
        isTarget(existing.target) ||
        (existing.link !== "skip" && job.link === "skip") ||
        (existing.cleanup === "account" && job.cleanup !== "account")
      )
        return true;
      return keyOf({ target: resolveLogin(existing.target, hosts) }) !== id;
    });
    if (!finished(job)) next.push(job);
    storage.write(userId, JSON.stringify(next));
    if (active?.userId === userId) publish(next);
  };

  async function execute<THost>(
    session: SignOutSession,
    job: PendingSignOut,
    input?: Start<THost>,
  ) {
    const { target } = job;
    if (!isTarget(target)) return job;
    const hosts = input?.hosts ?? [];
    const submit = session
      .submit({
        userId: session.userId,
        target,
        expectedHosts: job.hosts.map((host) => host.environmentId),
        ...(job.link !== "skip" && { removeLink: true as const }),
      })
      .catch(() => null);
    const clerk =
      job.clerk === "ended" || input?.own
        ? null
        : session.revoke(target.signInId).catch(() => "failed" as const);
    const failures = new Set<EnvironmentId>();
    // Direct delivery accelerates a reachable host. Only its signed-in relay check can confirm it.
    await Promise.all(
      hosts.map(async (host) => {
        if (!input?.apply || hostStatus(host) !== "pending" || active !== session) return;
        if (!(await input.apply(host.host, target).catch(() => false)))
          failures.add(host.environmentId);
      }),
    );
    const [receipt, result] = await Promise.all([submit, clerk]);
    if (active !== session) return job;
    const valid =
      isProgress(receipt) &&
      receipt.userId === session.userId &&
      (job.version === undefined || receipt.version === job.version);
    const pending = valid
      ? [
          ...receipt.pending,
          ...receipt.unverifiedHosts.map((environmentId) => ({
            environmentId,
            status: "unknown" as const,
          })),
        ]
      : job.hosts;
    const link =
      job.link === "skip" ? job.link : valid ? (receipt.linkStatus ?? "unverified") : job.link;
    const next: PendingSignOut = {
      ...job,
      link,
      delivery:
        valid && !receipt.unverifiedHosts.length
          ? "accepted"
          : receipt !== null
            ? "unverified"
            : job.delivery,
      ...(valid && { version: receipt.version }),
      clerk: result === null ? job.clerk : result === "failed" ? "failed" : "ended",
      hosts: pending.map(({ environmentId, status }) => {
        const host = hosts.find((h) => h.environmentId === environmentId);
        const previous = job.hosts.find((h) => h.environmentId === environmentId);
        return {
          environmentId,
          status:
            status === "failed" || failures.has(environmentId)
              ? "failed"
              : host
                ? hostStatus(host)
                : (previous?.status ?? status),
        };
      }),
    };
    save(session.userId, next);
    if (
      valid &&
      target.environmentId &&
      (next.cleanup === "pending" || next.cleanup === "failed") &&
      (link === "removed" || link === "replaced")
    ) {
      const cleanup =
        link === "replaced"
          ? "skip"
          : await session.remove(target.environmentId).then(
              () => "done" as const,
              () => "failed" as const,
            );
      if (active !== session) return next;
      const cleaned: PendingSignOut = { ...next, cleanup };
      save(session.userId, cleaned);
      return finished(cleaned) ? null : cleaned;
    }
    return finished(next) ? null : next;
  }
  function run<THost>(session: SignOutSession, job: PendingSignOut, input?: Start<THost>) {
    const id = keyOf(job);
    const pending = flights.get(id);
    if (pending) return pending;
    const promise = execute(session, job, input).finally(() => {
      if (flights.get(id) === promise) flights.delete(id);
    });
    flights.set(id, promise);
    return promise;
  }
  function enqueue<THost>(input: Start<THost>) {
    const hosts = selectSameAccountConnectHosts({
      candidates: input.hosts,
      targetEnvironmentId: input.target.environmentId ?? null,
    });
    const target = resolveLogin(input.target, hosts);
    const fresh: PendingSignOut = {
      target,
      delivery: isTarget(target) ? "unsent" : "unverified",
      clerk: "pending",
      link: input.removeLink ? "pending" : "skip",
      cleanup: input.own ? "account" : input.removeLink ? "pending" : "skip",
      hosts: hosts.map((host) => ({ environmentId: host.environmentId, status: hostStatus(host) })),
    };
    const job = read(input.userId).find((j) => keyOf(j) === keyOf(fresh)) ?? fresh;
    save(input.userId, job, hosts);
    return { job, hosts };
  }
  return {
    activate(session: SignOutSession | null) {
      active = null;
      flights.clear();
      publish([]);
      if (!session) return;
      const restored = read(session.userId);
      active = session;
      publish(restored);
    },
    pending: () => jobs,
    async start<THost>(input: Start<THost>) {
      const session = active;
      if (!session || session.userId !== input.userId) throw new Error("The sign-in has changed.");
      const { job, hosts } = enqueue(input);
      return run(session, job, { ...input, hosts });
    },
    remember(userId: string, target: Target) {
      enqueue({ userId, target, hosts: [], own: true });
    },
    async retry(evidence?: Pick<Start<unknown>, "userId" | "hosts">) {
      const session = active;
      if (!session || (evidence && evidence.userId !== session.userId)) return;
      for (const job of jobs) {
        if (session !== active) return;
        if (isTarget(job.target)) {
          await run(session, job);
          continue;
        }
        // Only an explicit retry can resolve a partial login from fresh same-account snapshots.
        if (!evidence) continue;
        const hosts = selectSameAccountConnectHosts({
          candidates: evidence.hosts,
          targetEnvironmentId: job.target.environmentId ?? null,
        });
        const target = resolveLogin(job.target, hosts);
        if (!isTarget(target)) continue;
        const resolved = read(session.userId).find(
          (existing) => keyOf(existing) === keyOf({ target }),
        ) ?? { ...job, target, delivery: "unsent" as const };
        save(session.userId, resolved, hosts);
        await run(session, resolved);
      }
    },
    needsCleanup(userId: string) {
      return read(userId).some(
        (job) => job.cleanup === "account" || job.cleanup === "account-failed",
      );
    },
    cleaned(userId: string, ok: boolean) {
      for (const job of read(userId)) {
        if (job.cleanup === "account" || job.cleanup === "account-failed")
          save(userId, { ...job, cleanup: ok ? "done" : "account-failed" });
      }
    },
    ended(userId: string, signInId: string) {
      for (const job of read(userId)) {
        if (job.target.signInId === signInId) save(userId, { ...job, clerk: "ended" });
      }
      return read(userId).find((j) => j.target.signInId === signInId) ?? null;
    },
  };
}
