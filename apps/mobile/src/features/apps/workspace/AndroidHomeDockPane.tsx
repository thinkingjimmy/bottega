/**
 * [INPUT]: Active primary Android home tab and screen content.
 * [OUTPUT]: Screen content hosted inside BlurTargetView with the floating four-tab AndroidHomeDock.
 * [POS]: Shared Bottega wrapper used by compact and split Android Pull requests and Issues panes.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ReactNode } from "react";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useAdaptiveWorkspaceLayout } from "../../layout/adaptive-workspace-context";
import { useSelectWorkspaceTab } from "../../layout/workspace/useSelectWorkspaceTab";
import { AndroidHomeDock, AndroidHomeDockHost } from "./AndroidHomeDock";
import type { AndroidHomePrimaryTab } from "./androidHomeDock.logic";

export function AndroidHomeDockPane(props: {
  readonly selectedTab: AndroidHomePrimaryTab;
  readonly children: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const selectTab = useSelectWorkspaceTab();
  const { startNewTask } = useAdaptiveWorkspaceLayout();
  return (
    <AndroidHomeDockHost
      dock={
        <AndroidHomeDock
          selectedTab={props.selectedTab}
          bottom={insets.bottom}
          onSelectTab={selectTab}
          onNewThread={startNewTask}
        />
      }
    >
      {props.children}
    </AndroidHomeDockHost>
  );
}
