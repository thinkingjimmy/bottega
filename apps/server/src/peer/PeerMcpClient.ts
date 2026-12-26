import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { OrchestrationV2LinkedSender } from "@t3tools/contracts/orchestrationV2";
import { OrchestratorMcpFailure } from "@t3tools/contracts/orchestratorMcp";
import type { PeerLinkError } from "@t3tools/contracts/peerLink";
import type { ProviderInteractionMode, RuntimeMode } from "@t3tools/contracts/providerPolicy";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Ref from "effect/Ref";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as HttpBody from "effect/http/HttpBody";
// bottega: Follow only the origin whose identity and transport were checked.
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";

import * as ServerEnvironment from "../environment/ServerEnvironment.ts";
import * as McpInvocationContext from "../mcp/McpInvocationContext.ts";
import * as PeerLinks from "./PeerLinks.ts";

/** The only MCP protocol version a T3 Code `/mcp` registers. */
const PROTOCOL_VERSION = "2025-06-18";

/** A title can be any length; the header carrying it stays well under HTTP header limits. */
const SENDER_TITLE_MAX_LENGTH = 200;

/** The limits a call carries to the peer: the calling agent's modes here. */
export interface PeerCallLimits {
  readonly runtimeMode: RuntimeMode;
  readonly interactionMode: ProviderInteractionMode;
}

/**
 * Calls a linked environment's T3 MCP tools as this environment's outside
 * agent. Each call carries the calling agent's limits in `T3-Mode-Limit`, so
 * the peer enforces the narrower of those and the link's own access.
 */
export class PeerMcpClient extends Context.Service<
  PeerMcpClient,
  {
    /** Calls `tool` on the peer and decodes its structured result with `success`. */
    // bottega: The resolved call also needs the identity of the checked grant.
    readonly call: <S extends Schema.Decoder<unknown>>(
      input: PeerCallInput<S>,
    ) => Effect.Effect<S["Type"], OrchestratorMcpFailure>;
  }
>()("bottega/peer/PeerMcpClient") {}

// bottega: Keep the original call result type through grant-scoped recording.
type PeerCallInput<S extends Schema.Decoder<unknown>> = {
  readonly environmentId: EnvironmentId;
  readonly tool: string;
  readonly arguments: Record<string, unknown>;
  readonly limits: PeerCallLimits;
  readonly questionCursor?: string | undefined;
  /** The thread here the call is made for, sent as `T3-Sender-Thread`. */
  readonly sender?: OrchestrationV2LinkedSender;
  readonly success: S;
};

const ToolCallResponse = Schema.Struct({
  result: Schema.optional(
    Schema.Struct({
      content: Schema.Array(
        Schema.Struct({ type: Schema.String, text: Schema.optional(Schema.String) }),
      ),
      structuredContent: Schema.optional(Schema.Unknown),
      isError: Schema.optional(Schema.Boolean),
    }),
  ),
  error: Schema.optional(Schema.Struct({ code: Schema.Number, message: Schema.String })),
});
const decodeToolCallResponse = Schema.decodeUnknownEffect(Schema.fromJsonString(ToolCallResponse));
const decodeFailure = Schema.decodeUnknownOption(
  Schema.fromJsonString(
    Schema.Struct({ code: OrchestratorMcpFailure.fields.code, message: Schema.String }),
  ),
);

// bottega: Only the sender knows whether a lost reply can hide a committed operation.
class UnconfirmedPeerCall extends OrchestratorMcpFailure {
  readonly outcomeUnknown = true;
}

/** What is known about a lost transport. `unreachable` names the peer and the addresses that stayed silent. */
const TransportLoss = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("unreachable"),
    label: Schema.String,
    urls: Schema.Array(Schema.String),
  }),
  Schema.Struct({ kind: Schema.Literal("sessionNotStarted") }),
  Schema.Struct({ kind: Schema.Literal("replyLost") }),
  Schema.Struct({
    kind: Schema.Literal("gateway"),
    status: Schema.Number,
    toolRequestSent: Schema.Boolean,
  }),
]);
type TransportLoss = typeof TransportLoss.Type;

const NOT_RUN = "The call did not run there.";
const MAY_HAVE_RUN = "The call may still have run there.";

