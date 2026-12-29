import {
  AuthMcpClientAccess,
  AuthMcpRegistrationError,
  AuthMcpTokenError,
  MCP_PEER_LINK_SOFTWARE_ID,
} from "@t3tools/contracts/auth";
// bottega: Isolate local revocation receipts and the retired grant from active peer links.
import { makePeerRevocations, type RetireForSignOut } from "../bottega/peerRevocations.ts";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
// bottega: Share the route revision between probes and real calls.
import type { PeerLinkRoutes } from "@t3tools/contracts/bottega";
import {
  decodeUrls,
  encodeUrls,
  makePeerRecovery,
  type PeerAttempt,
  type PeerLinkRow,
  type PeerRouteCapability,
} from "../bottega/peerRecovery.ts";
import type { ExecutionEnvironmentCapabilities } from "@t3tools/contracts/environment";
import { EnvironmentHttpApi } from "@t3tools/contracts/environmentHttp";
import { managedCapabilityDenial } from "@t3tools/contracts/managedPolicy";
import {
  type PeerLink,
  type PeerLinkCreateInput,
  type PeerLinkName,
  type PeerLinkSummary,
  type PeerRevocation,
  PeerLinkError,
} from "@t3tools/contracts/peerLink";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import * as Arr from "effect/Array";
import * as Cause from "effect/Cause";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Digest from "effect/crypto/Digest";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Base64Url from "effect/encoding/Base64Url";
import * as Hex from "effect/encoding/Hex";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";
import * as Redacted from "effect/Redacted";
import * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";
// bottega: Serialize per-peer row replacement so concurrent renewals never miss revoking a displaced grant.
import * as Semaphore from "effect/Semaphore";
import * as SqlClient from "effect/sql/SqlClient";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientError from "effect/http/HttpClientError";
import * as HttpApi from "effect/http-api/HttpApi";
import * as HttpApiClient from "effect/http-api/HttpApiClient";
import * as NodeNet from "node:net";
import { isLocalLoopbackHost, isTailnetHost } from "@t3tools/shared/hostClassification";
import * as HostProcess from "@t3tools/shared/HostProcess";

import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import * as ServerEnvironment from "../environment/ServerEnvironment.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as PeerNameLookup from "./PeerNameLookup.ts";

const PeerHttpApi = HttpApi.make(EnvironmentHttpApi.identifier)
  .add(EnvironmentHttpApi.groups.metadata)
  .add(EnvironmentHttpApi.groups.mcpOAuth)
  .annotateMerge(EnvironmentHttpApi.annotations);

/** The redirect registered for a link. Nothing ever listens there: the code comes back in the response. */
const LINK_REDIRECT_URI = "http://127.0.0.1/t3code-peer-link";
/**
 * How long a peer's descriptor or MCP handshake may take before a route counts
 * as unreachable. A tailnet or relayed route to a machine that is waking up takes longer.
 */
export const probeTimeout = (origin: string) =>
  isLocalLoopbackHost(new URL(origin).hostname) ? Duration.seconds(3) : Duration.seconds(10);
/** Node's TLS verification code in a failed request's cause chain, if any. */
const certificateErrorCode = (error: unknown) => {
  let current = error;
  for (let depth = 0; depth < 6 && Predicate.isObject(current); depth++) {
    if (
      Predicate.hasProperty(current, "code") &&
      typeof current.code === "string" &&
      /CERT|SELF_SIGNED|UNABLE_TO_(GET|VERIFY)|INVALID_(CA|PURPOSE)|PATH_LENGTH_EXCEEDED|HOSTNAME_MISMATCH/.test(
        current.code,
      )
    )
      return current.code;
    current = Predicate.hasProperty(current, "cause") ? current.cause : undefined;
  }
  return undefined;
};

/** A usable link: where to reach the peer and the token to send there. */
export interface ResolvedPeerLink {
  // bottega: A reply belongs to the original grant and route set.
  readonly attempt: PeerAttempt;
  readonly link: PeerLink;
  /** The first address that answered as this peer. */
  readonly url: string;
  readonly token: string;
  /** What the peer said it can do when it answered. */
  readonly capabilities: ExecutionEnvironmentCapabilities;
}

/** What a link's session is called in the peer's Connections, before this environment's label. */
export const LINK_CLIENT_NAME_PREFIX = "Bottega · ";

/**
 * Links from this environment to others. Linking signs this environment in to
 * the peer's `/mcp` as an outside agent with a pairing code from the peer, the
 * same MCP OAuth flow an outside agent uses, without a browser. The peer's
 * session token is kept in the server secret store; the table keeps the rest.
 */
