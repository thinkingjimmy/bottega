/**
 * [INPUT]: React Native Android global WebSocket (OkHttp WebSocketModule) and Effect Socket.WebSocketConstructor.
 * [OUTPUT]: Android WebSocket layer forwarding `{ headers }` to RN's 3-arg constructor and advertising direct header support.
 * [POS]: Enables 0-RTT direct DPoP WebSocket upgrades on Android without requiring native Kotlin changes.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as Layer from "effect/Layer";
import * as Socket from "effect/socket/Socket";

export interface ReactNativeWebSocketConstructor {
  new (
    url: string,
    protocols?: string | ReadonlyArray<string> | null,
    options?: { readonly headers?: Readonly<Record<string, string>> },
  ): Socket.WebSocketLike;
}

export function layerFromConstructor(
  WebSocketCtor: ReactNativeWebSocketConstructor,
): Layer.Layer<Socket.WebSocketConstructor> {
  return Layer.succeed(Socket.WebSocketConstructor, (url, options) => {
    if (options !== undefined && typeof options !== "string" && !Array.isArray(options)) {
      const headers =
        typeof options === "object" &&
        options !== null &&
        "headers" in options &&
        typeof options.headers === "object" &&
        options.headers !== null
          ? (options.headers as Readonly<Record<string, string>>)
          : undefined;
      if (headers !== undefined) {
        return new WebSocketCtor(url, undefined, { headers });
      }
      throw new TypeError("WebSocket client options are not supported by the Android WebSocket");
    }
    return options === undefined ? new WebSocketCtor(url) : new WebSocketCtor(url, options);
  });
}

// React Native's Android WebSocketModule (OkHttp) natively forwards `options.headers` on the upgrade request.
export const supportsDirectHeaders = true;

export function discardPreconnectedSockets(): void {}

export const layer: Layer.Layer<Socket.WebSocketConstructor> = layerFromConstructor(
  globalThis.WebSocket as unknown as ReactNativeWebSocketConstructor,
);
