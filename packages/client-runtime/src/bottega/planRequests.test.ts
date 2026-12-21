/**
 * [INPUT]: The relay's answers about an account's plan as they arrive over HTTP.
 * [OUTPUT]: Checks that a link the relay refuses for the plan reaches the caller as the typed refusal with its fields and trace id, not as an unknown HTTP status.
 * [POS]: Unit tests for the plan's part of the relay client (planRequests.ts and the plan refusals of a link).
 * [PROTOCOL]: Update this header when making changes.
 */
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import * as ManagedRelay from "../relay/managedRelay.ts";
import * as RpcHttp from "../rpc/http.ts";

const REFUSALS: Record<string, Record<string, unknown>> = {
  full: {
    _tag: "RelayPlanFullError",
    code: "plan_full",
    limit: 1,
    computersOn: [{ environmentId: "env-studio", name: "Studio Mac" }],
    traceId: "trace-plan-full",
  },
  expired: {
    _tag: "RelayPlanExpiredError",
    code: "plan_expired",
    expiredAt: "2026-12-28T12:00:00.000Z",
    traceId: "trace-plan-expired",
  },
};

/** A relay that refuses every link with the refusal its proof names. */
const layerRelay = ManagedRelay.layer({
  relayUrl: "https://relay.example.test",
  clientId: "t3-mobile",
}).pipe(
  Layer.provide(
    Layer.succeed(
      ManagedRelay.ManagedRelayDpopSigner,
      ManagedRelay.ManagedRelayDpopSigner.of({
        thumbprint: Effect.succeed("client-thumbprint"),
        createProof: (input: ManagedRelay.ManagedRelayDpopProofInput) =>
          Effect.succeed(`proof:${input.url}`),
      }),
    ),
  ),
  Layer.provide(
    RpcHttp.layerRemoteHttpClient(((_input, init) => {
      const { proof } = JSON.parse(String(init?.body)) as { readonly proof: string };
      return Promise.resolve(Response.json(REFUSALS[proof], { status: 403 }));
    }) satisfies typeof globalThis.fetch),
  ),
);

describe("the relay's plan refusals", () => {
  it.effect("a link refused for the plan carries the typed refusal and its trace id", () =>
    Effect.gen(function* () {
      const relayClient = yield* ManagedRelay.ManagedRelayClient;
      const link = (proof: string) =>
        relayClient
          .linkEnvironment({
            clerkToken: "clerk-token",
            payload: {
              proof,
              notificationsEnabled: true,
              liveActivitiesEnabled: true,
              managedTunnelsEnabled: true,
            },
          })
          .pipe(Effect.flip);

      // The limit and the computers are what the "switch to this computer" offer reads.
      expect(yield* link("full")).toMatchObject({
        _tag: "ManagedRelayRequestFailedError",
        traceId: "trace-plan-full",
        relayError: {
          _tag: "RelayPlanFullError",
          limit: 1,
          computersOn: [{ environmentId: "env-studio", name: "Studio Mac" }],
        },
      });
      expect(yield* link("expired")).toMatchObject({
        _tag: "ManagedRelayRequestFailedError",
        traceId: "trace-plan-expired",
        relayError: { _tag: "RelayPlanExpiredError", expiredAt: "2026-12-28T12:00:00.000Z" },
      });
    }).pipe(Effect.provide(layerRelay)),
  );
});
