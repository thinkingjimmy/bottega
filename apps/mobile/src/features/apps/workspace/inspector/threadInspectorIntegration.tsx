/**
 * [INPUT]: Thread inspector state, workspace pane layout, live preview selections, and thread header callbacks.
 * [OUTPUT]: Integration hooks and workspace inspector wrapper keeping inherited ThreadRouteScreen and ThreadHeader edits minimal.
 * [POS]: Owns Bottega's wide-vs-compact third-column dispatch, live-selection collapse handoff, and compact header launcher sheet state.
 * [PROTOCOL]: Update this header when making changes.
 */

import { StackActions, useIsFocused, useNavigation } from "@react-navigation/native";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type ComponentProps,
} from "react";
import { Keyboard } from "react-native";

import { useHardwareKeyboardCommand } from "../../../keyboard/hardwareKeyboardCommands";
import { Inspector, useWorkspacePaneState } from "../../../layout/AdaptiveWorkspaceLayout";
import type { ThreadGitControlsProps } from "../../../threads/ThreadGitControls";
import type {
  ThreadInspectorMode,
  ThreadInspectorTarget,
} from "../../../threads/thread-inspector-navigation";
import { useOpenThreadBrowserTab } from "../../artifacts/useOpenThreadBrowserTab";
import { ThreadInspectorLauncherSheet } from "./ThreadInspectorLauncherSheet";
import { consumeLiveInspectorSelection } from "./inspectorLiveSelection";
import {
  resolveInspectorColumnCollapseHandoff,
  resolveThreadInspectorSurfaceAction,
  type ThreadInspectorSurface,
} from "./threadInspectorOverview.logic";
import type { ThreadInspectorOverviewSource } from "./useThreadInspectorOverviewItems";

export interface ThreadHeaderInspectorLauncher extends ThreadInspectorOverviewSource {
  readonly onOpenSurface: (
    surface: ThreadInspectorSurface,
    supportsInspectorColumn: boolean,
  ) => void;
}

/**
 * Dispatches a thread inspector surface selection to either the wide third
 * column or its dedicated compact full-screen route.
 */
export function useThreadInspectorDispatch(input: {
  readonly thread: { readonly environmentId: EnvironmentId; readonly id: ThreadId } | null;
  readonly hasWorkspace: boolean;
  readonly hasRouteInspector: boolean;
  readonly openInspectorMode: (mode: "files" | "route" | "agents") => void;
}) {
  const navigation = useNavigation();
  const openThreadBrowserTab = useOpenThreadBrowserTab({
    environmentId: input.thread?.environmentId ?? null,
    threadId: input.thread?.id ?? null,
  });

  return (surface: ThreadInspectorSurface, supportsInspectorColumn: boolean) => {
    if (input.thread === null) return;
    if (surface === "browser") {
      openThreadBrowserTab(undefined, { supportsInspectorColumn });
      return;
    }
    const action = resolveThreadInspectorSurfaceAction({
      surface,
      supportsInspectorColumn,
      hasWorkspace: input.hasWorkspace,
      hasRouteInspector: input.hasRouteInspector,
    });
    if (action === null) return;
    if (action.kind === "inspector-mode") {
      input.openInspectorMode(action.mode);
      return;
    }
    if (action.kind === "inspector-preview") {
      navigation.setParams({
        inspector: {
          type: action.targetType,
          environmentId: input.thread.environmentId,
          threadId: input.thread.id,
        },
      });
      return;
    }
    switch (action.routeName) {
      case "ThreadFiles":
        navigation.navigate("ThreadFiles", {
          environmentId: String(input.thread.environmentId),
          threadId: String(input.thread.id),
        });
        return;
      case "ThreadAgents":
        navigation.navigate("ThreadAgents", {
          environmentId: input.thread.environmentId,
          threadId: input.thread.id,
        });
        return;
      case "ThreadDevicePreview":
        navigation.navigate("ThreadDevicePreview", {
          environmentId: String(input.thread.environmentId),
          threadId: String(input.thread.id),
        });
        return;
    }
  };
}

const AGENTS_KEYBOARD_COMMANDS = ["agents"] as const;

/**
 * Registers the thread's inspector only in wide windows that fit a third column,
 * handles the Agents hardware keyboard command using live third-column support,
 * and hands any visibly open surface (with its active target selection) off to
 * the matching compact route when the viewport collapses below that threshold.
 */
