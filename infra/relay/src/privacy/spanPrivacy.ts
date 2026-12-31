/**
 * [INPUT]: Effect's Tracer, Cause and Exit.
 * [OUTPUT]: withPrivateSpans, and the list of span attributes that the relay records.
 * [POS]: The only filter between the relay's code and its trace export. Each Worker entry point applies it.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Tracer from "effect/Tracer";

/**
 * Every attribute that a relay span can carry. A span drops each key that is not in this list, so
 * an attribute added later stays in the Worker until someone adds it here.
 */
export const RECORDED_SPAN_ATTRIBUTES: ReadonlySet<string> = new Set([
  // The request, as Effect's HTTP modules record it. The route is the template, not the path.
  "http.request.method",
  "http.response.status_code",
  "http.route",
  "url.scheme",
  "cloudflare.script_version.id",
  "cloudflare.script_version.tag",
  "error.type",
  "db.system.name",
  "db.operation.name",
  // Fields of the relay's typed errors.
  "error.stage",
  "error.operation",
  "relay.edge.continent",
  "relay.operation",
  "relay.request.deadline_exceeded",
  "relay.auth.mode",
  "relay.auth.clerk_verification_failure",
  "relay.tokens.verification_failure",
  "relay.oauth.scopes",
  "relay.dpop.method",
  "relay.dpop.required_scope",
  "relay.dpop.failure_code",
  "relay.dpop.expected_thumbprint_present",
  "relay.dpop.expected_access_token_present",
  "relay.error.outbound_tag",
  "relay.error.outbound_reason",
  "relay.link.live_activities_enabled",
  "relay.link.managed_tunnels_enabled",
  "relay.link.notifications_enabled",
  "relay.connect.has_device_id",
  "relay.authorization.endpoint_provider_kind",
  "relay.authorization.allocation_has_ready_at",
  "relay.authorization.allocation_has_tunnel_id",
  "relay.authorization.allocation_has_dns_record_id",
  "relay.environment_health.outcome",
  "relay.environment_health.failure_reason",
  "relay.environment_health.endpoint_failure",
  "relay.managed_endpoint.reused_ready_tunnel",
  "relay.cloudflare.pause_ms",
  "relay.mobile.platform",
  "relay.agent_activity.phase",
  "relay.agent_activity_prune.before",
  "relay.delivery.kind",
  "relay.delivery_attempts_prune.before",
  "relay.delivery_attempts_prune.deleted",
  "relay.dpop_prune.before",
  "relay.apns.event",
  "relay.live_activities.idle_count",
  "relay.hook.outcome",
  "relay.hook.rate_limit",
  "relay.hook.rate_limiter_failed_open",
  "relay.hook.hold_while_offline",
  "relay.hook.body_bytes",
  "relay.hook.upstream_error",
  "relay.hook.upstream_status",
  "relay.hook.upstream_outcome",
  "relay.inbox.stored",
  "relay.inbox.pending",
  "relay.inbox.refused",
  "relay.inbox.run_result",
  "relay.inbox.sent",
  "relay.inbox.delivered",
  "relay.inbox.busy_hooks",
  "relay.inbox.expired",
  "relay.inbox.unreadable",
  "relay.inbox.consecutive_failures",
  "relay.inbox.longest_wait_ms",
  "relay.inbox.held_count",
  "relay.inbox.held_bytes",
  "relay.database_health.primary_cpu_pct",
  "relay.database_health.hyperdrive_waiting_clients_max",
  "relay.database_health.hyperdrive_pool_size_max",
  "relay.database_health.hyperdrive_pool_limit",
  "relay.database_health.planetscale_failed",
  "relay.database_health.hyperdrive_failed",
]);

/** The tunnel reaper records one counter for each field of its result under this prefix. */
export const RECORDED_COUNTER_PREFIX = "relay.managed_endpoint_reaper.";

/**
 * `server.address` is recorded only for these services. Each other host is the tunnel of one
 * user's machine.
 */
export const RECORDED_SERVER_ADDRESSES: ReadonlySet<string> = new Set([
  "api.cloudflare.com",
  "api.push.apple.com",
  "api.sandbox.push.apple.com",
  "fcm.googleapis.com",
  "oauth2.googleapis.com",
]);

