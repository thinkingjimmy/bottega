/**
 * [INPUT]: A mocked environment HTTP client and prepared connection atom.
 * [OUTPUT]: Unit tests for preview tunnel rejected-URL invalidation and concurrent refresh coalescing.
 * [POS]: Regression tests for `packages/client-runtime/src/bottega/previewTunnelAccess.ts`.
 * [PROTOCOL]: Update this header when making changes.
 */
import { describe, expect, it } from "@effect/vitest";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as Option from "effect/Option";
import * as Atom from "effect/reactivity/Atom";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";

import { PrimaryConnectionTarget, type PreparedConnection } from "../connection/model.ts";
import * as RpcHttp from "../rpc/http.ts";
import { createPreviewTunnelAccessReader } from "../state/previewTunnel.ts";

const TARGET = new PrimaryConnectionTarget({
  environmentId: EnvironmentId.make("env-remote"),
  label: "Remote Mac",
  httpBaseUrl: "https://remote.example.test",
  wsBaseUrl: "wss://remote.example.test",
});

const PREPARED: PreparedConnection = {
  environmentId: TARGET.environmentId,
  label: TARGET.label,
  httpBaseUrl: TARGET.httpBaseUrl,
  socketUrl: "wss://remote.example.test/ws",
  httpAuthorization: { _tag: "Bearer", token: "bearer-token" },
  target: TARGET,
};

const FAR_FUTURE_EXPIRY_ISO = "2099-01-01T00:00:00.000Z";

const ticketResponse = (ticket: string) =>
  new Response(
    JSON.stringify({
      ticket,
      expiresAt: FAR_FUTURE_EXPIRY_ISO,
    }),
    { status: 200, headers: { "content-type": "application/json" } },
  );

describe("previewTunnelAccess", () => {
  it.effect(
    "re-mints once when a cached ticket URL is rejected and coalesces concurrent callers",
    () =>
      Effect.gen(function* () {
        let mintCount = 0;
        const secondMintStarted = yield* Deferred.make<void>();
        const releaseSecondMint = Promise.withResolvers<void>();

        const runtime = Atom.runtime(
          RpcHttp.layerRemoteHttpClient(async () => {
            const index = ++mintCount;
            if (index === 2) {
              Deferred.doneUnsafe(secondMintStarted, Exit.void);
              await releaseSecondMint.promise;
            }
            return ticketResponse(`ticket-${index}`);
          }),
        );
        const registry = yield* Effect.acquireRelease(Effect.sync(AtomRegistry.make), (reg) =>
          Effect.sync(() => reg.dispose()),
        );
        const preparedAtom = Atom.make(Option.some(PREPARED));
        const readAccess = createPreviewTunnelAccessReader({
          runtime,
          registry,
          preparedConnectionAtom: () => preparedAtom,
        });

        const first = yield* Effect.promise(() => readAccess(TARGET.environmentId));
        expect(first?.url).toBe("wss://remote.example.test/api/preview/tunnel?wsTicket=ticket-1");
        expect(mintCount).toBe(1);

        // Two concurrent callers reporting the same rejected URL share one refresh.
        const rejectedUrl = first!.url;
        const retryA = yield* Effect.forkChild(
          Effect.promise(() => readAccess(TARGET.environmentId, { rejectedUrl })),
          { startImmediately: true },
        );
        yield* Deferred.await(secondMintStarted);
        // Start immediately so the second caller enters readAccess while the refresh is still in flight.
        const retryB = yield* Effect.forkChild(
          Effect.promise(() => readAccess(TARGET.environmentId, { rejectedUrl })),
          { startImmediately: true },
        );
        releaseSecondMint.resolve();
        const [resultA, resultB] = yield* Effect.all([Fiber.await(retryA), Fiber.await(retryB)]);
        expect(resultA._tag === "Success" ? resultA.value?.url : null).toBe(
          "wss://remote.example.test/api/preview/tunnel?wsTicket=ticket-2",
        );
        expect(resultB._tag === "Success" ? resultB.value?.url : null).toBe(
          "wss://remote.example.test/api/preview/tunnel?wsTicket=ticket-2",
        );
        expect(mintCount).toBe(2);

        // A late caller reporting the already-replaced URL reuses the refreshed ticket without re-minting.
        const straggler = yield* Effect.promise(() =>
          readAccess(TARGET.environmentId, { rejectedUrl }),
        );
        expect(straggler?.url).toBe(
          "wss://remote.example.test/api/preview/tunnel?wsTicket=ticket-2",
        );
        expect(mintCount).toBe(2);
      }),
  );
});
