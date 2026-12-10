// bottega: Share one access reader with expiry so native preview tunnels can cache and pre-warm connections.
import { createPreviewTunnelAccessReader } from "@t3tools/client-runtime/state/previewTunnel";

import { connectionAtomRuntime } from "../connection/runtime";
import { appAtomRegistry } from "./atom-registry";
import { environmentSession } from "./session";

/** The environment's tunnel WebSocket URL and ticket expiry, or null when unreachable. */
export const readPreviewTunnelAccess = createPreviewTunnelAccessReader({
  runtime: connectionAtomRuntime,
  registry: appAtomRegistry,
  preparedConnectionAtom: environmentSession.preparedConnectionValueAtom,
});

/** The environment's tunnel WebSocket URL with a live media ticket, or null when unreachable. */
export const readPreviewTunnelUrl = (
  environmentId: Parameters<typeof readPreviewTunnelAccess>[0],
) => readPreviewTunnelAccess(environmentId).then((access) => access?.url ?? null);
