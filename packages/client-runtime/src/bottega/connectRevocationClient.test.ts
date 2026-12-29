/**
 * [INPUT]: An isolated account registry, a simulated relay, and a device-local sign-out journal.
 * [OUTPUT]: End-to-end client checks across Clerk deactivation and account changes.
 * [POS]: Exercises the real HTTP contract and lifecycle without a live account.
 * [PROTOCOL]: Update this header when making changes.
 */
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { connectSignInId } from "@t3tools/shared/bottega/connectSignIn";
import * as Effect from "effect/Effect";
import * as FiberSet from "effect/FiberSet";
import * as Layer from "effect/Layer";
import * as Atom from "effect/reactivity/Atom";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { expect, it } from "@effect/vitest";

import { EMPTY_RELAY_ENVIRONMENT_DISCOVERY_STATE } from "../relay/discovery.ts";
import * as ManagedRelay from "../relay/managedRelay.ts";
import { setManagedRelaySession } from "../relay/managedRelayState.ts";
import { layerRemoteHttpClient } from "../rpc/http.ts";
import { makeConnectRevocationClient } from "./connectRevocationClient.ts";

it.effect(
  "replays the original login after a lost sign-out, even when Clerk unloads before resolving",
  () =>
    Effect.gen(function* () {
      const run = yield* FiberSet.makeRuntimePromise();
      const registry = AtomRegistry.make();
      const storage = new Map<string, string>();
      const requests: unknown[] = [];
      const headers: string[] = [];
      const signer = Layer.succeed(ManagedRelay.ManagedRelayDpopSigner, {
        thumbprint: Effect.succeed("device-key"),
        createProof: () => Effect.succeed("unused"),
      });
      const http = layerRemoteHttpClient(async (input, init) => {
        const request = new Request(input, init);
        headers.push(request.headers.get("authorization") ?? "");
        requests.push(await request.json());
        if (requests.length === 1) return new Response(null, { status: 503 });
        return Response.json({
          userId: "owner",
          version: 1,
          count: 0,
          complete: true,
          pending: [],
          unverifiedHosts: [],
        });
      });
      const services = ManagedRelay.layer({
        relayUrl: "https://relay.example.test",
        clientId: "t3-web",
      }).pipe(Layer.provideMerge(Layer.merge(signer, http)));
      const discovery = Atom.make(EMPTY_RELAY_ENVIRONMENT_DISCOVERY_STATE);
      const client = makeConnectRevocationClient({
        registry,
        run: (effect) => run(Effect.provide(effect, services)),
        discovery: () => discovery,
        read: (key) => storage.get(key) ?? null,
        write: (key, value) => storage.set(key, value),
        remove: async () => {
          throw new Error("Unexpected route removal");
        },
      });
      const activate = (accountId: string, id: string) => {
        setManagedRelaySession(registry, { accountId, readClerkToken: async () => "token-" + id });
        client.activate(accountId, { session: { id } });
      };
      try {
        activate("owner", "original-session");
        const progress = yield* Effect.promise(() =>
          client.signOut(async () => {
            client.deactivate();
            setManagedRelaySession(registry, null);
            await client.cleanUp("owner", async () => {});
          }),
        );
        expect(progress).toMatchObject({ clerk: "ended", cleanup: "done", delivery: "unsent" });
        expect([...storage.values()].join("")).not.toContain("original-session");
        expect(requests).toHaveLength(1);
        activate("other", "other-session");
        yield* Effect.promise(() => client.retry());
        expect(registry.get(client.pending)).toEqual([]);
        expect(requests).toHaveLength(1);
        client.deactivate(true);
        activate("owner", "replacement-session");
        yield* Effect.promise(() => client.retry());
        expect(requests).toHaveLength(2);
        expect(requests[1]).toEqual(requests[0]);
        expect(requests[1]).toMatchObject({
          userId: "owner",
          target: {
            proofKeyThumbprint: "device-key",
            signInId: connectSignInId("original-session"),
          },
        });
        expect(headers).toEqual([
          "Bearer token-original-session",
          "Bearer token-replacement-session",
        ]);
        expect(registry.get(client.pending)).toEqual([]);
        expect([...storage.values()]).toEqual(["[]"]);
      } finally {
        client.deactivate(true);
        registry.dispose();
      }
    }),
);

// Links from before logins were recorded, and links of a host enrollment, name no login.
it.effect("signing out this computer removes a link that names no login", () =>
  Effect.gen(function* () {
    const run = yield* FiberSet.makeRuntimePromise();
    const registry = AtomRegistry.make();
    const storage = new Map<string, string>();
    const environmentId = EnvironmentId.make("this-computer");
    const events: string[] = [];
    let linked = true;
    const http = layerRemoteHttpClient(async (input, init) => {
      const request = new Request(input, init);
      if (request.method === "DELETE") {
        events.push(`${new URL(request.url).pathname} ${request.headers.get("authorization")}`);
        if (events.length === 1) return new Response(null, { status: 503 });
        linked = false;
        return Response.json({ ok: true });
      }
      return Response.json({
        userId: "owner",
        version: 1,
        count: 0,
        complete: true,
        pending: [],
        unverifiedHosts: [],
        linkStatus: linked ? "unverified" : "removed",
      });
    });
    const signer = Layer.succeed(ManagedRelay.ManagedRelayDpopSigner, {
      thumbprint: Effect.succeed("device-key"),
      createProof: () => Effect.succeed("unused"),
    });
    const services = ManagedRelay.layer({
      relayUrl: "https://relay.example.test",
      clientId: "t3-web",
    }).pipe(Layer.provideMerge(Layer.merge(signer, http)));
    const discovery = Atom.make(EMPTY_RELAY_ENVIRONMENT_DISCOVERY_STATE);
    const client = makeConnectRevocationClient({
      registry,
      run: (effect) => run(Effect.provide(effect, services)),
      discovery: () => discovery,
      read: (key) => storage.get(key) ?? null,
      write: (key, value) => storage.set(key, value),
      remove: async () => {},
    });
    try {
      setManagedRelaySession(registry, { accountId: "owner", readClerkToken: async () => "token" });
      client.activate("owner", { session: { id: "session" } });
      const signOut = () =>
        client.signOut(async () => {
          events.push("signed out");
          client.deactivate();
          setManagedRelaySession(registry, null);
          await client.cleanUp("owner", async () => {});
        }, environmentId);
      // The relay did not remove the link: the account stays signed in, for another try.
      yield* Effect.promise(() => expect(signOut()).rejects.toThrow());
      const progress = yield* Effect.promise(signOut);
      expect(events).toEqual([
        "/v1/client/environment-links/this-computer Bearer token",
        "/v1/client/environment-links/this-computer Bearer token",
        "signed out",
      ]);
      expect(progress).toBeNull();
    } finally {
      client.deactivate(true);
      registry.dispose();
    }
  }),
);
