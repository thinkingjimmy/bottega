/**
 * [INPUT]: EnvironmentLinks, EnvironmentConnector, the cleanup queue sender, the relay database, and the relay mint signer.
 * [OUTPUT]: turnOffRemoteControl and the signed check-state notification behind EnvironmentConnector.notifyStateChanged.
 * [POS]: Bottega Connect remote control: another device of the account turns one computer's remote control off while its link and credential stay.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { EnvironmentId } from "@t3tools/contracts";
import { RelayCloudEnvironmentHealthProofPayload } from "@t3tools/contracts/relay";
import { RELAY_HEALTH_REQUEST_TYP, type RelayJwtError } from "@t3tools/shared/relayJwt";
import type { makeEnvironmentHttpApiClient } from "@t3tools/client-runtime/rpc";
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

type MakeEnvironmentClientEffect = ReturnType<typeof makeEnvironmentHttpApiClient>;
type EnvironmentApiClient =
  MakeEnvironmentClientEffect extends Effect.Effect<infer Client, infer _E, infer _R>
    ? Client
    : never;
type MakeEnvironmentClientError =
  MakeEnvironmentClientEffect extends Effect.Effect<infer _A, infer E, infer _R> ? E : never;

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

/**
 * Commit first, answer right after: the computer is told and the teardown is queued
 * concurrently, so the request pays no Cloudflare call. A queue that refuses the job
 * runs the cleanup inline instead — a tunnel is never left without an owner. A repeated
 * request re-notifies and re-queues while a deprovision target is still there.
 */
export const turnOffRemoteControl = Effect.fn("relay.bottega.turn_off_remote_control")(
  function* (input: { readonly userId: string; readonly environmentId: string }) {
    const links = yield* EnvironmentLinks.EnvironmentLinks;
    const connector = yield* EnvironmentConnector.EnvironmentConnector;
    const cleanupQueue = yield* RemoteControlCleanupQueueSender;
    const db = yield* RelayDb.RelayDb;
    const owner = { userId: input.userId, environmentId: input.environmentId };

    const link = yield* links.getForUser(owner);
    if (link === null) {
      return { ok: false };
    }

    const notify = (httpBaseUrl: string) =>
      connector.notifyStateChanged({ ...owner, httpBaseUrl }).pipe(
        Effect.timeoutOption(NOTIFY_STATE_CHANGED_TIMEOUT),
        Effect.flatMap((notified) =>
          Option.isNone(notified) || !notified.value
            ? Effect.logWarning(
                "Could not notify the computer that its remote control was turned off",
                { environmentId: input.environmentId, timedOut: Option.isNone(notified) },
              )
            : Effect.void,
        ),
      );

    // The job is pinned to the allocation this turn-off withdraws by its updatedAt — even a
    // reservation moves it, so an in-flight turn-on cannot hide behind the pin — and it rides
    // with a delivery delay: the notice travels through the tunnel, so the tunnel must still be
    // there when the computer reads it. No target at turn-off means nothing to tear down.
    const notifyAndScheduleCleanup = Effect.fnUntraced(function* (
      httpBaseUrlForNotice: string,
      allocationUpdatedAt: string,
    ) {
      const enqueued = yield* Effect.all(
        [
          notify(httpBaseUrlForNotice),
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
      // A queue that refuses the job leaves the tunnel without an owner, so the request does
      // the cleanup itself, as before the queue existed — after the notice had its chance.
      yield* Effect.logWarning(
        "Remote control cleanup could not be queued; running it in the request",
        { userId: input.userId, environmentId: input.environmentId },
      );
      yield* processRemoteControlOffCleanup({ ...owner, allocationUpdatedAt });
    });

    if (link.endpoint.providerKind !== "cloudflare_tunnel") {
      // A repeated request commits nothing, so it enqueues nothing: the first job's pin is the
      // only one that may delete, and a turn-on in progress keeps the tunnel it is provisioning.
      // The computer is told again — its row still holds the old tunnel URL.
      yield* notify(link.endpoint.httpBaseUrl);
      return { ok: false };
    }

    const httpBaseUrl = link.endpoint.httpBaseUrl;

    // The pin is captured atomically with the commit itself: the allocation's updatedAt at this
    // instant is the one thing the job may ever delete. No allocation means nothing to tear down.
    const now = DateTime.formatIso(yield* DateTime.now);
    const committedRows = yield* db
      .update(relayEnvironmentLinks)
      .set({ managedTunnelsEnabled: false, endpointProviderKind: "manual", updatedAt: now })
      .where(
        and(
          eq(relayEnvironmentLinks.userId, input.userId),
          eq(relayEnvironmentLinks.environmentId, input.environmentId),
          isNull(relayEnvironmentLinks.revokedAt),
          eq(relayEnvironmentLinks.managedTunnelsEnabled, true),
        ),
      )
      .returning({
        environmentId: relayEnvironmentLinks.environmentId,
        allocationUpdatedAt: sql<string | null>`(
          select ${relayManagedEndpointAllocations.updatedAt}
          from ${relayManagedEndpointAllocations}
          where ${eq(relayManagedEndpointAllocations.userId, input.userId)}
            and ${eq(relayManagedEndpointAllocations.environmentId, input.environmentId)}
        )`,
      })
      .pipe(Effect.mapError((cause) => new RemoteControlPersistenceError({ ...owner, cause })));
    if (committedRows.length === 0) {
      return { ok: false };
    }

    const allocationUpdatedAt = committedRows[0]?.allocationUpdatedAt ?? null;
    if (allocationUpdatedAt !== null) {
      yield* notifyAndScheduleCleanup(httpBaseUrl, allocationUpdatedAt);
    } else {
      yield* notify(httpBaseUrl);
    }
    return { ok: true };
  },
);
