/**
 * [INPUT]: The real relay runtime, fake Cloudflare, and in-memory Postgres.
 * [OUTPUT]: Proves turning off one computer's remote control keeps its link and credential while its tunnel, DNS record and remote access go, and that the account's place is free as soon as the link is off.
 * [POS]: Story coverage for Bottega Connect remote control (infra/relay/src/bottega/remoteControl.ts).
 * [PROTOCOL]: Update this header when making changes.
 */
import { describe, expect, it } from "@effect/vitest";
import { and, eq } from "drizzle-orm";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as TestClock from "effect/testing/TestClock";

import * as EnvironmentCredentials from "../src/environments/EnvironmentCredentials.ts";
import * as RelaySchema from "../src/persistence/schema.ts";
import * as Story from "../testkit/story/Story.ts";

const START = "2026-08-25T12:00:00.000Z";

const link = (user: Story.UserRef, host: Story.HostRef): ReadonlyArray<Story.StoryStep> => [
  Story.User.startLink(user),
  Story.ok(),
  Story.User.completeLink(user, host),
  Story.ok(),
];

const setLimit = (user: Story.UserRef, maxTunnels: number): Story.StoryStep =>
  Story.do(`limit ${maxTunnels} for ${user.userId}`, ({ ctx }) =>
    Effect.gen(function* () {
      const nowIso = DateTime.formatIso(yield* DateTime.now);
      yield* Effect.promise(() =>
        ctx.db
          .insert(RelaySchema.relayManagedTunnelLimits)
          .values({ userId: user.userId, maxTunnels, createdAt: nowIso, updatedAt: nowIso })
          .onConflictDoUpdate({
            target: RelaySchema.relayManagedTunnelLimits.userId,
            set: { maxTunnels, updatedAt: nowIso },
          }),
      );
    }),
  );

const inspectRows = (
  label: string,
  user: Story.UserRef,
  host: Story.HostRef,
  check: (rows: {
    readonly link: any;
    readonly allocation: any;
    readonly credentials: ReadonlyArray<any>;
  }) => void,
): Story.StoryStep =>
  Story.do(label, ({ ctx }) =>
    Effect.gen(function* () {
      const links = yield* Effect.promise(() =>
        ctx.db
          .select()
          .from(RelaySchema.relayEnvironmentLinks)
          .where(
            and(
              eq(RelaySchema.relayEnvironmentLinks.userId, user.userId),
              eq(RelaySchema.relayEnvironmentLinks.environmentId, host.id),
            ),
          ),
      );
      const allocations = yield* Effect.promise(() =>
        ctx.db
          .select()
          .from(RelaySchema.relayManagedEndpointAllocations)
          .where(
            and(
              eq(RelaySchema.relayManagedEndpointAllocations.userId, user.userId),
              eq(RelaySchema.relayManagedEndpointAllocations.environmentId, host.id),
            ),
          ),
      );
      const credentials = yield* Effect.promise(() =>
        ctx.db
          .select()
          .from(RelaySchema.relayEnvironmentCredentials)
          .where(eq(RelaySchema.relayEnvironmentCredentials.environmentId, host.id)),
      );
      const linkRow = links[0] ?? null;
      check({
        link: linkRow,
        allocation: allocations[0] ?? null,
        credentials,
      });
    }),
  );

interface HostRequestSeen {
  readonly path: string;
  readonly scope: unknown;
  readonly linkAlreadyOff: boolean;
  readonly tunnelStillThere: boolean;
}

const decodeJwtPayload = (token: string): Record<string, unknown> => {
  const part = token.split(".")[1] ?? "";
  const base64 = part.replace(/-/g, "+").replace(/_/g, "/");
  return JSON.parse(Buffer.from(base64, "base64").toString("utf8"));
};

const proofScope = (bodyText: string): unknown => {
  try {
    const proof = (JSON.parse(bodyText) as { readonly proof?: string }).proof ?? "";
    return decodeJwtPayload(proof)["scope"];
  } catch {
    return "undecodable";
  }
};

