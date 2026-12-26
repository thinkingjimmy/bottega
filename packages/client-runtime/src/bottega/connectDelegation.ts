/**
 * [INPUT]: Relay-discovered Connect environments, linkable machine lists, peer-link mint/link commands, and linked-thread connection/error inputs.
 * [OUTPUT]: Shared Bottega Connect same-account delegation eligibility checks, zero-code mint-and-link orchestration, Connect-specific error mapping, and linked-thread connection gating.
 * [POS]: Canonical Bottega Connect delegation logic shared across Web, Desktop, and Mobile so inherited files stay thin and consistent.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { AuthAccessSnapshot, AuthMcpClientAccess } from "@t3tools/contracts/auth";
import type { AuthSessionId, EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { PeerLinkRoutes } from "@t3tools/contracts/bottega";
import type { PeerLink, PeerLinkCreateInput, PeerLinkSummary } from "@t3tools/contracts/peerLink";
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import { isLocalLoopbackHost, isTailnetHost } from "@t3tools/shared/hostClassification";
import type * as DateTime from "effect/DateTime";
import * as Result from "effect/Result";
import { mSource, msg } from "gt-i18n";
import type { M } from "gt-i18n";

import { handoffLinkCandidates } from "../handoffRequest.ts";
import { linkRequestFailureMessage, type LinkableMachine } from "../linkRequest.ts";
import type { LinkedThreadFailure } from "../linkedThread.ts";
import type { RelayDiscoveredEnvironment } from "../relay/discovery.ts";
import { peerLinkHealth } from "../state/peerLinks.ts";
import { isAtomCommandInterrupted, squashAtomCommandFailure } from "../state/runtime.ts";

/** A receiver snapshot is for revocation. Only the sender can test this grant. */
export function delegationHealth(link: PeerLinkSummary, now: DateTime.Utc) {
  const health = peerLinkHealth(link, now);
  const authorization = link.authorization;
  const retryEnabled = !isHidden("connect-delegation-retry");
  const kind =
    health.kind === "expired"
      ? "expired"
      : authorization === "invalid" || authorization === "revoked" || authorization === "forbidden"
        ? authorization
        : authorization === "unresponsive" || authorization === "no_route"
          ? "unreachable"
          : authorization !== "verified"
            ? "unverified"
            : health.kind === "reachable"
              ? health.expiresInDays === null
                ? "ready"
                : "expiring"
              : health.kind;
  return {
    kind,
    expiresInDays: health.kind === "reachable" ? health.expiresInDays : null,
    revocationPending: link.previousRevoked === false,
    canRetry:
      retryEnabled &&
      (kind === "unreachable" ||
        kind === "unverified" ||
        kind === "forbidden" ||
        kind === "failing"),
    canRenew:
      (!retryEnabled && kind === "unverified") ||
      kind === "expired" ||
      kind === "expiring" ||
      kind === "invalid" ||
      kind === "revoked",
  } as const;
}

export function delegationIssueLabel(
  kind: "invalid" | "revoked" | "unverified" | "forbidden",
  m: M,
) {
  switch (kind) {
    case "invalid":
      return m(msg("Delegation authorization is invalid"));
    case "revoked":
      return m(msg("Delegation was revoked"));
    case "unverified":
      return m(msg("Cannot verify delegation right now"));
    case "forbidden":
      return m(msg("Insufficient permission to delegate"));
  }
}

export const previousGrantWarning = msg(
  "Previous access may still be active. Turn off delegation to revoke it.",
);

export interface SameAccountConnectScope {
  readonly connect: ReadonlyMap<string, RelayDiscoveredEnvironment>;
  /** The local primary host when it is verified to belong to the signed-in Connect account. */
  readonly primarySameAccountId?: EnvironmentId | null | undefined;
}

/**
 * Whether `environmentId` is verified to belong to the signed-in Bottega Connect account.
 * A same-account machine with additional direct/LAN routes is still present in `connect`,
 * while a saved direct-only machine from another account is excluded.
 */
