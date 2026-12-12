/**
 * [INPUT]: Cloudflare pages, relay health responses, and Axiom ingest receipts.
 * [OUTPUT]: Checks on census counts, incomplete samples, and public log privacy.
 * [POS]: Exercises the Connect census through the same entry point as the workflow.
 * [PROTOCOL]: Update this header when making changes.
 */
// oxlint-disable effecttsgo/global-date -- The fixture supplies Cloudflare's ISO timestamps to a standalone Node script.
import { expect, it, vi } from "vite-plus/test";

import { runCensus } from "./connect-census.ts";

const env = {
  CLOUDFLARE_ACCOUNT_ID: "fixture-account",
  CENSUS_CLOUDFLARE_API_TOKEN: "private-cloudflare-token",
  CENSUS_AXIOM_INGEST_TOKEN: "private-axiom-token",
  RELAY_TUNNEL_ZONE_NAME: "tunnels.example.com",
};
const sampledAt = Date.parse("2026-12-01T12:00:00Z");
const minutesAgo = (minutes: number) => new Date(sampledAt - minutes * 60_000).toISOString();
const privateText = "private-machine-415";

function fixture(
  options: {
    healthFails?: boolean;
    rejectIngest?: boolean;
    incompletePage?: boolean;
    foreignZone?: boolean;
    missingDownTimes?: boolean;
    missingTunnelFields?: boolean;
    nonProductionDown?: boolean;
    productionDown?: boolean;
  } = {},
) {
  const events: unknown[] = [];
  const http = async (url: URL, init: RequestInit) => {
    const auth = new Headers(init.headers).get("authorization");
    if (url.origin === "https://api.cloudflare.com" && auth === "Bearer private-cloudflare-token") {
      if (
        url.pathname.endsWith("/zones") &&
        url.searchParams.get("account.id") === env.CLOUDFLARE_ACCOUNT_ID
      ) {
        return Response.json({
          success: true,
          result: [
            {
              id: "zone",
              name: env.RELAY_TUNNEL_ZONE_NAME,
              status: "active",
              account: { id: options.foreignZone ? "other-account" : env.CLOUDFLARE_ACCOUNT_ID },
            },
          ],
        });
      }
      if (url.pathname.endsWith("/zone/dns_records/usage")) {
        return Response.json({ success: true, result: { record_usage: 167, record_quota: 3500 } });
      }
      if (
        url.pathname.endsWith("/zone/dns_records") &&
        url.searchParams.get("name.startswith") === "prod-"
      ) {
        const page = Number(url.searchParams.get("page") ?? "1");
        const pages = [
          [],
          Array.from({ length: 100 }, () => ({ name: privateText })),
          [{ name: privateText }],
        ];
        return Response.json({
          success: true,
          result: pages[page - 1],
          result_info: { page, total_pages: pages.length, total_count: 167 },
        });
      }
      if (
        url.pathname.endsWith("/fixture-account/cfd_tunnel") &&
        url.searchParams.get("is_deleted") === "false"
      ) {
        const page = Number(url.searchParams.get("page"));
        const prod = {
          name: "t3coderelay-managedendpoint-prod-0123456789abcdef",
          id: privateText,
        };
        if (page === 1) {
          return Response.json({
            success: true,
            result: [
              { ...prod, status: "healthy" },
              {
                ...prod,
                status: options.productionDown === false ? "healthy" : "down",
                conns_inactive_at: options.missingDownTimes ? null : minutesAgo(15),
                created_at: minutesAgo(300),
              },
              { ...prod, status: "inactive", created_at: minutesAgo(60) },
            ],
            result_info: { page, total_pages: 2 },
          });
        }
        if (page === 2) {
          if (options.incompletePage)
            return Response.json({ success: false, errors: [privateText] });
          return Response.json({
            success: true,
            result: [
              {
                ...prod,
                status: options.productionDown === false ? "healthy" : "down",
                conns_inactive_at: options.missingDownTimes ? null : minutesAgo(31),
              },
              { ...prod, status: "inactive", created_at: minutesAgo(61) },
              { name: "relay-dev-private", status: "degraded" },
              ...(options.nonProductionDown
                ? [
                    {
                      name: "t3coderelay-managedendpoint-dev-0123456789abcdef",
                      status: "down" as const,
                      conns_inactive_at: minutesAgo(600),
                    },
                    {
                      name: "unrelated-machine",
                      status: "down" as const,
                      conns_inactive_at: minutesAgo(600),
                    },
                    {
                      name: "unrelated-prod-machine",
                      status: "inactive" as const,
                      created_at: minutesAgo(600),
                    },
                    {
                      name: "stage-down-machine",
                      status: "down" as const,
                      conns_inactive_at: null,
                    },
                  ]
                : []),
              ...(options.missingTunnelFields ? [{}] : []),
            ],
            result_info: { page, total_pages: 2 },
          });
        }
      }
    }
    if (url.href === "https://relay.getbottega.app/health" && auth === null) {
      if (options.healthFails) throw new Error(privateText);
      return Response.json({ ok: true });
    }
    if (
      url.href === "https://us-east-1.aws.edge.axiom.co/v1/ingest/bottega-connect-census" &&
      auth === "Bearer private-axiom-token" &&
      init.method === "POST"
    ) {
      events.push(...JSON.parse(String(init.body)));
      return Response.json(
        options.rejectIngest
          ? { ingested: 0, failed: 1, failures: [privateText] }
          : { ingested: 1, failed: 0 },
      );
    }
    throw new Error("Unexpected census request");
  };
  return { events, http };
}

