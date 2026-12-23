/**
 * [INPUT]: The conversation, workspace pane, theme, transient status, and thread details actions.
 * [OUTPUT]: The native iOS title, Android breadcrumb, thread status, and workspace actions.
 * [POS]: Draws draft and live thread headers, with a compact row in the Android detail pane.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useGT, useMessages } from "gt-react-native";
import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
// bottega: The iOS thread toolbar omits the desktop editor shortcut.
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import * as Cause from "effect/Cause";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { use, useCallback, useRef, useState, type ReactNode, type Ref } from "react";
import { Keyboard, Platform, View, type ViewInstance } from "react-native";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";

import * as Dialog from "../../components/ui/Dialog";
import { serverEnvironment } from "../../state/server";
import { shellEnvironment } from "../../state/shell";
import {
  readEnvironmentScope,
  useEnvironmentScope,
  useEnvironmentScopeDenied,
} from "../../state/session";
import { useNowAfter } from "../../lib/clock";
import { useThreadListActions } from "../home/useThreadListActions";
// bottega: Offer the same postcard action in the header and the thread list.
import { useHeaderLetter } from "../apps/workspace/MobileSnoozeLetter";
import { CustomSnoozeSheet } from "./CustomSnoozeSheet";
import { threadTitleActions, threadTitleDeadline, threadTitleSnoozes } from "./threadList";
import { useThreadListNow } from "./use-thread-list-now";
import { useAtomCommand } from "../../state/use-atom-command";

import { AppBar } from "../../components/ui/AppBar";
import type { AppBarAction, AppBarMenuItem } from "../../components/ui/AppBar.types";
import { AppText } from "../../components/ui/AppText";
import { IconButton } from "../../components/ui/IconButton";
import { CompactToolbarContext } from "../../components/ui/useToolbarLayout";
import { ANDROID_WORKSPACE_HEADER_ICON_SIZE } from "../../lib/designTokens";
import { AndroidWorkspaceDetailPanelContext } from "../../components/ui/Pane";
import {
  useAdaptiveWorkspaceLayout,
  useWorkspacePaneState,
} from "../layout/AdaptiveWorkspaceLayout";
// bottega: Present thread details and coordinate the compact surface launcher from Bottega's workspace module.
import { ThreadDetailsSheet } from "../apps/workspace/thread-details/ThreadDetailsSheet";
import {
  useThreadHeaderInspectorControl,
  type ThreadHeaderInspectorLauncher,
} from "../apps/workspace/inspector/threadInspectorIntegration";
// bottega: Surface group title, Android group title layout, and group-level triage actions in ThreadHeader for grouped threads.
import {
  AndroidThreadGroupHeaderTitle,
  useThreadGroupHeaderControl,
} from "../apps/workspace/ThreadGroupCapsule";
import type { ThreadGroup } from "@t3tools/contracts/orchestrationV2";
// bottega: Hide the middle-column inspector toggle while the inline third column is open.
import { shouldShowMiddleColumnInspectorToggle } from "../apps/workspace/inspectorChrome.logic";
// bottega: Subtract an open split inspector column from the iOS title menu pane width.
import { resolveIosThreadHeaderPaneWidth } from "../apps/workspace/iosThreadMenuTitle.logic";
import { useNativeWorkspaceColumnsSupported } from "../../native/NativeWorkspaceColumns";
import type { ThreadInspectorMode } from "./thread-inspector-navigation";
import { useWorkspaceBackNavigation } from "../layout/workspace/useAndroidWorkspaceNavigation";
import { useAppearancePreferences } from "../settings/appearance/AppearancePreferencesProvider";
import { ThreadHeaderStatus } from "./notices/ThreadHeaderStatus";
import type { ThreadGitControlsProps } from "./ThreadGitControls";

interface ThreadHeaderProps {
  readonly thread?: EnvironmentThreadShell;
  readonly title: string;
  readonly subtitle: string;
  readonly projectLabel?: string | null | undefined;
  readonly projectIcon?: ReactNode;
  readonly environmentLabel?: string | null | undefined;
  readonly statusLabel?: string | null | undefined;
  readonly subtitleAccent?: boolean;
  readonly gitControls: ThreadGitControlsProps;
  readonly onOpenDraftBranches?: (() => void) | undefined;
  readonly onReturnToThread?: () => void;
  readonly draft?: boolean | undefined;
  readonly hasThreadCwd: boolean;
  readonly cwd: string | null;
  readonly inspectorMode: ThreadInspectorMode | null;
  readonly inspectorLauncher?: ThreadHeaderInspectorLauncher | undefined;
  readonly onOpenFilesInspector: () => void;
}

// bottega: Android shows the project and thread together in its workspace header, or the group title with the active thread below it.
function AndroidThreadHeaderTitle({
  title,
  groupTitle,
  groupIcon,
  projectLabel,
  projectIcon,
  draft,
  ref,
}: Pick<ThreadHeaderProps, "title" | "projectLabel" | "projectIcon" | "draft"> & {
  readonly groupTitle?: string | null | undefined;
  readonly groupIcon?: ThreadGroup["icon"] | undefined;
  readonly ref: Ref<ViewInstance>;
}) {
  // bottega: Delegate Android thread-group title presentation to Bottega's workspace module.
  if (!draft && groupTitle) {
    return (
      <AndroidThreadGroupHeaderTitle
        ref={ref}
        title={title}
        groupTitle={groupTitle}
        groupIcon={groupIcon}
      />
    );
  }
  return (
    <View ref={ref} collapsable={false} className="min-w-0 flex-row items-center gap-1.5">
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
  const m = useMessages();
  const { themeVariables } = useAppearancePreferences();
  const android = Platform.OS === "android";
  const inDetailPanel = use(AndroidWorkspaceDetailPanelContext);
  const iconSize = inDetailPanel ? ANDROID_WORKSPACE_HEADER_ICON_SIZE : undefined;
  const goBack = useWorkspaceBackNavigation();
  // bottega: Read native workspace column mode and inspector width to size the iOS title menu pane.
  const usesNativeWorkspaceColumns = useNativeWorkspaceColumnsSupported();
  const { layout, nativeInspectorWidth, toggleAuxiliaryPane, togglePrimarySidebar, startNewTask } =
    useAdaptiveWorkspaceLayout();
  const { panes, sidebarToggleable } = useWorkspacePaneState();
  const environmentId = EnvironmentId.make(String(props.gitControls.environmentId));
  const serverConfig = useAtomValue(serverEnvironment.configValueAtom(environmentId));
  const denied = useEnvironmentScopeDenied(environmentId, AuthOrchestrationOperateScope);
  const thread = !denied && serverConfig ? props.thread : undefined;
  // bottega: The inbox can stay mounted behind this thread.
  const triage = useThreadListActions("header");
  const [customFor, setCustomFor] = useState<string | null>(null);
  const listNow = useThreadListNow(thread ? [thread] : []);
  const gateNow = useNowAfter(threadTitleDeadline(thread ?? null));
  const now = new Date(Math.max(Date.parse(listNow), gateNow)).toISOString();
  const menu = thread && threadTitleActions(thread, now);
  const snoozeKey = thread && menu?.snooze ? `${environmentId}:${thread.id}` : null;
  if (customFor !== null && customFor !== snoozeKey) setCustomFor(null);
  // bottega: Changing threads cancels an unsent letter.
  const letter = useHeaderLetter(snoozeKey, serverConfig?.settings.snoozePresets, m);
  const titleMenu: AppBarMenuItem[] = [];
  if (thread && menu && serverConfig) {
    const pin = menu.pin;
    titleMenu.push({
      id: pin,
      ...(pin === "pinThread"
        ? { title: gt({ context: "verb, thread action" })`Pin`, icon: "pin" }
        : { title: gt({ context: "verb, thread action" })`Unpin`, icon: "pin.slash" }),
      onPress: () => void triage[pin](thread),
    });
    if (snoozeKey) {
      const date = new Date(now);
      const choices = threadTitleSnoozes(date, serverConfig.settings.snoozePresets, m);
      titleMenu.push({
        id: `${snoozeKey}:${date.toDateString()}`,
        title: gt`Snooze until`,
        icon: "clock",
        items: [
          ...choices.map(({ pick, ...item }) => ({
            ...item,
            onPress: () => {
              const until = pick();
              if (until) void triage.snoozeThread(thread, until);
              else
                Dialog.alert(
                  gt`Could not snooze thread`,
                  gt`That snooze time has passed. Choose another time.`,
                );
            },
          })),
          {
            id: "custom",
            title: gt({ context: "custom snooze time" })`Custom…`,
            onPress: () => setCustomFor(snoozeKey),
          },
          // bottega: Native menus have a single target per item.
          letter.item,
        ],
      });
    }
    const id = menu.primary;
    const action =
      id === "unsnoozeThread"
        ? { title: gt`Wake thread`, icon: "clock" }
        : id === "unsettleThread"
          ? {
              title: gt({ context: "verb, thread action" })`Un-settle`,
              icon: "arrow.uturn.backward",
            }
          : { title: gt({ context: "verb, thread action" })`Settle`, icon: "checkmark" };
    titleMenu.push({ id, ...action, onPress: () => void triage[id](thread) });
  }
  // bottega: Switch header title and menu to group-level actions when viewing a grouped thread.
  const groupHeader = useThreadGroupHeaderControl({
    thread: props.thread,
    draft: props.draft,
    title: props.title,
    statusLabel: props.statusLabel,
  });
  const canOperate = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  const openInEditor = useAtomCommand(shellEnvironment.openInEditor, { reportFailure: false });
  // bottega: Keep floating header content anchored when UIKit draws the toolbar.
  const headerRef = useRef<ViewInstance>(null);
  const titleRef = useRef<ViewInstance>(null);
  // bottega: Keep the native thread details sheet open across viewport resizes.
  const detailsKey = JSON.stringify([props.gitControls.environmentId, props.gitControls.threadId]);
  const [openDetailsKey, setOpenDetailsKey] = useState<string | null>(null);
  const detailsOpen = openDetailsKey === detailsKey;
  const closeDetails = useCallback(() => setOpenDetailsKey(null), []);
  // bottega: Delegate compact launcher sheet state and compact/wide details routing to Bottega's module.
  const inspectorControl = useThreadHeaderInspectorControl({
    detailsKey,
    draft: props.draft,
    hasThreadCwd: props.hasThreadCwd,
    gitControls: props.gitControls,
    onOpenFilesInspector: props.onOpenFilesInspector,
    inspectorLauncher: props.inspectorLauncher,
    closeDetails,
    toggleAuxiliaryPane,
  });
  const detailsAction: AppBarAction | undefined =
    props.environmentLabel || props.projectLabel || props.hasThreadCwd
      ? {
          accessibilityLabel: gt`Thread details`,
          icon: "doc.text",
          selected: detailsOpen,
          onPress: () => {
            if (!detailsOpen) {
              Keyboard.dismiss();
              inspectorControl.closeLauncher();
            }
            setOpenDetailsKey(detailsOpen ? null : detailsKey);
          },
        }
      : undefined;
  // bottega: The keyboard's Files route uses the same toggle as the toolbar.
  const filesVisible =
    (props.inspectorMode === "files" || (android && props.inspectorMode === "route")) &&
    panes.auxiliaryPaneVisible;
  // bottega: Agents stay folded into the third-column surface launcher; do not add a separate top-bar Agents button.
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
  // bottega: The toolbar toggles the third column when closed, or the compact launcher on phones.
  const rightAction: AppBarAction | undefined = !shouldShowMiddleColumnInspectorToggle(
    panes.auxiliaryPaneVisible,
  )
    ? undefined
    : !props.draft && props.inspectorMode !== null
      ? {
          accessibilityLabel: inspectorControl.rightActionSelected
            ? gt`Close right panel`
            : gt`Open right panel`,
          icon: "sidebar.right",
          selected: inspectorControl.rightActionSelected,
          onPress: inspectorControl.onPressRightAction,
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
      // bottega: Show the group name as the primary title and the active thread as subtitle for grouped threads.
      title={groupHeader.active ? groupHeader.title : props.title}
      // bottega: Account for an open inline inspector column when sizing the iOS title menu.
      titleMenu={{
        items: groupHeader.active ? groupHeader.titleMenu : titleMenu,
        paneWidth: resolveIosThreadHeaderPaneWidth({
          contentPaneWidth: panes.contentPaneWidth,
          auxiliaryPaneVisible: panes.auxiliaryPaneVisible,
          supportsAuxiliaryPane: panes.supportsAuxiliaryPane,
          usesNativeWorkspaceColumns,
          nativeInspectorWidth,
          auxiliaryPaneWidth: panes.auxiliaryPaneWidth,
        }),
      }}
      // bottega: Show active thread group subtitle and title metadata when the header is in group mode.
      subtitle={android ? undefined : groupHeader.active ? groupHeader.subtitle : props.subtitle}
      subtitleAccent={props.subtitleAccent}
      titleContent={
        android ? (
          <AndroidThreadHeaderTitle
            title={props.title}
            groupTitle={groupHeader.active ? groupHeader.title : null}
            groupIcon={groupHeader.group?.icon}
            projectLabel={props.projectLabel}
            projectIcon={props.projectIcon}
            ref={titleRef}
            draft={props.draft}
          />
        ) : undefined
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
        {android && props.statusLabel ? (
          <ThreadHeaderStatus label={props.statusLabel} anchor={{ headerRef, titleRef }} />
        ) : null}
      </View>
      {detailsAction && detailsOpen ? (
        <ThreadDetailsSheet
          environmentLabel={props.environmentLabel}
          projectLabel={props.projectLabel}
          cwd={props.cwd}
          gitControls={inspectorControl.detailsGitControls}
          hasThreadCwd={props.hasThreadCwd}
          onOpenFiles={inspectorControl.detailsOnOpenFiles}
          onOpenDraftBranches={props.onOpenDraftBranches}
          onClose={closeDetails}
        />
      ) : null}
      {inspectorControl.launcherSheet}
      {/* bottega: Group custom snooze picker when snoozing an entire group from the header menu. */}
      {groupHeader.customSnoozeSheet}
      {/* bottega: A group header handles its own recipients. */}
      {!groupHeader.active && thread
        ? letter.sheet((until, note) => void triage.snoozeThread(thread, until, note))
        : null}
      {!groupHeader.active && thread && customFor && customFor === snoozeKey ? (
        <View style={{ position: "absolute", top: 0, left: 0, right: 0, height: 1 }}>
          <CustomSnoozeSheet
            onClose={() => setCustomFor(null)}
            onSnooze={(until) => void triage.snoozeThread(thread, until)}
          />
        </View>
      ) : null}
    </>
  );
}