const isScalar = (value: unknown) =>
  typeof value === "string" ||
  typeof value === "number" ||
  typeof value === "boolean" ||
  typeof value === "bigint";

export const isRecordedSpanAttribute = (key: string, value: unknown): boolean => {
  if (key === "server.address") {
    return typeof value === "string" && RECORDED_SERVER_ADDRESSES.has(value);
  }
  if (key.startsWith(RECORDED_COUNTER_PREFIX)) {
    return value === null || typeof value === "number" || typeof value === "boolean";
  }
  return (
    RECORDED_SPAN_ATTRIBUTES.has(key) &&
    (isScalar(value) || (Array.isArray(value) && value.every(isScalar)))
  );
};

// A class name or a tag. An error message can name a user, an environment or a device.
const ERROR_TYPE = /^[A-Za-z][A-Za-z0-9]{0,63}$/;

const errorType = (error: unknown): string => {
  if (typeof error !== "object" || error === null) return "UnknownError";
  const tag: unknown = Reflect.get(error, "_tag");
  if (typeof tag === "string" && ERROR_TYPE.test(tag)) return tag;
  return error instanceof Error && ERROR_TYPE.test(error.name) ? error.name : "UnknownError";
};

const typeOnly = (error: unknown): Error => {
  const type = errorType(error);
  const named = new Error(type);
  named.name = type;
  named.stack = `${type}: ${type}`;
  return named;
};

// The exporter writes the message of each failure into the span. Only the type goes through.
const withoutErrorDetails = (exit: Exit.Exit<unknown, unknown>): Exit.Exit<unknown, unknown> =>
  Exit.isSuccess(exit)
    ? exit
    : Exit.failCause(
        Cause.fromReasons(
          exit.cause.reasons.map((reason) =>
            Cause.isInterruptReason(reason)
              ? reason
              : Cause.makeFailReason(
                  typeOnly(Cause.isFailReason(reason) ? reason.error : reason.defect),
                ),
          ),
        ),
      );

const withoutLinkAttributes = (link: Tracer.SpanLink): Tracer.SpanLink => ({
  span: link.span,
  attributes: {},
});

class PrivateSpan implements Tracer.Span {
  readonly _tag = "Span";
  private readonly delegate: Tracer.Span;

  constructor(delegate: Tracer.Span) {
    this.delegate = delegate;
  }

  get name() {
    return this.delegate.name;
  }
  get spanId() {
    return this.delegate.spanId;
  }
  get traceId() {
    return this.delegate.traceId;
  }
  get parent() {
    return this.delegate.parent;
  }
  get annotations() {
    return this.delegate.annotations;
  }
  get status() {
    return this.delegate.status;
  }
  get attributes() {
    return this.delegate.attributes;
  }
  get links() {
    return this.delegate.links;
  }
  get sampled() {
    return this.delegate.sampled;
  }
  get kind() {
    return this.delegate.kind;
  }

  end(endTime: bigint, exit: Exit.Exit<unknown, unknown>): void {
    this.delegate.end(endTime, withoutErrorDetails(exit));
  }

  attribute(key: string, value: unknown): void {
    if (isRecordedSpanAttribute(key, value)) this.delegate.attribute(key, value);
  }

  // Effect adds each log line to the current span as an event, with its fields and its cause.
  event(): void {}

  addLinks(links: ReadonlyArray<Tracer.SpanLink>): void {
    this.delegate.addLinks(links.map(withoutLinkAttributes));
  }
}

const privateTracer = (delegate: Tracer.Tracer): Tracer.Tracer =>
  Tracer.make({
    span: (options) =>
      new PrivateSpan(
        delegate.span({ ...options, links: options.links.map(withoutLinkAttributes) }),
      ),
    ...(delegate.context ? { context: delegate.context } : {}),
  });

/**
 * Runs an effect with spans that keep only the recorded attributes and the type of each failure.
 * Apply it last at each Worker entry point, so that it also covers the spans of other wrappers.
 */
export const withPrivateSpans = <A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
  Effect.flatMap(Effect.tracer, (tracer) => effect.pipe(Effect.withTracer(privateTracer(tracer))));
