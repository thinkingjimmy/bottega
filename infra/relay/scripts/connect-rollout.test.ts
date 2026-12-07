/**
 * [INPUT]: Worker settings and a runtime credential with separate tunnel and DNS policies.
 * [OUTPUT]: Checks the scope of a Connect cutover and recovery after a partial deployment.
 * [POS]: Covers the boundaries between the two production writes in connect-rollout.ts.
 * [PROTOCOL]: Update this header when making changes.
 */
import { expect, it } from "vite-plus/test";
import {
  checkApproval,
  cloudflareResult,
  moveDnsScope,
  publishConnect,
  verifyRollbackMarker,
  workerPatch,
} from "./connect-rollout.ts";

const from = { id: "old-id", name: "old.example" };
const to = { id: "new-id", name: "new.example" };
const dns = ["dns-read", "dns-write"];
const zone = (id: string) => `com.cloudflare.api.account.zone.${id}`;
const policies = [
  { effect: "allow", permission_groups: [{ id: "tunnel-write" }], resources: { account: "*" } },
  {
    effect: "allow",
    permission_groups: dns.map((id) => ({ id })),
    resources: { [zone(from.id)]: "*" },
  },
];

it("keeps a non-JSON Cloudflare response body out of the error", async () => {
  const response = () => new Response("<html>private-marker</html>", { status: 502 });
  await expect(cloudflareResult("PUT", response())).rejects.toThrow("HTTP 502");
  await expect(cloudflareResult("PUT", response())).rejects.not.toThrow("private-marker");
});

it("moves only the DNS policy and refuses a broader grant", () => {
  const moved = moveDnsScope(policies, from.id, to.id, dns);
  expect(moved).toEqual([policies[0], { ...policies[1], resources: { [zone(to.id)]: "*" } }]);
  expect(moveDnsScope(moved, to.id, from.id, dns)).toEqual(policies);
  expect(() =>
    moveDnsScope([{ ...policies[0]!, resources: { [zone(from.id)]: "*" } }], from.id, to.id, dns),
  ).toThrow();
  expect(() => moveDnsScope([policies[1]!, policies[1]!], from.id, to.id, dns)).toThrow();
});

it("merges only Connect settings and keeps the relay API in its original zone", () => {
  const env = {
    ManagedEndpointZone_name: { type: "plain_text", text: from.name },
    ManagedEndpointZone_zoneId: { type: "plain_text", text: from.id },
    RELAY_TUNNEL_ZONE_NAME: { type: "secret_text" },
    RELAY_LEGACY_TUNNEL_CLEANUP_MODE: { type: "secret_text" },
    Database: { type: "hyperdrive" },
  };
  expect(workerPatch(env, from, to, from.id, "enabled")).toEqual({
    ManagedEndpointZone_name: { type: "plain_text", text: to.name },
    ManagedEndpointZone_zoneId: { type: "plain_text", text: to.id },
    RelayApiZone_zoneId: { type: "plain_text", text: from.id },
    RELAY_TUNNEL_ZONE_NAME: { type: "secret_text", text: to.name },
    RELAY_LEGACY_TUNNEL_CLEANUP_MODE: { type: "secret_text", text: "enabled" },
  });
  expect(() => workerPatch(env, to, from, from.id, "enabled")).toThrow();
});

it("restores the serving version and DNS scope when health fails after deployment", async () => {
  let serving = "original";
  let scope = "original";
  const actions = {
    serving: async () => serving,
    confirmed: async (id: string) => serving === id,
    markRollback: async () => {},
    route: async (id: string) => {
      serving = id;
    },
    move: async () => {
      scope = "new";
    },
    restore: async () => {
      scope = "original";
    },
    health: async () => {
      throw new Error("unhealthy");
    },
  };
  await expect(publishConnect("original", "candidate", actions)).rejects.toThrow();
  expect([serving, scope]).toEqual(["original", "original"]);
  actions.route = async (id) => {
    serving = id;
    throw new Error("response lost");
  };
  await publishConnect("original", "candidate", { ...actions, health: async () => {} });
  expect([serving, scope]).toEqual(["candidate", "new"]);
  // The job may stop after traffic moves and before the first health check.
  await expect(publishConnect("original", "candidate", actions)).rejects.toThrow();
  expect([serving, scope]).toEqual(["original", "original"]);
});