export class PeerLinks extends Context.Service<
  PeerLinks,
  {
    /** Why links are off here, when a managed policy switches them off; links stay unlinkable. */
    readonly disabled?: string | undefined;
    readonly link: (input: PeerLinkCreateInput) => Effect.Effect<PeerLink, PeerLinkError>;
    /**
     * Links like `link`, except that a machine whose link has not expired is
     * left as it is, with its pairing code unused.
     */
    readonly linkUnlessLinked: (
      input: PeerLinkCreateInput,
    ) => Effect.Effect<{ readonly link: PeerLink; readonly alreadyLinked: boolean }, PeerLinkError>;
    // bottega: these references never include a credential.
    readonly retireForSignOut: RetireForSignOut;
    readonly pendingRevocations: Effect.Effect<ReadonlyArray<PeerRevocation>, PeerLinkError>;
    readonly confirmRevocation: (ref: PeerRevocation) => Effect.Effect<void, PeerLinkError>;
    readonly list: Effect.Effect<ReadonlyArray<PeerLinkSummary>, PeerLinkError>;
    // bottega: Address refresh never spends a pairing credential.
    readonly updateRoutes: (input: PeerLinkRoutes) => Effect.Effect<boolean, PeerLinkError>;
    /** The unexpired links' names, from what is stored, without asking any peer. */
    readonly names: Effect.Effect<ReadonlyArray<PeerLinkName>, PeerLinkError>;
    /** The stored link, without asking the peer whether it answers. */
    readonly get: (
      environmentId: EnvironmentId,
    ) => Effect.Effect<Option.Option<PeerLink>, PeerLinkError>;
    /** Forgets the link here, then asks the peer to end the link's session. */
    readonly unlink: (
      environmentId: EnvironmentId,
    ) => Effect.Effect<{ readonly removed: boolean; readonly endedThere: boolean }, PeerLinkError>;
    /** An address that answers as the linked peer, with its token, ready to call. */
    readonly resolve: (
      environmentId: EnvironmentId,
      // bottega: Check required features on the descriptor before sending a bearer.
      required?: ReadonlyArray<PeerRouteCapability>,
    ) => Effect.Effect<ResolvedPeerLink, PeerLinkError>;
    readonly isCurrent: (resolved: ResolvedPeerLink) => Effect.Effect<boolean>;
    /** Records the outcome of a call, so listing shows whether the peer answered last time. */
    readonly recordOutcome: (
      // bottega: A late result cannot change the status of a different grant.
      resolved: ResolvedPeerLink,
      outcome: { readonly error: string | null; readonly status?: number },
    ) => Effect.Effect<void>;
    /** Records a later end the peer gives the link's session: using a link renews it there. */
    readonly recordExpiry: (
      // bottega: Renewal applies to the session that answered.
      resolved: ResolvedPeerLink,
      expiresAt: DateTime.Utc,
    ) => Effect.Effect<void>;
  }
>()("bottega/peer/PeerLinks") {}

const decodeAccess = Schema.decodeUnknownEffect(AuthMcpClientAccess);

/** Fails with a fixed storage error that keeps its cause; the log gets the details. */
const failStorage = (cause: unknown) =>
  Effect.logWarning("Peer link storage failed", cause).pipe(
    Effect.andThen(
      Effect.fail(
        new PeerLinkError({
          reason: "storage",
          message:
            "Linked environments could not be read or saved here. The server log has details.",
          cause,
        }),
      ),
    ),
  );

/** Whether credentials sent to `url` cross the network unencrypted. */
const sendsInClear = (url: string | URL) => {
  const { protocol, hostname } = url instanceof URL ? url : new URL(url);
  return protocol === "http:" && !isLocalLoopbackHost(hostname) && !isTailnetHost(hostname);
};

/**
 * An RFC 1918 address, as a home or office LAN hands out. Not the shared
 * 100.64.0.0/10 space carrier-grade NAT uses, nor link-local or test ranges:
 * plain http to those can cross networks the user doesn't control.
 */
const isLanAddress = (host: string) =>
  NodeNet.isIPv4(host) && /^(?:10|172\.(?:1[6-9]|2\d|3[01])|192\.168)\./.test(host);

/**
 * The base URL a peer is reached at, normalised to its origin. The pairing
 * code and then the link's token travel to it, so plain http off this machine
 * and the tailnet is accepted only to a LAN address. A name is refused: DNS
 * could resolve it to a public address.
 */
// bottega: The same normalization guards new and stored origins.
const peerOrigin = (url: string): Effect.Effect<string, PeerLinkError> => {
  const parsed = URL.parse(url);
  if (parsed === null || (parsed.protocol !== "https:" && parsed.protocol !== "http:")) {
    return Effect.fail(
      new PeerLinkError({
        reason: "unreachable",
        // Never the address as given: it may hold a username, password or query.
        message: "That address is not an http or https address.",
      }),
    );
  }
  if (sendsInClear(parsed) && !isLanAddress(parsed.hostname)) {
    return Effect.fail(
      new PeerLinkError({
        reason: "unreachable",
        message: `${parsed.origin} is plain http to an address outside the private LAN ranges (10.x, 172.16-31.x, 192.168.x), so the link's credentials could travel unencrypted across networks you don't control. Use its https address, its Tailscale name (.ts.net), or its address on your LAN.`,
      }),
    );
  }
  return Effect.succeed(parsed.origin);
};

/**
 * The origins a link may use. Plain http counts only when nothing encrypted is
 * offered, so an unreachable encrypted address never sends a pairing code or
 * token in clear.
 */
const preferEncrypted = (origins: ReadonlyArray<string>) => {
  const encrypted = origins.filter((origin) => !sendsInClear(origin));
  return encrypted.length > 0 ? encrypted : origins;
};

/** The system error under a failed connection, such as ECONNREFUSED or ENOTFOUND. */
const connectionCode = (cause: unknown) =>
  [cause, Predicate.hasProperty(cause, "cause") ? cause.cause : undefined]
    .map((error) => (Predicate.hasProperty(error, "code") ? error.code : undefined))
    .find(Predicate.isString);

/** What a silent linked peer reads as, wherever it is told. */
export const didNotAnswer = (peer: {
  readonly label: string;
  readonly urls: ReadonlyArray<string>;
}) => `${peer.label} did not answer at ${peer.urls.join(", ")}.`;

/**
 * No address of a linked peer answered as that peer. It names the peer and the addresses tried,
 * so a caller that says more about the failure builds its own sentence from them. Clients
 * receive it as the `PeerLinkError` it is.
 */
export class LinkedPeerSilent extends PeerLinkError.extend<LinkedPeerSilent>("LinkedPeerSilent")({
  label: Schema.String,
  urls: Schema.Array(Schema.String),
}) {
  static at(peer: { readonly label: string; readonly urls: ReadonlyArray<string> }) {
    return new LinkedPeerSilent({
      reason: "unreachable",
      message: didNotAnswer(peer),
      label: peer.label,
      urls: peer.urls,
    });
  }
}
export const isLinkedPeerSilent = Schema.is(LinkedPeerSilent);

