/**
 * [INPUT]: spanPrivacy.ts, the relay's typed-error span wrapper, and a tracer that records spans.
 * [OUTPUT]: Tests of what a relay span can carry to the trace export.
 * [POS]: Proves that identifiers, log lines and error messages stay in the Worker.
 * [PROTOCOL]: Update this header when making changes.
 */
import { describe, expect, it } from "@effect/vitest";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Logger from "effect/Logger";
import * as Schema from "effect/Schema";
import * as Tracer from "effect/Tracer";

import { withSchemaErrorSpanAttributes } from "../observability.ts";
import { withPrivateSpans } from "./spanPrivacy.ts";

const USER = "user_2aBcD";
const ENVIRONMENT = "env-7f3a";
const DEVICE = "device-91c2";

class ProvisionError extends Schema.TaggedError<ProvisionError>()("ProvisionError", {
  stage: Schema.String,
  userId: Schema.String,
  environmentId: Schema.String,
}) {
  override get message(): string {
    return `Provisioning failed during '${this.stage}' for user '${this.userId}', environment '${this.environmentId}'`;
  }
}

const recordingTracer = () => {
  const spans: Array<Tracer.NativeSpan> = [];
  const tracer = Tracer.make({
    span: (options) => {
      const span = new Tracer.NativeSpan(options);
      spans.push(span);
      return span;
    },
  });
  return { spans, tracer };
};

/** Runs the effect the way a Worker entry point does and returns the spans the export receives. */
const exportedSpans = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const { spans, tracer } = recordingTracer();
    yield* effect.pipe(
      withSchemaErrorSpanAttributes,
      withPrivateSpans,
      Effect.withTracer(tracer),
      Effect.provide(Logger.layer([Logger.tracerLogger])),
      Effect.exit,
    );
    return spans;
  });

const failures = (span: Tracer.NativeSpan) =>
  span.status._tag === "Ended" && span.status.exit._tag === "Failure"
    ? Cause.prettyErrors(span.status.exit.cause, { includeCauseInStack: true }).map((error) => ({
        name: error.name,
        message: error.message,
        stack: error.stack,
      }))
    : [];

/** Everything an exporter can read from a span, as one string. */
const everythingRecorded = (span: Tracer.NativeSpan) =>
  JSON.stringify(
    {
      name: span.name,
      attributes: [...span.attributes],
      events: span._events ?? [],
      links: span.links.map((link) => link.attributes),
      failures: failures(span),
    },
    (_key, value: unknown) => (typeof value === "bigint" ? String(value) : value),
  );

