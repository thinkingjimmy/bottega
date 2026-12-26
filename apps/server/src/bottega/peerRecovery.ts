/**
 * [INPUT]: A stored outgoing grant, its approved origins and a descriptor probe.
 * [OUTPUT]: A bounded, directional authorization check and versioned peer state updates.
 * [POS]: Shared recovery for peer listings, calls and authenticated client address updates.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  PeerLinkCheck,
  PeerLinkRejected,
  type PeerLinkAuthorization,
  type PeerLinkRoutes,
} from "@t3tools/contracts/bottega";
import type { AuthSessionId, EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ExecutionEnvironmentDescriptor } from "@t3tools/contracts/environment";
import { PeerLinkError, type PeerLink, type PeerLinkSummary } from "@t3tools/contracts/peerLink";
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import type * as Semaphore from "effect/Semaphore";
import * as HttpBody from "effect/http/HttpBody";
import type * as HttpClient from "effect/http/HttpClient";
import type * as SqlClient from "effect/sql/SqlClient";

export type PeerRouteCapability = "linkThreadStream" | "linkClientPairing" | "linkPairingForLink";

export interface PeerLinkRow {
  readonly peer_session_id: AuthSessionId | null;
  readonly environment_id: string;
  readonly secret_name: string;
  readonly label: string;
  readonly urls_json: string;
  readonly access: string;
  readonly linked_at: string;
  readonly expires_at: string;
  readonly last_reached_at: string | null;
  readonly last_error: string | null;
  readonly fenced: number;
  readonly candidate_urls_json: string;
  readonly route_revision: string;
  readonly managed_routes: number;
  readonly blocked_reason: "invalid" | "revoked" | null;
  readonly revocation_error: string | null;
}

export interface PeerAttempt {
  readonly revision: string;
  readonly order: number;
}

export const encodeUrls = Schema.encodeEffect(Schema.fromJsonString(Schema.Array(Schema.String)));
export const decodeUrls = Schema.decodeUnknownEffect(
  Schema.fromJsonString(Schema.Array(Schema.String)),
);

const checkResponse = Schema.decodeUnknownOption(PeerLinkCheck);
const rejected = Schema.decodeUnknownOption(PeerLinkRejected);

const checkGrant = Effect.fn("PeerRecovery.checkGrant")(function* (
  http: HttpClient.HttpClient,
  url: string,
  token: string,
  grant: PeerLinkCheck,
): Effect.fn.Return<PeerLinkAuthorization> {
  const response = yield* http
    .post(`${url}/api/peer-link/check`, {
      headers: { authorization: `Bearer ${token}` },
      body: HttpBody.jsonUnsafe(grant),
    })
    .pipe(Effect.option);
  if (Option.isNone(response)) return "unverified";
  const { status, json } = response.value;
  if (status === 403) return "forbidden";
  if (status === 404 || status === 405) return "unsupported";
  if (status === 401) {
    // A missing or stalled error body cannot undo the HTTP refusal.
    const refusal = yield* json.pipe(
      Effect.map(rejected),
      Effect.timeout("250 millis"),
      Effect.orElseSucceed(Option.none),
    );
    return Option.isSome(refusal) ? refusal.value.reason : "invalid";
  }
  if (status !== 200) return "unverified";
  const result = yield* json.pipe(Effect.map(checkResponse), Effect.orElseSucceed(Option.none));
  if (Option.isNone(result)) return "unverified";
  const confirmed = result.value;
  return confirmed.sourceEnvironmentId === grant.sourceEnvironmentId &&
    confirmed.targetEnvironmentId === grant.targetEnvironmentId &&
    confirmed.access === grant.access
    ? "verified"
    : "forbidden";
});

type Probe = (
  url: string,
  environmentId: EnvironmentId,
  delay?: Duration.Duration,
) => Effect.Effect<Option.Option<ExecutionEnvironmentDescriptor>>;
type ReadLink = (id: EnvironmentId) => Effect.Effect<Option.Option<PeerLinkRow>, PeerLinkError>;
type Route = { readonly url: string; readonly peer: ExecutionEnvironmentDescriptor };

const outcomePriority = ["no_route", "unresponsive", "unsupported", "unverified", "timeout"];

export const makePeerRecovery = ({
  sql,
  lock,
  http,
  origin,
  managedOrigin,
  sendsInClear,
  preferEncrypted,
  probe,
  readRow,
  toLink,
  tokenFor,
  self,
  failStorage,
}: {
  sql: SqlClient.SqlClient;
  lock: Semaphore.Semaphore;
  http: HttpClient.HttpClient;
  origin: (url: string) => Effect.Effect<string, PeerLinkError>;
  managedOrigin: (url: string) => Effect.Effect<string, PeerLinkError>;
  sendsInClear: (url: string) => boolean;
  preferEncrypted: (origins: ReadonlyArray<string>) => ReadonlyArray<string>;
  probe: Probe;
  readRow: ReadLink;
  toLink: (row: PeerLinkRow) => Effect.Effect<PeerLink, PeerLinkError>;
  tokenFor: (row: PeerLinkRow) => Effect.Effect<Option.Option<Uint8Array>, PeerLinkError>;
  self: Effect.Effect<EnvironmentId>;
  failStorage: (error: unknown) => Effect.Effect<never, PeerLinkError>;
}) => {
  const enabled = !isHidden("connect-delegation-retry");
  const settled = new Map<string, number>();
  let order = 0;
  const begin = (row: PeerLinkRow): PeerAttempt => ({
    revision: row.route_revision,
    order: ++order,
  });
  const current = (row: PeerLinkRow, attempt: PeerAttempt) =>
    row.route_revision === attempt.revision && row.blocked_reason === null;

  const updateRoutes = Effect.fn("PeerRecovery.updateRoutes")(function* (input: PeerLinkRoutes) {
    if (!enabled) return false;
    const allowed = yield* Effect.forEach(input.urls, (url) =>
      managedOrigin(url).pipe(Effect.option),
    );
    const offered = [...new Set(allowed.flatMap(Option.toArray))];
    const stored = yield* readRow(input.environmentId);
    if (Option.isNone(stored)) return false;
    const row = stored.value;
    if (row.managed_routes !== 1 || row.route_revision !== input.revision || row.blocked_reason)
      return false;
    const previous = yield* decodeUrls(row.urls_json).pipe(Effect.catch(failStorage));
    // Never downgrade an encrypted link to plain http via route refresh.
    const urls = previous.some((url) => !sendsInClear(url))
      ? offered.filter((url) => !sendsInClear(url))
      : preferEncrypted(offered);
    const verified = previous.filter((url) => urls.includes(url));
    const candidates = urls.filter((url) => !verified.includes(url));
    // An authenticated replacement is authoritative even when it withdraws the last route.
    const updated = yield* sql`
      UPDATE peer_environment_links SET urls_json = ${yield* encodeUrls(verified).pipe(Effect.catch(failStorage))},
        candidate_urls_json = ${yield* encodeUrls(candidates).pipe(Effect.catch(failStorage))}, route_revision = lower(hex(randomblob(16)))
      WHERE environment_id = ${input.environmentId} AND route_revision = ${input.revision}
        AND blocked_reason IS NULL AND expires_at > ${DateTime.formatIso(yield* DateTime.now)}
      RETURNING environment_id
    `.pipe(Effect.catch(failStorage));
    return updated.length === 1;
  });

  const save = (
    id: EnvironmentId,
    attempt: PeerAttempt,
    outcome: {
      readonly authorization: PeerLinkAuthorization;
      readonly error: string | null;
      readonly route?: Route;
    },
  ) =>
    lock.withPermits(1)(
      Effect.gen(function* () {
        const latest = yield* readRow(id);
        if (Option.isNone(latest) || !current(latest.value, attempt)) return false;
        const row = latest.value;
        const { authorization, route } = outcome;
        const blocked = authorization === "invalid" || authorization === "revoked";
        if (!blocked && (settled.get(id) ?? 0) > attempt.order) return false;
        const now = yield* DateTime.now;
        if (DateTime.isLessThanOrEqualTo(DateTime.makeUnsafe(row.expires_at), now)) return false;
        const verified = authorization === "verified";
        let urls = row.urls_json;
        let candidates = row.candidate_urls_json;
        if (route !== undefined && verified) {
          const pending = yield* decodeUrls(candidates).pipe(Effect.catch(failStorage));
          if (pending.includes(route.url)) {
            const known = yield* decodeUrls(urls).pipe(Effect.catch(failStorage));
            urls = yield* encodeUrls([...known, route.url]).pipe(Effect.catch(failStorage));
            candidates = yield* encodeUrls(pending.filter((url) => url !== route.url)).pipe(
              Effect.catch(failStorage),
            );
          }
        }
        const result = yield* sql`
      UPDATE peer_environment_links
      SET last_reached_at = ${verified ? DateTime.formatIso(now) : row.last_reached_at},
          last_error = ${verified ? null : (outcome.error ?? row.last_error)},
          blocked_reason = ${blocked ? authorization : null},
          label = ${route?.peer.label ?? row.label}, urls_json = ${urls}, candidate_urls_json = ${candidates}
      WHERE environment_id = ${id} AND route_revision = ${attempt.revision} AND blocked_reason IS NULL
      RETURNING environment_id
    `.pipe(Effect.catch(failStorage));
        if (result.length > 0) settled.set(id, Math.max(settled.get(id) ?? 0, attempt.order));
        return result.length > 0;
      }),
    );

  const inspect = Effect.fn("PeerRecovery.inspect")(function* (
    row: PeerLinkRow,
    link: PeerLink,
    token: string,
    listing: boolean,
    required?: ReadonlyArray<PeerRouteCapability>,
  ) {
    const attempt = begin(row);
    const candidates = enabled
      ? yield* decodeUrls(row.candidate_urls_json).pipe(Effect.catch(failStorage))
      : [];
    const urls = [...new Set([...link.urls, ...candidates])];
    const sourceEnvironmentId = yield* self;
    let reason: PeerLinkAuthorization = "no_route";
    let checking = 0;
    const note = (next: PeerLinkAuthorization) => {
      if (outcomePriority.indexOf(next) > outcomePriority.indexOf(reason)) reason = next;
    };
    const visit = Effect.fn("PeerRecovery.visit")(function* (url: string) {
      const safe = yield* (row.managed_routes === 1 ? managedOrigin : origin)(url).pipe(
        Effect.option,
      );
      if (Option.isNone(safe) || safe.value !== url) return yield* Effect.fail("no_route" as const);
      note("unresponsive");
      const found = yield* probe(
        url,
        link.environmentId,
        listing ? Duration.millis(500) : undefined,
      );
      if (Option.isNone(found)) return yield* Effect.fail("unresponsive" as const);
      const peer = found.value;
      if (required?.some((feature) => !peer.capabilities[feature])) {
        note("unsupported");
        return yield* Effect.fail("unsupported" as const);
      }
      const route = { url, peer };
      // Legacy peers still authenticate real calls on previously verified routes.
      if (
        !enabled ||
        !peer.capabilities.peerLinkCheck ||
        !peer.capabilities.mcpModeLimitHeader ||
        !peer.capabilities.linkFence
      ) {
        if (!listing && !candidates.includes(url))
          return { authorization: "verified" as const, route };
        note("unsupported");
        return yield* Effect.fail("unsupported" as const);
      }
      const latest = yield* readRow(link.environmentId);
      if (
        Option.isNone(latest) ||
        !current(latest.value, attempt) ||
        DateTime.isLessThanOrEqualTo(link.expiresAt, yield* DateTime.now)
      ) {
        return yield* Effect.fail("unverified" as const);
      }
      checking++;
      const authorization = yield* checkGrant(http, url, token, {
        sourceEnvironmentId,
        targetEnvironmentId: link.environmentId,
        access: link.access,
      }).pipe(
        Effect.timeoutOption(Duration.seconds(3)),
        Effect.map(Option.getOrElse(() => "timeout" as const)),
      );
      checking--;
      if (
        authorization === "verified" ||
        authorization === "invalid" ||
        authorization === "revoked" ||
        authorization === "forbidden"
      )
        return { authorization, route };
      note(authorization);
      return yield* Effect.fail(authorization);
    });
    const race =
      urls.length === 0 ? Effect.succeedNone : Effect.raceAll(urls.map(visit)).pipe(Effect.option);
    const answer = listing
      ? yield* race.pipe(Effect.timeoutOption("3 seconds"), Effect.map(Option.flatten))
      : yield* race;
    const winner = Option.getOrUndefined(answer);
    const authorization: PeerLinkAuthorization =
      winner?.authorization ?? (checking > 0 ? "timeout" : (reason as PeerLinkAuthorization));
    const route = winner?.authorization === "verified" ? winner.route : undefined;
    if (listing || authorization !== "verified" || (route && candidates.includes(route.url))) {
      const saved = yield* save(link.environmentId, attempt, {
        authorization,
        error: null,
        ...(route ? { route } : {}),
      });
      if (!saved) return { attempt, authorization: "unverified" as const, route: undefined };
    }
    return { attempt, authorization, route };
  });

  const statusOf = Effect.fn("PeerRecovery.statusOf")(function* (
    row: PeerLinkRow,
  ): Effect.fn.Return<PeerLinkSummary | null, PeerLinkError> {
    const link = yield* toLink(row);
    if (DateTime.isLessThanOrEqualTo(link.expiresAt, yield* DateTime.now))
      return { ...link, status: "expired" };
    if (row.blocked_reason)
      return { ...link, status: "unreachable", authorization: row.blocked_reason };
    if (!enabled) return { ...link, status: "unreachable", authorization: "unverified" };
    const token = yield* tokenFor(row);
    const authorization = Option.isNone(token)
      ? "invalid"
      : (yield* inspect(row, link, new TextDecoder().decode(token.value), true)).authorization;
    const latest = yield* readRow(link.environmentId);
    if (Option.isNone(latest)) return null;
    const currentRow = latest.value;
    const checked =
      currentRow.blocked_reason ??
      (currentRow.route_revision === row.route_revision ? authorization : "unverified");
    const currentLink = yield* toLink(currentRow);
    if (DateTime.isLessThanOrEqualTo(currentLink.expiresAt, yield* DateTime.now))
      return { ...currentLink, status: "expired" };
    return {
      ...currentLink,
      status: checked === "verified" ? "reachable" : "unreachable",
      authorization: checked,
      ...(currentRow.managed_routes === 1
        ? {
            routeRevision: currentRow.route_revision,
            candidateUrls: yield* decodeUrls(currentRow.candidate_urls_json).pipe(
              Effect.catch(failStorage),
            ),
          }
        : {}),
    };
  });

  return {
    inspect,
    statusOf,
    updateRoutes: (input: PeerLinkRoutes) => lock.withPermits(1)(updateRoutes(input)),
    save,
  };
};
