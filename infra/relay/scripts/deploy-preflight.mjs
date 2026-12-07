/**
 * [INPUT]: Both relay zone names, the deployment profile, and its repository secrets.
 * [OUTPUT]: Verified active zones and production targets, plus additive Clerk settings on apply.
 * [POS]: Used by the relay workflow before Alchemy provisions resources.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as NodeTls from "node:tls";
import { activeZoneId, cloudflarePages, cloudflareReader } from "./cloudflare-read.ts";

const required = [
  "CLERK_PUBLISHABLE_KEY",
  "CLERK_SECRET_KEY",
  "CLOUDFLARE_ACCOUNT_ID",
  "CLOUDFLARE_API_TOKEN",
  "PLANETSCALE_ORGANIZATION",
  "PLANETSCALE_API_TOKEN_ID",
  "PLANETSCALE_API_TOKEN",
  "RELAY_TUNNEL_ZONE_NAME",
];
const missing = required.filter((name) => !process.env[name]?.trim());
if (missing.length) throw new Error(`Missing deployment secrets: ${missing.join(", ")}`);

const domain = "getbottega.app";
const frontend = `clerk.${domain}`;
const publishableKey = process.env.CLERK_PUBLISHABLE_KEY;
const secretKey = process.env.CLERK_SECRET_KEY;
if (
  !publishableKey.startsWith("pk_live_") ||
  Buffer.from(publishableKey.slice("pk_live_".length), "base64url").toString("utf8") !==
    `${frontend}$` ||
  !secretKey.startsWith("sk_live_")
) {
  throw new Error("Set the production Clerk keys for getbottega.app.");
}

async function request(name, url, authorization, method = "GET", body) {
  const response = await fetch(url, {
    method,
    redirect: "error",
    headers: { authorization, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`${name} returned HTTP ${response.status}.`);
  if (method === "GET") return response.json();
}

const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
const organization = encodeURIComponent(process.env.PLANETSCALE_ORGANIZATION);
const readCloudflare = cloudflareReader(process.env.CLOUDFLARE_API_TOKEN);
const tunnelZone = process.env.RELAY_TUNNEL_ZONE_NAME;
const applying = process.argv.includes("--apply-clerk");

// The existing relay resolves to Cloudflare's edge before any new device has a DNS record.
function checkTunnelCertificate() {
  return new Promise((resolve, reject) => {
    const socket = NodeTls.connect(
      {
        host: `relay.${domain}`,
        port: 443,
        servername: `prod-probe.${tunnelZone}`,
        timeout: 12_000,
      },
      () => {
        socket.end();
        resolve();
      },
    );
    socket.once("error", reject);
    socket.once("timeout", () => socket.destroy(new Error("Tunnel zone TLS check timed out.")));
  });
}

async function checkZones() {
  for (const name of new Set([domain, tunnelZone])) {
    const id = await activeZoneId(readCloudflare, accountId, name);
    const records = `/zones/${id}/dns_records`;
    if (name === tunnelZone) await readCloudflare(records, { per_page: "1" });
    else if (applying) {
      for await (const page of cloudflarePages(readCloudflare, records, {
        type: "CNAME",
        "name.startswith": "prod-",
        "content.endswith": ".cfargotunnel.com",
      })) {
        if (
          page.some(
            ({ name: hostname }) =>
              hostname.endsWith(`.${name}`) &&
              /^prod-[0-9a-f]{16}$/.test(hostname.slice(0, -name.length - 1)),
          )
        )
          throw new Error("Unlink computers using the old tunnel zone before applying.");
      }
    }
  }
  if (tunnelZone !== domain) await checkTunnelCertificate();
}
const clerk = (path, method, body) =>
  request(`Clerk ${path}`, `https://api.clerk.com/v1${path}`, `Bearer ${secretKey}`, method, body);
const [, branch, instance, domains, templates, redirectUrls] = await Promise.all([
  checkZones(),
  request(
    "PlanetScale branch lookup",
    `https://api.planetscale.com/v1/organizations/${organization}/databases/bottega-relay/branches/main`,
    `${process.env.PLANETSCALE_API_TOKEN_ID}:${process.env.PLANETSCALE_API_TOKEN}`,
  ),
  clerk("/instance"),
  clerk("/domains"),
  clerk("/jwt_templates"),
  clerk("/redirect_urls"),
]);

if (
  !branch.ready ||
  branch.cluster_name !== "PS_5_AWS_ARM" ||
  branch.replicas !== 0 ||
  branch.region?.slug !== "us-west"
) {
  throw new Error(
    "The bottega-relay main branch must be the existing PS_5 ARM single node in us-west.",
  );
}
if (
  instance.environment_type !== "production" ||
  !domains.data?.some((entry) => entry.name === domain && !entry.is_satellite)
) {
  throw new Error(
    "The Clerk secret key must belong to the production instance for getbottega.app.",
  );
}

const templateName = "bottega-relay";
const relayTemplate = (entries) => entries.find((entry) => entry.name === templateName);
const hasRelayAudience = (entry) => {
  const audience = entry?.claims?.aud;
  return audience === templateName || (Array.isArray(audience) && audience.includes(templateName));
};
const template = relayTemplate(templates);
if (template && !hasRelayAudience(template)) {
  throw new Error("The existing bottega-relay JWT template has a different audience.");
}

const requiredOrigins = ["bottega://app", "bottega-dev://app"];
const requiredRedirectUrls = [
  "bottega://app/",
  "bottega-dev://app/",
  "https://www.getbottega.app/auth/desktop/",
];
const currentOrigins = instance.allowed_origins ?? [];
const origins = [...new Set([...currentOrigins, ...requiredOrigins])];
const currentRedirectUrls = new Set(
  (Array.isArray(redirectUrls) ? redirectUrls : []).map((entry) => entry?.url).filter(Boolean),
);
const missingRedirectUrls = requiredRedirectUrls.filter((url) => !currentRedirectUrls.has(url));
if (applying) {
  if (requiredOrigins.some((origin) => !currentOrigins.includes(origin))) {
    await clerk("/instance", "PATCH", { allowed_origins: origins });
    const updated = await clerk("/instance");
    if (!requiredOrigins.every((origin) => updated.allowed_origins?.includes(origin))) {
      throw new Error("Clerk did not retain the desktop origins.");
    }
  }
  for (const url of missingRedirectUrls) {
    await clerk("/redirect_urls", "POST", { url });
  }
  if (!template) {
    await clerk("/jwt_templates", "POST", {
      name: templateName,
      claims: { aud: templateName },
    });
    if (!hasRelayAudience(relayTemplate(await clerk("/jwt_templates"))))
      throw new Error("Clerk did not retain the relay audience.");
  }
  console.log("Clerk desktop origins, redirect URLs, and relay audience are ready.");
} else {
  console.log(
    `Clerk desktop origins: ${requiredOrigins.every((origin) => currentOrigins.includes(origin)) ? "ready" : "pending"}.`,
  );
  console.log(
    `Clerk desktop redirect URLs: ${missingRedirectUrls.length === 0 ? "ready" : "pending"}.`,
  );
  console.log(`Clerk relay JWT template: ${template ? "ready" : "pending"}.`);
}
console.log("Clerk, Cloudflare, and the existing PlanetScale database passed the preflight.");
