/**
 * [INPUT]: ManagedEndpointProvider, the allocations' deprovision claim, the relay database with the account lock, the tunnel release queue the jobs ride on, and Billing for the report of a trial start.
 * [OUTPUT]: The remote-control-off cleanup job schema, the sender of Bottega's jobs on the release queue, the one guarded teardown of a tunnel that a computer no longer serves, and the queue consumer's handling of the cleanup job and of the trial start job.
 * [POS]: Bottega Connect remote control: the tunnel teardown that a turn-off, a withdrawn swap, and a link refused at its commit all use.
 * [PROTOCOL]: Update this header when making changes.
 */
import type * as Cloudflare from "@alchemy.run/cloudflare";
import { and, eq, isNull } from "drizzle-orm";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import * as RelayDb from "../db.ts";
import { Billing, TrialStartJob } from "./billing/Billing.ts";
import * as ManagedEndpointAllocations from "../environments/ManagedEndpointAllocations.ts";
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
    /** Work that follows a response: a tunnel teardown, or the report of a trial's start. */
    readonly send: (
      job: RemoteControlCleanupJob | TrialStartJob,
      options?: { readonly delaySeconds?: number | undefined },
    ) => Effect.Effect<void, Cloudflare.Queues.SendError>;
  }
>()("t3code-relay/bottega/remoteControlCleanupQueue/RemoteControlCleanupQueueSender") {}

/** Splits a release-queue message body into the cleanup job it carries, if it is one. */
export const decodeCleanupJob = Schema.decodeUnknownOption(RemoteControlCleanupJob);
const decodeTrialStartJob = Schema.decodeUnknownOption(TrialStartJob);

/** "in-use": the computer's committed link is on. "lost": the allocation changed, or another teardown has it. */
export type TunnelRemoval = "removed" | "in-use" | "lost";

/**
 * The one teardown of a tunnel its computer no longer serves. `target` pins the allocation,
 * so a newer attempt keeps its tunnel. The claim is taken under the account lock with the
 * read of the link, so a link commit and a teardown cannot cross. `refusal` runs under that
 * lock before the claim; what it answers ends the teardown with nothing claimed.
 */
export const removeTunnelNobodyUses = Effect.fn("relay.bottega.remove_tunnel_nobody_uses")(
  function* <Refusal = never, E = never, R = never>(
    target: ManagedEndpointProvider.ManagedEndpointDeprovisionTarget,
    refusal?: Effect.Effect<Refusal | null, E, R>,
  ) {
    const db = yield* RelayDb.RelayDb;
    const allocations = yield* ManagedEndpointAllocations.ManagedEndpointAllocations;
    const managedEndpointProvider = yield* ManagedEndpointProvider.ManagedEndpointProvider;
    const owner = { userId: target.userId, environmentId: target.environmentId };

    const claim = Effect.gen(function* () {
      yield* db.execute(accountLock(owner.userId));
      const refused = refusal === undefined ? null : yield* refusal;
      if (refused !== null) return { refused } as const;
      const linksOn = yield* db
        .select({ environmentId: relayEnvironmentLinks.environmentId })
        .from(relayEnvironmentLinks)
        .where(
          and(
            eq(relayEnvironmentLinks.userId, owner.userId),
            eq(relayEnvironmentLinks.environmentId, owner.environmentId),
            isNull(relayEnvironmentLinks.revokedAt),
            eq(relayEnvironmentLinks.managedTunnelsEnabled, true),
          ),
        )
        .limit(1);
      if (linksOn.length > 0) return "in-use" as const;
      return yield* allocations.claimDeprovision({
        ...owner,
        generation: target.generation,
        expectedUpdatedAt: target.updatedAt,
      });
    });
    const claimed = yield* db.$client.withTransaction(claim).pipe(
      Effect.mapError(
        (cause) =>
          new ManagedEndpointProvider.ManagedEndpointDeprovisioningFailed({
            ...owner,
            stage: "claim-deprovision",
            cause,
          }),
      ),
    );
    if (claimed === "in-use") return "in-use" satisfies TunnelRemoval;
    if (claimed === null) return "lost" satisfies TunnelRemoval;
    if (typeof claimed !== "number") return claimed;
    // The provider claims once more from the generation this claim left. A reservation in
    // between moves it, and then nothing is deleted.
    const removed = yield* managedEndpointProvider.deprovision({
      ...owner,
      target: { ...target, generation: claimed },
      forceDisconnect: true,
      expectedUpdatedAt: target.updatedAt,
    });
    return (removed ? "removed" : "lost") satisfies TunnelRemoval;
  },
);

/** The cleanup job of a turn-off or a withdrawn swap: the allocation it pinned by updatedAt, if it is still that one. */
export const processRemoteControlOffCleanup = Effect.fn("relay.bottega.remote_control_off_cleanup")(
  function* (input: {
    readonly userId: string;
    readonly environmentId: string;
    readonly allocationUpdatedAt: string;
  }) {
    const managedEndpointProvider = yield* ManagedEndpointProvider.ManagedEndpointProvider;
    const target = yield* managedEndpointProvider.prepareDeprovision({
      userId: input.userId,
      environmentId: input.environmentId,
    });
    if (target === null || target.updatedAt !== input.allocationUpdatedAt) return;
    yield* removeTunnelNobodyUses(target);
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
    // The report of a trial's start touches no tunnel. It is done once here; a report the
    // billing service did not accept stays recorded, and the cron sends it again.
    const trialStart = decodeTrialStartJob(message.body);
    if (trialStart._tag === "Some") {
      yield* Billing.use((billing) => billing.reportTrialStart(trialStart.value.userId));
      message.ack();
      return "handled";
    }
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
