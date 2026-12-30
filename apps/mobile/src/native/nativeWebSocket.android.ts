/**
 * [INPUT]: React Native Android global WebSocket (OkHttp WebSocketModule), optional T3WebSocket Expo module, and Effect Socket.WebSocketConstructor.
 * [OUTPUT]: Android WebSocket layer forwarding `{ headers }` to RN's 3-arg constructor, cancelling connecting sockets when T3WebSocket is linked, and advertising header support.
 * [POS]: Enables 0-RTT direct DPoP WebSocket upgrades on Android while supporting upstream's native cancelConnecting hook.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as Layer from "effect/Layer";
import * as Socket from "effect/socket/Socket";

export interface ReactNativeWebSocketConstructor {
  new (
    url: string,
    protocols?: string | ReadonlyArray<string> | null,
    options?: { readonly headers?: Readonly<Record<string, string>> },
  ): Socket.WebSocketLike & { readonly _socketId?: number };
}

interface NativeCancelModule {
  cancelConnecting(socketId: number): void;
}

function readOptionalNativeCancelModule(): NativeCancelModule | null {
  const candidate = (
    globalThis as {
      readonly expo?: { readonly modules?: { readonly T3WebSocket?: Partial<NativeCancelModule> } };
    }
  ).expo?.modules?.T3WebSocket;
  return candidate && typeof candidate.cancelConnecting === "function"
    ? (candidate as NativeCancelModule)
    : null;
}

export function layerFromConstructor(
  WebSocketCtor: ReactNativeWebSocketConstructor,
  nativeModule: NativeCancelModule | null = null,
): Layer.Layer<Socket.WebSocketConstructor> {
  return Layer.succeed(Socket.WebSocketConstructor, (url, options) => {
    let socket: Socket.WebSocketLike & { readonly _socketId?: number };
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
        const protocols = "protocols" in options ? options.protocols : undefined;
        socket = new WebSocketCtor(url, protocols, { headers });
      } else {
        throw new TypeError("WebSocket client options are not supported by the Android WebSocket");
      }
    } else {
      socket = options === undefined ? new WebSocketCtor(url) : new WebSocketCtor(url, options);
    }
    if (nativeModule !== null) {
      const close = socket.close.bind(socket);
      socket.close = (code, reason) => {
        if (socket.readyState === 0 && typeof socket._socketId === "number") {
          nativeModule.cancelConnecting(socket._socketId);
        }
        close(code, reason);
      };
    }
    return socket;
  });
}

const native = readOptionalNativeCancelModule();

export const supportsHeaders = native !== null;

// React Native's Android WebSocketModule (OkHttp) natively forwards `options.headers` on the upgrade request.
export const supportsDirectHeaders = true;

export function discardPreconnectedSockets(): void {}

export const layer: Layer.Layer<Socket.WebSocketConstructor> = layerFromConstructor(
  globalThis.WebSocket as unknown as ReactNativeWebSocketConstructor,
  native,
);
