/**
 * [INPUT]: The caller's top inset, the system navigation inset, and the workspace radius.
 * [OUTPUT]: The clipped detail surface, its header context, and optional consumed system insets.
 * [POS]: Shares the Threads and Settings detail frame across mobile columns.
 * [PROTOCOL]: Update this header when making changes.
 */

import { use, type ReactNode } from "react";
import { Platform, View } from "react-native";
import { SafeAreaInsetsContext, useSafeAreaInsets } from "react-native-safe-area-context";

import { AndroidWorkspaceDetailPanelContext } from "../../../components/ui/Pane";
import { MOBILE_SHAPE, WORKSPACE_PANEL_GUTTER } from "../../../lib/designTokens";

export function WorkspaceDetailPanel(props: {
  readonly children: ReactNode;
  readonly topInset: number | undefined;
  readonly joinedEdge?: "start" | "end" | undefined;
  /** Override the outer corner radius when a workspace section defines its own concentric frame. */
  readonly radius?: number;
  /** Remove insets the frame already applied from its children's safe area. */
  readonly consumeSafeArea?: boolean;
}) {
  const insets = useSafeAreaInsets();
  const framed = props.topInset !== undefined;
  const ancestorFramed = use(AndroidWorkspaceDetailPanelContext);
  const cornerRadius = props.radius ?? MOBILE_SHAPE.workspacePanel;
  const startRadius = props.joinedEdge === "start" ? 0 : cornerRadius;
  const endRadius = props.joinedEdge === "end" ? 0 : cornerRadius;
  return (
    <View
      className={framed ? "flex-1 overflow-hidden bg-screen" : "flex-1 android:overflow-hidden"}
      style={
        props.topInset === undefined
          ? undefined
          : {
              borderTopStartRadius: startRadius,
              borderBottomStartRadius: startRadius,
              borderTopEndRadius: endRadius,
              borderBottomEndRadius: endRadius,
              marginTop: props.topInset + WORKSPACE_PANEL_GUTTER,
              marginEnd: props.joinedEdge === "end" ? 0 : WORKSPACE_PANEL_GUTTER,
              marginBottom:
                Platform.OS === "ios"
                  ? WORKSPACE_PANEL_GUTTER
                  : Math.max(insets.bottom, WORKSPACE_PANEL_GUTTER),
            }
      }
    >
      <AndroidWorkspaceDetailPanelContext value={framed || ancestorFramed}>
        <SafeAreaInsetsContext
          value={framed && props.consumeSafeArea ? { ...insets, top: 0, bottom: 0 } : insets}
        >
          {props.children}
        </SafeAreaInsetsContext>
      </AndroidWorkspaceDetailPanelContext>
    </View>
  );
}
