/**
 * [INPUT]: Workspace connection state, environment summaries, and the message resolver.
 * [OUTPUT]: Pure connection banner derivation and single-slot top notification priority arbitration.
 * [POS]: Decides what appears in the mobile top push notification slot without coupling to React views.
 * [PROTOCOL]: Update this header when making changes.
 */

import { msg } from "gt-react-native";

import { m, type MessageResolver } from "../../../i18n/messages";
import type { WorkspaceEnvironment, WorkspaceState } from "../../../state/workspaceModel";
import { runtimeConnectionErrorText } from "../../connection/environmentStatusText";

export type WorkspaceConnectionBanner =
  | {
      readonly kind: "offline";
      readonly title: string;
      readonly description: string;
    }
  | {
      readonly kind: "error";
      readonly title: string;
      readonly description: string;
    };

export type TopNoticeKind = "undo" | "connection" | "hostPressure";

/**
 * Reconnecting and background thread syncing stay off the top bar because affected thread rows
 * already carry inline reconnect state. Only device-wide offline and fatal connection failures
 * surface as a P1 top push banner.
 */
export function deriveWorkspaceConnectionBanner(
  state: WorkspaceState,
  environments: ReadonlyArray<WorkspaceEnvironment> = [],
  resolve: MessageResolver = m,
): WorkspaceConnectionBanner | null {
  if (state.isLoadingConnections || !state.hasConnections) return null;

  if (state.networkStatus === "offline") {
    return {
      kind: "offline",
      title: resolve(msg("You are offline")),
      description: resolve(msg("Showing cached threads until you reconnect.")),
    };
  }

  if (state.hasReadyEnvironment) return null;
  if (state.hasConnectingEnvironment || state.connectingEnvironments.length > 0) return null;
  if (state.hasPendingShellSnapshot) return null;

  const failedEnvironment = environments.find(
    (environment) => environment.isEnabled && environment.connectionError !== null,
  );
  const connectionError = runtimeConnectionErrorText(state, resolve);
  if (connectionError !== null) {
    return {
      kind: "error",
      title:
        failedEnvironment !== undefined
          ? resolve(
              msg`Could not connect to ${{ environment: failedEnvironment.environmentLabel }}`,
            )
          : resolve(msg("Connection failed")),
      description: connectionError,
    };
  }

  if (state.hasLoadedShellSnapshot) {
    return {
      kind: "error",
      title: resolve(msg("Not connected")),
      description: resolve(msg("Check your environment connections in Settings.")),
    };
  }

  return null;
}

/** Single-slot arbiter: P0 transient undo > P1 fatal connection/offline > P2 host pressure. */
export function selectTopNoticeSlot(candidates: {
  readonly hasUndo: boolean;
  readonly hasConnection: boolean;
  readonly hasHostPressure: boolean;
}): TopNoticeKind | null {
  if (candidates.hasUndo) return "undo";
  if (candidates.hasConnection) return "connection";
  if (candidates.hasHostPressure) return "hostPressure";
  return null;
}
