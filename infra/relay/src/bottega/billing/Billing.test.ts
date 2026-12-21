/**
 * [INPUT]: The Billing layer, built once per request as the Worker builds it, over in-memory Postgres, the story testkit's identity provider and an HttpClient that counts.
 * [OUTPUT]: Checks that the list prices and the memo of a service that does not answer outlive the services of one request.
 * [POS]: Unit test for the Worker-instance state of Billing.ts. The stories reuse one layer, so they cannot show it.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as NodeServices from "@effect/platform-node/NodeServices";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import * as Layer from "effect/Layer";
import * as Redacted from "effect/Redacted";

import * as RelayConfiguration from "../../Config.ts";
import * as PGliteRelayDb from "../../../testkit/PGliteRelayDb.ts";
import { makeFakeIdentityProvider } from "../../../testkit/story/Boundaries.ts";
import * as Billing from "./Billing.ts";

describe("Billing across requests of one Worker instance", () => {
  it.effect("asks for the list prices once, and asks a service that is down once", () =>
    Effect.gen(function* () {
      Billing.__resetBillingInstanceStateForTest();
      const asked: Array<string> = [];
      const service = HttpClient.make((request) =>
        Effect.sync(() => {
          const path = new URL(request.url).pathname;
          asked.push(path);
          return HttpClientResponse.fromWeb(
            request,
            path === "/v1/offers"
              ? Response.json({ offers: [] })
              : new Response("down", { status: 503 }),
          );
        }),
      );
      const database = yield* PGliteRelayDb.makePgliteRelayDb;
      const identity = makeFakeIdentityProvider();
      // Everything a request's services are built from; only the module's own state is shared.
      const inOneRequest = <A, E>(use: Effect.Effect<A, E, Billing.Billing>) =>
        use.pipe(
          Effect.provide(
            Billing.layer.pipe(
              Layer.provide(database.layer),
              Layer.provide(Layer.succeed(HttpClient.HttpClient, service)),
              Layer.provide(identity.layer),
              Layer.provide(
                Layer.succeed(RelayConfiguration.RelayConfiguration, {
                  billing: {
                    service: {
                      baseUrl: "https://billing.example.test",
                      apiSecret: Redacted.make("api-secret"),
                      linkSecret: Redacted.make("link-secret"),
                    },
                    startsAt: null,
                  },
                } as RelayConfiguration.RelayConfiguration["Service"]),
              ),
            ),
          ),
        );
      const offers = Billing.Billing.use((billing) => billing.offers);
      const plan = Billing.Billing.use((billing) => billing.readPlan({ userId: "user_1" }));

      yield* inOneRequest(offers);
      yield* inOneRequest(offers);
      expect(yield* inOneRequest(plan)).toEqual({ _tag: "unavailable" });
      expect(yield* inOneRequest(plan)).toEqual({ _tag: "unavailable" });

      expect(asked).toEqual(["/v1/offers", "/v1/entitlement"]);
    }).pipe(Effect.provide(NodeServices.layer)),
  );
});