/** Why `origin` did not answer as T3 Code, short enough for a toast. Never echoes a body. */
const probeFailure = (
  origin: string,
  error: HttpClientError.HttpClientError | Schema.SchemaError | Cause.TimeoutError,
  timeout: Duration.Duration,
) => {
  const unreachable = (message: string) => new PeerLinkError({ reason: "unreachable", message });
  const certificate = certificateErrorCode(error);
  if (certificate !== undefined) {
    return unreachable(`${origin} presented a certificate this machine rejected (${certificate}).`);
  }
  if (Cause.isTimeoutError(error)) {
    return unreachable(`${origin} did not answer within ${Duration.toSeconds(timeout)} seconds.`);
  }
  if (HttpClientError.isHttpClientError(error) && error.reason._tag === "TransportError") {
    const code = connectionCode(error.reason.cause);
    return unreachable(
      code === undefined ? `${origin} did not answer.` : `${origin} did not answer (${code}).`,
    );
  }
  return new PeerLinkError({
    reason: "not_a_t3_environment",
    message: `${origin} answered, but not as a Bottega environment this version understands.`,
  });
};

/** Whether a host is this machine's own loopback. Tests serve their peers there, so they narrow it. */
export const LoopbackHost = Context.Reference<(host: string) => boolean>(
  "bottega/peer/PeerLinks/LoopbackHost",
  { defaultValue: () => isLocalLoopbackHost },
);