export function isSameAccountConnectEnvironment(
  environmentId: EnvironmentId | null | undefined,
  scope: SameAccountConnectScope,
): boolean {
  if (environmentId === null || environmentId === undefined) return false;
  if (scope.connect.has(environmentId)) return true;
  return scope.primarySameAccountId != null && environmentId === scope.primarySameAccountId;
}

/** A current advertisement replaces only a managed address set. Saved client routes may be stale. */
export function delegationRouteUpdate(input: {
  sourceEnvironmentId: EnvironmentId;
  link: Pick<
    PeerLinkSummary,
    "environmentId" | "status" | "authorization" | "urls" | "candidateUrls" | "routeRevision"
  >;
  scope: SameAccountConnectScope;
  canManage: boolean;
  reportedUrls: readonly string[] | undefined;
}): PeerLinkRoutes | null {
  const { link, sourceEnvironmentId, scope, reportedUrls } = input;
  if (
    isHidden("connect-delegation-retry") ||
    !link.routeRevision ||
    !input.canManage ||
    !reportedUrls ||
    sourceEnvironmentId === link.environmentId ||
    link.status === "expired" ||
    link.authorization === "invalid" ||
    link.authorization === "revoked" ||
    !isSameAccountConnectEnvironment(sourceEnvironmentId, scope) ||
    !isSameAccountConnectEnvironment(link.environmentId, scope)
  )
    return null;
  const urls = new Set<string>();
  for (const url of reportedUrls) {
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      continue;
    }
    if (parsed.username || parsed.password || isLocalLoopbackHost(parsed.hostname)) continue;
    if (
      parsed.protocol === "https:" ||
      (parsed.protocol === "http:" && isTailnetHost(parsed.hostname))
    ) {
      urls.add(parsed.origin);
    }
  }
  const saved = new Set([...link.urls, ...(link.candidateUrls ?? [])]);
  if (urls.size === saved.size && [...urls].every((url) => saved.has(url))) return null;
  return { environmentId: link.environmentId, revision: link.routeRevision, urls: [...urls] };
}

/**
 * Filters linkable machines for Connect-only linking:
 * - Already-linked machines always remain visible so existing links can be used or revoked.
 * - New link creation requires both the source environment and target machine to belong to the
 *   signed-in Bottega Connect account when non-account pairing is hidden.
 */
export function filterLinkableMachinesForConnect<
  TMachine extends Pick<LinkableMachine, "environmentId" | "linked">,
>(input: {
  readonly sourceEnvironmentId: EnvironmentId | null | undefined;
  readonly machines: ReadonlyArray<TMachine>;
  readonly scope: SameAccountConnectScope;
}): ReadonlyArray<TMachine> {
  if (!isHidden("non-account-pairing")) return input.machines;
  const sourceAllowed = isSameAccountConnectEnvironment(input.sourceEnvironmentId, input.scope);
  return input.machines.filter(
    (machine) =>
      machine.linked ||
      (sourceAllowed && isSameAccountConnectEnvironment(machine.environmentId, input.scope)),
  );
}

/**
 * Online connected machines eligible for one-click "Link and move" from a thread on
 * `sourceEnvironmentId`. When non-account pairing is hidden, both source and target must belong
 * to the signed-in Connect account so direct-only machines from other accounts never receive a
 * link or unpublished thread changes.
 */
export function connectHandoffLinkCandidates(input: {
  readonly sourceEnvironmentId: EnvironmentId;
  readonly machines: ReadonlyArray<LinkableMachine>;
  readonly scope: SameAccountConnectScope;
}): ReadonlyArray<LinkableMachine> {
  const candidates = handoffLinkCandidates(input.machines);
  if (!isHidden("non-account-pairing")) return candidates;
  if (!isSameAccountConnectEnvironment(input.sourceEnvironmentId, input.scope)) return [];
  return candidates.filter((machine) =>
    isSameAccountConnectEnvironment(machine.environmentId, input.scope),
  );
}

