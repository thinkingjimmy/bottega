/**
 * [INPUT]: Read-only Cloudflare inventory, the public relay health check, and a scoped Axiom ingest token.
 * [OUTPUT]: One aggregate sample in the Connect census dataset.
 * [POS]: Runs inside the scheduled Connect census Worker.
 * [PROTOCOL]: Update this header when making changes.
 */
// oxlint-disable effecttsgo/global-console, effecttsgo/global-date -- The census runs in the scheduled Worker and in tests without an Effect runtime.
import {
  activeZoneId,
  cloudflarePages,
  cloudflareReader,
  productionManagedTunnelName,
  type FetchUrl,
} from "./cloudflare-read.ts";

interface Tunnel {
  name?: string;
  status?: "healthy" | "degraded" | "down" | "inactive";
  conns_inactive_at?: string | null;
  created_at?: string | null;
}

function requireCount(value: number | undefined) {
  if (value === undefined || !Number.isSafeInteger(value) || value < 0) {
    throw new Error("Invalid Cloudflare count.");
  }
  return value;
}

async function tunnelCounts(
  read: ReturnType<typeof cloudflareReader>,
  account: string,
  now: number,
) {
  const counts = { healthy: 0, degraded: 0, down: 0, inactive: 0, unknown: 0 };
  let total = 0;
  let unnamed = 0;
  let nonProd = 0;
  let productionDown = 0;
  let oldestDown: number | null = null;
  let unknownAge = 0;
  let lateDown = 0;
  let lateInactive = 0;
  const path = `/accounts/${encodeURIComponent(account)}/cfd_tunnel`;
  for await (const result of cloudflarePages<Tunnel>(read, path, { is_deleted: "false" })) {
    total += result.length;
    for (const tunnel of result) {
      const status = tunnel.status;
      counts[status && Object.hasOwn(counts, status) ? status : "unknown"]++;
      const production = tunnel.name !== undefined && productionManagedTunnelName.test(tunnel.name);
      if (!tunnel.name) unnamed++;
      else if (!production) nonProd++;
      if (!production || (tunnel.status !== "down" && tunnel.status !== "inactive")) continue;
      if (tunnel.status === "down") productionDown++;
      const since = tunnel.status === "down" ? tunnel.conns_inactive_at : tunnel.created_at;
      const age = (now - Date.parse(since ?? "")) / 60_000;
      if (!Number.isFinite(age)) {
        unknownAge++;
        continue;
      }
      if (tunnel.status === "down") {
        oldestDown = Math.max(oldestDown ?? 0, Math.floor(age));
        if (age > 15) lateDown++;
      } else if (age > 60) {
        lateInactive++;
      }
    }
  }
  return {
    tunnels_total: total,
    tunnels_healthy: counts.healthy,
    tunnels_degraded: counts.degraded,
    tunnels_down: counts.down,
    tunnels_inactive: counts.inactive,
    tunnels_unknown: counts.unknown,
    unnamed_tunnels: unnamed,
    oldest_down_minutes: productionDown === 0 ? 0 : oldestDown,
    down_over_15m: lateDown,
    inactive_over_1h: lateInactive,
    idle_age_unknown: unknownAge,
    non_prod_tunnels: nonProd,
  };
}

async function dnsCounts(read: ReturnType<typeof cloudflareReader>, account: string, name: string) {
  const zone = await activeZoneId(read, account, name);
  const path = `/zones/${encodeURIComponent(zone)}/dns_records`;
  const usage = await read<{ record_usage: number; record_quota: number | null }>(`${path}/usage`);
  let prodRecords = 0;
  for await (const records of cloudflarePages(read, path, { "name.startswith": "prod-" })) {
    prodRecords += records.length;
  }
  return {
    dns_used: requireCount(usage.result.record_usage),
    // Cloudflare returns null when the account shares a quota across zones.
    dns_quota: usage.result.record_quota === null ? null : requireCount(usage.result.record_quota),
    prod_dns_records: prodRecords,
  };
}

async function relayHealth(http: FetchUrl) {
  const started = performance.now();
  let ok = false;
  try {
    const response = await http(new URL("https://relay.getbottega.app/health"), {
      redirect: "manual",
      signal: AbortSignal.timeout(12_000),
    });
    ok = response.status === 200 && ((await response.json()) as { ok?: boolean }).ok === true;
  } catch {
    // An unreachable relay is a measurement the health monitor needs.
  }
  return { health_ok: ok, health_ms: Math.round(performance.now() - started) };
}

export async function runCensus(env: Record<string, string | undefined>, http: FetchUrl = fetch) {
  let step = "configuration";
  try {
    const account = env.CLOUDFLARE_ACCOUNT_ID;
    const zone = env.RELAY_TUNNEL_ZONE_NAME;
    const readerToken = env.CENSUS_CLOUDFLARE_API_TOKEN;
    const ingestToken = env.CENSUS_AXIOM_INGEST_TOKEN;
    const edge = env.CENSUS_AXIOM_EDGE || "us-east-1";
    if (
      !account ||
      !zone ||
      !readerToken ||
      !ingestToken ||
      !["us-east-1", "eu-central-1"].includes(edge)
    ) {
      throw new Error("Missing census configuration.");
    }
    const now = Date.now();
    const read = cloudflareReader(readerToken, http);
    step = "Cloudflare inventory";
    const [inventory, health] = await Promise.all([
      Promise.all([tunnelCounts(read, account, now), dnsCounts(read, account, zone)])
        .then(([tunnels, dns]) => ({ ...tunnels, ...dns, inventory_ok: true }))
        .catch(() => ({ inventory_ok: false })),
      relayHealth(http),
    ]);
    step = "Axiom ingest";
    const url = new URL(`https://${edge}.aws.edge.axiom.co/v1/ingest/bottega-connect-census`);
    const response = await http(url, {
      method: "POST",
      headers: { authorization: `Bearer ${ingestToken}`, "content-type": "application/json" },
      body: JSON.stringify([{ _time: new Date(now).toISOString(), ...inventory, ...health }]),
      redirect: "manual",
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Error("Axiom ingest failed.");
    const receipt = (await response.json()) as { ingested: number; failed: number };
    if (receipt.ingested !== 1 || receipt.failed !== 0) throw new Error("Sample rejected.");
    if (!inventory.inventory_ok) {
      step = "Cloudflare inventory";
      throw new Error("Incomplete census.");
    }
    return true;
  } catch {
    // Provider responses can contain private names, IDs, or the rejected sample.
    console.error(`Connect census failed during ${step}.`);
    return false;
  }
}
