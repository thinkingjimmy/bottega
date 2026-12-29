import { createContext, use, useState, type ReactNode } from "react";
import { View } from "react-native";
import { useAtomValue } from "@effect/atom-react";
import { useMessages } from "gt-react-native";

import { useAppForeground } from "../../lib/appState";
import { useDeadlinePassed } from "../../lib/clock";
import { quietThreadSyncAtom } from "../../state/threads";
import { useWorkspaceState } from "../../state/workspace";
import {
  workspaceConnectionStatusPresentation,
  type WorkspaceConnectionStatusPresentation,
} from "./workspace-connection-status";

const STATUS_SHOW_DELAY_MS = 800;

type ConnectionStatus = WorkspaceConnectionStatusPresentation;

const ConnectionStatusContext = createContext<ConnectionStatus | null>(null);

// bottega: Expose the delayed workspace connection status so the top push overlay reuses one timer.
export function useWorkspaceConnectionStatus(): ConnectionStatus | null {
  return use(ConnectionStatusContext);
}

/**
 * The delay hides brief reconnects, so it is the workspace's, not each surface's: every screen
 * sees the status from the same moment, including hidden Android tabs when they return.
 */
export function WorkspaceConnectionStatusProvider(props: { readonly children: ReactNode }) {
  const { state } = useWorkspaceState();
  const m = useMessages();
  // bottega: Background syncing surfaces via the top push banner rather than the navbar title.
  const quietSync = useAtomValue(quietThreadSyncAtom);
  const presentation = workspaceConnectionStatusPresentation(state, m, false, quietSync);
  const hasStatus = useAppForeground() && presentation !== null;
  // When the current status run began; a gap in the status restarts the delay, and so does
  // opening the app, whose connections may have been down since it was closed.
  const [statusSince, setStatusSince] = useState(() => (hasStatus ? Date.now() : null));
  if (hasStatus !== (statusSince !== null)) {
    // oxlint-disable-next-line react/purity -- Reads the clock only in the render-phase adjustment that runs when the status appears.
    setStatusSince(hasStatus ? Date.now() : null);
  }
  const since = hasStatus ? statusSince : null;
  const delayElapsed = useDeadlinePassed(since === null ? null : since + STATUS_SHOW_DELAY_MS);

  const label = presentation?.label;
  const showsProgress = presentation?.showsProgress ?? false;
  const syncing = presentation?.syncing ?? false;
  const status =
    label === undefined || since === null || !delayElapsed
      ? null
      : { label, showsProgress, syncing };
  return <ConnectionStatusContext value={status}>{props.children}</ConnectionStatusContext>;
}

// bottega: Reconnecting and syncing stay off the navbar brand; offline, errors, and syncing use the top push banner.
export function WorkspaceConnectionTitle(props: {
  readonly brand: ReactNode;
  readonly onPress?: () => void;
  readonly grow?: boolean;
  readonly size?: "navbar" | "pageTitle";
  readonly statusOffset?: number;
  readonly maxWidth?: number;
}) {
  return props.grow ? (
    <View style={{ alignItems: "center", flex: 1, flexDirection: "row", minWidth: 0 }}>
      {props.brand}
    </View>
  ) : (
    <>{props.brand}</>
  );
}