const hasPairingCodeErrorReason = (
  failure: unknown,
): failure is { readonly _tag: "PeerPairingCodeError"; readonly reason: string } =>
  typeof failure === "object" &&
  failure !== null &&
  "_tag" in failure &&
  failure._tag === "PeerPairingCodeError" &&
  "reason" in failure &&
  typeof failure.reason === "string";

/**
 * Whether a failed automatic pairing-code mint should fall back to manual code entry.
 * When non-account pairing hides the manual code field, keeping `mintFailed` false preserves
 * automatic retry instead of locking out submission.
 */
export function shouldFallbackToManualCodeAfterMintFailure(): boolean {
  return !isHidden("non-account-pairing");
}

/**
 * Translates link / mint errors for Connect-only clients so transient or permission mint failures
 * surface Connect-specific recovery instructions instead of asking users to paste pairing codes.
 */
export function connectLinkFailureMessage(failure: unknown, resolve: M = mSource): string {
  if (isHidden("non-account-pairing") && hasPairingCodeErrorReason(failure)) {
    return failure.reason === "not_allowed"
      ? resolve(
          msg(
            "Your account session on that computer cannot set up agent delegation. Sign in again in Settings → Connect, then try again.",
          ),
        )
      : resolve(
          msg(
            "Could not authorize that computer right now. Make sure it is online in Settings → Connect and try again.",
          ),
        );
  }
  return linkRequestFailureMessage(failure, resolve);
}

/**
 * Maps a `rejected` linked-thread error into Connect / organization-policy recovery copy when
 * upstream's standalone Environments and Labs screens are hidden.
 */
export function resolveConnectLinkedThreadRejectedFailure(input: {
  readonly label: string;
  readonly serverMessage: string;
  readonly retryable: boolean;
  readonly resolve?: M;
}): LinkedThreadFailure {
  const resolve = input.resolve ?? mSource;
  const { label, serverMessage, retryable } = input;
  if (!isHidden("environments-page")) {
    return {
      title: resolve(msg`${{ label }} refused the read`),
      detail: serverMessage,
      retryable,
    };
  }
  const normalized = serverMessage.toLowerCase();
  if (
    normalized.includes("linked environments turned off") ||
    normalized.includes("settings → labs") ||
    normalized.includes("settings -> labs")
  ) {
    return {
      title: resolve(msg`Agent delegation is off on ${{ label }}`),
      detail: resolve(
        msg`Update Bottega on ${{ label }} or check your organization policy in Settings → Connect.`,
      ),
      retryable,
    };
  }
  if (normalized.includes("refused the read") && normalized.includes("link")) {
    return {
      title: resolve(msg`${{ label }} refused the read`),
      detail: resolve(
        msg`Agent delegation may have been turned off on ${{ label }}. Turn it back on in Settings → Connect.`,
      ),
      retryable,
    };
  }
  return {
    title: resolve(msg`${{ label }} refused the read`),
    detail: serverMessage,
    retryable,
  };
}

/**
 * Gates opening/connecting to a linked thread's environment before requesting any direct client
 * pairing code. When non-account pairing is hidden, clients either use an already-connected
 * Connect registration or route to Connect while retaining the read-only view.
 */
export function resolveConnectLinkedThreadGate(input: {
  readonly environment:
    | {
        readonly enabled: boolean;
        readonly connected: boolean;
      }
    | null
    | undefined;
  readonly label: string;
}):
  | { readonly kind: "legacy-pairing" }
  | { readonly kind: "already-connected" }
  | { readonly kind: "route-to-connect"; readonly label: string } {
  if (!isHidden("non-account-pairing")) {
    return { kind: "legacy-pairing" };
  }
  if (input.environment?.connected === true) {
    return { kind: "already-connected" };
  }
  return { kind: "route-to-connect", label: input.label };
}

export type MintAndLinkPeerOutcome =
  | { readonly ok: true; readonly link: PeerLink }
  | {
      readonly ok: false;
      readonly interrupted: boolean;
      readonly failure: unknown;
    };

/**
 * Shared zero-code mint-and-link helper used across Connect settings, handoff dialogs/sheets, and
 * timeline handoff cards.
 */
