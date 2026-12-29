/**
 * [INPUT]: A sandboxed iframe, the document nonce, and the scoped App bridge.
 * [OUTPUT]: A Web MessagePort authenticated against the App document.
 * [POS]: The Web AppFrame adapter for the shared App bridge.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  createAppBridge,
  isAppBridgeRequest,
  type AppBridgeOptions,
} from "@t3tools/client-runtime/bottega/app-bridge";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import * as Atom from "effect/reactivity/Atom";
import { mSource, msg, type M } from "gt-react";
import { environmentThreadDetails } from "../../state/threads";
import { bridgeRpc } from "./appRpc";

export type {
  AppAccess,
  AppBrowserBridgeController,
  AppBrowserBridgePushHandle,
  AppDbTarget,
  AppOpenProjectFileStatus,
  AppProjectFileOpenRequest,
  AppSurface,
} from "@t3tools/client-runtime/bottega/app-bridge";

export function attachAppBridge(
  input: Omit<AppBridgeOptions, "rpc" | "messages" | "taskStatus"> & {
    frame: HTMLIFrameElement;
    session: string;
    resolve?: M;
  },
) {
  const m = input.resolve ?? mSource;
  const bridge = createAppBridge({
    ...input,
    rpc: bridgeRpc,
    messages: {
      invalidRequest: m(msg("Check the App request parameters.")),
      forbidden: m(msg("This session does not allow that operation.")),
      unavailable: m(msg("The App could not reach the host.")),
    },
    taskStatus: (threadId) =>
      Atom.map(
        environmentThreadDetails.threadAtom(scopeThreadRef(input.environmentId, threadId)),
        (thread) => thread?.projection.runs[0]?.status,
      ),
  });

  function handshake(event: MessageEvent<unknown>) {
    const [port] = event.ports;
    if (
      event.source !== input.frame.contentWindow ||
      event.origin !== "null" ||
      !isAppBridgeRequest(event.data) ||
      event.data.session !== input.session ||
      event.data.method !== "init" ||
      !port
    )
      return;
    const receive = bridge.connect(event.data, {
      send: (message) => port.postMessage(message, []),
      close: () => port.close(),
    });
    if (receive) port.onmessage = ({ data }) => receive(data);
  }

  const ownerWindow = input.frame.ownerDocument.defaultView ?? window;
  ownerWindow.addEventListener("message", handshake);
  return {
    ...bridge,
    close() {
      ownerWindow.removeEventListener("message", handshake);
      bridge.close();
    },
  };
}