/** What happened and whether the call can have run there, in words a user reads too. */
const diagnose = (loss: TransportLoss) => {
  switch (loss.kind) {
    case "unreachable":
      return `${PeerLinks.didNotAnswer(loss)} It may be offline or asleep, or its address may have changed, and the call did not run there.`;
    case "sessionNotStarted":
      return `The linked environment answered a reachability check, then did not start a session. It may be waking up or restarting. ${NOT_RUN}`;
    case "replyLost":
      return `The connection to the linked environment dropped before its reply arrived. ${MAY_HAVE_RUN}`;
    case "gateway":
      return `The linked environment's address answered HTTP ${loss.status} instead of T3 Code. That is usually a tunnel or proxy in front of it reporting that T3 Code there is down, restarting, or took too long. ${loss.toolRequestSent ? MAY_HAVE_RUN : NOT_RUN}`;
  }
};

/** What the agent that asked should do next. A user is never shown this. */
const advise = (loss: TransportLoss) => {
  if (loss.kind === "unreachable") {
    return "Retrying right away rarely helps: go on with other work and try again later, or tell the user it is unreachable.";
  }
  return loss.kind === "replyLost" || (loss.kind === "gateway" && loss.toolRequestSent)
    ? "Retry a read once. Do not repeat a send or launch unless reading there shows it did not arrive; if you cannot tell, tell the user the outcome is unknown."
    : "Retry once in a moment; if it fails again, tell the user instead of retrying.";
};

/**
 * A lost transport. Its `message` is for the agent that asked: what kind of failure it was,
 * whether the call can have run there, and whether to retry. `diagnosis` is the same without
 * the retry advice, for a user. All stay `orchestration_error`, which `RemoteDelegation`
 * already follows again.
 */
export class PeerTransportFailure extends OrchestratorMcpFailure.extend<PeerTransportFailure>(
  "PeerTransportFailure",
)({ loss: TransportLoss, cause: Schema.optionalKey(Schema.Defect()) }) {
  /** `cause` is the link error behind an unreachable peer; the other losses name no error. */
  static from(loss: TransportLoss, cause?: PeerLinkError) {
    return new PeerTransportFailure({
      code: "orchestration_error",
      message: `${diagnose(loss)} ${advise(loss)}`,
      loss,
      ...(cause === undefined ? {} : { cause }),
    });
  }
  get diagnosis() {
    return diagnose(this.loss);
  }
}
export const isPeerTransportFailure = Schema.is(PeerTransportFailure);
// bottega: Keep unconfirmed-outcome checks aligned with transport losses after the request left.
export const isUnconfirmedPeerCall = (failure: OrchestratorMcpFailure) =>
  ("outcomeUnknown" in failure && failure.outcomeUnknown === true) ||
  (isPeerTransportFailure(failure) &&
    (failure.loss.kind === "replyLost" ||
      (failure.loss.kind === "gateway" && failure.loss.toolRequestSent)));

/** The handshake's own transport failure, kept apart from one after the tool request left. */
class PeerSessionNotStarted extends Schema.TaggedError<PeerSessionNotStarted>()(
  "PeerSessionNotStarted",
  { cause: Schema.Defect() },
) {}

/** A 5xx from the peer's address, which says nothing lasting about the link. */
class PeerGatewayError extends Schema.TaggedError<PeerGatewayError>()("PeerGatewayError", {
  status: Schema.Number,
  toolRequestSent: Schema.Boolean,
}) {}

/** A peer link problem, as the agent that asked hears it. */
const fromLinkError = (error: PeerLinkError) =>
  PeerLinks.isLinkedPeerSilent(error)
    ? // No address answered as this peer, so the token never left.
      PeerTransportFailure.from(
        { kind: "unreachable", label: error.label, urls: error.urls },
        error,
      )
    : new OrchestratorMcpFailure({
        code:
          error.reason === "unknown_link"
            ? "invalid_request"
            : error.reason === "expired" ||
                error.reason === "incompatible" ||
                error.reason === "pairing_rejected"
              ? "capability_denied"
              : "orchestration_error",
        message: error.message,
      });

/** A peer whose links are off, by policy or an older one's Labs beta. Not final: a task there resumes once they are on. */
const linkedEnvironmentsOffThere = new OrchestratorMcpFailure({
  code: "orchestration_error",
  message:
    "The linked environment has linked environments turned off, by its organization's policy or, on an older version, in its Settings → Labs.",
});