/** Whether a peer holds a linked agent to its limits and keeps its work within its link. */
const linkLimitsHold = (peer: { readonly capabilities: ExecutionEnvironmentCapabilities }) =>
  peer.capabilities.mcpModeLimitHeader === true && peer.capabilities.linkFence === true;

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const secrets = yield* ServerSecretStore.ServerSecretStore;
  const random = yield* SecureRandom.SecureRandom;
  const digest = yield* Digest.Digest;
  const httpClient = yield* HttpClient.HttpClient;
  const environment = yield* ServerEnvironment.ServerEnvironment;
  const serverSettings = yield* ServerSettings.ServerSettingsService;
  const isOwnLoopback = yield* LoopbackHost;
  const disabled = managedCapabilityDenial(serverSettings.managedPolicy, "linkedEnvironments");

  /** A fresh name for one link's token; the row records it. */
  const newSecretName = random.randomBytes(16).pipe(
    Effect.map((bytes) => `peer-link-${Hex.encode(bytes)}`),
    Effect.orDie,
  );

  // Only the origin `peerOrigin` checked may receive a pairing code or token:
  // a redirect could forward them anywhere, including plain http.
  // Their connections look names up through the peer gate, so names the resolver does not
  // answer cannot hold up other outbound requests.
  const clock = yield* Clock.clockWith(Effect.succeed);
  const peerNameResolver =
    (yield* PeerNameLookup.Resolver) ??
    (yield* Effect.acquireRelease(
      Effect.all({
        executable: HostProcess.ExecutablePath,
        isExecutable: HostProcess.IsExecutable,
        environment: HostProcess.Environment,
        platform: HostProcess.Platform,
      }).pipe(Effect.map(PeerNameLookup.makeWorkerResolver)),
      (resolver) => Effect.sync(resolver.close),
    ));
  const peerNames = PeerNameLookup.make(peerNameResolver, () => clock.currentTimeMillisUnsafe());
  const peerFetch = yield* Effect.acquireRelease(
    Effect.sync(() => PeerNameLookup.makeFetch(peerNames.lookup)),
    (made) => Effect.promise(() => made.close()),
  );
  const peerHttpClient = HttpClient.transform(httpClient, (response) =>
    response.pipe(
      Effect.provideService(FetchHttpClient.RequestInit, { redirect: "manual" }),
      Effect.provideService(FetchHttpClient.Fetch, peerFetch.fetch),
    ),
  );

  const clientFor = (origin: string) =>
    HttpApiClient.make(PeerHttpApi, { baseUrl: origin }).pipe(
      Effect.provideService(HttpClient.HttpClient, peerHttpClient),
    );

  /** The environment answering at `origin`, or why nothing there answers as T3 Code. */
  const probe = (origin: string, retryDelay = Duration.seconds(1)) => {
    const timeout = probeTimeout(origin);
    return clientFor(origin).pipe(
      Effect.flatMap((client) => client.metadata.descriptor()),
      // A brief network drop must not list a live peer as down; the timeout still bounds both tries.
      Effect.retry({
        times: 1,
        schedule: Schedule.spaced(retryDelay),
        while: (error) => certificateErrorCode(error) === undefined,
      }),
      Effect.timeout(timeout),
      // No cause: a decode error can carry the response body to the client.
      Effect.mapError((error) => probeFailure(origin, error, timeout)),
    );
  };

  /** Whether `url` answers as `environmentId`, counting any failure as no. */
  const answersAs = Effect.fn("PeerLinks.answersAs")(function* (
    url: string,
    environmentId: EnvironmentId,
    retryDelay?: Duration.Duration,
  ) {
    const found = yield* probe(url, retryDelay).pipe(Effect.option);
    return Option.filter(found, (peer) => peer.environmentId === environmentId);
  });

  const toLink = Effect.fn("PeerLinks.toLink")(function* (row: PeerLinkRow) {
    return {
      environmentId: EnvironmentId.make(row.environment_id),
      label: row.label,
      urls: yield* decodeUrls(row.urls_json),
      access: yield* decodeAccess(row.access),
      linkedAt: DateTime.makeUnsafe(row.linked_at),
      // Its token predates link fencing, so the peer would not fence its work:
      // like an expired link, only a new pairing code brings it back.
      expiresAt: DateTime.makeUnsafe(row.fenced === 1 ? row.expires_at : row.linked_at),
      lastReachedAt: row.last_reached_at === null ? null : DateTime.makeUnsafe(row.last_reached_at),
      // bottega: A later successful call cannot settle a failed revocation.
      lastError: row.revocation_error ?? row.last_error,
      ...(row.revocation_error === null ? {} : { previousRevoked: false }),
    } satisfies PeerLink;
  }, Effect.catch(failStorage));

  const readRows = sql<PeerLinkRow>`
    SELECT * FROM peer_environment_links ORDER BY label, environment_id
  `.pipe(NodeSqliteClient.readOnly, Effect.catch(failStorage));

  const readRow = (environmentId: EnvironmentId) =>
    sql<PeerLinkRow>`
      SELECT * FROM peer_environment_links WHERE environment_id = ${environmentId}
    `.pipe(
      NodeSqliteClient.readOnly,
      Effect.catch(failStorage),
      Effect.map((rows) => Option.fromNullishOr(rows[0])),
    );

  /** Signs in to the peer's `/mcp` with a pairing code: register, decide, exchange. */
  const signIn = Effect.fn("PeerLinks.signIn")(
    function* (
      origin: string,
      input: PeerLinkCreateInput,
      clientName: string,
      // bottega: Include this environment's id so Connect disconnect/sign-out on the peer can revoke this link session even while offline.
      selfEnvironmentId: EnvironmentId,
    ) {
      const client = yield* clientFor(origin);
      // Only the peer's own refusals are rejections. A dropped connection or
      // an answer this version cannot read is classified below.
      const registered = yield* client.mcpOAuth
        .register({
          payload: {
            client_name: clientName,
            redirect_uris: [LINK_REDIRECT_URI],
            software_id: MCP_PEER_LINK_SOFTWARE_ID,
            // bottega: Propagate this computer's environment id to the receiving peer's session metadata.
            peer_environment_id: selfEnvironmentId,
          },
        })
        .pipe(
          // A plain Schema.Error has no tag to catch by.
          Effect.catchIf(Schema.is(AuthMcpRegistrationError), (error) =>
            Effect.fail(
              new PeerLinkError({
                reason: "pairing_rejected",
                message: `The peer refused to register this environment: ${error.message}`,
              }),
            ),
          ),
        );
      const verifier = Base64Url.encode(yield* random.randomBytes(32));
      const challenge = Base64Url.encode(
        yield* digest.digest(Digest.sha256, new TextEncoder().encode(verifier)).pipe(Effect.orDie),
      );
      const state = Base64Url.encode(yield* random.randomBytes(16));
      const resource = `${origin}/mcp`;
      const decided = yield* client.mcpOAuth
        .decision({
          headers: {},
          payload: {
            authorization: {
              response_type: "code",
              client_id: registered.client_id,
              redirect_uri: LINK_REDIRECT_URI,
              code_challenge: challenge,
              code_challenge_method: "S256",
              state: Redacted.make(state),
              resource,
            },
            decision: { _tag: "pairing-code", access: input.access, code: input.pairingCode },
          },
        })
        .pipe(
          Effect.catchTags({
            AuthMcpApprovalError: (error) =>
              Effect.fail(
                new PeerLinkError({ reason: "pairing_rejected", message: error.message }),
              ),
          }),
        );
      const redirect = URL.parse(decided.redirectTo);
      if (redirect === null) {
        return yield* new PeerLinkError({
          reason: "incompatible",
          message: `${origin} answered the sign-in with an address this version cannot read. Update both environments.`,
        });
      }
      const code = redirect.searchParams.get("code");
      if (code === null || redirect.searchParams.get("state") !== state) {
        return yield* new PeerLinkError({
          reason: "pairing_rejected",
          message:
            redirect.searchParams.get("error_description") ??
            "The peer did not approve the link. Check the pairing code and try again.",
        });
      }
      return yield* client.mcpOAuth
        .token({
          payload: {
            grant_type: "authorization_code",
            code: Redacted.make(code),
            redirect_uri: LINK_REDIRECT_URI,
            client_id: registered.client_id,
            code_verifier: Redacted.make(verifier),
            resource,
          },
        })
        .pipe(
          Effect.catchIf(Schema.is(AuthMcpTokenError), (error) =>
            Effect.fail(
              new PeerLinkError({
                reason: "pairing_rejected",
                message: `The peer refused the sign-in: ${error.message}`,
              }),
            ),
          ),
        );
    },
    (effect, origin) =>
      effect.pipe(
        // Endpoint errors are mapped above; what is left is the transport or an
        // answer this version cannot decode.
        Effect.catchTags({
          SchemaError: (cause) =>
            Effect.fail(
              new PeerLinkError({
                reason: "incompatible",
                message: `${origin} answered in a shape this version does not understand. Update both environments.`,
                cause,
              }),
            ),
          HttpClientError: (cause) =>
            Effect.fail(
              new PeerLinkError({
                reason: "unreachable",
                message: `${origin} stopped answering while linking.`,
                cause,
              }),
            ),
        }),
      ),
  );

  /**
   * The addresses that answer as `environmentId`, in the order given, with
   * what the first one answered. Addresses this environment would not send
   * credentials to are skipped; when none answers as it, the failure says why
   * for each.
   */
  // bottega: Keep safe unanswered candidates, never an address that answered as someone else.
  const managedOrigin = (url: string) =>
    peerOrigin(url).pipe(
      Effect.filterOrFail(
        (origin) => !isOwnLoopback(new URL(origin).hostname),
        () =>
          new PeerLinkError({ reason: "unreachable", message: "That address is this machine." }),
      ),
    );
  const answeringAs = Effect.fn("PeerLinks.answeringAs")(function* (
    urls: ReadonlyArray<string>,
    environmentId: EnvironmentId,
    name: string,
  ) {
    // bottega: A timeout does not withdraw a route.
    const pending = new Set<string>();
    const [valid, invalid] = Arr.separate(
      yield* Effect.forEach(urls, (url) =>
        Effect.gen(function* () {
          const origin = yield* peerOrigin(url);
          // Loopback is this machine, where anything may answer as the one picked.
          if (isOwnLoopback(new URL(origin).hostname)) {
            return yield* new PeerLinkError({
              reason: "unreachable",
              message: `${origin} is this machine, not ${name}.`,
            });
          }
          return origin;
        }).pipe(Effect.result),
      ),
    );
    // Each address is kept once, even when two spellings share an origin.
    const offered = [...new Set(valid)];
    const candidates = preferEncrypted(offered);
    const skipped = offered.filter((origin) => !candidates.includes(origin));
    const checked = yield* Effect.forEach(
      candidates,
      (origin) =>
        Effect.gen(function* () {
          // bottega: Only transient failures remain candidates.
          const descriptor = yield* probe(origin).pipe(
            Effect.tapError((error) =>
              Effect.sync(() => {
                if (error.reason === "unreachable") pending.add(origin);
              }),
            ),
          );
          if (descriptor.environmentId !== environmentId) {
            return yield* new PeerLinkError({
              reason: "unreachable",
              message: `${origin} answered as another environment, ${descriptor.label}.`,
              answeredAs: descriptor.label,
            });
          }
          return { origin, descriptor };
        }).pipe(Effect.result),
      { concurrency: "unbounded" },
    );
    const [matching, unanswered] = Arr.separate(checked);
    const first = matching[0];
    if (first === undefined) {
      const failures = [...invalid, ...unanswered];
      if (skipped.length > 0) {
        failures.push(
          new PeerLinkError({
            reason: "unreachable",
            message: `Refused to fall back to plain http (${skipped.join(", ")}) while an encrypted address is configured. Enter the LAN address explicitly if you intend to link over plain http.`,
          }),
        );
      }
      const answeredAs = failures.find((failure) => failure.answeredAs !== undefined)?.answeredAs;
      return yield* new PeerLinkError({
        reason: "unreachable",
        message: `This environment could not reach ${name}: ${failures.map((failure) => failure.message).join(" ")}`,
        ...(answeredAs === undefined ? {} : { answeredAs }),
      });
    }
    const origins = matching.map((found) => found.origin);
    // bottega: Keep candidate origins out of the verified set.
    return {
      primary: first.origin,
      peer: first.descriptor,
      origins,
      pending: [...pending].filter((url) => !origins.includes(url)),
    };
  });

  /** The peer at `url`, with every address checked for credentials first. */
  const answeringAt = Effect.fn("PeerLinks.answeringAt")(function* (urls: ReadonlyArray<string>) {
    const offered = [...new Set(yield* Effect.forEach(urls, peerOrigin))];
    const typed = offered[0]!;
    // Loopback names this machine, so it is no encrypted route to one at a LAN address.
    const origins = preferEncrypted(
      sendsInClear(typed)
        ? offered.filter((origin) => !isOwnLoopback(new URL(origin).hostname))
        : offered,
    );
    // An encrypted address wins over a plain-http one typed first, which may well be offline.
    const candidates = origins.includes(typed) ? [typed] : origins;
    return yield* Effect.firstSuccessOf(
      candidates.map((primary) =>
        probe(primary).pipe(
          Effect.map((peer) => ({
            primary,
            peer,
            // bottega: The user gave only the primary address a pairing code.
            origins: [primary],
            pending: origins.filter((origin) => origin !== primary),
          })),
        ),
      ),
    );
  });

  // bottega: Serialize peer_environment_links read+upsert swaps so concurrent link replacements each capture and revoke the exact displaced secret.
  const replaceRowLock = yield* Semaphore.make(1);

  const linkWith = Effect.fn("PeerLinks.link")(function* (
    input: PeerLinkCreateInput,
    keepLinked: boolean,
  ) {
    if (disabled !== undefined) {
      return yield* new PeerLinkError({ reason: "disabled", message: disabled });
    }
    const urls = [input.url, ...(input.alternateUrls ?? [])];
    // The user picked a machine: link through the addresses that answer as
    // it, so one that now answers as another never receives the pairing code.
    // bottega: Merge only still-advertised addresses with the previous verified set.
    const { primary, peer, origins, pending } =
      input.expectedEnvironmentId === undefined
        ? yield* answeringAt(urls)
        : yield* answeringAs(
            urls,
            input.expectedEnvironmentId,
            input.expectedLabel ?? input.expectedEnvironmentId,
          );
    const row = yield* readRow(peer.environmentId);
    const stored = Option.isSome(row) ? yield* toLink(row.value) : undefined;
    // bottega: A rejected grant cannot qualify as an existing link.
    const current =
      Option.isSome(row) &&
      !row.value.blocked_reason &&
      stored !== undefined &&
      DateTime.isGreaterThan(stored.expiresAt, yield* DateTime.now)
        ? stored
        : undefined;
    // bottega: Refresh addresses without signing in again.
    const candidates = pending.filter((url) => !stored?.urls.includes(url));
    const verified = [
      ...new Set([...origins, ...pending.filter((url) => stored?.urls.includes(url))]),
    ];
    if (keepLinked && current !== undefined) {
      if (
        input.expectedEnvironmentId !== undefined &&
        Option.isSome(row) &&
        !(
          sendsInClear(primary) &&
          stored !== undefined &&
          stored.urls.some((url) => !sendsInClear(url))
        )
      ) {
        yield* recovery.updateRoutes({
          environmentId: peer.environmentId,
          revision: row.value.route_revision,
          urls: [...origins, ...pending],
        });
      }
      return { link: current, alreadyLinked: true };
    }
    // Never downgrade a stored encrypted link (active or expired) to plain http,
    // even when picked by environmentId: the user must forget it first.
    if (
      stored !== undefined &&
      sendsInClear(primary) &&
      stored.urls.some((url) => !sendsInClear(url))
    ) {
      return yield* new PeerLinkError({
        reason: "pairing_rejected",
        message: `${stored.label} is already linked over an encrypted address (${stored.urls.join(", ")}), so it will not be replaced with plain http (${primary}). Forget that link first if you intend to switch to plain http.`,
      });
    }
    // Anything can answer as a linked machine, so an address alone renews its
    // link only where the link already reaches it, and never moves it.
    if (
      input.expectedEnvironmentId === undefined &&
      current !== undefined &&
      !current.urls.includes(primary)
    ) {
      return yield* new PeerLinkError({
        reason: "pairing_rejected",
        message: `${primary} answers as ${current.label}, which is already linked at another address. If ${current.label} moved, forget that link first.`,
      });
    }
    const self = yield* environment.getDescriptor;
    if (peer.environmentId === self.environmentId) {
      return yield* new PeerLinkError({
        reason: "self",
        message: "That address is this environment.",
      });
    }
    if (!linkLimitsHold(peer)) {
      return yield* new PeerLinkError({
        reason: "incompatible",
        message: `${peer.label} runs a Bottega version that cannot keep a linked agent's limits. Update it, then link again.`,
      });
    }
    // bottega: Pass self.environmentId so the peer can revoke our incoming session while offline.
    const issued = yield* signIn(
      primary,
      input,
      `${LINK_CLIENT_NAME_PREFIX}${self.label}`,
      self.environmentId,
    );
    const now = yield* DateTime.now;
    const linked: PeerLink = {
      environmentId: peer.environmentId,
      label: peer.label,
      // bottega: A silent previously verified address retains its original trust.
      urls: verified,
      access: input.access,
      linkedAt: now,
      expiresAt: DateTime.add(now, { seconds: issued.expires_in }),
      lastReachedAt: now,
      lastError: null,
    };
    // The token goes under a name of its own before the row points at it,
    // so the row and its token are replaced together.
    const secretName = yield* newSecretName;
    yield* secrets
      .set(secretName, new TextEncoder().encode(issued.access_token))
      .pipe(Effect.catch(failStorage));
    // A token no row names could never be removed.
    // bottega: Atomically read the previous row and write its replacement under replaceRowLock so concurrent replacements never both capture the same displaced token.
    const previous = yield* Effect.gen(function* () {
      const urlsJson = yield* encodeUrls(verified).pipe(Effect.catch(failStorage));
      const candidateUrlsJson = yield* encodeUrls(candidates).pipe(Effect.catch(failStorage));
      const { previous, landed } = yield* replaceRowLock.withPermits(1)(
        sql
          .withTransaction(
            Effect.gen(function* () {
              const existing = yield* readRow(peer.environmentId);
              // Another link can land during the sign-in, and plain http must not replace it unchecked.
              const landed = sendsInClear(primary)
                ? Option.filter(
                    existing,
                    ({ secret_name }) =>
                      Option.isNone(row) || secret_name !== row.value.secret_name,
                  )
                : Option.none();
              if (Option.isSome(landed)) {
                return { previous: existing, landed };
              }
              // bottega: The new grant owns a fresh revision. A prior revocation warning survives replacement.
              yield* identifyLegacyGrant(peer.environmentId);
              const previous = yield* readRow(peer.environmentId);
              yield* sql`
                INSERT INTO peer_environment_links (
                  environment_id, secret_name, label, urls_json, access, linked_at, expires_at,
                  last_reached_at, last_error, fenced, candidate_urls_json, route_revision, managed_routes, peer_session_id
                ) VALUES (
                  ${linked.environmentId}, ${secretName}, ${linked.label}, ${urlsJson}, ${linked.access},
                  ${DateTime.formatIso(linked.linkedAt)}, ${DateTime.formatIso(linked.expiresAt)},
                  ${DateTime.formatIso(now)}, NULL, 1, ${candidateUrlsJson}, lower(hex(randomblob(16))),
                  ${input.expectedEnvironmentId === undefined ? 0 : 1}, ${issued.peer_session_id ?? null}
                )
                ON CONFLICT (environment_id) DO UPDATE SET
                  secret_name = excluded.secret_name,
                  peer_session_id = excluded.peer_session_id,
                  fenced = excluded.fenced,
                  label = excluded.label,
                  urls_json = excluded.urls_json,
                  access = excluded.access,
                  linked_at = excluded.linked_at,
                  expires_at = excluded.expires_at,
                  last_reached_at = excluded.last_reached_at,
                  candidate_urls_json = excluded.candidate_urls_json,
                  route_revision = excluded.route_revision,
                  managed_routes = excluded.managed_routes,
                  blocked_reason = NULL,
                  last_error = NULL
              `;
              return { previous, landed };
            }),
          )
          .pipe(Effect.catchTags({ SqlError: failStorage })),
      );
      if (Option.isSome(landed)) {
        // It may be encrypted, and this link's other addresses never saw the token.
        yield* revokeAtPeer(peer.environmentId, landed.value.urls_json, issued.access_token);
        return yield* new PeerLinkError({
          reason: "pairing_rejected",
          message: `${peer.label} was linked again while this link was being made, so plain http (${primary}) did not replace it.`,
        });
      }
      return previous;
    }).pipe(Effect.onError(() => secrets.remove(secretName).pipe(Effect.ignore)));
    // Linking again replaces the old token and ends its session there, through the address that
    // just signed in: the old ones may be offline or plain http, and new alternates are unproven.
    // A racing link may leave its own behind; it is unused either way.
    // bottega: Revoke the superseded peer-link session when replacing or downgrading a link, and surface incomplete revocation.
    let previousRevoked: boolean | undefined;
    let replacementError: string | null = null;
    if (Option.isSome(previous) && previous.value.secret_name !== secretName) {
      const previousToken = yield* secrets
        .get(previous.value.secret_name)
        .pipe(
          Effect.catch((cause) =>
            Effect.logWarning("Could not read the replaced peer link's token", { cause }).pipe(
              Effect.as(Option.none()),
            ),
          ),
        );
      yield* secrets.remove(previous.value.secret_name).pipe(Effect.ignore);
      // bottega: Do not send the old token to a withdrawn, plain-http, or unproven address.
      const revokeUrls = [primary];
      const revokedPrevious = Option.isSome(previousToken)
        ? yield* revokeAtPeerUrls(
            peer.environmentId,
            revokeUrls,
            new TextDecoder().decode(previousToken.value),
          )
        : false;
      // bottega: local expiry is not proof that a renewed receiver session ended.
      if (revokedPrevious && previous.value.peer_session_id) {
        yield* confirmRevocation({
          environmentId: peer.environmentId,
          sessionId: previous.value.peer_session_id,
        });
      }
      previousRevoked = revokedPrevious;
      if (!previousRevoked) {
        replacementError = `Previous access session could not be revoked on ${peer.label}.`;
        yield* sql`
          UPDATE peer_environment_links
          SET revocation_error = ${replacementError}
          WHERE environment_id = ${peer.environmentId} AND secret_name = ${secretName}
        `.pipe(Effect.ignoreCause({ log: true }));
      }
    }
    return {
      link: {
        ...linked,
        lastError: replacementError,
        ...(previousRevoked === undefined ? {} : { previousRevoked }),
      },
      alreadyLinked: false,
    };
  });

  const link: PeerLinks["Service"]["link"] = (input) =>
    linkWith(input, false).pipe(Effect.map((result) => result.link));
  const linkUnlessLinked: PeerLinks["Service"]["linkUnlessLinked"] = (input) =>
    linkWith(input, true);

  // bottega: The existing listing drives automatic and manual checks.
  const recovery = makePeerRecovery({
    sql,
    lock: replaceRowLock,
    http: peerHttpClient,
    origin: peerOrigin,
    managedOrigin,
    sendsInClear,
    preferEncrypted,
    probe: answersAs,
    readRow,
    toLink,
    self: environment.getEnvironmentId,
    tokenFor: (row) => secrets.get(row.secret_name).pipe(Effect.catch(failStorage)),
    failStorage,
  });

  const list: PeerLinks["Service"]["list"] = Effect.gen(function* () {
    const rows = yield* readRows;
    if (disabled !== undefined) {
      const links = yield* Effect.forEach(rows, toLink);
      const now = yield* DateTime.now;
      return links.map((link) => ({
        ...link,
        status: DateTime.isLessThanOrEqualTo(link.expiresAt, now)
          ? ("expired" as const)
          : ("unreachable" as const),
        authorization: "forbidden" as const,
        lastError: disabled,
      }));
    }
    const listed = yield* Effect.forEach(rows, recovery.statusOf, { concurrency: "unbounded" });
    return listed.filter((link) => link !== null);
  });

  const names: PeerLinks["Service"]["names"] = Effect.gen(function* () {
    // bottega: Never offer a refused credential as an active link.
    const links = yield* Effect.forEach(
      (yield* readRows).filter((row) => !row.blocked_reason),
      toLink,
    );
    const now = yield* DateTime.now;
    return links.flatMap((link) =>
      DateTime.isGreaterThan(link.expiresAt, now)
        ? [{ environmentId: link.environmentId, label: link.label }]
        : [],
    );
  });

  const get: PeerLinks["Service"]["get"] = (environmentId) =>
    readRow(environmentId).pipe(
      Effect.flatMap(
        Option.match({
          onNone: () => Effect.succeedNone,
          onSome: (row) => Effect.asSome(toLink(row)),
        }),
      ),
    );

  /** Best effort: a peer that is gone or too old to revoke lets its session expire instead. */
  // bottega: Share URL-list peer revocation between unlink and link replacement.
  const revokeAtPeerUrls = Effect.fn("PeerLinks.revokeAtPeer")(
    function* (environmentId: EnvironmentId, urls: ReadonlyArray<string>, token: string) {
      // A race over no addresses never settles.
      if (urls.length === 0) return false;
      yield* Effect.raceAll(
        urls.map((url) =>
          // An address can change hands after linking; only the linked peer may see the token.
          // bottega: Enforce transport protection on stored addresses too.
          peerOrigin(url).pipe(
            Effect.flatMap((origin) =>
              answersAs(origin, environmentId).pipe(
                Effect.flatMap(Effect.fromOption),
                Effect.andThen(clientFor(origin)),
              ),
            ),
            Effect.flatMap((client) =>
              client.mcpOAuth
                .revoke({ payload: { token: Redacted.make(token) } })
                .pipe(Effect.timeout(probeTimeout(url))),
            ),
          ),
        ),
      );
      return true;
    },
    Effect.catchCause((cause) =>
      Effect.logDebug("The unlinked peer did not revoke the link's session", { cause }).pipe(
        Effect.as(false),
      ),
    ),
  );

  const revokeAtPeer = (environmentId: EnvironmentId, urlsJson: string, token: string) =>
    decodeUrls(urlsJson).pipe(
      Effect.flatMap((urls) => revokeAtPeerUrls(environmentId, urls, token)),
      Effect.catchCause((cause) =>
        Effect.logDebug("The unlinked peer did not revoke the link's session", { cause }).pipe(
          Effect.as(false),
        ),
      ),
    );

  // bottega: Retry only the retired session, even after a replacement has been linked.
  const {
    identifyLegacyGrant,
    pendingRevocations,
    confirmRevocation,
    retireForSignOut,
    removeGrant,
  } = makePeerRevocations(sql, secrets, replaceRowLock, revokeAtPeer, failStorage);

  const unlink: PeerLinks["Service"]["unlink"] = Effect.fn("PeerLinks.unlink")(
    function* (environmentId) {
      // bottega: never use the environment id alone to retry an older revocation.
      const deleted = yield* removeGrant(environmentId);
      let endedThere = false;
      for (const row of deleted) {
        // Unreadable only skips the revocation; the secret is still removed below.
        const token = yield* secrets
          .get(row.secret_name)
          .pipe(
            Effect.catch((cause) =>
              Effect.logWarning("Could not read the unlinked peer's token", { cause }).pipe(
                Effect.as(Option.none()),
              ),
            ),
          );
        yield* secrets.remove(row.secret_name).pipe(Effect.catch(failStorage));
        if (Option.isSome(token)) {
          endedThere = yield* revokeAtPeer(
            environmentId,
            row.urls_json,
            new TextDecoder().decode(token.value),
          );
        }
        if (endedThere && row.peer_session_id)
          yield* confirmRevocation({ environmentId, sessionId: row.peer_session_id });
      }
      const pending = (yield* pendingRevocations).some(
        (ref) => ref.environmentId === environmentId,
      );
      return { removed: deleted.length > 0, endedThere: endedThere && !pending };
    },
  );

  const resolve: PeerLinks["Service"]["resolve"] = Effect.fn("PeerLinks.resolve")(
    function* (environmentId, required) {
      if (disabled !== undefined) {
        return yield* new PeerLinkError({ reason: "disabled", message: disabled });
      }
      const notLinked = new PeerLinkError({
        reason: "unknown_link",
        message: `This environment is not linked to ${environmentId}. t3_environment_links lists the linked ones.`,
      });
      let row = yield* readRow(environmentId);
      if (Option.isNone(row)) return yield* notLinked;
      let link = yield* toLink(row.value);
      let stored: Option.Option<Uint8Array> = Option.none();
      for (let attempt = 0; attempt < 2; attempt += 1) {
        if (DateTime.isLessThanOrEqualTo(link.expiresAt, yield* DateTime.now)) {
          return yield* new PeerLinkError({
            reason: "expired",
            message: `The link to ${link.label} expired. Link it again with a new pairing code from ${link.label}.`,
          });
        }
        // bottega: No probes, alternate routes or task retries may reuse a rejected credential.
        if (row.value.blocked_reason)
          return yield* new PeerLinkError({
            reason: "pairing_rejected",
            message: "The delegation grant is invalid. Ask the user to authorize it again.",
          });
        stored = yield* secrets.get(row.value.secret_name).pipe(Effect.catch(failStorage));
        if (Option.isSome(stored)) break;
        const latest = yield* readRow(environmentId);
        // An unlink between the two reads removes the row before its secret.
        if (Option.isNone(latest)) return yield* notLinked;
        // A concurrent link renewal rotates the secret_name and removes the previous secret.
        if (latest.value.secret_name !== row.value.secret_name) {
          row = latest;
          link = yield* toLink(row.value);
          continue;
        }
        return yield* new PeerLinkError({
          reason: "unknown_link",
          message: `The link to ${link.label} lost its credential. Link it again.`,
        });
      }
      if (Option.isNone(stored)) {
        return yield* new PeerLinkError({
          reason: "unknown_link",
          message: `The link to ${link.label} lost its credential. Link it again.`,
        });
      }
      // bottega: Check the selected origin again before handing a token to any transport.
      const token = new TextDecoder().decode(stored.value);
      const { route, authorization, attempt } = yield* recovery.inspect(
        row.value,
        link,
        token,
        false,
        required,
      );
      if (!route) {
        if (authorization === "unsupported")
          return yield* new PeerLinkError({
            reason: "incompatible",
            message: "The linked environment does not support this operation.",
          });
        if (authorization === "forbidden")
          return yield* new PeerLinkError({
            reason: "disabled",
            message: "The linked environment does not allow this delegation.",
          });
        if (authorization === "invalid" || authorization === "revoked") {
          return yield* new PeerLinkError({
            reason: "pairing_rejected",
            message:
              authorization === "revoked"
                ? "This delegation was revoked there. Ask the user to authorize it again."
                : "The delegation grant is invalid.",
          });
        }
        return yield* LinkedPeerSilent.at(link);
      }
      const latest = yield* readRow(environmentId);
      if (
        Option.isNone(latest) ||
        latest.value.route_revision !== attempt.revision ||
        latest.value.blocked_reason ||
        DateTime.isLessThanOrEqualTo(link.expiresAt, yield* DateTime.now)
      ) {
        return yield* notLinked;
      }
      const { url, peer } = route;
      // A link made before the peer had to fence linked work, or a peer moved
      // back to such a version, would carry work past those limits.
      if (!linkLimitsHold(peer)) {
        return yield* new PeerLinkError({
          reason: "incompatible",
          message: `${link.label} runs a Bottega version that cannot keep a linked agent's limits. Update it, then link again.`,
        });
      }
      return {
        // bottega: Keep call results with the route revision that produced them.
        attempt,
        link: { ...link, label: peer.label },
        url,
        token,
        capabilities: peer.capabilities,
      };
    },
  );

  // bottega: A delayed call cannot undo a revocation, a newer result or a change of grant.
  const recordOutcome: PeerLinks["Service"]["recordOutcome"] = (resolved, outcome) =>
    recovery
      .save(resolved.link.environmentId, resolved.attempt, {
        error: outcome.error,
        authorization:
          outcome.status === 401
            ? "invalid"
            : outcome.status === 403
              ? "forbidden"
              : outcome.error === null
                ? "verified"
                : "unverified",
      })
      .pipe(Effect.asVoid, Effect.ignoreCause({ log: true }));

  const recordExpiry: PeerLinks["Service"]["recordExpiry"] = (resolved, expiresAt) =>
    sql`
      UPDATE peer_environment_links SET expires_at = ${DateTime.formatIso(expiresAt)}
      WHERE environment_id = ${resolved.link.environmentId} AND expires_at < ${DateTime.formatIso(expiresAt)}
        AND route_revision = ${resolved.attempt.revision} AND blocked_reason IS NULL
    `.pipe(Effect.asVoid, Effect.ignoreCause({ log: true }));

  return PeerLinks.of({
    disabled,
    pendingRevocations,
    confirmRevocation,
    retireForSignOut,
    link,
    linkUnlessLinked,
    list,
    // bottega: Do not send work if the grant changed during the handshake.
    isCurrent: Effect.fn("PeerLinks.isCurrent")((resolved: ResolvedPeerLink) =>
      Effect.zipWith(
        readRow(resolved.link.environmentId),
        DateTime.now,
        (stored, now) =>
          Option.isSome(stored) &&
          stored.value.route_revision === resolved.attempt.revision &&
          stored.value.blocked_reason === null &&
          DateTime.isGreaterThan(DateTime.makeUnsafe(stored.value.expires_at), now),
      ).pipe(Effect.orElseSucceed(() => false)),
    ),
    // bottega: Policy and the sender's access scope apply even to route-only changes.
    updateRoutes:
      disabled === undefined
        ? recovery.updateRoutes
        : () => Effect.fail(new PeerLinkError({ reason: "disabled", message: disabled })),
    names,
    get,
    unlink,
    resolve,
    recordOutcome,
    recordExpiry,
  });
});

export const layer = Layer.effect(PeerLinks, make);