describe("withPrivateSpans", () => {
  it.effect("drops each attribute that names a user, an environment, a device or an address", () =>
    Effect.gen(function* () {
      const spans = yield* exportedSpans(
        Effect.annotateCurrentSpan({
          "user.id": USER,
          "relay.user_id": USER,
          "relay.auth.subject": USER,
          "relay.environment_id": ENVIRONMENT,
          "relay.mobile.device_id": DEVICE,
          "relay.thread_id": "thread-1",
          "relay.hook.endpoint_key": "endpoint-key",
          "relay.delivery.job_id": `job:${DEVICE}`,
          "relay.dpop.thumbprint": "thumbprint",
          "relay.authorization.allocation_hostname": `${ENVIRONMENT}.tunnels.example.com`,
          "url.path": `/v1/environments/${ENVIRONMENT}/connect`,
          "url.full": `https://relay.example.com/v1/environments/${ENVIRONMENT}/connect`,
          "client.address": "203.0.113.7",
          "user_agent.original": "Bottega/1.0 (iPhone)",
          "http.request.header.authorization": "Bearer token",
          "db.query.text": `select * from links where user_id = '${USER}'`,
          "relay.attribute_added_later": USER,
          "http.request.method": "POST",
          "http.route": "/v1/environments/:environmentId/connect",
          "http.response.status_code": 200,
          "relay.edge.continent": "EU",
          "relay.auth.mode": "dpop",
          "relay.connect.has_device_id": true,
        }).pipe(Effect.withSpan("relay.environment_connector.connect")),
      );

      expect(Object.fromEntries(spans[0]!.attributes)).toEqual({
        "http.request.method": "POST",
        "http.route": "/v1/environments/:environmentId/connect",
        "http.response.status_code": 200,
        "relay.edge.continent": "EU",
        "relay.auth.mode": "dpop",
        "relay.connect.has_device_id": true,
      });
    }),
  );

  it.effect("drops a recorded key whose value is not a plain value", () =>
    Effect.gen(function* () {
      const spans = yield* exportedSpans(
        Effect.annotateCurrentSpan({
          "relay.operation": { userId: USER },
          "relay.oauth.scopes": ["environment:connect", { userId: USER }],
          "relay.delivery.kind": "push_notification",
        }).pipe(Effect.withSpan("operation")),
      );

      expect(Object.fromEntries(spans[0]!.attributes)).toEqual({
        "relay.delivery.kind": "push_notification",
      });
    }),
  );

  it.effect("records the server address of a provider, and not the host of a user's tunnel", () =>
    Effect.gen(function* () {
      const spans = yield* exportedSpans(
        Effect.all([
          Effect.annotateCurrentSpan("server.address", "api.cloudflare.com").pipe(
            Effect.withSpan("provider"),
          ),
          Effect.annotateCurrentSpan("server.address", `${ENVIRONMENT}.tunnels.example.com`).pipe(
            Effect.withSpan("tunnel"),
          ),
        ]),
      );

      expect(spans.map((span) => [span.name, span.attributes.get("server.address")])).toEqual([
        ["provider", "api.cloudflare.com"],
        ["tunnel", undefined],
      ]);
    }),
  );

  it.effect("records the tunnel reaper's counters only when they are counts", () =>
    Effect.gen(function* () {
      const spans = yield* exportedSpans(
        Effect.annotateCurrentSpan({
          "relay.managed_endpoint_reaper.deleted": 3,
          "relay.managed_endpoint_reaper.totalDown": null,
          "relay.managed_endpoint_reaper.truncated": false,
          "relay.managed_endpoint_reaper.lastTunnel": `${ENVIRONMENT}.tunnels.example.com`,
        }).pipe(Effect.withSpan("relay.managed_endpoint_reaper.sweep")),
      );

      expect(Object.fromEntries(spans[0]!.attributes)).toEqual({
        "relay.managed_endpoint_reaper.deleted": 3,
        "relay.managed_endpoint_reaper.totalDown": null,
        "relay.managed_endpoint_reaper.truncated": false,
      });
    }),
  );

  it.effect("keeps a log line and its fields out of the span", () =>
    Effect.gen(function* () {
      const log = Effect.logWarning("Managed endpoint health request failed", {
        environmentId: ENVIRONMENT,
      }).pipe(Effect.withSpan("health"));

      const { spans: unfiltered, tracer } = recordingTracer();
      yield* log.pipe(
        Effect.withTracer(tracer),
        Effect.provide(Logger.layer([Logger.tracerLogger])),
      );
      expect(everythingRecorded(unfiltered[0]!)).toContain(ENVIRONMENT);

      const spans = yield* exportedSpans(log);
      expect(spans[0]!._events ?? []).toEqual([]);
      expect(everythingRecorded(spans[0]!)).not.toContain(ENVIRONMENT);
    }),
  );

  it.effect("records the type and the stage of a failure, and not its message or its ids", () =>
    Effect.gen(function* () {
      const spans = yield* exportedSpans(
        Effect.fail(
          new ProvisionError({ stage: "dns", userId: USER, environmentId: ENVIRONMENT }),
        ).pipe(Effect.withSpan("relay.managed_endpoint_provider.provision")),
      );

      const span = spans[0]!;
      expect(failures(span)).toEqual([
        {
          name: "ProvisionError",
          message: "ProvisionError",
          stack: "ProvisionError: ProvisionError",
        },
      ]);
      expect(Object.fromEntries(span.attributes)).toEqual({
        "error.type": "ProvisionError",
        "error.stage": "dns",
      });
      expect(everythingRecorded(span)).not.toContain(USER);
      expect(everythingRecorded(span)).not.toContain(ENVIRONMENT);
    }),
  );

  it.effect("records a defect by its class name", () =>
    Effect.gen(function* () {
      const spans = yield* exportedSpans(
        Effect.die(new TypeError(`Cannot read the tunnel of ${ENVIRONMENT}`)).pipe(
          Effect.withSpan("defect"),
        ),
      );

      expect(failures(spans[0]!).map(({ name, message }) => ({ name, message }))).toEqual([
        { name: "TypeError", message: "TypeError" },
      ]);
      expect(everythingRecorded(spans[0]!)).not.toContain(ENVIRONMENT);
    }),
  );

  it.effect("records a failure without a usable type as UnknownError", () =>
    Effect.gen(function* () {
      const spans = yield* exportedSpans(
        Effect.all(
          [
            Effect.fail(`no link for ${USER}`).pipe(Effect.withSpan("string"), Effect.exit),
            Effect.fail({ _tag: `Not linked: ${USER}` }).pipe(Effect.withSpan("tag"), Effect.exit),
          ],
          { discard: true },
        ),
      );

      for (const span of spans) {
        expect(failures(span).map(({ name }) => name)).toEqual(["UnknownError"]);
        expect(everythingRecorded(span)).not.toContain(USER);
      }
    }),
  );

  it.effect("keeps an interrupted span interrupted", () =>
    Effect.gen(function* () {
      const spans = yield* exportedSpans(Effect.interrupt.pipe(Effect.withSpan("interrupted")));

      const status = spans[0]!.status;
      expect(
        status._tag === "Ended" &&
          status.exit._tag === "Failure" &&
          Cause.hasInterruptsOnly(status.exit.cause),
      ).toBe(true);
    }),
  );

  it.effect("drops the attributes of a span link", () =>
    Effect.gen(function* () {
      const linked = Tracer.externalSpan({ traceId: "a".repeat(32), spanId: "b".repeat(16) });
      const spans = yield* exportedSpans(
        Effect.void.pipe(
          Effect.withSpan("linked", {
            links: [{ span: linked, attributes: { "relay.environment_id": ENVIRONMENT } }],
          }),
        ),
      );

      expect(spans[0]!.links).toEqual([{ span: linked, attributes: {} }]);
    }),
  );
});
