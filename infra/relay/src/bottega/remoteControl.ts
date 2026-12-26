/**
 * [INPUT]: EnvironmentLinks, EnvironmentConnector, the cleanup queue sender, the relay database with the account lock, and the relay mint signer.
 * [OUTPUT]: turnOffRemoteControl, its two halves for a caller that owns the transaction (commitRemoteControlOff, finishRemoteControlOff), the commit's statement for a caller that holds the account lock (turnLinkOffUnderLock), the signed check-state and revocation notifications behind EnvironmentConnector.notifyStateChanged, and tellComputerToCheckState, which sends it to a tunnel address the caller holds.
 * [POS]: Bottega Connect remote control: another device of the account turns one computer's remote control off while its link and credential stay.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { EnvironmentConnectHttpClientApi } from "@t3tools/contracts/environmentConnectHttp";
import { RelayCloudEnvironmentHealthProofPayload } from "@t3tools/contracts/relay";
import { RELAY_HEALTH_REQUEST_TYP, type RelayJwtError } from "@t3tools/shared/relayJwt";
import type * as HttpApiClient from "effect/http-api/HttpApiClient";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import { and, eq, isNull, sql } from "drizzle-orm";

import * as RelayDb from "../db.ts";
import { relayEnvironmentLinks, relayManagedEndpointAllocations } from "../persistence/schema.ts";
import * as EnvironmentConnector from "../environments/EnvironmentConnector.ts";
import * as EnvironmentLinks from "../environments/EnvironmentLinks.ts";
import { accountLock } from "../environments/ManagedTunnelLimits.ts";
import {
  processRemoteControlOffCleanup,
  REMOTE_CONTROL_CLEANUP_DELAY_SECONDS,
  RemoteControlCleanupQueueSender,
} from "./remoteControlCleanupQueue.ts";

export class RemoteControlPersistenceError extends Schema.TaggedError<RemoteControlPersistenceError>()(
  "RemoteControlPersistenceError",
  {
    userId: Schema.String,
    environmentId: Schema.String,
    cause: Schema.Defect(),
  },
) {
  override get message(): string {
    return `Failed to commit remote control off for user '${this.userId}', environment '${this.environmentId}'`;
  }
}

/** A proven link whose endpoint is not relay-managed is a computer whose remote control is off. */
export const isRemoteControlOffLink = (input: {
  readonly link: EnvironmentLinks.RelayLinkedEnvironmentRecord | null;
  readonly environmentPublicKey: string;
}): boolean =>
  input.link !== null &&
  input.link.environmentPublicKey === input.environmentPublicKey &&
  input.link.endpoint.providerKind !== "cloudflare_tunnel";

type EnvironmentApiClient = HttpApiClient.ForApi<typeof EnvironmentConnectHttpClientApi>;
type MakeEnvironmentClientError = never;

/**
 * The signed health request with the check-state scope: the computer re-reads its
 * link state now instead of whenever its own recovery loop next runs. Every failure
 * collapses to a negative answer at the step that fails; the notification is best-effort.
 */