export async function mintAndLinkPeer(input: {
  readonly sourceEnvironmentId: EnvironmentId;
  readonly targetEnvironmentId: EnvironmentId;
  readonly targetLabel: string;
  readonly urls: ReadonlyArray<string>;
  readonly access: AuthMcpClientAccess;
  readonly mintPairingCode: (
    environmentId: EnvironmentId,
    access: AuthMcpClientAccess,
  ) => Promise<Result.Result<string, unknown>>;
  readonly linkPeer: (payload: {
    readonly environmentId: EnvironmentId;
    readonly input: PeerLinkCreateInput;
  }) => Promise<
    | { readonly _tag: "Success"; readonly value: PeerLink }
    | { readonly _tag: "Failure"; readonly cause: unknown }
  >;
}): Promise<MintAndLinkPeerOutcome> {
  const [url, ...alternateUrls] = input.urls;
  if (url === undefined) {
    return { ok: false, interrupted: false, failure: null };
  }
  const minted = await input.mintPairingCode(input.targetEnvironmentId, input.access);
  if (Result.isFailure(minted)) {
    return { ok: false, interrupted: false, failure: minted.failure };
  }
  const linked = await input.linkPeer({
    environmentId: input.sourceEnvironmentId,
    input: {
      url,
      ...(alternateUrls.length === 0 ? {} : { alternateUrls }),
      pairingCode: minted.success,
      access: input.access,
      expectedEnvironmentId: input.targetEnvironmentId,
      expectedLabel: input.targetLabel,
    },
  });
  if (linked._tag === "Success") {
    return { ok: true, link: linked.value };
  }
  return {
    ok: false,
    interrupted: isAtomCommandInterrupted(linked as never),
    failure: squashAtomCommandFailure(linked as never),
  };
}

/** True when a host predates `/api/auth/peer-link-sessions/revoke` and answers with HTTP 404. */
function isUnsupportedPeerLinkRevokeEndpointError(error: unknown): boolean {
  const seen = new Set<unknown>();
  const stack: Array<unknown> = [error];
  while (stack.length > 0) {
    const current = stack.pop();
    if (!current || typeof current !== "object" || seen.has(current)) continue;
    seen.add(current);
    const candidate = current as {
      readonly status?: unknown;
      readonly response?: { readonly status?: unknown };
      readonly cause?: unknown;
      readonly error?: unknown;
    };
    if (candidate.status === 404 || candidate.response?.status === 404) return true;
    if (candidate.cause !== undefined) stack.push(candidate.cause);
    if (candidate.error !== undefined) stack.push(candidate.error);
  }
  return false;
}

/**
 * Extracts active incoming peer-link bot sessions from a host's AuthAccessSnapshot,
 * keyed by the linking computer's environmentId.
 */
export function extractIncomingPeerLinkSessionsFromSnapshot(
  snapshot: AuthAccessSnapshot | null | undefined,
): ReadonlyMap<EnvironmentId, ReadonlyArray<AuthSessionId>> {
  const byEnvironmentId = new Map<EnvironmentId, AuthSessionId[]>();
  if (!snapshot) return byEnvironmentId;
  for (const session of snapshot.clientSessions) {
    const meta = session.client;
    if (
      session.subject !== "mcp-client" ||
      meta.deviceType !== "bot" ||
      meta.environmentId === undefined
    ) {
      continue;
    }
    const envId = meta.environmentId;
    const existing = byEnvironmentId.get(envId);
    if (existing) existing.push(session.sessionId);
    else byEnvironmentId.set(envId, [session.sessionId]);
  }
  return byEnvironmentId;
}

/**
 * Counts active incoming bot sessions on a host that omit `client.environmentId`
 * (created by older hosts predating peer-link environment attribution).
 */
export function countUnattributedPeerLinkBotSessionsFromSnapshot(
  snapshot: AuthAccessSnapshot | null | undefined,
): number {
  if (!snapshot) return 0;
  let count = 0;
  for (const session of snapshot.clientSessions) {
    const meta = session.client;
    if (
      session.subject === "mcp-client" &&
      meta.deviceType === "bot" &&
      meta.environmentId === undefined
    ) {
      count += 1;
    }
  }
  return count;
}

