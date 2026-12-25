// bottega: Expose ticket expiry alongside the tunnel URL so Desktop main can cache tickets without per-socket IPC.
import { createPreviewTunnelAccessReader } from "@t3tools/client-runtime/state/previewTunnel";

import { connectionAtomRuntime } from "../connection/runtime";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { environmentSession } from "./session";

/** The environment's tunnel WebSocket URL and ticket expiry, or null when unreachable. */
export const readPreviewTunnelAccess = createPreviewTunnelAccessReader({
  runtime: connectionAtomRuntime,
  registry: appAtomRegistry,
  preparedConnectionAtom: environmentSession.preparedConnectionValueAtom,
});
