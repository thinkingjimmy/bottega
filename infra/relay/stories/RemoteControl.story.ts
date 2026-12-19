/**
 * [INPUT]: The real relay runtime, fake Cloudflare, and in-memory Postgres.
 * [OUTPUT]: Proves turning off one computer's remote control keeps its link and credential while its tunnel, DNS record and remote access go.
 * [POS]: Story coverage for Bottega Connect remote control (infra/relay/src/bottega/remoteControl.ts).
 * [PROTOCOL]: Update this header when making changes.
 */
import { describe, expect, it } from "@effect/vitest";
import { and, eq } from "drizzle-orm";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";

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

      // 1. The account turns B's remote control off through the client endpoint while B's tunnel is connected.
      Story.User.turnOffRemoteControl(user, hostB),
      Story.response("turn off B through the client endpoint", (res) => {
        expect(res.status).toBe(200);
        expect((res.body as any).ok).toBe(true);
      }),
      inspectRows("B after the turn-off", user, hostB, (rows) => {
        expect(rows.link.revokedAt).toBeNull();
        expect(rows.link.managedTunnelsEnabled).toBe(false);
        expect(rows.link.endpointProviderKind).toBe("manual");
        expect(rows.allocation).toBeNull();
        expect(rows.credentials.filter((c) => c.revokedAt === null)).toHaveLength(1);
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

      // 5. Turning B off again changes nothing and does not notify.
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
      Story.do("no further request reached B", () =>
        Effect.sync(() => {
          expect(seenByB).toHaveLength(requestsBeforeSecondTurnOff);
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

  it.effect("a failed teardown fails the request, and a repeat finishes it", () => {
    const story = Story.make({
      name: "remote-control-teardown-failure",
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

      // The tunnel deletion fails once: the request fails, but the link is already off.
      Story.Cloudflare.failTunnelOp("tunnel.delete", { once: true }),
      Story.User.turnOffRemoteControl(user, hostD),
      Story.response("turn off D while the deletion fails", (res) => {
        expect(res.status).toBe(500);
        expect((res.body as any).reason).toBe("upstream_unavailable");
      }),
      inspectRows("D after the failed teardown", user, hostD, (rows) => {
        expect(rows.link.revokedAt).toBeNull();
        expect(rows.link.endpointProviderKind).toBe("manual");
        expect(rows.link.managedTunnelsEnabled).toBe(false);
      }),
      Story.do("D's tunnel is still there", (state) =>
        Effect.sync(() => {
          const linked = state.getLinkedHost(hostD);
          const tunnel = linked.tunnelId ? state.ctx.cloudflare.tunnels.get(linked.tunnelId) : null;
          expect(tunnel == null || Boolean((tunnel as any).deletedAt)).toBe(false);
        }),
      ),

      // The repeated request finishes the job and answers ok.
      Story.User.turnOffRemoteControl(user, hostD),
      Story.response("turn off D again", (res) => {
        expect(res.status).toBe(200);
        expect((res.body as any).ok).toBe(true);
      }),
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

      // Once nothing is left, the same request answers ok false.
      Story.User.turnOffRemoteControl(user, hostD),
      Story.response("turn off D with nothing left", (res) => {
        expect(res.status).toBe(200);
        expect((res.body as any).ok).toBe(false);
      }),
    );
  });
});
