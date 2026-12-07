/**
 * [INPUT]: AndroidHomeDock props on non-Android platforms.
 * [OUTPUT]: No-op dock component so iOS keeps its native WorkspaceTabDock untouched.
 * [POS]: Pairs with AndroidHomeDock.android.tsx for platform-scoped home bottom chrome.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { AndroidHomeDockTab } from "./androidHomeDock.logic";

export interface AndroidHomeDockProps {
  readonly selectedTab: AndroidHomeDockTab;
  readonly bottom: number;
  readonly canCompose?: boolean;
  readonly hidden?: boolean;
  readonly onSelectTab: (tab: AndroidHomeDockTab) => void;
  readonly onNewThread: () => void;
}

export function AndroidHomeDock(_props: AndroidHomeDockProps) {
  return null;
}
