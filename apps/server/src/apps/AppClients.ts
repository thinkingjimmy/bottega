/**
 * [INPUT]: An authenticated WebSocket, the host session row and the published manifest.
 * [OUTPUT]: A scoped App caller and a restricted asset grant tied to its active connection.
 * [POS]: Shared by App RPCs and the HTTP asset routes. No session token or account goes into a URL.
 * [PROTOCOL]: Update this header when making changes.
 */
// oxlint-disable-next-line effecttsgo/node-builtin-import -- Mount identifiers use the same OS randomness as host snapshot IDs.
import * as NodeCrypto from "node:crypto";
import { AppClientSurface } from "@t3tools/contracts/auth";
import type { AppSupportedClients } from "@t3tools/contracts/bottega";
import { bottegaDesktopScheme } from "@t3tools/shared/bottega/brand";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import type { AuthenticatedSession } from "../auth/EnvironmentAuth.ts";
import { appError } from "./AppPaths.ts";

export const RestrictedMount = Schema.Struct({
  clientSurface: AppClientSurface,
  connection: Schema.String,
  ancestor: Schema.String,
  activationId: Schema.String,
});
export type RestrictedMount = typeof RestrictedMount.Type;

export type AppClient = {
  readonly sessionId: AuthenticatedSession["sessionId"];
  readonly canRead: boolean;
  readonly canManage: boolean;
  readonly connection: string;
  readonly surface: Effect.Effect<AppClientSurface | undefined>;
};
export const CurrentAppClient = Context.Reference<AppClient | undefined>(
  "bottega/apps/CurrentAppClient",
  { defaultValue: () => undefined },
);

export function supportsClient(
  supported: AppSupportedClients | undefined,
  surface: AppClientSurface | undefined,
) {
  return !supported || (surface !== undefined && supported.includes(surface));
}

export function effectiveClients(
  supported: AppSupportedClients | undefined,
  kind: "project" | "dataset" | "published",
) {
  if (kind === "published") return supported;
  if (!supported) return kind === "project" ? [] : undefined;
  return supported.filter((surface) => surface === "desktop");
}

export const currentAppSurface = Effect.gen(function* () {
  const caller = yield* CurrentAppClient;
  return caller ? yield* caller.surface : undefined;
});

const isAppClientSurface = Schema.is(AppClientSurface);
export const appConnectionSurface = Effect.fn("AppClients.connectionSurface")(
  function* (sql: SqlClient.SqlClient, session: AuthenticatedSession) {
    const now = yield* Clock.currentTimeMillis;
    const [row] = yield* sql<{
      surface: unknown;
      expires: string;
    }>`SELECT client_surface AS surface, expires_at AS expires
      FROM auth_sessions WHERE session_id=${session.sessionId} AND revoked_at IS NULL`;
    if (!row || !(Date.parse(row.expires) > now) || !isAppClientSurface(row.surface)) return;
    if (session.clientSurface !== undefined && session.clientSurface !== row.surface) return;
    return row.surface;
  },
  Effect.orElseSucceed(() => undefined),
);

export function connectAppClient(
  service: { connectClient: ReturnType<typeof makeAppClients>["connect"] },
  sql: SqlClient.SqlClient,
  session: AuthenticatedSession,
) {
  return service.connectClient(
    appConnectionSurface(sql, session),
    session.scopes,
    session.sessionId,
  );
}
export function makeAppClients(devUrl?: URL) {
  const connected = new Map<string, AppClient>();
  let serial = 0;
  // Grants do not survive a process restart, even if its session has been restored.
  const prefix = NodeCrypto.randomBytes(18).toString("base64url");
  const connect = Effect.fn("AppClients.connect")(function* (
    surface: AppClient["surface"],
    scopes: AuthenticatedSession["scopes"],
    sessionId: AuthenticatedSession["sessionId"],
  ) {
    const connection = prefix + "-" + ++serial;
    const client = {
      connection,
      sessionId,
      // Queued file commits recheck the connection as well as the durable session.
      surface: Effect.suspend(() => (connected.has(connection) ? surface : Effect.undefined)),
      canRead: scopes.includes("filesystem:read") && scopes.includes("orchestration:read"),
      canManage:
        scopes.includes("filesystem:read") &&
        scopes.includes("filesystem:write") &&
        scopes.includes("orchestration:operate") &&
        scopes.includes("access:write"),
    };
    connected.set(connection, client);
    yield* Effect.addFinalizer(() =>
      Effect.sync(() => {
        connected.delete(connection);
      }),
    );
    return client;
  });
  const restrict = Effect.fn("AppClients.restrict")(function* (
    supported: AppSupportedClients | undefined,
    embedOrigin: string | undefined,
    activationId: string,
  ) {
    if (!supported) return;
    const client = yield* CurrentAppClient;
    const clientSurface = yield* currentAppSurface;
    if (
      !client ||
      connected.get(client.connection) !== client ||
      !clientSurface ||
      !supported.includes(clientSurface)
    ) {
      return yield* appError("This App does not run on this client.", "unsupported_client");
    }
    let ancestor = "'self'";
    if (clientSurface === "desktop") {
      if (embedOrigin !== undefined && embedOrigin !== devUrl?.origin)
        return yield* appError("Invalid desktop App origin.", "unsupported_client");
      ancestor = embedOrigin ?? `${bottegaDesktopScheme(devUrl !== undefined)}://app`;
    } else if (embedOrigin !== undefined) {
      if (embedOrigin !== devUrl?.origin)
        return yield* appError("Invalid App origin.", "unsupported_client");
      ancestor = embedOrigin;
    }
    return { clientSurface, connection: client.connection, ancestor, activationId };
  });
  const active = Effect.fn("AppClients.active")(function* (restriction: RestrictedMount) {
    const client = connected.get(restriction.connection);
    return client !== undefined && (yield* client.surface) === restriction.clientSurface;
  });
  const signingKey = NodeCrypto.randomBytes(32);
  // This separate credential is only delivered over the authenticated RPC channel.
  // A URL copied out of an iframe is insufficient, even on the same host.
  const channel = (restriction: RestrictedMount | undefined, mount: string) => {
    if (restriction?.clientSurface !== "desktop") return {};
    return {
      desktopChannel: NodeCrypto.createHmac("sha256", signingKey).update(mount).digest("base64url"),
    };
  };
  const authorizeRequest = Effect.fn("AppClients.authorizeRequest")(function* (
    restriction: RestrictedMount,
    caller: Effect.Effect<string | undefined>,
    mount?: string,
  ) {
    const client = connected.get(restriction.connection);
    if (!client) return false;
    const actual = yield* caller;
    if (actual !== client.sessionId) {
      if (!actual || !mount || restriction.clientSurface !== "desktop") return false;
      const expected = Buffer.from("channel:" + channel(restriction, mount).desktopChannel);
      const input = Buffer.from(actual);
      if (input.length !== expected.length || !NodeCrypto.timingSafeEqual(input, expected))
        return false;
    }
    return yield* active(restriction);
  });
  return { connect, restrict, active, authorizeRequest, channel };
}
