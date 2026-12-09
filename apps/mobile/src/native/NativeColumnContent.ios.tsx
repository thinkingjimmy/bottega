/**
 * [INPUT]: The native column's content, safe areas, and workspace frame.
 * [OUTPUT]: The measured content area below a UIKit column header.
 * [POS]: Connects native column geometry to React workspace screens.
 * [PROTOCOL]: Update this header when making changes.
 */

import { HeaderHeightContext } from "@react-navigation/elements";
import { use, useState, type ReactNode } from "react";
import { View, type ColorValue } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { WorkspaceDetailPanel } from "../features/apps/workspace/WorkspaceDetailPanel";
import { NativeColumnLayoutMetricsContext } from "./native-layout-metrics";
import type { NativeLayoutMetrics } from "../lib/reserved-regions";
import { NativeLayoutObserver } from "./NativeLayoutObserver";
import {
  NativeWorkspaceTabActivityContext,
  WorkspaceColumnMetricsContext,
} from "./v5-workspace-context";

export function NativeColumnContent(props: {
  readonly children: ReactNode;
  readonly primary?: boolean;
  readonly insetHorizontally?: boolean;
  readonly backgroundColor?: ColorValue;
  readonly workspacePanel?: boolean;
  // bottega: Allow split workspace columns to join flush along their shared inner edge.
  readonly workspacePanelJoinedEdge?: "start" | "end" | undefined;
  // bottega: Allow split Settings panels to use a concentric corner radius.
  readonly workspacePanelRadius?: number;
  /** Shares this column's metrics across workspace tabs; see `WorkspaceColumnMetricsContext`. */
  readonly column?: string;
}) {
  const tabActivity = use(NativeWorkspaceTabActivityContext);
  const shared = use(WorkspaceColumnMetricsContext);
  const [measured, setMeasured] = useState<NativeLayoutMetrics | null>(null);
  const onMetrics = (next: NativeLayoutMetrics) => {
    // A hidden tab's insets lack the bars UIKit lays out only for the selected tab.
    if (tabActivity && !tabActivity.isActive()) return;
    setMeasured(next);
    if (props.column !== undefined) shared?.publish(props.column, next);
  };
  const metrics =
    measured ?? (props.column === undefined ? null : (shared?.byColumn.get(props.column) ?? null));
  const content = (
    <View style={{ flex: 1 }}>
      <NativeLayoutObserver onChange={onMetrics} />
      <NativeColumnLayoutMetricsContext value={metrics}>
        <HeaderHeightContext value={metrics?.safeArea.top ?? undefined}>
          {props.children}
        </HeaderHeightContext>
      </NativeColumnLayoutMetricsContext>
    </View>
  );
  return (
    <View
      className={props.primary || props.workspacePanel ? "flex-1 bg-drawer" : "flex-1 bg-screen"}
      style={
        props.backgroundColor === undefined ? undefined : { backgroundColor: props.backgroundColor }
      }
    >
      <SafeAreaProvider style={{ flex: 1 }}>
        <SafeAreaView
          edges={props.insetHorizontally === false ? [] : ["left", "right"]}
          style={{ flex: 1 }}
        >
          {/* Measure inside the frame so the native bar's insets follow its content. */}
          {/* bottega: Forward an optional joined edge and concentric radius for split panels. */}
          <WorkspaceDetailPanel
            topInset={props.workspacePanel ? 0 : undefined}
            joinedEdge={props.workspacePanelJoinedEdge}
            radius={props.workspacePanelRadius}
          >
            {content}
          </WorkspaceDetailPanel>
        </SafeAreaView>
      </SafeAreaProvider>
    </View>
  );
}