export const makeNotifyStateChanged = (deps: {
  readonly mint: {
    readonly sign: (input: {
      readonly typ: string;
      readonly payload: Readonly<Record<string, unknown>>;
    }) => Effect.Effect<string, RelayJwtError>;
  };
  readonly random: { readonly uuidV4: () => Effect.Effect<string> };
  readonly relayIssuer: string;
  readonly makeEnvironmentClient: (
    httpBaseUrl: string,
  ) => Effect.Effect<EnvironmentApiClient, MakeEnvironmentClientError>;
}) =>
  Effect.fn("relay.bottega.notify_state_changed")(function* (input: {
    readonly userId: string;
    readonly environmentId: string;
    readonly httpBaseUrl: string;
    readonly revocationVersion?: number;
  }) {
    const now = yield* DateTime.now;
    const expiresAt = DateTime.add(now, { minutes: 2 });
    const nonce = yield* deps.random.uuidV4();
    const jti = yield* deps.random.uuidV4();
    const payload = {
      iss: deps.relayIssuer,
      aud: `t3-env:${input.environmentId}`,
      sub: input.userId,
      jti,
      iat: Math.floor(now.epochMilliseconds / 1_000),
      exp: Math.floor(expiresAt.epochMilliseconds / 1_000),
      environmentId: input.environmentId as EnvironmentId,
      nonce,
      scope: ["environment:check-state" as const],
      ...(input.revocationVersion ? { revocationVersion: input.revocationVersion } : {}),
    } satisfies RelayCloudEnvironmentHealthProofPayload;
    const proof = yield* deps.mint
      .sign({ typ: RELAY_HEALTH_REQUEST_TYP, payload })
      .pipe(Effect.orElseSucceed(() => null));
    if (proof === null) return false;
    const environmentClient = yield* deps
      .makeEnvironmentClient(input.httpBaseUrl)
      .pipe(Effect.orElseSucceed(() => null));
    if (environmentClient === null) return false;
    return yield* environmentClient.connect.health({ payload: { proof } }).pipe(
      Effect.provideService(FetchHttpClient.RequestInit, { redirect: "manual" }),
      Effect.as(true),
      Effect.orElseSucceed(() => false),
    );
  });

const NOTIFY_STATE_CHANGED_TIMEOUT = Duration.seconds(2);

type Owner = { readonly userId: string; readonly environmentId: string };

/** What a committed turn-off leaves to do: where to tell the computer, and the allocation to tear down. */
export interface RemoteControlOffCommit {
  /** Null when the computer had no tunnel to be told through. */
  readonly httpBaseUrl: string | null;
  /** Null when the computer holds no allocation: nothing to tear down. */
  readonly allocationUpdatedAt: string | null;
}

/** The allocation's updatedAt, read in the statement that changes the computer's link. */
export const allocationUpdatedAtOf = (owner: Owner) => sql<string | null>`(
  select ${relayManagedEndpointAllocations.updatedAt}
  from ${relayManagedEndpointAllocations}
  where ${eq(relayManagedEndpointAllocations.userId, owner.userId)}
    and ${eq(relayManagedEndpointAllocations.environmentId, owner.environmentId)}
)`;

/**
 * The one statement that turns a computer off, for a caller that holds the account lock in
 * its transaction. The time is taken here, under the lock: a provisioning that waited for
 * the lock wrote the allocation earlier, so the link reads as withdrawn after it. The
 * allocation's updatedAt at this instant is the one thing the cleanup job may delete.
 */
export const turnLinkOffUnderLock = Effect.fnUntraced(function* (
  owner: Owner,
  expectedUpdatedAt?: string,
) {
  const db = yield* RelayDb.RelayDb;
  const now = DateTime.formatIso(yield* DateTime.now);
  const committedRows = yield* db
    .update(relayEnvironmentLinks)
    .set({ managedTunnelsEnabled: false, endpointProviderKind: "manual", updatedAt: now })
    .where(
      and(
        eq(relayEnvironmentLinks.userId, owner.userId),
        eq(relayEnvironmentLinks.environmentId, owner.environmentId),
        isNull(relayEnvironmentLinks.revokedAt),
        eq(relayEnvironmentLinks.managedTunnelsEnabled, true),
        expectedUpdatedAt === undefined
          ? undefined
          : eq(relayEnvironmentLinks.updatedAt, expectedUpdatedAt),
      ),
    )
    .returning({
      httpBaseUrl: relayEnvironmentLinks.endpointHttpBaseUrl,
      allocationUpdatedAt: allocationUpdatedAtOf(owner),
    });
  const committed = committedRows[0];
  return committed === undefined ? null : (committed satisfies RemoteControlOffCommit);
});

/**
 * The commit that turns a computer off, under the account lock, so it is serialized with a
 * turn-on and with every decision made under that lock. The lock covers the commit only.
 * Null: the computer was not on, or its link is not the one read (`expectedUpdatedAt`).
 */