/** Records, for every relay request that reaches this host, the proof's scope and the relay state at that moment. */
const watchHost = (
  user: Story.UserRef,
  host: Story.HostRef,
  seen: Array<HostRequestSeen>,
): Story.StoryStep =>
  Story.do(`watch requests that reach ${host.id}`, (state) =>
    Effect.sync(() => {
      const linked = state.getLinkedHost(host);
      const original = state.ctx.http.hostResponders.get(linked.hostname);
      if (original === undefined) throw new Error(`${host.id} has no responder`);
      state.ctx.http.hostResponders.set(linked.hostname, (recorded, raw) =>
        Effect.gen(function* () {
          const scope = proofScope(recorded.bodyText || "{}");
          const rows = yield* Effect.promise(() =>
            state.ctx.db
              .select()
              .from(RelaySchema.relayEnvironmentLinks)
              .where(
                and(
                  eq(RelaySchema.relayEnvironmentLinks.userId, user.userId),
                  eq(RelaySchema.relayEnvironmentLinks.environmentId, host.id),
                ),
              ),
          );
          const row = rows[0] ?? null;
          const tunnel = linked.tunnelId ? state.ctx.cloudflare.tunnels.get(linked.tunnelId) : null;
          seen.push({
            path: new URL(recorded.url).pathname,
            scope,
            linkAlreadyOff: row !== null && row.endpointProviderKind !== "cloudflare_tunnel",
            tunnelStillThere: tunnel != null && !(tunnel as any).deletedAt,
          });
          return yield* original(recorded, raw);
        }),
      );
    }),
  );

const resetCredentialCaches: Story.StoryStep = Story.do("reset credential caches", () =>
  Effect.sync(() => EnvironmentCredentials.__resetCredentialCachesForTest()),
);

const expectRemoteControlOff = (res: Story.StoryResponse) => {
  expect(res.status).toBe(409);
  expect((res.body as any).code).toBe("remote_control_off");
};

