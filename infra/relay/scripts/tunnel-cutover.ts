/**
 * [INPUT]: Relay and tunnel hostnames, and read access to the source Cloudflare zone.
 * [OUTPUT]: Wildcard certificate verification and discovery of managed computer records.
 * [POS]: Shared by the full relay deployment and the configuration-only cutover.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as NodeTls from "node:tls";
import { cloudflarePages, type cloudflareReader } from "./cloudflare-read.ts";

export function verifyTunnelCertificate(relay: string, zone: string) {
  return new Promise<void>((resolve, reject) => {
    // The relay reaches Cloudflare's edge before the target zone has a device record.
    const socket = NodeTls.connect(
      { host: relay, port: 443, servername: `prod-probe.${zone}`, timeout: 12_000 },
      () => {
        socket.end();
        resolve();
      },
    );
    socket.once("error", reject);
    socket.once("timeout", () => socket.destroy(new Error("Tunnel zone TLS check timed out.")));
  });
}

export async function hasComputerDns(
  read: ReturnType<typeof cloudflareReader>,
  zoneId: string,
  zone: string,
) {
  for await (const page of cloudflarePages<{ name: string }>(read, `/zones/${zoneId}/dns_records`, {
    type: "CNAME",
    "name.startswith": "prod-",
    "content.endswith": ".cfargotunnel.com",
  })) {
    if (
      page.some(
        ({ name }) =>
          name.endsWith(`.${zone}`) && /^prod-[0-9a-f]{16}$/.test(name.slice(0, -zone.length - 1)),
      )
    )
      return true;
  }
  return false;
}
