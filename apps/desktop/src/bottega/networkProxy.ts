/**
 * [INPUT]: The proxy settings and the DNS of the system.
 * [OUTPUT]: The IPC method that says whether the requests of Bottega go through a proxy.
 * [POS]: Main-process answer for the hint about an unsteady connection. The answer stays on this computer.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as NodeDnsPromises from "node:dns/promises";

import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Electron from "electron";

import * as IpcChannels from "../ipc/channels.ts";
import * as DesktopIpc from "../ipc/DesktopIpc.ts";
import { isBehindProxy } from "./networkProxyCheck.ts";

export const usesNetworkProxy = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.USES_NETWORK_PROXY_CHANNEL,
  payload: Schema.String,
  result: Schema.Boolean,
  handler: Effect.fn("desktop.ipc.bottega.usesNetworkProxy")(function* (url) {
    return yield* Effect.promise(() =>
      isBehindProxy(url, {
        resolveProxy: (target) => Electron.session.defaultSession.resolveProxy(target),
        lookup: (host) => NodeDnsPromises.lookup(host, { all: true }),
      }),
    );
  }),
});