it("requires human sign-out confirmation even when inventory is empty", () => {
  expect(() => checkApproval(false, "reviewed", "reviewed", true)).not.toThrow();
  expect(() => checkApproval(false, "reviewed", "reviewed", false)).toThrow();
  expect(() => checkApproval(false, "old", "reviewed", true)).toThrow();
  expect(() => checkApproval(true, "reviewed", "reviewed", true)).toThrow();
});

it("does not restore or resend an unconfirmed DNS transfer", async () => {
  let serving = "original";
  let scope = "original";
  let pending = "";
  let moves = 0;
  let restores = 0;
  let routes = 0;
  const actions = {
    serving: async () => serving,
    confirmed: async (id: string) => id === serving,
    move: async (mayWrite: boolean) => {
      if (!mayWrite) {
        expect(scope).toBe("new");
        return;
      }
      moves++;
      pending = "new";
      throw new Error("DNS transfer unconfirmed");
    },
    restore: async () => {
      restores++;
      scope = "original";
    },
    route: async () => {
      routes++;
    },
    markRollback: async () => {},
    health: async () => {},
  };
  await expect(publishConnect("original", "candidate", actions)).rejects.toThrow(/DNS transfer/);
  expect([moves, restores, routes]).toEqual([1, 0, 0]);
  // The caller may see the original grant on a retry before the first PUT takes effect.
  const staged = { latestVersion: "candidate" };
  await expect(publishConnect("original", "candidate", actions, staged)).rejects.toThrow(
    /unconfirmed/i,
  );
  scope = pending;
  // After the operator verifies the DNS change and activates the staged version, retry only verifies.
  serving = "candidate";
  await publishConnect("original", "candidate", actions, staged);
  expect([scope, moves, restores, routes]).toEqual(["new", 1, 0, 0]);
});

it("keeps the destination DNS grant when a traffic switch may still arrive", async () => {
  let serving = "original";
  let scope = "original";
  let late = "";
  let writes = 0;
  const actions = {
    serving: async () => serving,
    confirmed: async () => false,
    route: async (id: string) => {
      writes++;
      late = id;
      throw new Error("timed out");
    },
    markRollback: async () => {},
    move: async () => {
      scope = "new";
    },
    restore: async () => {
      scope = "original";
    },
    health: async () => {},
  };
  await expect(publishConnect("original", "candidate", actions)).rejects.toThrow(/unconfirmed/i);
  await expect(
    publishConnect("original", "candidate", actions, { latestVersion: "candidate" }),
  ).rejects.toThrow(/unconfirmed/i);
  expect(writes).toBe(1);
  serving = late;
  expect([serving, scope]).toEqual(["candidate", "new"]);
  const rollback = { latestVersion: "rollback-marker", rollback: true };
  await expect(publishConnect("original", "candidate", actions, rollback)).rejects.toThrow(
    /unconfirmed/i,
  );
  expect(writes).toBe(1);
  serving = "original";
  // A timed-out marker write can arrive after its retry. Both describe the same rollback.
  const candidate = { id: "candidate", number: 2, env: {} };
  const annotations = { "workers/tag": "cutover", "workers/message": "rollback candidate" };
  for (const number of [3, 4]) {
    verifyRollbackMarker(
      { ...candidate, id: `marker-${number}`, number, annotations },
      candidate,
      "cutover",
      "rollback candidate",
    );
  }
  await expect(
    publishConnect(
      "original",
      "candidate",
      { ...actions, confirmed: async (id) => id === serving },
      rollback,
    ),
  ).rejects.toThrow(/rolled back/i);
  expect(scope).toBe("original");
  expect(writes).toBe(1);
});