/** The body of an MCP response: JSON, or a single server-sent event carrying JSON. */
const responseJson = (contentType: string | undefined, text: string) =>
  contentType?.includes("text/event-stream") === true
    ? text
        .split("\n")
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice("data:".length).trim())
        .join("")
    : text;

const make = Effect.gen(function* () {
  const links = yield* PeerLinks.PeerLinks;
  const httpClient = yield* HttpClient.HttpClient;
  const environment = yield* ServerEnvironment.ServerEnvironment;
  // One MCP session per peer and address, reused across calls. The peer keeps
  // sessions in memory, so a restart there answers 404 and we start a new one.
  // bottega: Keep at most one active grant per peer and origin.
  const sessions = yield* Ref.make<ReadonlyMap<string, { revision: string; sessionId: string }>>(
    new Map(),
  );

  const post = (url: string, token: string, body: unknown, headers: Record<string, string>) =>
    httpClient
      .execute(
        HttpClientRequest.post(`${url}/mcp`).pipe(
          HttpClientRequest.setHeaders({
            accept: "application/json, text/event-stream",
            authorization: `Bearer ${token}`,
            ...headers,
          }),
          HttpClientRequest.setBody(HttpBody.text(JSON.stringify(body), "application/json")),
        ),
      )
      .pipe(Effect.provideService(FetchHttpClient.RequestInit, { redirect: "manual" }));

  // A peer that renews a used link says when it now ends; one that does not sends nothing.
  // bottega: A response belongs to the grant used to send the call.
  const recordLinkExpiry = (
    resolved: PeerLinks.ResolvedPeerLink,
    headers: Readonly<Record<string, string>>,
  ) =>
    Option.match(
      Option.filter(
        Option.flatMap(
          Option.fromNullishOr(headers[McpInvocationContext.LINK_EXPIRES_AT_HEADER]),
          DateTime.make,
        ),
        (expiresAt) => !DateTime.Equivalence(expiresAt, resolved.link.expiresAt),
      ),
      {
        onNone: () => Effect.void,
        onSome: (expiresAt) => links.recordExpiry(resolved, expiresAt),
      },
    );

  const openSession = Effect.fn("PeerMcpClient.openSession")(
    function* (
      // bottega: Refusals and renewals apply to this version only.
      resolved: PeerLinks.ResolvedPeerLink,
      limitHeader: Record<string, string>,
    ) {
      const { url, token } = resolved;
      const initialized = yield* post(
        url,
        token,
        {
          jsonrpc: "2.0",
          id: 0,
          method: "initialize",
          params: {
            protocolVersion: PROTOCOL_VERSION,
            capabilities: {},
            clientInfo: { name: "t3code-peer", version: "1" },
          },
        },
        limitHeader,
      );
      const sessionId = initialized.headers["mcp-session-id"];
      // bottega: A rejected bearer is unusable even when the session never starts.
      if (initialized.status === 401)
        yield* links.recordOutcome(resolved, { status: 401, error: "Invalid delegation grant." });
      if (initialized.status === 403) return yield* linkedEnvironmentsOffThere;
      if (initialized.status >= 500) {
        return yield* new PeerGatewayError({ status: initialized.status, toolRequestSent: false });
      }
      if (initialized.status !== 200 || sessionId === undefined) {
        return yield* new OrchestratorMcpFailure({
          code: initialized.status === 401 ? "capability_denied" : "orchestration_error",
          message:
            initialized.status === 401
              ? "The delegation grant is invalid. Ask the user to authorize it again."
              : `The linked environment refused to start an MCP session (HTTP ${initialized.status}).`,
        });
      }
      yield* recordLinkExpiry(resolved, initialized.headers);
      const notified = yield* post(
        url,
        token,
        { jsonrpc: "2.0", method: "notifications/initialized" },
        { ...limitHeader, "mcp-session-id": sessionId, "mcp-protocol-version": PROTOCOL_VERSION },
      );
      // bottega: Stop before sending any work on a rejected session.
      if (notified.status === 401) {
        yield* links.recordOutcome(resolved, { status: 401, error: "Invalid delegation grant." });
        return yield* new OrchestratorMcpFailure({
          code: "capability_denied",
          message: "Invalid delegation grant.",
        });
      }
      if (notified.status === 403) return yield* linkedEnvironmentsOffThere;
      if (notified.status >= 500) {
        return yield* new PeerGatewayError({ status: notified.status, toolRequestSent: false });
      }
      return sessionId;
    },
    // Only the handshake is bounded: a forwarded tool call may wait for minutes.
    (effect, { url }) =>
      effect.pipe(
        Effect.timeout(PeerLinks.probeTimeout(url)),
        Effect.catchTags({
          HttpClientError: (cause) => Effect.fail(new PeerSessionNotStarted({ cause })),
          TimeoutError: (cause) => Effect.fail(new PeerSessionNotStarted({ cause })),
        }),
      ),
  );

  // bottega: Capture the grant before dispatch so delayed replies cannot affect a replacement.
  const callResolved = Effect.fn("PeerMcpClient.call")(
    function* <S extends Schema.Decoder<unknown>>(
      input: PeerCallInput<S>,
      resolved: PeerLinks.ResolvedPeerLink,
    ) {
      const limitHeader = {
        [McpInvocationContext.MODE_LIMIT_HEADER]: `${input.limits.runtimeMode}/${input.limits.interactionMode}`,
      };
      const senderHeader =
        input.sender === undefined
          ? {}
          : {
              [McpInvocationContext.SENDER_THREAD_HEADER]: [
                input.sender.environmentId,
                input.sender.threadId,
                // Whole code points, so a cut never leaves half an emoji for encodeURIComponent.
                Array.from(input.sender.title).slice(0, SENDER_TITLE_MAX_LENGTH).join(""),
              ]
                // encodeURIComponent throws on an unpaired surrogate, which a title can hold.
                .map((part) => encodeURIComponent(part.toWellFormed()))
                .join("/"),
            };
      // The peer keeps the name this environment paired with; this one follows a rename.
      const labelHeader = {
        [McpInvocationContext.LINK_LABEL_HEADER]: encodeURIComponent(
          `${PeerLinks.LINK_CLIENT_NAME_PREFIX}${(yield* environment.getDescriptor).label}`.toWellFormed(),
        ),
      };
      // bottega: Never reuse the previous grant’s initialized MCP session.
      const sessionKey = `${input.environmentId} ${resolved.url}`;
      const revision = resolved.attempt.revision;
      // bottega: A grant can be revoked or replaced while the handshake is in flight.
      const callOnce = Effect.fn("PeerMcpClient.callOnce")(function* (sessionId: string) {
        if (!(yield* links.isCurrent(resolved)))
          return yield* new OrchestratorMcpFailure({
            // A route change is transient. A new read will check the current grant.
            code: "orchestration_error",
            message: "This delegation changed before the call. No task was sent.",
          });
        return yield* post(
          resolved.url,
          resolved.token,
          {
            jsonrpc: "2.0",
            id: 1,
            method: "tools/call",
            params: { name: input.tool, arguments: input.arguments },
          },
          {
            ...limitHeader,
            ...senderHeader,
            ...(input.questionCursor === undefined
              ? {}
              : { [McpInvocationContext.QUESTION_CURSOR_HEADER]: input.questionCursor }),
            ...labelHeader,
            "mcp-session-id": sessionId,
            "mcp-protocol-version": PROTOCOL_VERSION,
          },
        );
      });
      // bottega: Replacing the grant invalidates the initialized session too.
      const stored = (yield* Ref.get(sessions)).get(sessionKey);
      const existing = stored?.revision === revision ? stored.sessionId : undefined;
      const remember = (sessionId: string) =>
        Ref.update(sessions, (current) =>
          new Map(current).set(sessionKey, { revision, sessionId }),
        );
      const sessionId = existing ?? (yield* openSession(resolved, limitHeader));
      // The initialized session outlives a tool request, including a long wait or cancellation.
      if (existing === undefined) {
        yield* remember(sessionId);
      }
      let response = yield* callOnce(sessionId);
      if (response.status === 404) {
        const renewed = yield* openSession(resolved, limitHeader);
        yield* remember(renewed);
        response = yield* callOnce(renewed);
      }
      if (response.status === 401) {
        // bottega: Do not try the refused token again at a different address.
        yield* links.recordOutcome(resolved, { status: 401, error: "Invalid delegation grant." });
        return yield* new OrchestratorMcpFailure({
          code: "capability_denied",
          message: "The delegation grant is invalid. Ask the user to authorize it again.",
        });
      }
      if (response.status === 403) return yield* linkedEnvironmentsOffThere;
      if (response.status >= 500) {
        return yield* new PeerGatewayError({ status: response.status, toolRequestSent: true });
      }
      if (response.status !== 200) {
        return yield* new UnconfirmedPeerCall({
          code: "orchestration_error",
          message: `The linked environment answered HTTP ${response.status}.`,
        });
      }
      yield* recordLinkExpiry(resolved, response.headers);
      const body = yield* decodeToolCallResponse(
        responseJson(response.headers["content-type"], yield* response.text),
      ).pipe(
        Effect.mapError(
          () =>
            // oxlint-disable-next-line t3code/require-error-cause -- MCP wire failure with no cause field; the peer's malformed answer is not relayed to the agent
            new UnconfirmedPeerCall({
              code: "orchestration_error",
              message: "The linked environment answered in an unexpected shape.",
            }),
        ),
      );
      if (body.error !== undefined) {
        return Result.fail(
          new OrchestratorMcpFailure({ code: "invalid_request", message: body.error.message }),
        );
      }
      if (body.result === undefined) {
        // bottega: No response cannot establish that a write was rejected.
        return yield* new UnconfirmedPeerCall({
          code: "orchestration_error",
          message: "The linked environment returned no result.",
        });
      }
      const text = body.result.content.map((part) => part.text ?? "").join("");
      if (body.result.isError === true) {
        // A refusal keeps the peer's own code, so the agent sees why it was refused.
        const refused = decodeFailure(text);
        return Result.fail(
          refused._tag === "Some"
            ? new OrchestratorMcpFailure({
                code: refused.value.code,
                message: refused.value.message,
              })
            : new OrchestratorMcpFailure({
                code: "orchestration_error",
                message: text || "The linked environment refused the call.",
              }),
        );
      }
      const success = Schema.fromJsonString(input.success);
      return yield* Schema.decodeEffect(success)(text).pipe(
        Effect.map(Result.succeed),
        Effect.mapError(
          () =>
            // oxlint-disable-next-line t3code/require-error-cause -- MCP wire failure with no cause field; the peer's malformed answer is not relayed to the agent
            new UnconfirmedPeerCall({
              code: "orchestration_error",
              message:
                "The linked environment's answer did not match this version. Update both environments.",
            }),
        ),
      );
    },
    // bottega: Scope all outcomes to the in-flight operation.
    (effect, _input, resolved) =>
      effect.pipe(
        Effect.tapError((error) =>
          // Listing checks again whether the peer answers, so a stored
          // "did not answer" would only outlast the peer waking up.
          error._tag === "HttpClientError" ||
          error._tag === "PeerSessionNotStarted" ||
          error._tag === "PeerGatewayError"
            ? Effect.void
            : links.recordOutcome(resolved, { error: error.message }),
        ),
        // A refusal is still an answer: the link works, so only this call fails.
        Effect.tap(() => links.recordOutcome(resolved, { error: null })),
        Effect.catchTags({
          // The peer answered the reachability check, then no session started.
          PeerSessionNotStarted: () =>
            Effect.fail(PeerTransportFailure.from({ kind: "sessionNotStarted" })),
          // A 5xx is mostly a tunnel or proxy speaking for a peer behind it, such as Cloudflare's 524.
          PeerGatewayError: ({ status, toolRequestSent }) =>
            Effect.fail(PeerTransportFailure.from({ kind: "gateway", status, toolRequestSent })),
          // Past the handshake, so the tool request left before the transport dropped.
          HttpClientError: () => Effect.fail(PeerTransportFailure.from({ kind: "replyLost" })),
        }),
        Effect.flatMap(Effect.fromResult),
      ),
  );

  // bottega: Failed lookups never write an outcome to a grant they did not use.
  const call: PeerMcpClient["Service"]["call"] = (input) =>
    links.resolve(input.environmentId).pipe(
      Effect.mapError(fromLinkError),
      Effect.flatMap((resolved) => callResolved(input, resolved)),
    );
  return PeerMcpClient.of({ call });
});

export const layer = Layer.effect(PeerMcpClient, make);
