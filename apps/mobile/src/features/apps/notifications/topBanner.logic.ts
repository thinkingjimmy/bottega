/**
 * [INPUT]: Workspace connection state, environment summaries, active top notice registrations, and the message resolver.
 * [OUTPUT]: Pure connection banner derivation and single-slot window-wide top notification priority arbitration.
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

export type TopNoticeKind = "undo" | "copy" | "git" | "connection" | "hostPressure";

export interface ActiveTopNotice {
  readonly id: string;
  readonly kind: TopNoticeKind;
  readonly seq: number;
}

const TOP_NOTICE_PRIORITY: Record<TopNoticeKind, number> = {
  undo: 0,
  copy: 1,
  git: 2,
  connection: 3,
  hostPressure: 4,
};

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

/**
 * Single-slot arbiter across all mounted surfaces (compact and split workspaces):
 * P0 undo > copy > git > P1 offline/connection error > P2 host pressure.
 * Within the same kind, the most recently registered notice wins.
 */
export function selectWinningTopNoticeId(entries: ReadonlyArray<ActiveTopNotice>): string | null {
  let winner: ActiveTopNotice | null = null;
  for (const entry of entries) {
    if (
      winner === null ||
      TOP_NOTICE_PRIORITY[entry.kind] < TOP_NOTICE_PRIORITY[winner.kind] ||
      (TOP_NOTICE_PRIORITY[entry.kind] === TOP_NOTICE_PRIORITY[winner.kind] &&
        entry.seq > winner.seq)
    ) {
      winner = entry;
    }
  }
  return winner?.id ?? null;
}
