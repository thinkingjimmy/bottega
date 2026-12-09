/**
 * [INPUT]: Registered inspector panes and the native sheet context.
 * [OUTPUT]: The Android inspector contents and its column controls.
 * [POS]: Hosts the active workspace inspector in a column or sheet.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useGT } from "gt-react-native";
import { use } from "react";
import { View } from "react-native";

import { RenderErrorBoundary } from "../../components/RenderErrorBoundary";
// bottega: Keep a far-right close button on inline inspector error fallbacks.
import { InspectorErrorFallback } from "../apps/workspace/InspectorErrorFallback";
import { BottomSheetContext } from "../../components/ui/BottomSheetContext";
import { PaneContext } from "../../components/ui/Pane";
import { WorkspaceSlotOptionsContext } from "../../native/v5-workspace-context";
import {
  InspectorCloseContext,
  InspectorOverviewContext,
  useInspectorBarSlot,
} from "./inspector-bar-store";
import {
  useMountedInspectorPanes,
  type InspectorContent,
  type InspectorPane,
} from "./inspector-panes";

// AppBar draws the bar inline on Android; the slot keeps a pane's options off the thread's route.
function PaneContent(props: {
  readonly pane: InspectorPane;
  readonly resetKeys: ReadonlyArray<unknown> | undefined;
}) {
  const gt = useGT();
  const { slot } = useInspectorBarSlot();
  return (
    <WorkspaceSlotOptionsContext value={slot}>
      <RenderErrorBoundary
        resetKeys={props.resetKeys}
        renderFallback={(fallback) => (
          // bottega: Provide a far-right close button when an inline inspector pane fails to render.
          <InspectorErrorFallback {...fallback} title={gt`The inspector couldn't be displayed`} />
        )}
      >
        {props.pane.render()}
      </RenderErrorBoundary>
    </WorkspaceSlotOptionsContext>
  );
}

/** The inspector's panes, stacked in place: Android draws no native chrome a hidden pane could leave. */
export function InspectorPanes(props: {
  readonly content: InspectorContent | undefined;
  readonly onClose: () => void;
}) {
  const panes = useMountedInspectorPanes(props.content);
  const inSheet = use(BottomSheetContext);
  const overview = props.content?.onOpenOverview;
  // bottega: The thread inspector offers a close control and a way back to its launcher.
  const close = !inSheet || overview ? props.onClose : null;
  return (
    <InspectorCloseContext value={close}>
      <PaneContext value="inspector">
        <View className="flex-1">
          {panes.map((pane) => {
            const visible = pane.key === props.content?.active;
            return (
              <View
                key={pane.key}
                accessibilityElementsHidden={!visible}
                focusable={visible}
                importantForAccessibility={visible ? "auto" : "no-hide-descendants"}
                pointerEvents={visible ? "auto" : "none"}
                style={{
                  position: "absolute",
                  inset: 0,
                  opacity: visible ? 1 : 0,
                  // A lower zIndex puts the visible pane first in native order, where Material finds its scroll view.
                  zIndex: visible ? 0 : 1,
                }}
              >
                <InspectorOverviewContext
                  value={pane.key === "overview" ? null : (overview ?? null)}
                >
                  <PaneContent pane={pane} resetKeys={props.content?.resetKeys} />
                </InspectorOverviewContext>
              </View>
            );
          })}
        </View>
      </PaneContext>
    </InspectorCloseContext>
  );
}
