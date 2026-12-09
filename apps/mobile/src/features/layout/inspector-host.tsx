/**
 * [INPUT]: Inspector panes, native navigation, and the workspace frame.
 * [OUTPUT]: Native inspector columns and the screen stack for compact sheets.
 * [POS]: Attaches only the active inspector pane to the iOS window.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useGT } from "gt-react-native";
import { useSyncExternalStore, type ReactNode } from "react";
import { Split, Stack } from "react-native-screens";

import { RenderErrorBoundary } from "../../components/RenderErrorBoundary";
// bottega: Keep a far-right close button on inline inspector error fallbacks.
import { InspectorErrorFallback } from "../apps/workspace/InspectorErrorFallback";
import { PaneContext } from "../../components/ui/Pane";
import { GLASS_HEADER_OPTIONS } from "../../native/glass-header-options";
import { NativeColumnContent } from "../../native/NativeColumnContent.ios";
import { V5StackHeader } from "../../native/V5StackHeader.ios";
import { WorkspaceSlotOptionsContext } from "../../native/v5-workspace-context";
import {
  InspectorCloseContext,
  InspectorOverviewContext,
  useInspectorBarSlot,
  type InspectorBarStore,
} from "./inspector-bar-store";
import {
  useMountedInspectorPanes,
  type InspectorContent,
  type InspectorPane,
} from "./inspector-panes";

// A pane without an AppBar has no bar; one with it gets the glass the workspace's screens get.
const PANE_HEADER_OPTIONS = { ...GLASS_HEADER_OPTIONS, headerShown: false };

function PaneHeader(props: { readonly store: InspectorBarStore }) {
  const options = useSyncExternalStore(props.store.subscribe, props.store.getSnapshot);
  // Its own search identity, so opening the inspector doesn't morph the sidebar's search into it.
  return (
    <V5StackHeader
      options={{ ...PANE_HEADER_OPTIONS, ...options }}
      canGoBack={false}
      searchIdentifier="inspector-search"
    />
  );
}

function PaneScreenContent(props: {
  readonly pane: InspectorPane;
  readonly resetKeys: ReadonlyArray<unknown> | undefined;
  readonly onClose: () => void;
  readonly workspacePanel?: boolean | undefined;
  readonly onOpenOverview?: (() => void) | undefined;
}) {
  const gt = useGT();
  const { store, slot } = useInspectorBarSlot();
  const content = (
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
  return (
    <InspectorCloseContext value={props.onClose}>
      <InspectorOverviewContext
        value={props.pane.key === "overview" ? null : (props.onOpenOverview ?? null)}
      >
        <PaneContext value="inspector">
          <PaneHeader store={store} />
          <NativeColumnContent
            workspacePanel={props.workspacePanel ?? false}
            // bottega: Join the inspector workspace panel flush against the middle column.
            workspacePanelJoinedEdge={props.workspacePanel ? "start" : undefined}
          >
            {content}
          </NativeColumnContent>
        </PaneContext>
      </InspectorOverviewContext>
    </InspectorCloseContext>
  );
}

/**
 * The inspector column's panes, each a screen of its stack like the detail column's routes.
 * Only the active one is attached, so UIKit sees one bar, one toolbar and one scroll view.
 * The inspector stays mounted without panes: Split.Host recreates its columns when it appears.
 */
export function InspectorColumnScreens(props: {
  readonly content: InspectorContent | undefined;
  readonly onClose: () => void;
  readonly workspacePanel?: boolean;
  /** Drawn over the active pane. */
  readonly overlay?: ReactNode;
}) {
  const panes = useMountedInspectorPanes(props.content);
  return (
    <Split.Inspector>
      <Stack.Host>
        {panes.map((pane) => {
          const active = pane.key === props.content?.active;
          return (
            <Stack.Screen
              key={pane.key}
              screenKey={`inspector:${pane.key}`}
              activityMode={active ? "attached" : "detached"}
            >
              <PaneScreenContent
                pane={pane}
                resetKeys={props.content?.resetKeys}
                onClose={props.onClose}
                workspacePanel={props.workspacePanel}
                onOpenOverview={props.content?.onOpenOverview}
              />
              {active ? props.overlay : null}
            </Stack.Screen>
          );
        })}
      </Stack.Host>
    </Split.Inspector>
  );
}

/** Keep the sheet's root screen attached while the inspector switches panes. */
export function InspectorPanes(props: {
  readonly content: InspectorContent | undefined;
  readonly onClose: () => void;
}) {
  const pane = props.content?.panes.find(({ key }) => key === props.content?.active);
  if (!pane) return null;
  return (
    <Stack.Host>
      <Stack.Screen screenKey="workspace-inspector-sheet" activityMode="attached">
        <PaneScreenContent
          key={pane.key}
          pane={pane}
          resetKeys={props.content?.resetKeys}
          onClose={props.onClose}
          onOpenOverview={props.content?.onOpenOverview}
        />
      </Stack.Screen>
    </Stack.Host>
  );
}
