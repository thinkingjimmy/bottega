/**
 * [INPUT]: AndroidHomeDock and AndroidHomeDockHost props on non-Android platforms.
 * [OUTPUT]: No-op dock and passthrough container so iOS keeps its native WorkspaceTabDock untouched.
 * [POS]: Pairs with AndroidHomeDock.android.tsx for platform-scoped home bottom chrome.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ReactNode } from "react";
import { View } from "react-native";

import { cn } from "../../../lib/cn";
import type { AndroidHomeDockTab } from "./androidHomeDock.logic";

export interface AndroidHomeDockProps {
  readonly selectedTab: AndroidHomeDockTab;
  readonly bottom: number;
  readonly canCompose?: boolean;
  readonly hidden?: boolean;
  readonly onSelectTab: (tab: AndroidHomeDockTab) => void;
  readonly onNewThread: () => void;
}

export interface AndroidHomeDockHostProps {
  readonly testID?: string;
  readonly className?: string;
  readonly dock: ReactNode;
  readonly overlay?: ReactNode;
  readonly children: ReactNode;
}

export function AndroidHomeDockHost(props: AndroidHomeDockHostProps) {
  return (
    <View testID={props.testID} className={cn("flex-1", props.className)}>
      {props.children}
      {props.dock}
      {props.overlay}
    </View>
  );
}

export function AndroidHomeDock(_props: AndroidHomeDockProps) {
  return null;
}
