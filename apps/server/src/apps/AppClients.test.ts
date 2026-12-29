/**
 * [INPUT]: Synthetic authenticated callers and shared manifest client declarations.
 * [OUTPUT]: Eligibility, mount lifetime and embedding checks without a device or real login.
 * [POS]: Server App surface policy regression tests.
 * [PROTOCOL]: Update this header when making changes.
 */
import { expect, it } from "@effect/vitest";
import { AuthAdministrativeClientScopes } from "@t3tools/contracts/auth";
import { AuthSessionId } from "@t3tools/contracts/baseSchemas";
import { AppSupportedClients } from "@t3tools/contracts/bottega";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { appPolicy } from "./AppAssets.ts";
import {
  CurrentAppClient,
  effectiveClients,
  makeAppClients,
  supportsClient,
} from "./AppClients.ts";

const valid = Schema.is(AppSupportedClients);
it("accepts all seven nonempty UI client sets, then applies the host ceiling", () => {
  const surfaces = ["desktop", "web", "mobile"] as const;
  for (let mask = 1; mask < 8; mask++) {
    const clients = surfaces.filter((_, index) => mask & (1 << index));
    expect(valid(clients)).toBe(true);
    expect(effectiveClients(clients, "project")).toEqual(mask & 1 ? ["desktop"] : []);
    expect(effectiveClients(clients, "published")).toEqual(clients);
    expect(supportsClient(clients, undefined)).toBe(false);
  }
  for (const invalid of [[], ["mobile", "mobile"], ["desktop", "cli"], ["*"], null, "web"])
    expect(valid(invalid)).toBe(false);
  expect(supportsClient(undefined, undefined)).toBe(true);
  expect(effectiveClients(undefined, "project")).toEqual([]);
});

it.effect("requires the issuing session and a live connection on each restricted request", () =>
  Effect.gen(function* () {
    const clients = makeAppClients();
    const sessionId = AuthSessionId.make("test-session");
    let live = true;
    const { restriction, surface } = yield* Effect.scoped(
      Effect.gen(function* () {
        const caller = yield* clients.connect(
          Effect.sync(() => (live ? ("desktop" as const) : undefined)),
          AuthAdministrativeClientScopes,
          sessionId,
        );
        const asCaller = Effect.provideService(CurrentAppClient, caller);
        const grant = (yield* clients.restrict(["desktop"], undefined, "v1").pipe(asCaller))!;
        const policy = appPolicy("https://host.example", undefined, false, [], false, {
          ancestor: grant.ancestor,
        });
        expect(policy.split("; ").find((value) => value.startsWith("frame-ancestors"))).toBe(
          "frame-ancestors bottega://app",
        );
        expect(
          (yield* clients
            .restrict(["desktop"], "https://host.example", "v1")
            .pipe(asCaller, Effect.flip)).code,
        ).toBe("unsupported_client");
        expect(yield* clients.authorizeRequest(grant, Effect.succeed(sessionId))).toBe(true);
        expect(yield* clients.authorizeRequest(grant, Effect.succeed("different-session"))).toBe(
          false,
        );
        live = false;
        expect(yield* clients.authorizeRequest(grant, Effect.succeed(sessionId))).toBe(false);
        return { restriction: grant, surface: caller.surface };
      }),
    );
    live = true;
    expect(yield* surface).toBeUndefined();
    expect(yield* clients.authorizeRequest(restriction, Effect.succeed(sessionId))).toBe(false);
  }),
);

it.effect(
  "keeps Web and mobile out of a desktop-only project even on an administrative session",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const clients = makeAppClients(new URL("http://localhost:5173/"));
        for (const surface of ["web", "mobile", undefined] as const) {
          const caller = yield* clients.connect(
            Effect.succeed(surface),
            AuthAdministrativeClientScopes,
            AuthSessionId.make("session"),
          );
          const blocked = yield* clients
            .restrict(["desktop"], undefined, "v1")
            .pipe(Effect.provideService(CurrentAppClient, caller), Effect.flip);
          expect(blocked.code).toBe("unsupported_client");
        }
      }),
    ),
);
