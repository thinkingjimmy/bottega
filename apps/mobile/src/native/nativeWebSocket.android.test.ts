/**
 * [INPUT]: Android nativeWebSocket adapter and mocked React Native WebSocket constructors.
 * [OUTPUT]: Unit tests verifying 3-arg `{ headers }` forwarding, standard protocol passthrough, and unsupported-option rejection.
 * [POS]: Covers Android 0-RTT direct DPoP WebSocket upgrade header wiring.
 * [PROTOCOL]: Update this header when making changes.
 */

import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Socket from "effect/socket/Socket";

import * as NativeWebSocketAndroid from "./nativeWebSocket.android";

function makeMockWebSocketConstructor() {
  const calls: Array<ReadonlyArray<unknown>> = [];
  class MockWebSocket {
    readonly url: string;
    readyState = 0;

    constructor(...args: ReadonlyArray<unknown>) {
      calls.push(args);
      this.url = String(args[0] ?? "");
    }

    addEventListener(): void {}
    removeEventListener(): void {}
    send(): void {}
    close(): void {}
  }
  return {
    calls,
    Ctor: MockWebSocket as unknown as NativeWebSocketAndroid.ReactNativeWebSocketConstructor,
  };
}

describe("NativeWebSocket (Android)", () => {
  it.effect("forwards `{ headers }` to React Native's 3rd WebSocket constructor argument", () =>
    Effect.gen(function* () {
      const { calls, Ctor } = makeMockWebSocketConstructor();
      const ctor = yield* Socket.WebSocketConstructor.pipe(
        Effect.provide(NativeWebSocketAndroid.layerFromConstructor(Ctor)),
      );

      const headers = {
        authorization: "DPoP access-token-1",
        dpop: "dpop-proof-1",
      };
      const ws = ctor("wss://host.example.com/ws", { headers } as never);
      expect(ws.readyState).toBe(0);
      expect(calls).toEqual([["wss://host.example.com/ws", undefined, { headers }]]);
    }),
  );

  it.effect("passes plain urls and protocols through unchanged and rejects unknown options", () =>
    Effect.gen(function* () {
      const { calls, Ctor } = makeMockWebSocketConstructor();
      const ctor = yield* Socket.WebSocketConstructor.pipe(
        Effect.provide(NativeWebSocketAndroid.layerFromConstructor(Ctor)),
      );

      ctor("wss://host.example.com/ws");
      ctor("wss://host.example.com/ws", ["t3"]);
      expect(calls).toEqual([["wss://host.example.com/ws"], ["wss://host.example.com/ws", ["t3"]]]);

      expect(() => ctor("wss://host.example.com/ws", { timeout: 1000 } as never)).toThrow(
        /not supported/,
      );
    }),
  );
});