export type ConnectPeerUnlinkOutcome =
  | { readonly ok: true; readonly removed: boolean; readonly endedThere: boolean }
  | { readonly ok: false; readonly interrupted: boolean };

export type PeerLinkReceiverRevokeStatus =
  | "confirmed"
  | "unattributed-remaining"
  | "confirmed-empty"
  | "unsupported-unconfirmed"
  | "failed";

/**
 * Revokes incoming peer-link bot sessions on `receiverEnvironmentId` for `sourceEnvironmentId`.
 * Falls back to individual `revokeClient` calls on HTTP 404 and preserves uncertainty when
 * unattributed legacy bot sessions remain without `client.environmentId`.
 */
export async function revokePeerLinkSessionsWithFallback(input: {
  readonly receiverEnvironmentId: EnvironmentId;
  readonly sourceEnvironmentId: EnvironmentId;
  readonly receiverSessionsLoaded: boolean;
  readonly fallbackSessionIds: ReadonlyArray<AuthSessionId>;
  readonly unattributedBotSessionCount?: number;
  readonly revokePeerLinkSessionsOnHost: (
    hostEnvironmentId: EnvironmentId,
    sourceEnvironmentId: EnvironmentId,
  ) => Promise<
    | { readonly ok: true; readonly unattributedRemaining?: number }
    | { readonly ok: false; readonly failure: unknown }
  >;
  readonly revokeClientSession: (
    hostEnvironmentId: EnvironmentId,
    sessionId: AuthSessionId,
  ) => Promise<boolean>;
}): Promise<PeerLinkReceiverRevokeStatus> {
  const serverRevoke = await input.revokePeerLinkSessionsOnHost(
    input.receiverEnvironmentId,
    input.sourceEnvironmentId,
  );
  if (serverRevoke.ok) {
    const remainingUnattributed =
      serverRevoke.unattributedRemaining ?? input.unattributedBotSessionCount;
    if (remainingUnattributed !== undefined && remainingUnattributed > 0) {
      return "unattributed-remaining";
    }
    return "confirmed";
  }
  if (!isUnsupportedPeerLinkRevokeEndpointError(serverRevoke.failure)) return "failed";
  const unattributedCount = input.unattributedBotSessionCount;
  if (input.fallbackSessionIds.length > 0) {
    for (const sessionId of input.fallbackSessionIds) {
      if (!(await input.revokeClientSession(input.receiverEnvironmentId, sessionId))) {
        return "failed";
      }
    }
    if (!input.receiverSessionsLoaded || unattributedCount === undefined || unattributedCount > 0) {
      return "unsupported-unconfirmed";
    }
    return "confirmed";
  }
  if (input.receiverSessionsLoaded && unattributedCount === 0) {
    return "confirmed-empty";
  }
  return "unsupported-unconfirmed";
}

/**
 * Decides whether receiver-side cleanup is confirmed after `revokePeerLinkSessionsWithFallback`.
 * Never lets `sourceEndedThere` suppress a failed receiver revoke or unrevoked remaining grants.
 */
export function isReceiverRevocationConfirmed(input: {
  readonly status: PeerLinkReceiverRevokeStatus;
  readonly sourceEndedThere: boolean;
  readonly sourceRemoved: boolean;
  readonly receiverSessionsLoaded: boolean;
  readonly fallbackSessionCount: number;
  readonly unattributedBotSessionCount?: number;
}): boolean {
  switch (input.status) {
    case "confirmed":
      return true;
    case "unattributed-remaining":
      return input.sourceEndedThere;
    case "confirmed-empty":
      return !input.sourceRemoved || input.sourceEndedThere;
    case "unsupported-unconfirmed":
      return (
        input.sourceEndedThere &&
        input.receiverSessionsLoaded &&
        input.fallbackSessionCount === 0 &&
        input.unattributedBotSessionCount !== undefined &&
        input.unattributedBotSessionCount <= 1
      );
    case "failed":
      return false;
  }
}
