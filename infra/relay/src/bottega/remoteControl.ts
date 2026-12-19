/**
 * [INPUT]: EnvironmentLinks, ManagedEndpointProvider, EnvironmentConnector, the relay database, and the relay mint signer.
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
import { and, eq, isNull } from "drizzle-orm";

import * as RelayDb from "../db.ts";
import { relayEnvironmentLinks } from "../persistence/schema.ts";
import * as EnvironmentConnector from "../environments/EnvironmentConnector.ts";
import * as EnvironmentLinks from "../environments/EnvironmentLinks.ts";
import * as ManagedEndpointProvider from "../environments/ManagedEndpointProvider.ts";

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

const NOTIFY_STATE_CHANGED_TIMEOUT = Duration.seconds(3);

/**
 * Commit first, then tell the computer, then delete: a teardown that errors fails the
 * request with the link already committed off, and a repeated request finishes what is
 * left — the relay no longer mints for the link either way.
 */
export const turnOffRemoteControl = Effect.fn("relay.bottega.turn_off_remote_control")(
  function* (input: { readonly userId: string; readonly environmentId: string }) {
    const links = yield* EnvironmentLinks.EnvironmentLinks;
    const connector = yield* EnvironmentConnector.EnvironmentConnector;
    const managedEndpointProvider = yield* ManagedEndpointProvider.ManagedEndpointProvider;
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

    if (link.endpoint.providerKind !== "cloudflare_tunnel") {
      // A repeated request finishes an incomplete teardown. The fresh target comes
      // first, then the link is re-read: a computer that turned remote control back
      // on in between keeps its new tunnel, as in unlinkEnvironmentRecord.
      const retryTarget = yield* managedEndpointProvider.prepareDeprovision(owner);
      if (retryTarget === null) {
        return { ok: false };
      }
      const currentLink = yield* links.getForUser(owner);
      if (currentLink === null || currentLink.endpoint.providerKind === "cloudflare_tunnel") {
        return { ok: false };
      }
      // The row still holds the old tunnel URL, so the computer can be told again.
      yield* notify(currentLink.endpoint.httpBaseUrl);
      const removed = yield* managedEndpointProvider.deprovision({
        ...owner,
        target: retryTarget,
        forceDisconnect: true,
      });
      return { ok: removed };
    }

    const httpBaseUrl = link.endpoint.httpBaseUrl;
    const target = yield* managedEndpointProvider.prepareDeprovision(owner);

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
      .returning({ environmentId: relayEnvironmentLinks.environmentId })
      .pipe(Effect.mapError((cause) => new RemoteControlPersistenceError({ ...owner, cause })));
    if (committedRows.length === 0) {
      return { ok: false };
    }

    yield* notify(httpBaseUrl);

    const deprovisioned = yield* managedEndpointProvider.deprovision({
      ...owner,
      target,
      forceDisconnect: true,
    });
    if (!deprovisioned) {
      // The claim lost a race once. Retry with a fresh target, but only while the
      // link is still off: a computer that already turned remote control back on
      // keeps its new tunnel.
      const retryTarget = yield* managedEndpointProvider.prepareDeprovision(owner);
      if (retryTarget !== null) {
        const currentLink = yield* links.getForUser(owner);
        if (currentLink !== null && currentLink.endpoint.providerKind !== "cloudflare_tunnel") {
          yield* managedEndpointProvider.deprovision({
            ...owner,
            target: retryTarget,
            forceDisconnect: true,
          });
        }
      }
    }
    return { ok: true };
  },
);
