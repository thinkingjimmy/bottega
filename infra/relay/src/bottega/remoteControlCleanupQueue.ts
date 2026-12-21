/**
 * [INPUT]: ManagedEndpointProvider, the relay database with the account lock, and the tunnel release queue the job rides on.
 * [OUTPUT]: The remote-control-off cleanup job schema, its sender, the one guarded teardown of a tunnel that a computer no longer serves, and the queue consumer's handling of the job.
 * [POS]: Bottega Connect remote control: the tunnel teardown that a turn-off, a withdrawn swap, and a link refused at its commit all use.
 * [PROTOCOL]: Update this header when making changes.
 */
import type * as Cloudflare from "@alchemy.run/cloudflare";
import { and, eq, isNull } from "drizzle-orm";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import * as RelayDb from "../db.ts";
import * as ManagedEndpointProvider from "../environments/ManagedEndpointProvider.ts";
import { accountLock } from "../environments/ManagedTunnelLimits.ts";
import { relayEnvironmentLinks } from "../persistence/schema.ts";

// The same pause the release jobs use: a 429 pauses every Cloudflare call for up to two minutes.
const RATE_LIMITED_RETRY_DELAY_SECONDS = 120;

/** One turn-off whose tunnel teardown happens after the request answered. Rides the tunnel release queue. */
export const RemoteControlCleanupJob = Schema.Struct({
  kind: Schema.Literal("remote_control_off"),
  userId: Schema.String,
  environmentId: Schema.String,
  // The allocation the turn-off withdrew, pinned by its updatedAt at the instant the link was
  // committed off: the job reads the generation only when it runs, after a reservation may have
  // moved it, so the pin is what an in-flight turn-on cannot hide behind. Nothing re-pins.
  allocationUpdatedAt: Schema.String,
});
export type RemoteControlCleanupJob = typeof RemoteControlCleanupJob.Type;

/** The notice travels through the tunnel, so the teardown waits until it had its chance. */
export const REMOTE_CONTROL_CLEANUP_DELAY_SECONDS = 3;
export class RemoteControlCleanupQueueSender extends Context.Service<
  RemoteControlCleanupQueueSender,
  {
    readonly send: (
      job: RemoteControlCleanupJob,
      options?: { readonly delaySeconds?: number | undefined },
    ) => Effect.Effect<void, Cloudflare.Queues.SendError>;
  }
>()("t3code-relay/bottega/remoteControlCleanupQueue/RemoteControlCleanupQueueSender") {}

/** Splits a release-queue message body into the cleanup job it carries, if it is one. */
export const decodeCleanupJob = Schema.decodeUnknownOption(RemoteControlCleanupJob);

/**
 * The one teardown of a tunnel its computer no longer serves. It deletes only the allocation
 * the pin names, and never while the computer's committed link is on; the account lock makes
 * that read wait for a link commit in flight. `target` is the allocation as a refused link
 * attempt's provisioning left it, which pins the generation too.
 */
export const processRemoteControlOffCleanup = Effect.fn("relay.bottega.remote_control_off_cleanup")(
  function* (input: {
    readonly userId: string;
    readonly environmentId: string;
    readonly allocationUpdatedAt: string;
    readonly target?: ManagedEndpointProvider.ManagedEndpointDeprovisionTarget | undefined;
  }) {
    const db = yield* RelayDb.RelayDb;
    const managedEndpointProvider = yield* ManagedEndpointProvider.ManagedEndpointProvider;
    const owner = { userId: input.userId, environmentId: input.environmentId };

    const target = input.target ?? (yield* managedEndpointProvider.prepareDeprovision(owner));
    if (target === null) return;
    if (target.updatedAt !== input.allocationUpdatedAt) return;
    const linksOn = yield* db.$client
      .withTransaction(
        Effect.andThen(
          db.execute(accountLock(input.userId)),
          db
            .select({ environmentId: relayEnvironmentLinks.environmentId })
            .from(relayEnvironmentLinks)
            .where(
              and(
                eq(relayEnvironmentLinks.userId, input.userId),
                eq(relayEnvironmentLinks.environmentId, input.environmentId),
                isNull(relayEnvironmentLinks.revokedAt),
                eq(relayEnvironmentLinks.managedTunnelsEnabled, true),
              ),
            )
            .limit(1),
        ),
      )
      .pipe(
        Effect.mapError(
          (cause) =>
            new ManagedEndpointProvider.ManagedEndpointDeprovisioningFailed({
              ...owner,
              stage: "claim-deprovision",
              cause,
            }),
        ),
      );
    if (linksOn.length > 0) return;
    yield* managedEndpointProvider.deprovision({
      ...owner,
      target,
      forceDisconnect: true,
      // The pin inside the claim's WHERE: a turn-on between the read above and the claim cannot
      // be torn down either — the claim simply finds no row and the answer is false.
      expectedUpdatedAt: input.allocationUpdatedAt,
    });
  },
);

/**
 * The queue consumer's end of the cleanup job: decode, run, and make the ack/retry decision.
 * `rateLimited` is the batch-wide 429 flag — while it stands, the message only waits longer.
 * The result lets the caller keep its own counters: "failed" and "rate-limited" both mean the
 * cleanup itself failed; "rate-limited" is the 429 case the batch flag must remember.
 */
export const handleCleanupMessage = Effect.fn("relay.bottega.remote_control_off_cleanup_message")(
  function* (
    message: Cloudflare.Queues.Message<unknown>,
    options: { readonly rateLimited: boolean },
  ) {
    const job = decodeCleanupJob(message.body);
    if (job._tag === "None") return "not-a-cleanup";
    if (options.rateLimited) {
      message.retry({ delaySeconds: RATE_LIMITED_RETRY_DELAY_SECONDS });
      return "handled";
    }
    const result = yield* processRemoteControlOffCleanup(job.value).pipe(Effect.result);
    if (result._tag === "Success") {
      message.ack();
      return "handled";
    }
    const limited = ManagedEndpointProvider.isCloudflareRateLimited(result.failure);
    // The pin survives the failed attempt — claims do not write updatedAt — so the queue's own
    // redelivery of this same message is the retry, bounded by the queue's maxRetries.
    message.retry(limited ? { delaySeconds: RATE_LIMITED_RETRY_DELAY_SECONDS } : undefined);
    yield* Effect.logWarning("Failed to clean up a remote-control-off tunnel", {
      environmentId: job.value.environmentId,
      cause: result.failure,
    });
    return limited ? "rate-limited" : "failed";
  },
);