export const commitRemoteControlOff = Effect.fnUntraced(function* (
  owner: Owner,
  expectedUpdatedAt?: string,
) {
  const db = yield* RelayDb.RelayDb;
  return yield* db.$client.withTransaction(
    Effect.andThen(
      db.execute(accountLock(owner.userId)),
      turnLinkOffUnderLock(owner, expectedUpdatedAt),
    ),
  );
});

/**
 * Tells a computer through its tunnel to re-read its state now. The tunnel's address is the
 * caller's: the link is not read, so a computer whose link was just turned off is still
 * reached. Best-effort: true when the computer answered, and a failure is only logged.
 */
export const tellComputerToCheckState = Effect.fnUntraced(function* (
  owner: Owner,
  httpBaseUrl: string,
) {
  const connector = yield* EnvironmentConnector.EnvironmentConnector;
  const notified = yield* connector
    .notifyStateChanged({ ...owner, httpBaseUrl })
    .pipe(Effect.timeoutOption(NOTIFY_STATE_CHANGED_TIMEOUT));
  const answered = Option.isSome(notified) && notified.value;
  if (!answered) {
    yield* Effect.logWarning("Could not tell the computer to check its state", {
      environmentId: owner.environmentId,
      timedOut: Option.isNone(notified),
    });
  }
  return answered;
});

/**
 * What follows a committed turn-off, outside its transaction. The notice and the queued
 * teardown run together; the job waits a moment, because the notice travels through the
 * tunnel it deletes. A queue that refuses the job runs the cleanup inline instead.
 */
export const finishRemoteControlOff = Effect.fnUntraced(function* (
  owner: Owner,
  committed: RemoteControlOffCommit,
) {
  const cleanupQueue = yield* RemoteControlCleanupQueueSender;
  const { allocationUpdatedAt, httpBaseUrl } = committed;
  const notify = httpBaseUrl === null ? Effect.void : tellComputerToCheckState(owner, httpBaseUrl);
  // The pin is the allocation's updatedAt at the commit: even a reservation moves it, so a
  // turn-on in flight cannot hide behind it.
  if (allocationUpdatedAt === null) {
    yield* notify;
    return;
  }
  const enqueued = yield* Effect.all(
    [
      notify,
      cleanupQueue
        .send(
          { kind: "remote_control_off", ...owner, allocationUpdatedAt },
          { delaySeconds: REMOTE_CONTROL_CLEANUP_DELAY_SECONDS },
        )
        .pipe(
          Effect.as(true),
          Effect.orElseSucceed(() => false),
        ),
    ],
    { concurrency: 2 },
  ).pipe(Effect.map(([, enqueued]) => enqueued));
  if (enqueued) return;
  // The request does the cleanup itself, as before the queue existed — after the notice had
  // its chance.
  yield* Effect.logWarning(
    "Remote control cleanup could not be queued; running it in the request",
    owner,
  );
  yield* processRemoteControlOffCleanup({ ...owner, allocationUpdatedAt });
});

/**
 * Commit first, answer right after. A repeated request commits nothing, so it enqueues
 * nothing: the first job's pin is the only one that may delete, and a turn-on in progress
 * keeps the tunnel it is provisioning. The computer is told again.
 */
export const turnOffRemoteControl = Effect.fn("relay.bottega.turn_off_remote_control")(function* (
  input: Owner,
) {
  const links = yield* EnvironmentLinks.EnvironmentLinks;
  const owner = { userId: input.userId, environmentId: input.environmentId };

  const link = yield* links.getForUser(owner);
  if (link === null) {
    return { ok: false };
  }
  if (link.endpoint.providerKind !== "cloudflare_tunnel") {
    // Its row still holds the old tunnel URL.
    yield* tellComputerToCheckState(owner, link.endpoint.httpBaseUrl);
    return { ok: false };
  }

  const committed = yield* commitRemoteControlOff(owner).pipe(
    Effect.mapError((cause) => new RemoteControlPersistenceError({ ...owner, cause })),
  );
  if (committed === null) {
    return { ok: false };
  }
  yield* finishRemoteControlOff(owner, committed);
  return { ok: true };
});
