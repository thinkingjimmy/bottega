/**
 * [INPUT]: Verified Base peers and the host's current direct and tunnel endpoints.
 * [OUTPUT]: Signed route updates for existing channels in both directions.
 * [POS]: An assisting client carries opaque envelopes. It cannot name a new destination or change access.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { BaseIdentity } from "@t3tools/shared/bottega/baseEnvelope";
import { parseBaseEnvelope } from "@t3tools/shared/bottega/baseEnvelope";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { AccessError, BaseAccessStore } from "./BaseAccessStore.ts";
import { baseOrigins, type makeTransport } from "./BaseAccessTransport.ts";
import type { makeGrants } from "./Grants.ts";
import { encode, parse } from "./codec.ts";

const decode = Schema.decodeUnknownEffect(Schema.Array(Schema.String).check(Schema.isMaxLength(8)));
const denied = () => new AccessError({ code: "denied" });
export const makeRouteUpdates = Effect.fn("BaseAccess.routeUpdates")(function* (
  transport: Effect.Success<ReturnType<typeof makeTransport>>,
  grants: Effect.Success<ReturnType<typeof makeGrants>>,
) {
  const { sql } = yield* BaseAccessStore;
  const offer = Effect.fn("BaseAccess.offerRoutes")(function* (current: readonly string[]) {
    if (!current.length) return [];
    const peers = yield* sql<{
      identity: string;
    }>`SELECT DISTINCT identity FROM bottega_base_channels
      WHERE state IN ('active','prepared','receipt') AND peer_id<>${transport.identity.id}`;
    return yield* Effect.forEach(peers, ({ identity }) =>
      Effect.gen(function* () {
        const peer = parse<BaseIdentity>(identity);
        return {
          peer: peer.id,
          packet: yield* transport.send(
            peer,
            "routes",
            "request",
            SecureRandom.uuidV4Unsafe(),
            current,
          ),
        };
      }),
    );
  });
  const refresh = Effect.fn("BaseAccess.refreshRoutes")(function* (packet: string) {
    const { kid } = yield* Effect.try({ try: () => parseBaseEnvelope(packet), catch: denied });
    const channels = yield* sql<{
      peer_id: string;
      channel_id: string;
      direction: "in" | "out";
      identity: string;
    }>`
      SELECT peer_id,channel_id,direction,identity FROM bottega_base_channels
      WHERE state IN ('active','prepared','receipt') AND json_extract(identity,'$.fingerprint')=${kid}`;
    if (!channels.length) return yield* denied();
    const peer = parse<BaseIdentity>(channels[0]!.identity);
    const message = yield* transport.receive(peer, packet, {
      direction: "request",
      purposes: ["routes"],
    });
    const routes = baseOrigins(yield* decode(message.data));
    if (!routes.length) return yield* denied();
    let updated = false;
    for (const row of channels) {
      const pin = yield* grants
        .channel(row.peer_id, row.channel_id, row.direction, true)
        .pipe(Effect.option);
      if (pin._tag === "None" || pin.value.identity.fingerprint !== peer.fingerprint) continue;
      const next = [...new Set([...routes, ...pin.value.routes])].slice(0, 8);
      const saved =
        yield* sql`UPDATE bottega_base_channels SET routes=${encode(next)},trust=json_set(trust,'$.routesAt',${message.issued})
       WHERE peer_id=${peer.id} AND channel_id=${row.channel_id} AND direction=${row.direction} AND identity=${row.identity}
       AND state IN ('active','prepared','receipt') AND coalesce(json_extract(trust,'$.routesAt'),0)<${message.issued} RETURNING channel_id`;
      updated ||= saved.length > 0;
    }
    return { updated };
  });
  return { offer, refresh };
});