it("writes one aggregate from all tunnel pages and the active zone without logging the sample", async () => {
  using _clock = vi.spyOn(Date, "now").mockReturnValue(sampledAt);
  using log = vi.spyOn(console, "log").mockImplementation(() => {});
  using error = vi.spyOn(console, "error").mockImplementation(() => {});
  const { events, http } = fixture();
  expect(await runCensus(env, http)).toBe(true);
  expect(events).toEqual([
    {
      _time: new Date(sampledAt).toISOString(),
      tunnels_total: 6,
      tunnels_healthy: 1,
      tunnels_down: 2,
      tunnels_inactive: 2,
      tunnels_degraded: 1,
      tunnels_unknown: 0,
      unnamed_tunnels: 0,
      oldest_down_minutes: 31,
      down_over_15m: 1,
      inactive_over_1h: 1,
      idle_age_unknown: 0,
      non_prod_tunnels: 1,
      dns_used: 167,
      dns_quota: 3500,
      prod_dns_records: 101,
      inventory_ok: true,
      health_ok: true,
      health_ms: expect.any(Number),
    },
  ]);
  expect([...log.mock.calls, ...error.mock.calls].flat().join(" ")).not.toMatch(/\d|private/);
});

it("still sends the sample when the relay cannot answer", async () => {
  const { events, http } = fixture({ healthFails: true });
  expect(await runCensus(env, http)).toBe(true);
  expect(events).toHaveLength(1);
  expect(events[0]).toMatchObject({ health_ok: false, health_ms: expect.any(Number) });
});

it("preserves capacity and health when Cloudflare has no disconnection timestamp", async () => {
  const { events, http } = fixture({ missingDownTimes: true });
  expect(await runCensus(env, http)).toBe(true);
  expect(events[0]).toMatchObject({
    tunnels_total: 6,
    tunnels_down: 2,
    oldest_down_minutes: null,
    idle_age_unknown: 2,
    health_ok: true,
  });
});

it("measures late cleanup only from production tunnels", async () => {
  using _clock = vi.spyOn(Date, "now").mockReturnValue(sampledAt);
  const { events, http } = fixture({ nonProductionDown: true });
  expect(await runCensus(env, http)).toBe(true);
  expect(events[0]).toMatchObject({
    tunnels_total: 10,
    tunnels_down: 5,
    oldest_down_minutes: 31,
    down_over_15m: 1,
    inactive_over_1h: 1,
    idle_age_unknown: 0,
    non_prod_tunnels: 5,
  });

  const unrelatedOnly = fixture({ nonProductionDown: true, productionDown: false });
  expect(await runCensus(env, unrelatedOnly.http)).toBe(true);
  expect(unrelatedOnly.events[0]).toMatchObject({
    tunnels_total: 10,
    tunnels_down: 3,
    oldest_down_minutes: 0,
    down_over_15m: 0,
    inactive_over_1h: 1,
    idle_age_unknown: 0,
    non_prod_tunnels: 5,
  });
});

it("counts tunnels when Cloudflare omits their name and state", async () => {
  const { events, http } = fixture({ missingTunnelFields: true });
  expect(await runCensus(env, http)).toBe(true);
  expect(events[0]).toMatchObject({
    tunnels_total: 7,
    tunnels_unknown: 1,
    unnamed_tunnels: 1,
    non_prod_tunnels: 1,
  });
});

it.each([
  { incompletePage: true, healthFails: true },
  { foreignZone: true },
  { rejectIngest: true },
])("reports the failure and keeps service responses out of public logs (%j)", async (options) => {
  using log = vi.spyOn(console, "log").mockImplementation(() => {});
  using error = vi.spyOn(console, "error").mockImplementation(() => {});
  const { events, http } = fixture(options);
  expect(await runCensus(env, http)).toBe(false);
  expect(events).toHaveLength(1);
  if (!("rejectIngest" in options)) {
    expect(events[0]).toEqual({
      _time: expect.any(String),
      health_ok: !("healthFails" in options),
      health_ms: expect.any(Number),
      inventory_ok: false,
    });
  }
  expect(error).toHaveBeenCalled();
  expect([...log.mock.calls, ...error.mock.calls].flat().join(" ")).not.toMatch(
    /\d|private|fixture/,
  );
});
