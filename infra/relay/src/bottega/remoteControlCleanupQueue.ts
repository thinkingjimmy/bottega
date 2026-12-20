/**
 * [INPUT]: ManagedEndpointProvider, EnvironmentLinks, and the tunnel release queue the job rides on.
 * [OUTPUT]: The remote-control-off cleanup job schema, its sender, and the cleanup the queue consumer runs.
 * [POS]: Bottega Connect remote control: the tunnel teardown a turn-off request no longer waits for.
 * [PROTOCOL]: Update this header when making changes.
 */
import type * as Cloudflare from "@alchemy.run/cloudflare";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import * as EnvironmentLinks from "../environments/EnvironmentLinks.ts";
import * as ManagedEndpointProvider from "../environments/ManagedEndpointProvider.ts";

// The same pause the release jobs use: a 429 pauses every Cloudflare call for up to two minutes.
const RATE_LIMITED_RETRY_DELAY_SECONDS = 120;

/** One turn-off whose tunnel teardown happens after the request answered. Rides the tunnel release queue. */
export const RemoteControlCleanupJob = Schema.Struct({
  kind: Schema.Literal("remote_control_off"),
  userId: Schema.String,
  environmentId: Schema.String,
  // The allocation the turn-off withdrew, pinned by its updatedAt at the instant the link was
  // committed off: a reservation that does not advance the generation still moves updatedAt, so
  // an in-flight turn-on cannot hide behind it. One pin for the job's whole life — nothing re-pins.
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
 * The teardown the repeated turn-off request ran inline before, pinned by updatedAt: a target
 * whose updatedAt moved belongs to someone else now, a link back on keeps its new tunnel, and a
 * false `deprovision` is a claim lost to a moved generation — nothing to retry. A reaper that
 * claimed and kept the tunnel leaves one the relay does not mint for; it or a repeated turn-off removes it.
 */
export const processRemoteControlOffCleanup = Effect.fn("relay.bottega.remote_control_off_cleanup")(
  function* (input: {
    readonly userId: string;
    readonly environmentId: string;
    readonly allocationUpdatedAt: string;
  }) {
    const links = yield* EnvironmentLinks.EnvironmentLinks;
    const managedEndpointProvider = yield* ManagedEndpointProvider.ManagedEndpointProvider;

    const target = yield* managedEndpointProvider.prepareDeprovision(input);
    if (target === null) return;
    if (target.updatedAt !== input.allocationUpdatedAt) return;
    const link = yield* links.getForUser(input);
    if (link !== null && link.endpoint.providerKind === "cloudflare_tunnel") return;
    yield* managedEndpointProvider.deprovision({
      userId: input.userId,
      environmentId: input.environmentId,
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
