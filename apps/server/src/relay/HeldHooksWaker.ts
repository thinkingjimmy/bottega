import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schedule from "effect/Schedule";
import * as Stream from "effect/Stream";

// bottega: Share the one tunnel-connected queue with access checks.
import * as EnvironmentAuth from "../auth/EnvironmentAuth.ts";
import * as CloudManagedEndpointRuntime from "../cloud/ManagedEndpointRuntime.ts";
import { readHoldWebhooksWhileOffline, readRelayConnection } from "../cloud/config.ts";
import * as ServerEnvironment from "../environment/ServerEnvironment.ts";
import { makeRelayEnvironmentClient } from "./relayEnvironmentClient.ts";

const wakeHeldHooks = Effect.fn("HeldHooksWaker.wake")(function* () {
  if (!(yield* readHoldWebhooksWhileOffline)) return false;
  const connection = yield* readRelayConnection;
  if (connection === null) return false;
  const environmentId = yield* (yield* ServerEnvironment.ServerEnvironment).getEnvironmentId;
  const client = yield* makeRelayEnvironmentClient(connection);
  const { pending } = yield* client.server.wakeHeldHooks({ params: { environmentId } });
  yield* Effect.annotateCurrentSpan({ "relay.inbox.pending": pending });
  return pending;
});

export const layer = Layer.effectDiscard(
  Effect.gen(function* () {
    const runtime = yield* CloudManagedEndpointRuntime.CloudManagedEndpointRuntime;
    // bottega: A second consumer of the runtime queue would steal webhook wakeups.
    const connectChecks = yield* (yield* EnvironmentAuth.EnvironmentAuth).connectChecks;
    const wake = wakeHeldHooks().pipe(
      Effect.timeout("10 seconds"),
      Effect.retry({ schedule: Schedule.exponential("2 seconds"), times: 3 }),
      Effect.tap((pending) =>
        pending
          ? Effect.logInfo("Bottega Connect is delivering held webhook requests")
          : Effect.void,
      ),
      Effect.catchCause((cause) =>
        Effect.logWarning("Could not ask Bottega Connect to deliver held webhook requests", {
          cause,
        }),
      ),
    );
    yield* runtime.tunnelConnected.pipe(
      // bottega: Trigger the shared check immediately, before the webhook debounce.
      Stream.tap(() => connectChecks.trigger("network")),
      // Coalesce cloudflared's several connections per reconnect into one wake.
      Stream.debounce("3 seconds"),
      Stream.runForEach(() => wake),
      Effect.forkScoped,
    );
  }),
);