describe("Remote control turned off from another device", () => {
  it.effect("the link and credential stay, the computer is told first, the tunnel goes", () => {
    const story = Story.make({
      name: "remote-control",
      startTime: START,
      config: { managedEndpointCleanupMode: "enabled" },
    });
    const user = Story.User.ref("user_rc");
    const stranger = Story.User.ref("user_rc_stranger");
    const hostA = Story.Host.ref("env-rc-a");
    const hostB = Story.Host.ref("env-rc-b");
    const hostC = Story.Host.ref("env-rc-c");
    const dpop = Story.Dpop.ref("rc-client");
    const seenByB: Array<HostRequestSeen> = [];
    let requestsBeforeSecondTurnOff = 0;
    let cloudflareCallsBeforeTurnOff = 0;

    return story(
      Story.User.exists(user),
      Story.User.exists(stranger),
      link(user, hostA),
      Story.Host.registerRecovery(hostA),
      Story.response("A registers recovery", (res) => expect(res.status).toBe(200)),
      Story.Host.respondWith(hostA, {}),
      link(user, hostB),
      Story.Host.registerRecovery(hostB),
      Story.response("B registers recovery", (res) => expect(res.status).toBe(200)),
      Story.Host.respondWith(hostB, {}),
      watchHost(user, hostB, seenByB),
      Story.Cloudflare.setConnections(hostB, 1),

      // Another account cannot turn B off, and B's live tunnel survives the attempt.
      Story.User.turnOffRemoteControl(stranger, hostB),
      Story.response("a stranger turns off B", (res) => {
        expect(res.status).toBe(200);
        expect((res.body as any).ok).toBe(false);
      }),
      Story.do("B's tunnel survives the stranger's attempt", (state) =>
        Effect.sync(() => {
          const linked = state.getLinkedHost(hostB);
          const tunnel = linked.tunnelId ? state.ctx.cloudflare.tunnels.get(linked.tunnelId) : null;
          expect(tunnel == null || Boolean((tunnel as any).deletedAt)).toBe(false);
        }),
      ),

      // 1. The account turns B's remote control off through the client endpoint while B's tunnel
      // is connected. The request answers after the commit: not one Cloudflare call is made on the
      // way, the tunnel and its allocation are still there, and the teardown waits on the queue.
      Story.do("count Cloudflare calls so far", (state) =>
        Effect.sync(() => {
          cloudflareCallsBeforeTurnOff = state.ctx.boundaryCalls.filter((line) =>
            line.startsWith("cloudflare"),
          ).length;
        }),
      ),
      Story.User.turnOffRemoteControl(user, hostB),
      Story.response("turn off B through the client endpoint", (res) => {
        expect(res.status).toBe(200);
        expect((res.body as any).ok).toBe(true);
      }),
      Story.do("the turn-off request made no Cloudflare call", (state) =>
        Effect.sync(() => {
          const during = state.ctx.boundaryCalls
            .slice(0)
            .filter((line) => line.startsWith("cloudflare")).length;
          expect(during - cloudflareCallsBeforeTurnOff).toBe(0);
        }),
      ),
      inspectRows("B right after the turn-off", user, hostB, (rows) => {
        expect(rows.link.revokedAt).toBeNull();
        expect(rows.link.managedTunnelsEnabled).toBe(false);
        expect(rows.link.endpointProviderKind).toBe("manual");
        expect(rows.allocation).not.toBeNull();
        expect(rows.credentials.filter((c) => c.revokedAt === null)).toHaveLength(1);
      }),
      Story.do("B's tunnel is still there before the queue drains", (state) =>
        Effect.sync(() => {
          const linked = state.getLinkedHost(hostB);
          const tunnel = linked.tunnelId ? state.ctx.cloudflare.tunnels.get(linked.tunnelId) : null;
          expect(tunnel == null || Boolean((tunnel as any).deletedAt)).toBe(false);
        }),
      ),
      Story.do("drain the tunnel release queue", (state) =>
        state.ctx.drainTunnelReleaseQueue().pipe(Effect.orDie),
      ),
      inspectRows("B after the cleanup", user, hostB, (rows) => {
        expect(rows.link.managedTunnelsEnabled).toBe(false);
        expect(rows.link.endpointProviderKind).toBe("manual");
        expect(rows.allocation).toBeNull();
      }),
      Story.do("B's tunnel and DNS record are gone", (state) =>
        Effect.sync(() => {
          const linked = state.getLinkedHost(hostB);
          const tunnel = linked.tunnelId ? state.ctx.cloudflare.tunnels.get(linked.tunnelId) : null;
          expect(tunnel == null || Boolean((tunnel as any).deletedAt)).toBe(true);
          const dnsForB = Array.from(state.ctx.cloudflare.dnsRecords.values()).filter(
            (r: any) => r.name === linked.hostname,
          );
          expect(dnsForB).toHaveLength(0);
        }),
      ),
      inspectRows("A is untouched", user, hostA, (rows) => {
        expect(rows.link.managedTunnelsEnabled).toBe(true);
        expect(rows.link.endpointProviderKind).toBe("cloudflare_tunnel");
        expect(rows.allocation).not.toBeNull();
      }),

      // 2. The request that reached B asked it to check its state, after the link was already off
      // and before the tunnel went away.
      Story.do("what reached B, and when", () =>
        Effect.sync(() => {
          expect(seenByB.length).toBeGreaterThan(0);
          const health = seenByB.filter((request) => request.path.includes("health"));
          expect(health.length).toBeGreaterThan(0);
          expect(
            health.every((request) => (request.scope as any)?.[0] === "environment:check-state"),
          ).toBe(true);
          expect(health.every((request) => request.linkAlreadyOff)).toBe(true);
          expect(health.every((request) => request.tunnelStillThere)).toBe(true);
        }),
      ),

      // 3. B still authenticates, and both ways of asking for a tunnel answer remote_control_off,
      // also when the account's cap is 0.
      resetCredentialCaches,
      Story.Host.registerRecovery(hostB),
      Story.response("B registers recovery after the turn-off", expectRemoteControlOff),
      Story.Host.recoverTunnel(hostB),
      Story.response("B asks for its tunnel back", expectRemoteControlOff),
      setLimit(user, 0),
      Story.Host.recoverTunnel(hostB),
      Story.response("B asks for its tunnel back at cap 0", expectRemoteControlOff),
      setLimit(user, 3),

      // 4. What the account's other devices see.
      Story.User.listEnvironments(user),
      Story.response("the account lists its computers", (res) => {
        expect(res.status).toBe(200);
        const environments = (res.body as any).environments as Array<{
          readonly environmentId: string;
          readonly endpoint: { readonly providerKind: string };
        }>;
        const byId = new Map(environments.map((e) => [e.environmentId, e.endpoint.providerKind]));
        expect(byId.get(hostA.id)).toBe("cloudflare_tunnel");
        expect(byId.get(hostB.id)).toBe("manual");
      }),
      Story.User.connect(user, hostB, { dpop }),
      Story.response("a device asks to connect to B", (res) => {
        expect(res.status).toBe(403);
        expect((res.body as any).reason).toBe("endpoint_provider_not_managed");
      }),
      Story.User.connect(user, hostA, { dpop }),
      Story.response("a device asks to connect to A", (res) => expect(res.status).toBe(200)),

      // 5. Turning B off again commits nothing and enqueues nothing — the first job's pin is the
      // only one that may delete — but the computer is told once more, in case it missed the first.
      Story.do("remember how many requests reached B so far", () =>
        Effect.sync(() => {
          requestsBeforeSecondTurnOff = seenByB.length;
        }),
      ),
      Story.User.turnOffRemoteControl(user, hostB),
      Story.response("turn off B a second time", (res) => {
        expect(res.status).toBe(200);
        expect((res.body as any).ok).toBe(false);
      }),
      Story.do("B is told again, and nothing else is queued", (state) =>
        Effect.sync(() => {
          expect(seenByB.length).toBeGreaterThan(requestsBeforeSecondTurnOff);
          const cleanups = state.ctx.queues.tunnelReleaseJobs.filter(
            (job: any) => job.kind === "remote_control_off" && job.environmentId === hostB.id,
          );
          expect(cleanups).toHaveLength(0);
        }),
      ),

      // 6. B turns remote control on again on itself: the ordinary link, with a tunnel.
      link(user, hostB),
      Story.Host.registerRecovery(hostB),
      Story.response("B registers recovery after opening again", (res) =>
        expect(res.status).toBe(200),
      ),
      inspectRows("B after opening again", user, hostB, (rows) => {
        expect(rows.link.managedTunnelsEnabled).toBe(true);
        expect(rows.link.endpointProviderKind).toBe("cloudflare_tunnel");
        expect(rows.allocation).not.toBeNull();
      }),

      // 7. A computer that is off line is turned off without a notice, and learns when it comes back.
      link(user, hostC),
      Story.Host.registerRecovery(hostC),
      Story.response("C registers recovery", (res) => expect(res.status).toBe(200)),
      Story.Host.respondWith(hostC, { offline: true }),
      Story.User.turnOffRemoteControl(user, hostC),
      Story.response("turn off C while it is off line", (res) => {
        expect(res.status).toBe(200);
        expect((res.body as any).ok).toBe(true);
      }),
      Story.do("drain the tunnel release queue for C", (state) =>
        state.ctx.drainTunnelReleaseQueue().pipe(Effect.orDie),
      ),
      inspectRows("C after the turn-off", user, hostC, (rows) => {
        expect(rows.link.revokedAt).toBeNull();
        expect(rows.link.endpointProviderKind).toBe("manual");
        expect(rows.allocation).toBeNull();
      }),
      resetCredentialCaches,
      Story.Host.recoverTunnel(hostC),
      Story.response("C comes back and asks for its tunnel", expectRemoteControlOff),
    );
  });

  it.effect("a failed cleanup is retried by the queue and succeeds", () => {
    const story = Story.make({
      name: "remote-control-cleanup-retry",
      startTime: START,
      config: { managedEndpointCleanupMode: "enabled" },
    });
    const user = Story.User.ref("user_rc_fail");
    const hostD = Story.Host.ref("env-rc-d");

    return story(
      Story.User.exists(user),
      link(user, hostD),
      Story.Host.registerRecovery(hostD),
      Story.response("D registers recovery", (res) => expect(res.status).toBe(200)),
      Story.Host.respondWith(hostD, {}),

      // The tunnel deletion will fail once. The request does not know: it never calls Cloudflare.
      Story.Cloudflare.failTunnelOp("tunnel.delete", { once: true }),
      Story.User.turnOffRemoteControl(user, hostD),
      Story.response("turn off D while the deletion would fail", (res) => {
        expect(res.status).toBe(200);
        expect((res.body as any).ok).toBe(true);
      }),
      inspectRows("D after the turn-off", user, hostD, (rows) => {
        expect(rows.link.revokedAt).toBeNull();
        expect(rows.link.endpointProviderKind).toBe("manual");
        expect(rows.link.managedTunnelsEnabled).toBe(false);
      }),

      // The first drain hits the injected failure: the same message goes back on the queue — its
      // pin survives, because a claim never writes updatedAt. The tunnel survives the attempt.
      Story.do("drain the queue into the failure", (state) =>
        Effect.gen(function* () {
          const result = yield* state.ctx.drainTunnelReleaseQueue().pipe(Effect.orDie);
          expect(result.failed).toBe(1);
          expect(result.retried).toBe(1);
        }),
      ),
      Story.do("D's tunnel is still there", (state) =>
        Effect.sync(() => {
          const linked = state.getLinkedHost(hostD);
          const tunnel = linked.tunnelId ? state.ctx.cloudflare.tunnels.get(linked.tunnelId) : null;
          expect(tunnel == null || Boolean((tunnel as any).deletedAt)).toBe(false);
        }),
      ),

      // The failure was a one-shot: the redelivered message removes the tunnel and the DNS record
      // on the next drain, without anyone asking again.
      Story.do("drain the queue again", (state) =>
        Effect.gen(function* () {
          const result = yield* state.ctx.drainTunnelReleaseQueue().pipe(Effect.orDie);
          expect(result.failed).toBe(0);
        }),
      ),
      Story.do("D's tunnel and DNS record are gone", (state) =>
        Effect.sync(() => {
          const linked = state.getLinkedHost(hostD);
          const tunnel = linked.tunnelId ? state.ctx.cloudflare.tunnels.get(linked.tunnelId) : null;
          expect(tunnel == null || Boolean((tunnel as any).deletedAt)).toBe(true);
          const dnsForD = Array.from(state.ctx.cloudflare.dnsRecords.values()).filter(
            (r: any) => r.name === linked.hostname,
          );
          expect(dnsForD).toHaveLength(0);
        }),
      ),
      inspectRows("D after the retried cleanup", user, hostD, (rows) => {
        expect(rows.allocation).toBeNull();
      }),

      // Once nothing is left, the same request answers ok false.
      Story.User.turnOffRemoteControl(user, hostD),
      Story.response("turn off D with nothing left", (res) => {
        expect(res.status).toBe(200);
        expect((res.body as any).ok).toBe(false);
      }),
    );
  });

  it.effect("off then on again before the queue drains keeps the new tunnel", () => {
    const story = Story.make({
      name: "remote-control-off-on-race",
      startTime: START,
      config: { managedEndpointCleanupMode: "enabled" },
    });
    const user = Story.User.ref("user_rc_race");
    const hostE = Story.Host.ref("env-rc-e");

    return story(
      Story.User.exists(user),
      link(user, hostE),
      Story.Host.registerRecovery(hostE),
      Story.response("E registers recovery", (res) => expect(res.status).toBe(200)),
      Story.Host.respondWith(hostE, {}),

      Story.User.turnOffRemoteControl(user, hostE),
      Story.response("turn off E", (res) => {
        expect(res.status).toBe(200);
        expect((res.body as any).ok).toBe(true);
      }),

      // E turns remote control back on before the queued cleanup runs. The link completion
      // is the turn-on's provisioning: it rewrites the allocation and publishes the link in one
      // request, so the drain here is the earliest a queued job can meet the new allocation —
      // the updatedAt the job is pinned to no longer matches it.
      link(user, hostE),
      inspectRows("E opened again before the drain", user, hostE, (rows) => {
        expect(rows.link.endpointProviderKind).toBe("cloudflare_tunnel");
        expect(rows.allocation).not.toBeNull();
      }),

      Story.do("drain the queue after the re-open", (state) =>
        state.ctx.drainTunnelReleaseQueue().pipe(Effect.orDie),
      ),
      Story.Host.registerRecovery(hostE),
      Story.response("E registers recovery after opening again", (res) =>
        expect(res.status).toBe(200),
      ),
      Story.do("E's new tunnel survived the drained cleanup", (state) =>
        Effect.sync(() => {
          const linked = state.getLinkedHost(hostE);
          const tunnel = linked.tunnelId ? state.ctx.cloudflare.tunnels.get(linked.tunnelId) : null;
          expect(tunnel == null || Boolean((tunnel as any).deletedAt)).toBe(false);
        }),
      ),
      inspectRows("E after the drained cleanup", user, hostE, (rows) => {
        expect(rows.link.endpointProviderKind).toBe("cloudflare_tunnel");
        expect(rows.allocation).not.toBeNull();
      }),
    );
  });

  it.effect("a queue that refuses the cleanup job runs it in the request instead", () => {
    const story = Story.make({
      name: "remote-control-enqueue-failure",
      startTime: START,
      config: { managedEndpointCleanupMode: "enabled" },
    });
    const user = Story.User.ref("user_rc_noqueue");
    const hostF = Story.Host.ref("env-rc-f");
    let cloudflareCallsBefore = 0;
    let cloudflareCallsDuring = 0;

    return story(
      Story.User.exists(user),
      link(user, hostF),
      Story.Host.registerRecovery(hostF),
      Story.response("F registers recovery", (res) => expect(res.status).toBe(200)),
      Story.Host.respondWith(hostF, {}),

      Story.do("the queue refuses cleanup jobs", (state) =>
        Effect.sync(() => {
          state.ctx.queues.failCleanupEnqueue();
          cloudflareCallsBefore = state.ctx.boundaryCalls.filter((line) =>
            line.startsWith("cloudflare"),
          ).length;
        }),
      ),
      Story.User.turnOffRemoteControl(user, hostF),
      Story.response("turn off F with a refusing queue", (res) => {
        expect(res.status).toBe(200);
        expect((res.body as any).ok).toBe(true);
      }),
      Story.do("the inline cleanup paid the Cloudflare calls the queue path defers", (state) =>
        Effect.sync(() => {
          cloudflareCallsDuring =
            state.ctx.boundaryCalls.filter((line) => line.startsWith("cloudflare")).length -
            cloudflareCallsBefore;
          expect(cloudflareCallsDuring).toBeGreaterThan(0);
          expect(state.ctx.queues.tunnelReleaseJobs).toHaveLength(0);
        }),
      ),
      // Inline is what the request did before the queue existed: tunnel and DNS are already gone
      // when the request answers.
      Story.do("F's tunnel and DNS record are already gone", (state) =>
        Effect.sync(() => {
          const linked = state.getLinkedHost(hostF);
          const tunnel = linked.tunnelId ? state.ctx.cloudflare.tunnels.get(linked.tunnelId) : null;
          expect(tunnel == null || Boolean((tunnel as any).deletedAt)).toBe(true);
          const dnsForF = Array.from(state.ctx.cloudflare.dnsRecords.values()).filter(
            (r: any) => r.name === linked.hostname,
          );
          expect(dnsForF).toHaveLength(0);
        }),
      ),
      inspectRows("F after the inline cleanup", user, hostF, (rows) => {
        expect(rows.link.endpointProviderKind).toBe("manual");
        expect(rows.allocation).toBeNull();
      }),
    );
  });

  it.effect("duplicate cleanup jobs race for the claim and the tunnel goes exactly once", () => {
    const story = Story.make({
      name: "remote-control-lost-claim",
      startTime: START,
      config: { managedEndpointCleanupMode: "enabled" },
    });
    const user = Story.User.ref("user_rc_lost");
    const hostG = Story.Host.ref("env-rc-g");

    return story(
      Story.User.exists(user),
      link(user, hostG),
      Story.Host.registerRecovery(hostG),
      Story.response("G registers recovery", (res) => expect(res.status).toBe(200)),
      Story.Host.respondWith(hostG, {}),

      // Two copies of one job pinned to the same allocation ride one batch — the queue can
      // deliver a message more than once. The batch is worked concurrently, so one claim wins and
      // the other's `deprovision` answers false: another owner, nothing to retry, nothing to delete twice.
      Story.User.turnOffRemoteControl(user, hostG),
      Story.response("turn off G", (res) => {
        expect(res.status).toBe(200);
        expect((res.body as any).ok).toBe(true);
      }),
      Story.do("a duplicate of the job rides the same batch", (state) =>
        Effect.sync(() => {
          const jobs = state.ctx.queues.tunnelReleaseJobs;
          const cleanup = jobs.find(
            (job: any) => job.kind === "remote_control_off" && job.environmentId === hostG.id,
          );
          jobs.push({ ...(cleanup as object) });
        }),
      ),
      Story.do("two jobs are queued for one allocation", (state) =>
        Effect.sync(() => {
          const cleanups = state.ctx.queues.tunnelReleaseJobs.filter(
            (job: any) => job.kind === "remote_control_off" && job.environmentId === hostG.id,
          );
          expect(cleanups.length).toBe(2);
        }),
      ),

      Story.do("drain the batch with both jobs in it", (state) =>
        Effect.gen(function* () {
          const result = yield* state.ctx.drainTunnelReleaseQueue().pipe(Effect.orDie);
          expect(result.failed).toBe(0);
          expect(result.retried).toBe(0);
        }),
      ),
      Story.do("G's tunnel and DNS record are gone exactly once", (state) =>
        Effect.sync(() => {
          const linked = state.getLinkedHost(hostG);
          const tunnel = linked.tunnelId ? state.ctx.cloudflare.tunnels.get(linked.tunnelId) : null;
          expect(tunnel == null || Boolean((tunnel as any).deletedAt)).toBe(true);
          const dnsForG = Array.from(state.ctx.cloudflare.dnsRecords.values()).filter(
            (r: any) => r.name === linked.hostname,
          );
          expect(dnsForG.length).toBe(0);
        }),
      ),
      inspectRows("G's allocation is removed", user, hostG, (rows) => {
        expect(rows.allocation).toBeNull();
      }),
    );
  });

  it.effect(
    "a cleanup job is done without deleting when a turn-on has reserved the allocation",
    () => {
      const story = Story.make({
        name: "remote-control-reserve-race",
        startTime: START,
        config: { managedEndpointCleanupMode: "enabled" },
      });
      const user = Story.User.ref("user_rc_reserve");
      const hostH = Story.Host.ref("env-rc-h");

      return story(
        Story.User.exists(user),
        link(user, hostH),
        Story.Host.registerRecovery(hostH),
        Story.response("H registers recovery", (res) => expect(res.status).toBe(200)),
        Story.Host.respondWith(hostH, {}),

        Story.User.turnOffRemoteControl(user, hostH),
        Story.response("turn off H", (res) => {
          expect(res.status).toBe(200);
          expect((res.body as any).ok).toBe(true);
        }),

        // A turn-on's first step reserves the allocation and moves its updatedAt. The job reads
        // the generation only when it runs, so the updatedAt pin is what sees the reservation.
        Story.do("reserve the allocation behind the job", (state) =>
          Effect.gen(function* () {
            // A minute past the story clock: the pin must move even where the clock has not.
            const updatedAt = DateTime.formatIso(DateTime.add(yield* DateTime.now, { minutes: 1 }));
            yield* Effect.promise(() =>
              state.ctx.db
                .update(RelaySchema.relayManagedEndpointAllocations)
                .set({ updatedAt })
                .where(
                  and(
                    eq(RelaySchema.relayManagedEndpointAllocations.userId, user.userId),
                    eq(RelaySchema.relayManagedEndpointAllocations.environmentId, hostH.id),
                  ),
                ),
            );
          }),
        ),

        // A repeated turn-off in this window commits nothing, enqueues nothing and answers
        // ok false — the reservation's tunnel is the turn-on's, not the job's.
        Story.User.turnOffRemoteControl(user, hostH),
        Story.response("turn off H again while the turn-on is provisioning", (res) => {
          expect(res.status).toBe(200);
          expect((res.body as any).ok).toBe(false);
        }),
        Story.do("still exactly one cleanup job queued", (state) =>
          Effect.sync(() => {
            const cleanups = state.ctx.queues.tunnelReleaseJobs.filter(
              (job: any) => job.kind === "remote_control_off" && job.environmentId === hostH.id,
            );
            expect(cleanups).toHaveLength(1);
          }),
        ),

        Story.do("drain the queue with the reservation in flight", (state) =>
          Effect.gen(function* () {
            const result = yield* state.ctx.drainTunnelReleaseQueue().pipe(Effect.orDie);
            expect(result.failed).toBe(0);
            expect(result.retried).toBe(0);
          }),
        ),
        Story.do("H's tunnel survives for the provision in flight", (state) =>
          Effect.sync(() => {
            const linked = state.getLinkedHost(hostH);
            const tunnel = linked.tunnelId
              ? state.ctx.cloudflare.tunnels.get(linked.tunnelId)
              : null;
            expect(tunnel == null || Boolean((tunnel as any).deletedAt)).toBe(false);
          }),
        ),
      );
    },
  );

  it.effect("a turn-off that waited for the account lock frees its place at once", () => {
    const story = Story.make({
      name: "remote-control-turn-off-waits",
      startTime: START,
      config: { managedEndpointCleanupMode: "enabled" },
    });
    const user = Story.User.ref("user_rc_waits");
    const hostA = Story.Host.ref("env-rc-waits-a");
    const hostB = Story.Host.ref("env-rc-waits-b");

    return story(
      Story.User.exists(user),
      setLimit(user, 1),
      link(user, hostA),
      Story.Host.registerRecovery(hostA),
      Story.response("A registers recovery", (res) => expect(res.status).toBe(200)),

      // The turn-off waits for the account lock while A's recovery holds it and writes A's
      // allocation. The link must go off with a time that is not before that write: else the
      // allocation reads as one a later turn-on made, and it keeps the account's one place.
      Story.do(
        "A asks for its tunnel again at the moment its turn-off waits for the lock",
        (state) =>
          Effect.sync(() =>
            state.ctx.beforeNextTransaction(
              Effect.gen(function* () {
                yield* TestClock.adjust("1 second");
                yield* Story.Host.recoverTunnel(hostA).run(state);
                expect(state.lastResponse?.status).toBe(200);
              }).pipe(Effect.orDie),
            ),
          ),
      ),
      Story.User.turnOffRemoteControl(user, hostA),
      Story.response("turn off A", (res) => {
        expect(res.status).toBe(200);
        expect((res.body as any).ok).toBe(true);
      }),
      inspectRows(
        "the recovery wrote A's allocation, and the link went off after it",
        user,
        hostA,
        (rows) => {
          expect(rows.allocation.updatedAt).toBe("2026-08-25T12:00:01.000Z");
          expect(rows.link.managedTunnelsEnabled).toBe(false);
          expect(rows.link.updatedAt >= rows.allocation.updatedAt).toBe(true);
        },
      ),

      // The teardown of A's tunnel is still on the queue.
      link(user, hostB),
      inspectRows("B took the place", user, hostB, (rows) => {
        expect(rows.link.managedTunnelsEnabled).toBe(true);
      }),
    );
  });
});
