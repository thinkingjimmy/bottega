/**
 * [INPUT]: The conversation, workspace pane, theme, transient status, and thread details actions.
 * [OUTPUT]: The fixed thread breadcrumb, floating status, details toggle, and workspace actions.
 * [POS]: Draws draft and live thread headers, with a compact row in the Android detail pane.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useGT } from "gt-react-native";
import { useAtomValue } from "@effect/atom-react";
import { AuthOrchestrationOperateScope, EnvironmentId } from "@t3tools/contracts";
// bottega: The iOS thread toolbar omits the desktop editor shortcut.
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import * as Cause from "effect/Cause";
import { AsyncResult } from "effect/reactivity";
import { use, useCallback, useRef, useState, type ReactNode, type Ref } from "react";
import { Keyboard, Platform, useWindowDimensions, View, type ViewInstance } from "react-native";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";

import * as Dialog from "../../components/ui/Dialog";
import { serverEnvironment } from "../../state/server";
import { shellEnvironment } from "../../state/shell";
import { readEnvironmentScope, useEnvironmentScope } from "../../state/session";
import { useAtomCommand } from "../../state/use-atom-command";

import { AppBar } from "../../components/ui/AppBar";
import type { AppBarAction } from "../../components/ui/AppBar.types";
import { AppText } from "../../components/ui/AppText";
import { IconButton } from "../../components/ui/IconButton";
import { CompactToolbarContext } from "../../components/ui/useToolbarLayout";
import { ANDROID_WORKSPACE_HEADER_ICON_SIZE } from "../../lib/designTokens";
import { HeaderItemsWidthContext } from "../../native/header-items-width";
import { useNativeColumnLayoutMetrics } from "../../native/native-layout-metrics";
import { AndroidWorkspaceDetailPanelContext } from "../../components/ui/Pane";
import {
  useAdaptiveWorkspaceLayout,
  useWorkspacePaneState,
} from "../layout/AdaptiveWorkspaceLayout";
import { ThreadDetailsPopover } from "../apps/workspace/thread-details/ThreadDetailsPopover";
import type { ThreadInspectorMode } from "./thread-inspector-navigation";
import { useWorkspaceBackNavigation } from "../layout/workspace/useAndroidWorkspaceNavigation";
import { useAppearancePreferences } from "../settings/appearance/AppearancePreferencesProvider";
import { ThreadHeaderStatus } from "./notices/ThreadHeaderStatus";
import type { ThreadGitControlsProps } from "./ThreadGitControls";

interface ThreadHeaderProps {
  readonly title: string;
  readonly subtitle: string;
  readonly projectLabel?: string | null | undefined;
  readonly projectIcon?: ReactNode;
  readonly environmentLabel?: string | null | undefined;
  readonly statusLabel?: string | null | undefined;
  readonly gitControls: ThreadGitControlsProps;
  readonly onOpenDraftBranches?: (() => void) | undefined;
  readonly onReturnToThread?: () => void;
  readonly draft?: boolean | undefined;
  readonly hasThreadCwd: boolean;
  readonly cwd: string | null;
  readonly inspectorMode: ThreadInspectorMode | null;
  readonly onOpenFilesInspector: () => void;
}

function ThreadHeaderTitle({
  title,
  projectLabel,
  projectIcon,
  draft,
  columnWidth,
  ref,
}: Pick<ThreadHeaderProps, "title" | "projectLabel" | "projectIcon" | "draft"> & {
  readonly columnWidth?: number | undefined;
  readonly ref: Ref<ViewInstance>;
}) {
  const toolbarWidth = use(HeaderItemsWidthContext) ?? 160;
  const availableWidth =
    columnWidth === undefined ? undefined : Math.max(0, columnWidth - toolbarWidth);
  return (
    <View
      ref={ref}
      collapsable={false}
      className="min-w-0 flex-row items-center gap-1.5"
      style={availableWidth === undefined ? undefined : { width: availableWidth }}
    >
      {!draft && projectLabel ? (
        <>
          {projectIcon ? (
            <View
              className="shrink-0"
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
            >
              {projectIcon}
            </View>
          ) : null}
          <AppText className="max-w-[45%] shrink text-sm text-foreground-muted" numberOfLines={1}>
            {projectLabel}
          </AppText>
          <AppText className="text-sm text-foreground-muted">/</AppText>
        </>
      ) : null}
      <AppText
        className="min-w-0 shrink text-sm font-t3-semibold text-foreground"
        numberOfLines={1}
      >
        {title}
      </AppText>
    </View>
  );
}

export function ThreadHeader(props: ThreadHeaderProps) {
  const gt = useGT();
  const { themeVariables } = useAppearancePreferences();
  const android = Platform.OS === "android";
  const { width } = useWindowDimensions();
  const columnWidth = useNativeColumnLayoutMetrics()?.width ?? width;
  const inDetailPanel = use(AndroidWorkspaceDetailPanelContext);
  const iconSize = inDetailPanel ? ANDROID_WORKSPACE_HEADER_ICON_SIZE : undefined;
  const goBack = useWorkspaceBackNavigation();
  const { layout, toggleAuxiliaryPane, togglePrimarySidebar, startNewTask } =
    useAdaptiveWorkspaceLayout();
  const { panes, inspectorVisible, sidebarToggleable } = useWorkspacePaneState();
  const environmentId = EnvironmentId.make(String(props.gitControls.environmentId));
  const serverConfig = useAtomValue(serverEnvironment.configValueAtom(environmentId));
  const canOperate = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  const openInEditor = useAtomCommand(shellEnvironment.openInEditor, { reportFailure: false });
  // bottega: Keep floating header content anchored when UIKit draws the toolbar.
  const headerRef = useRef<ViewInstance>(null);
  const titleRef = useRef<ViewInstance>(null);
  const detailsKey = JSON.stringify([
    props.gitControls.environmentId,
    props.gitControls.threadId,
    width,
    panes.contentPaneWidth,
  ]);
  const [openDetailsKey, setOpenDetailsKey] = useState<string | null>(null);
  const detailsOpen = openDetailsKey === detailsKey;
  const closeDetails = useCallback(() => setOpenDetailsKey(null), []);
  const detailsAction: AppBarAction | undefined =
    props.environmentLabel || props.projectLabel || props.hasThreadCwd
      ? {
          accessibilityLabel: gt`Thread details`,
          icon: "doc.text",
          selected: detailsOpen,
          onPress: () => {
            if (!detailsOpen) Keyboard.dismiss();
            setOpenDetailsKey(detailsOpen ? null : detailsKey);
          },
        }
      : undefined;
  // bottega: The keyboard's Files route uses the same toggle as the toolbar.
  const filesVisible =
    (props.inspectorMode === "files" || (android && props.inspectorMode === "route")) &&
    panes.auxiliaryPaneVisible;
  const actions: AppBarAction[] = props.hasThreadCwd
    ? [
        {
          accessibilityLabel: filesVisible ? gt`Close files` : gt`Open files`,
          icon: android ? "sidebar.right" : "folder",
          selected: filesVisible,
          disabled: !props.gitControls.canOpenFiles,
          separateBackground: false,
          onPress: filesVisible ? toggleAuxiliaryPane : props.onOpenFilesInspector,
        },
      ]
    : [];
  // bottega: The toolbar toggles the whole thread inspector.
  const rightAction: AppBarAction | undefined =
    !props.draft && props.inspectorMode !== null
      ? {
          accessibilityLabel: inspectorVisible ? gt`Close right panel` : gt`Open right panel`,
          icon: "sidebar.right",
          selected: inspectorVisible,
          onPress: () => {
            if (!inspectorVisible) Keyboard.dismiss();
            toggleAuxiliaryPane();
          },
        }
      : actions[0];
  const openInDevinAction: AppBarAction | undefined =
    // bottega: Keep the iOS toolbar focused on the current conversation.
    !isHidden("ios-thread-open-in-devin") &&
    props.cwd &&
    serverConfig?.availableEditors.includes("devin")
      ? {
          accessibilityLabel: gt`Open in ${{ editor: "Devin" }}`,
          icon: "desktopcomputer",
          subtitle: serverConfig.environment.label,
          overflowOnly: true,
          disabled: !canOperate,
          onPress: async () => {
            if (!props.cwd || !readEnvironmentScope(environmentId, AuthOrchestrationOperateScope))
              return;
            const result = await openInEditor({
              environmentId,
              input: { cwd: props.cwd, editor: "devin" },
            });
            if (AsyncResult.isFailure(result)) {
              Dialog.alert(gt`Open in ${{ editor: "Devin" }}`, String(Cause.squash(result.cause)));
            }
          },
        }
      : undefined;

  const header = (
    <AppBar
      title={props.title}
      subtitle={android ? undefined : props.subtitle}
      optionsVersion={[props.projectLabel, props.draft, columnWidth]}
      titleContent={
        <ThreadHeaderTitle
          title={props.title}
          projectLabel={props.projectLabel}
          projectIcon={props.projectIcon}
          ref={titleRef}
          draft={props.draft}
          columnWidth={android ? undefined : columnWidth}
        />
      }
      onBackToList={goBack}
      onCompose={props.draft || android ? undefined : startNewTask}
      leading={
        android && layout.usesSplitView && sidebarToggleable && !props.onReturnToThread ? (
          <IconButton
            accessibilityLabel={panes.primarySidebarVisible ? gt`Hide sidebar` : gt`Show sidebar`}
            icon="sidebar.left"
            iconSize={iconSize}
            onPress={togglePrimarySidebar}
          />
        ) : undefined
      }
      backInSplitView={
        props.onReturnToThread
          ? {
              accessibilityLabel: gt`Return to chat`,
              icon: "chevron.left",
              onPress: props.onReturnToThread,
            }
          : undefined
      }
      actions={
        android
          ? undefined
          : [rightAction, detailsAction, openInDevinAction].filter((action) => action !== undefined)
      }
      trailing={
        android ? (
          <>
            {detailsAction ? (
              <IconButton
                accessibilityLabel={detailsAction.accessibilityLabel}
                icon={detailsAction.icon}
                iconSize={iconSize}
                tintColorClassName="accent-header-foreground"
                selected={detailsAction.selected}
                onPress={detailsAction.onPress}
              />
            ) : null}
            {rightAction ? (
              <IconButton
                accessibilityLabel={rightAction.accessibilityLabel}
                icon={rightAction.icon}
                iconSize={iconSize}
                disabled={rightAction.disabled}
                selected={rightAction.selected}
                onPress={rightAction.onPress}
              />
            ) : null}
          </>
        ) : undefined
      }
      hideBottomBorder
    />
  );
  const headerColor = themeVariables[inDetailPanel ? "--color-screen" : "--color-header"];
  return (
    <>
      <View ref={headerRef} collapsable={false} className="z-10">
        <CompactToolbarContext value={android && inDetailPanel}>{header}</CompactToolbarContext>
        {android ? (
          <View pointerEvents="none" className="absolute inset-x-0 -bottom-3 h-3">
            <Svg width="100%" height="100%">
              <Defs>
                <LinearGradient id="thread-header-fade" x1="0%" y1="0%" x2="0%" y2="100%">
                  <Stop offset="0" stopColor={headerColor} stopOpacity={0.86} />
                  <Stop offset="1" stopColor={headerColor} stopOpacity={0} />
                </LinearGradient>
              </Defs>
              <Rect width="100%" height="100%" fill="url(#thread-header-fade)" />
            </Svg>
          </View>
        ) : null}
        {props.statusLabel ? (
          <ThreadHeaderStatus label={props.statusLabel} anchor={{ headerRef, titleRef }} />
        ) : null}
      </View>
      {detailsAction && detailsOpen ? (
        <ThreadDetailsPopover
          headerRef={headerRef}
          environmentLabel={props.environmentLabel}
          projectLabel={props.projectLabel}
          gitControls={props.gitControls}
          hasThreadCwd={props.hasThreadCwd}
          onOpenFiles={
            props.hasThreadCwd && props.gitControls.canOpenFiles
              ? props.onOpenFilesInspector
              : undefined
          }
          onOpenDraftBranches={props.onOpenDraftBranches}
          onClose={closeDetails}
        />
      ) : null}
    </>
  );
}