export function ThreadWorkspaceInspector(
  props: ComponentProps<typeof Inspector> & {
    readonly environmentId: EnvironmentId;
    readonly threadId: ThreadId;
    readonly hasWorkspace: boolean;
    readonly mode: ThreadInspectorMode | null;
    readonly previewTarget: ThreadInspectorTarget | undefined;
    readonly onOpenSurface: (
      surface: ThreadInspectorSurface,
      supportsInspectorColumn: boolean,
    ) => void;
  },
) {
  const { fileInspector, panes } = useWorkspacePaneState();
  const navigation = useNavigation();
  const focused = useIsFocused();
  const wasVisibleColumnRef = useRef(fileInspector.supported && panes.auxiliaryPaneVisible);

  useHardwareKeyboardCommand(AGENTS_KEYBOARD_COMMANDS, () => {
    if (!focused) return false;
    props.onOpenSurface("agents", fileInspector.supported);
    return true;
  });

  const handoffCollapsedSurface = useEffectEvent(() => {
    if (!focused) return;
    const liveSelection = consumeLiveInspectorSelection(props.previewTarget);
    const handoff = resolveInspectorColumnCollapseHandoff({
      mode: props.mode,
      previewTarget: props.previewTarget,
      liveSelection,
      environmentId: props.environmentId,
      threadId: props.threadId,
      hasWorkspace: props.hasWorkspace,
    });
    if (handoff === null) return;
    if (props.previewTarget !== undefined) {
      navigation.setParams({ inspector: undefined });
    }
    if (handoff.kind === "push") {
      if ("underAgents" in handoff && handoff.underAgents !== undefined) {
        navigation.dispatch(StackActions.push("ThreadAgents", handoff.underAgents));
      }
      navigation.dispatch(StackActions.push(handoff.routeName, handoff.params));
      return;
    }
    switch (handoff.routeName) {
      case "ThreadFiles":
        navigation.navigate("ThreadFiles", handoff.params);
        return;
      case "GitOverview":
        navigation.navigate("GitOverview", handoff.params);
        return;
      case "ThreadAgents":
        navigation.navigate("ThreadAgents", handoff.params);
        return;
      case "ThreadBrowserPreview":
        navigation.navigate("ThreadBrowserPreview", handoff.params);
        return;
      case "ThreadDevicePreview":
        navigation.navigate("ThreadDevicePreview", handoff.params);
        return;
      case "ThreadLocalPreview":
        navigation.navigate("ThreadLocalPreview", handoff.params);
        return;
      case "LinkedThread":
        if (handoff.underAgents !== undefined) {
          navigation.dispatch(StackActions.push("ThreadAgents", handoff.underAgents));
        }
        navigation.navigate("LinkedThread", handoff.params);
        return;
    }
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- hands off a visibly open third-column surface to its compact route when the window collapses
  useEffect(() => {
    const wasVisible = wasVisibleColumnRef.current;
    wasVisibleColumnRef.current = fileInspector.supported && panes.auxiliaryPaneVisible;
    if (wasVisible && !fileInspector.supported) {
      handoffCollapsedSurface();
    }
  }, [fileInspector.supported, panes.auxiliaryPaneVisible]);

  return fileInspector.supported ? (
    <Inspector content={props.content} revealKey={props.revealKey} />
  ) : null;
}

/**
 * Coordinates the thread header's right-panel button, the compact fit-to-contents
 * launcher sheet, and compact vs wide routing for ThreadDetailsSheet actions.
 */
export function useThreadHeaderInspectorControl(input: {
  readonly detailsKey: string;
  readonly draft?: boolean | undefined;
  readonly hasThreadCwd: boolean;
  readonly gitControls: ThreadGitControlsProps;
  readonly onOpenFilesInspector: () => void;
  readonly inspectorLauncher?: ThreadHeaderInspectorLauncher | undefined;
  readonly closeDetails: () => void;
  readonly toggleAuxiliaryPane: () => void;
}) {
  const { fileInspector, inspectorVisible } = useWorkspacePaneState();
  const [openLauncherKey, setOpenLauncherKey] = useState<string | null>(null);
  if (fileInspector.supported && openLauncherKey !== null) {
    setOpenLauncherKey(null);
  }
  const usesCompactLauncher =
    !input.draft && !fileInspector.supported && input.inspectorLauncher !== undefined;
  const launcherOpen = usesCompactLauncher && openLauncherKey === input.detailsKey;
  const closeLauncher = useCallback(() => setOpenLauncherKey(null), []);

  const rightActionSelected = usesCompactLauncher ? launcherOpen : inspectorVisible;
  const onPressRightAction = () => {
    if (usesCompactLauncher) {
      if (!launcherOpen) {
        Keyboard.dismiss();
        input.closeDetails();
      }
      setOpenLauncherKey(launcherOpen ? null : input.detailsKey);
      return;
    }
    if (!inspectorVisible) Keyboard.dismiss();
    input.toggleAuxiliaryPane();
  };

  const detailsGitControls =
    !input.draft && !fileInspector.supported
      ? { ...input.gitControls, onOpenGitInspector: undefined }
      : input.gitControls;

  const detailsOnOpenFiles =
    input.hasThreadCwd && input.gitControls.canOpenFiles
      ? !input.draft && input.inspectorLauncher
        ? () => input.inspectorLauncher!.onOpenSurface("files", fileInspector.supported)
        : input.onOpenFilesInspector
      : undefined;

  const launcherSheet =
    launcherOpen && input.inspectorLauncher ? (
      <ThreadInspectorLauncherSheet
        environmentId={input.inspectorLauncher.environmentId}
        threadId={input.inspectorLauncher.threadId}
        hasWorkspace={input.inspectorLauncher.hasWorkspace}
        projectName={input.inspectorLauncher.projectName}
        browserEnabled={input.inspectorLauncher.browserEnabled}
        onOpen={(surface) => input.inspectorLauncher!.onOpenSurface(surface, false)}
        onClose={closeLauncher}
      />
    ) : null;

  return {
    closeLauncher,
    rightActionSelected,
    onPressRightAction,
    detailsGitControls,
    detailsOnOpenFiles,
    launcherSheet,
  };
}
