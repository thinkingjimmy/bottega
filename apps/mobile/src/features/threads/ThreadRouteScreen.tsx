/**
 * [INPUT]: Thread routes, saved thread state, and workspace pane actions.
 * [OUTPUT]: The thread screen, its group switch motion, transient connection status, and registered inspector content.
 * [POS]: Binds the native thread route to its header, chat, and previews.
 * [PROTOCOL]: Update this header when making changes.
 */

// bottega: Apply the shared feature policy to mobile entry points.
import { BOTTEGA_NAME } from "@t3tools/shared/bottega/brand";
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import * as Dialog from "../../components/ui/Dialog";
// bottega: Cover resume and resend in addition to regular composer sends.
import { queueErrorMessage } from "../apps/privacy/queueSharing";
import { aiSharing } from "../apps/privacy/aiSharing";
import { sharingGuard } from "../apps/privacy/requestDraftSharing";
import { projectPanelPath } from "@t3tools/client-runtime/project-entry-path";
import { type EnvironmentConnectionPhase } from "@t3tools/client-runtime/connection";
import { errorDisplayMessage } from "@t3tools/client-runtime/errors";
import { useRememberThreadProject } from "./useRememberThreadProject";
import { useOpenPullRequest } from "../../native/useOpenPullRequest";
import { makeTurnCommandMetadata } from "../../lib/commandMetadata";
import { buildProjectThreadStartTurnInput } from "../../lib/projectThreadStartTurn";
import { armAgentAwarenessLiveActivityForLocalWork } from "../agent-awareness/remoteRegistration";
import { useWorktreeSetup } from "./use-worktree-setup";
import { worktreeSetupAgentStarted } from "@t3tools/client-runtime/worktree-setup";
import { AppBar } from "../../components/ui/AppBar";
import {
  StackActions,
  useIsFocused,
  useNavigation,
  useRoute,
  type StaticScreenProps,
} from "@react-navigation/native";
import {
  createContext,
  use,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";
import { useGT, useMessages } from "gt-react-native";
import * as DateTime from "effect/DateTime";
import * as Option from "effect/Option";
import * as Atom from "effect/reactivity/Atom";
import { useAtomValue } from "@effect/atom-react";
import {
  AuthOrchestrationOperateScope,
  AuthTerminalOperateScope,
  AuthTerminalReadScope,
} from "@t3tools/contracts/auth";
import { EnvironmentId, MessageId, ThreadId, type RunId } from "@t3tools/contracts/baseSchemas";
import { isProviderNativeSubagentThread } from "@t3tools/contracts/orchestrationV2";
import type { ProjectScript } from "@t3tools/contracts/project";
import { DEFAULT_SERVER_SETTINGS } from "@t3tools/contracts/settings";
import {
  projectScriptCwd,
  projectScriptRuntimeEnv,
  projectScriptTerminalInput,
  resolveProjectScripts,
} from "@t3tools/shared/projectScripts";
import { ScreenScrollView } from "../../components/ui/ScreenScrollView";
import { useConnectionsReady, workspaceConnections } from "../../state/workspace";
import { useEnvironmentShellReadiness, useShellRemovedThread } from "../../state/shell";
import { restoredNewTaskDraftKey } from "../../state/new-task-draft-key";
import { clearPendingThreadCreationOutcome } from "../../state/pending-thread-creation";
import { recoverFailedThreadDraft } from "../../state/recover-failed-thread-draft";
import { useEnvironmentQuery } from "../../state/query";
import { dismissGitActionResult, useGitActionProgress } from "../../state/use-vcs-action-state";
import { vcsEnvironment } from "../../state/vcs";
import { Button } from "../../components/ui/Button";
import { EmptyState } from "../../components/ui/EmptyState";
import { LoadingScreen } from "../../components/LoadingScreen";
import { Platform, View } from "react-native";
import { HeaderHeightContext } from "@react-navigation/elements";
import { scopedThreadKey } from "../../lib/scopedEntities";
import { useDelayedStatus } from "../../lib/useDelayedStatus";
import { useStableCallback } from "../../lib/useStableCallback";
import { connectionRetryLabel } from "./floating-working-status";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { useQuietThreadShell } from "../../state/entities";
import { NATIVE_LIQUID_GLASS_SUPPORTED } from "../../native/native-glass";
import { connectionTone } from "../connection/connectionTone";
import { runtimeConnectionErrorText } from "../connection/environmentStatusText";
// bottega: A thread of a paused computer shows why it cannot load.
import {
  usePausedThreadContent,
  useRemoteControlPaused,
  useRemoteControlPausedPage,
} from "../apps/connect/RemoteControlPausedDetail";
import { useRetryEnvironment } from "../connection/useRetryEnvironment";
// bottega: Reconnection and replay share one header status.
import { connectionRecoveryText } from "@t3tools/client-runtime/connection";
import { useEnvironmentPresentation } from "../../state/presentation";
import { useRemoteEnvironmentRuntime } from "../../state/use-remote-environment-registry";
import { useKnownTerminalSessions } from "../../state/use-terminal-session";
import { uuidv4 } from "../../lib/uuid";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { readEnvironmentScope, useEnvironmentScope } from "../../state/session";
import {
  useQuietVisibleTurnItemsValue,
  useSelectedThreadOutline,
  useThreadStructureValue,
  useSelectedThreadDetailError,
  useSelectedThreadDetailHistory,
  useSelectedThreadDetailStatus,
} from "../../state/use-thread-detail";
import { useThreadSelection } from "../../state/use-thread-selection";
import { GitActionProgressOverlay } from "./GitActionProgressOverlay";
import {
  buildTerminalMenuSessions,
  nextOpenTerminalId,
  resolveProjectScriptTerminalId,
} from "../terminal/terminalMenu";
import {
  resolvePreferredThreadWorktreePath,
  stagePendingTerminalLaunch,
} from "../terminal/terminalLaunchContext";
import type { ThreadDetailScreenProps } from "./ThreadDetailScreen";
import { ThreadScreenBinding, ThreadScreenFallback, ThreadScreenHost } from "./ThreadScreenHost";
// bottega: Route unavailable-thread connection fallbacks to Connect when environments-page is hidden.
import { openSettings } from "../settings/settings-navigation";
import { draftRouteIdentity } from "./thread-route-state";
import { NewTaskDraftRouteScreen, type NewTaskDraftRouteParams } from "./NewTaskDraftRouteScreen";
import { GitOverviewSheet } from "./git/GitOverviewSheet";
import { ThreadAgentsSheet } from "./ThreadAgentsSheet";
import { useAtomCommand } from "../../state/use-atom-command";
import { useSelectedThreadGitActions } from "../../state/use-selected-thread-git-actions";
import { useSelectedThreadGitState } from "../../state/use-selected-thread-git-state";
import { useSelectedThreadRequests } from "../../state/use-selected-thread-requests";
import { useSelectedThreadWorktree } from "../../state/use-selected-thread-worktree";
import { useMissingWorkspace } from "./useThreadWorkspace";
import { useThreadComposerState } from "../../state/use-thread-composer-state";
import type {
  ThreadStructure,
  ThreadStructureVisibleTurnItem,
} from "@t3tools/client-runtime/state/models";
import { resolveMergeBackTargetThreadId } from "@t3tools/client-runtime/state/thread-relationships";
import { resolveProjectDisplayTitle } from "@t3tools/client-runtime/state/project-grouping";
import { scratchProjectDefaultLabel } from "@t3tools/client-runtime/state/scratch-project-title";
import {
  type EnvironmentProject,
  SYNCING_SHOW_DELAY_MS,
} from "@t3tools/client-runtime/state/shell";
import { resolveLatestMergeBackRun } from "@t3tools/client-runtime/state/thread-workflows";
import { threadEnvironment, unconfirmedEnvironmentAtom } from "../../state/threads";
import { threadErrorText, type ThreadSyncError } from "@t3tools/client-runtime/state/threads";
import { workspacePreparationRetryRunIds } from "@t3tools/client-runtime/state/turn-item-presentation";
import { useProjects } from "../../state/entities";
import { useMobileProjectGroupingSettings } from "../../state/project-grouping";
import {
  projectThreadContentPresentation,
  THREAD_CONTENT_READY,
  threadSyncStatusLabel,
} from "./threadContentPresentation";
import {
  useAdaptiveWorkspaceLayout,
  useWorkspacePaneState,
} from "../layout/AdaptiveWorkspaceLayout";
import { ThreadFileNavigatorPane } from "../files/thread-file-navigator-pane";
import { InspectorSheetContext } from "../layout/workspace-inspector-sheet";
import type { InspectorContent } from "../layout/inspector-panes";
import {
  reopenedThreadOutcome,
  threadDetailErrorIsCurrent,
  threadRouteConnectionWait,
  threadRouteIsHydrating,
  threadRouteOpensDraft,
  threadUnavailableReason,
  type ThreadUnavailableReason,
} from "./thread-route-hydration";
import { ThreadHeader } from "./ThreadHeader";
// bottega: Keep one switch animation per route while its keyed conversation remounts.
import { ThreadGroupMotion } from "../apps/workspace/ThreadGroupMotion";
// bottega: Delegate the wide launcher, surface dispatch, and column-collapse handoff to Bottega's workspace module.
import { ThreadInspectorOverview } from "../apps/workspace/inspector/ThreadInspectorOverview";
import {
  ThreadWorkspaceInspector,
  useThreadInspectorDispatch,
} from "../apps/workspace/inspector/threadInspectorIntegration";
import { ProjectFavicon } from "../../components/ProjectFavicon";
import { resumeThread } from "@t3tools/client-runtime/state/resume-thread";
import {
  useAndroidWorkspaceBack,
  useWorkspaceBackNavigation,
} from "../layout/workspace/useAndroidWorkspaceNavigation";
import { ThreadInspectorHeader, type ThreadInspectorPresentation } from "./thread-inspector-header";
import { InspectorContentScope, ThreadInspectorPreview } from "./thread-inspector-preview";
import { useStartSideChat } from "./useStartSideChat";
import { useThreadStatusAnnouncements } from "./useThreadStatusAnnouncements";
import type { ThreadInspectorMode, ThreadInspectorTarget } from "./thread-inspector-navigation";
import { useSelectWorkspaceDetail } from "../layout/workspace/useSelectWorkspaceDetail";
import {
  forgetWorkspaceThread,
  workspaceThreadReopening,
} from "../layout/workspace/workspace-selection-store";

const selectHasDeferredTurnWork = (rows: ReadonlyArray<ThreadStructureVisibleTurnItem>) =>
  rows.some((row) => row.item.deferredWork?.deferredTurn === true);

const selectRetryablePreparation = (structure: ThreadStructure | null) =>
  structure !== null &&
  workspacePreparationRetryRunIds(structure.runs, structure.turnItems).size > 0;

function firstRouteParam(value: string | string[] | undefined): string | null {
  const first = Array.isArray(value) ? value[0] : value;
  return first === undefined || first.trim().length === 0 ? null : first;
}

const RECONNECT_ERROR_DELAY_MS = 5_000;
const NO_ENVIRONMENT_ATOM = Atom.make(false);
const AVAILABLE_CONNECTION_STATE_ATOM: Atom.Atom<{
  readonly connectionState: EnvironmentConnectionPhase;
}> = Atom.make({ connectionState: "available" as const });

function useRouteConnectionState(
  environmentId: EnvironmentId | null,
  runtimeConnectionState: EnvironmentConnectionPhase | undefined,
): EnvironmentConnectionPhase {
  const fallbackConnectionState = useAtomValue(
    environmentId === null ? workspaceConnections.stateAtom : AVAILABLE_CONNECTION_STATE_ATOM,
    (state) => state.connectionState,
  );
  return runtimeConnectionState ?? fallbackConnectionState;
}
const UNREACHABLE_WAIT_SETTLE_MS = 1_000;

// The inspector pane's bar belongs to ThreadInspectorHeader; the fallback must not draw its own.
const InspectorHeaderShownContext = createContext(false);

function ThreadRouteFallbackLayout(props: {
  readonly children: ReactNode;
  readonly subtitle?: string;
}) {
  const gt = useGT();
  const goBack = useWorkspaceBackNavigation();
  const inspectorHeaderShown = use(InspectorHeaderShownContext);
  return (
    <ThreadScreenFallback
      header={
        inspectorHeaderShown ? undefined : (
          <AppBar
            title={gt`Thread`}
            {...(props.subtitle === undefined ? {} : { subtitle: props.subtitle })}
            onBackToList={goBack}
            hideBottomBorder
          />
        )
      }
    >
      {props.children}
    </ThreadScreenFallback>
  );
}

function OpeningThreadLoadingScreen() {
  const gt = useGT();
  return (
    <ThreadRouteFallbackLayout>
      <LoadingScreen message={gt`Opening thread…`} messagePlacement="above-spinner" embedded />
    </ThreadRouteFallbackLayout>
  );
}

type ThreadRouteScreenRouteProps = StaticScreenProps<{
  readonly environmentId?: string;
  readonly threadId?: string;
  readonly draft?: NewTaskDraftRouteParams;
  readonly inspector?: ThreadInspectorTarget;
  readonly prompt?: string | string[];
}>;

interface ThreadRouteScreenProps extends ThreadRouteScreenRouteProps {
  readonly inspectorPresentation?: ThreadInspectorPresentation;
  readonly onReturnToThread?: () => void;
  readonly renderInspector?: () => ReactNode;
}

// bottega: Draw the waiting and unavailable thread states with Bottega's EmptyState and Button.
function ThreadRouteMessage(props: {
  readonly title: string;
  readonly detail: string;
  readonly subtitle?: string;
  readonly children?: ReactNode;
}) {
  // iOS draws the header over this view. Even padding keeps the block centered on the whole screen
  // while text too large to fit still starts below the header and scrolls.
  const headerInset = use(HeaderHeightContext) ?? 0;
  const inset = Platform.OS === "ios" ? headerInset : 0;
  return (
    <ThreadRouteFallbackLayout
      {...(props.subtitle === undefined ? {} : { subtitle: props.subtitle })}
    >
      <ScreenScrollView
        className="bg-screen flex-1 android:bg-transparent"
        contentInsetAdjustmentBehavior="never"
        contentContainerClassName="flex-grow items-center justify-center"
        contentContainerStyle={{ paddingTop: inset, paddingBottom: inset }}
      >
        <View className="mb-16 w-full max-w-[430px]">
          <EmptyState
            variant="plain"
            title={props.title}
            detail={props.detail}
            action={
              props.children === undefined ? undefined : (
                <View className="flex-row flex-wrap items-center justify-center gap-3">
                  {props.children}
                </View>
              )
            }
          />
        </View>
      </ScreenScrollView>
    </ThreadRouteFallbackLayout>
  );
}

function ThreadRouteButton(props: {
  readonly label: string;
  readonly onPress: () => void;
  readonly tone: "primary" | "secondary";
  readonly busy?: boolean;
}) {
  return (
    <Button
      tone={props.tone}
      label={props.label}
      loading={props.busy === true}
      onPress={props.onPress}
    />
  );
}

function ThreadUnavailableScreen(props: {
  readonly reason: ThreadUnavailableReason;
  readonly environment: string;
  readonly onReconnect: () => void;
  readonly onOpenConnections: () => void;
  readonly onAddEnvironment: () => void;
}) {
  const gt = useGT();
  const { environment } = props;
  if (props.reason === "unknown-environment") {
    return (
      <ThreadRouteMessage
        title={gt`Environment not added`}
        detail={gt`Add it to open this thread.`}
      >
        <ThreadRouteButton
          tone="primary"
          label={gt`Add environment`}
          onPress={props.onAddEnvironment}
        />
      </ThreadRouteMessage>
    );
  }
  if (props.reason === "unsupported") {
    // The supervisor pauses an incompatible environment, so Reconnect could not help here.
    return (
      <ThreadRouteMessage
        title={gt`Client not supported`}
        detail={gt`Use compatible versions of the app and server to connect.`}
        subtitle={environment}
      >
        <ThreadRouteButton
          tone="primary"
          label={gt`Connections`}
          onPress={props.onOpenConnections}
        />
      </ThreadRouteMessage>
    );
  }
  const switchedOff = props.reason === "switched-off";
  return (
    <ThreadRouteMessage
      title={switchedOff ? gt`${{ environment }} is switched off` : gt`Thread not found`}
      detail={
        switchedOff
          ? gt`Turn it on to open this thread.`
          : gt`It may be deleted or not on ${{ environment }}.`
      }
      subtitle={environment}
    >
      <ThreadRouteButton
        tone="primary"
        label={switchedOff ? gt({ context: "switch an environment on" })`Turn on` : gt`Reconnect`}
        onPress={props.onReconnect}
      />
      <ThreadRouteButton
        tone="secondary"
        label={gt`Connections`}
        onPress={props.onOpenConnections}
      />
    </ThreadRouteMessage>
  );
}

// bottega: A thread of a paused computer says why through the same fallback as the other
// connection states, so nothing of an earlier wait stays beside it. It offers no retry.
function ThreadPausedScreen(props: { readonly environment: string }) {
  const page = useRemoteControlPausedPage(true);
  return (
    <ThreadRouteMessage title={page.title} detail={page.detail} subtitle={props.environment} />
  );
}

function ThreadConnectionWaitScreen(props: {
  readonly environment: string;
  readonly connecting: boolean;
  readonly onRetry: () => void;
  readonly onOpenConnections: () => void;
}) {
  const gt = useGT();
  return (
    <ThreadRouteMessage
      title={
        props.connecting
          ? gt`Connecting to ${{ environment: props.environment }}`
          : gt`Can't reach ${{ environment: props.environment }}`
      }
      detail={gt`The thread opens once it connects.`}
      subtitle={props.environment}
    >
      <ThreadRouteButton
        tone="primary"
        label={props.connecting ? gt`Retrying…` : gt`Retry`}
        busy={props.connecting}
        onPress={props.onRetry}
      />
      <ThreadRouteButton
        tone="secondary"
        label={gt`Connections`}
        onPress={props.onOpenConnections}
      />
    </ThreadRouteMessage>
  );
}

/** A thread that can't load opens a new task in its environment instead of a dead end. */
function UnavailableThreadDraftRedirect(props: { readonly environmentId: EnvironmentId }) {
  const navigation = useNavigation();
  const isFocused = useIsFocused();
  const projects = useProjects();
  const openDraft = useEffectEvent(() => {
    // A retained copy of this route in another tab can see focus in the same commit.
    if (!navigation.isFocused()) return;
    const project = projects.find((candidate) => candidate.environmentId === props.environmentId);
    navigation.dispatch(
      StackActions.replace("Thread", {
        draft: project
          ? {
              requestId: uuidv4(),
              environmentId: String(project.environmentId),
              projectId: String(project.id),
            }
          : { requestId: uuidv4() },
      }),
    );
  });
  // A route under another screen waits until it is shown again: replace acts on the focused route.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- replaces this route with a new draft thread route once it is focused
  useEffect(() => {
    if (isFocused) openDraft();
  }, [isFocused]);
  return <OpeningThreadLoadingScreen />;
}

/**
 * A chat the workspace reopened by itself and that is archived or deleted: back to the list, for
 * good. Render it only for the focused route: going back acts on the page in front.
 */
function ReopenedThreadClose(props: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
}) {
  const goBack = useWorkspaceBackNavigation();
  const close = useEffectEvent(() => {
    forgetWorkspaceThread(props.environmentId, props.threadId);
    goBack();
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- leaves this route for the list on mount: the workspace reopened the chat by itself and it is gone
  useEffect(() => {
    close();
  }, []);
  return <OpeningThreadLoadingScreen />;
}

export function ThreadRouteScreen(props: ThreadRouteScreenProps) {
  // bottega: A group switch may pass through the route's loading screen.
  return (
    <ThreadGroupMotion>
      <ThreadScreenHost>
        {props.route.params?.draft ? (
          <NewTaskDraftRouteScreen
            key={draftRouteIdentity(props.route.params.draft)}
            route={{ ...props.route, params: props.route.params.draft }}
          />
        ) : (
          <LiveThreadRouteController {...props} />
        )}
      </ThreadScreenHost>
    </ThreadGroupMotion>
  );
}

function LiveThreadRouteController(props: ThreadRouteScreenProps) {
  const gt = useGT();
  useAndroidWorkspaceBack(props.inspectorPresentation === undefined);
  const connectionsReady = useConnectionsReady();
  const { selectedThread, selectedThreadListed } = useThreadSelection();
  const params = props.route.params ?? {};
  const environmentIdRaw = firstRouteParam(params.environmentId);
  const threadIdRaw = firstRouteParam(params.threadId);
  const environmentId = environmentIdRaw ? EnvironmentId.make(environmentIdRaw) : null;
  const { presentation: routeEnvironmentPresentation } = useEnvironmentPresentation(environmentId);
  // bottega: The shared availability says whether the thread's computer is paused.
  const routeEnvironmentPaused = useRemoteControlPaused(environmentId);
  const routeEnvironmentRuntime = useRemoteEnvironmentRuntime(environmentId);
  const routeEnvironmentShellState = useEnvironmentShellReadiness(environmentId);
  const onReconnectEnvironment = useRetryEnvironment();
  const navigation = useNavigation();
  const routeName = useRoute().name;
  const routeConnectionState = useRouteConnectionState(
    environmentId,
    routeEnvironmentRuntime?.connectionState,
  );
  const routeThreadKey =
    environmentId !== null && threadIdRaw !== null
      ? scopedThreadKey(environmentId, ThreadId.make(threadIdRaw))
      : null;
  const selectedThreadKey =
    selectedThread === null
      ? null
      : scopedThreadKey(selectedThread.environmentId, selectedThread.id);
  const detailStatus = useSelectedThreadDetailStatus();
  const detailError = useSelectedThreadDetailError();
  const [errorBeforeConnected, setErrorBeforeConnected] = useState(() =>
    routeConnectionState === "connected" ? Option.none<ThreadSyncError>() : detailError,
  );
  if (routeConnectionState !== "connected" && errorBeforeConnected !== detailError) {
    setErrorBeforeConnected(detailError);
  }
  const routeThreadShown = selectedThread !== null && selectedThreadKey === routeThreadKey;
  const focused = useIsFocused();
  const reopening =
    routeName === "Thread" &&
    !props.inspectorPresentation &&
    environmentId !== null &&
    threadIdRaw !== null
      ? workspaceThreadReopening(environmentId, ThreadId.make(threadIdRaw))
      : null;
  // A row of the synced shell proves a reopened chat exists; a cached row can predate its removal.
  // Until that proof arrives, its detail can still close it.
  const [provenReopening, setProvenReopening] = useState<number | null>(null);
  if (
    reopening !== null &&
    selectedThreadListed &&
    routeEnvironmentShellState.synced &&
    provenReopening !== reopening
  ) {
    setProvenReopening(reopening);
  }
  const reopenedUnproven = reopening !== null && provenReopening !== reopening;
  const removedByShell = useShellRemovedThread(
    environmentId,
    threadIdRaw === null ? null : ThreadId.make(threadIdRaw),
  );
  const [shownThreadKey, setShownThreadKey] = useState<string | null>(null);
  // The screen is reused across threads, so a thread shown on an earlier visit doesn't count.
  const nextShownThreadKey =
    routeThreadShown || shownThreadKey === routeThreadKey ? routeThreadKey : null;
  if (nextShownThreadKey !== shownThreadKey) {
    setShownThreadKey(nextShownThreadKey);
  }
  const [unreachableThreadKey, setUnreachableThreadKey] = useState<string | null>(null);
  const attemptWait = routeThreadShown
    ? null
    : threadRouteConnectionWait({
        environmentActive:
          routeEnvironmentRuntime !== null && routeEnvironmentPresentation?.entry.enabled === true,
        connectionState: routeConnectionState,
        detailStatus,
      });
  // A failed attempt holds for a moment before it replaces the loading screen, so a cached thread's
  // local read or a quick reconnect never flashes the waiting screen.
  const attemptFailed =
    useDelayedStatus(
      `unreachable:${routeThreadKey ?? ""}`,
      attemptWait === "unreachable" ? "unreachable" : null,
      UNREACHABLE_WAIT_SETTLE_MS,
    ) !== null;
  const waitedBefore = unreachableThreadKey === routeThreadKey;
  const connectionWait =
    attemptWait === "unreachable" && !attemptFailed && !waitedBefore ? "connecting" : attemptWait;
  if (
    unreachableThreadKey !== null &&
    (unreachableThreadKey !== routeThreadKey || routeThreadShown)
  ) {
    setUnreachableThreadKey(null);
  } else if (connectionWait === "unreachable" && unreachableThreadKey !== routeThreadKey) {
    setUnreachableThreadKey(routeThreadKey);
  }
  const withInspectorHeader = (content: ReactNode) =>
    props.inspectorPresentation ? (
      <InspectorHeaderShownContext value>
        <ThreadInspectorHeader
          title={selectedThread?.title ?? gt`Thread`}
          {...props.inspectorPresentation}
        />
        {content}
      </InspectorHeaderShownContext>
    ) : (
      content
    );

  if (environmentId === null || threadIdRaw === null) {
    return withInspectorHeader(<OpeningThreadLoadingScreen />);
  }

  const detailHasError = threadDetailErrorIsCurrent({
    connectionState: routeConnectionState,
    error: detailError,
    errorBeforeConnected,
  });
  const reopened = reopenedUnproven
    ? reopenedThreadOutcome({
        // A subagent opened beside the chat lives in this route's params, not on a route above.
        alone: focused && params.inspector === undefined,
        removed: removedByShell,
        isLoadingConnections: !connectionsReady,
        environmentRegistered: routeEnvironmentRuntime !== null,
        connectionState: routeConnectionState,
        detailStatus,
        detailHasError,
        thread: routeThreadShown ? selectedThread : null,
      })
    : "keep";
  if (reopened === "close") {
    return (
      <ReopenedThreadClose environmentId={environmentId} threadId={ThreadId.make(threadIdRaw)} />
    );
  }
  if (reopened === "wait") return <OpeningThreadLoadingScreen />;

  if (routeThreadShown) {
    // ThreadRouteContent draws its own inspector header so it can show the sync status.
    return (
      <InspectorHeaderShownContext value={props.inspectorPresentation !== undefined}>
        <ThreadRouteContent
          {...props}
          detailStatus={detailStatus}
          detailError={Option.getOrNull(detailError)}
        />
      </InspectorHeaderShownContext>
    );
  }

  const stillHydrating = threadRouteIsHydrating({
    isLoadingConnections: !connectionsReady,
    environmentRegistered: routeEnvironmentRuntime !== null,
    localCacheRead: routeEnvironmentShellState.cacheRead,
    connectionState: routeConnectionState,
    shellStatus: routeEnvironmentShellState.status,
    shellHasError: routeEnvironmentShellState.hasError,
    detailStatus,
    detailHasError,
  });

  // Once an attempt has failed, later attempts show on the wait screen instead of the loading screen.
  if (connectionWait === "unreachable" || (connectionWait === "connecting" && waitedBefore)) {
    // bottega: A paused computer explains itself; the phone has nothing to retry.
    if (routeEnvironmentPaused) {
      return withInspectorHeader(
        <ThreadPausedScreen
          environment={routeEnvironmentPresentation?.entry.target.label ?? environmentId}
        />,
      );
    }
    return withInspectorHeader(
      <ThreadConnectionWaitScreen
        environment={routeEnvironmentPresentation?.entry.target.label ?? environmentId}
        connecting={connectionWait === "connecting"}
        onRetry={() => onReconnectEnvironment(environmentId)}
        onOpenConnections={() => {
          // bottega: Route to Connect when standalone Environments screen is hidden.
          if (isHidden("environments-page")) {
            openSettings(navigation, "SettingsEnvironments");
          } else {
            void navigation.navigate("Connections");
          }
        }}
      />,
    );
  }

  if (stillHydrating || connectionWait === "connecting") {
    return withInspectorHeader(<OpeningThreadLoadingScreen />);
  }

  if (
    routeName === "Thread" &&
    !props.inspectorPresentation &&
    threadRouteOpensDraft({
      detailStatus,
      threadWasShown: shownThreadKey === routeThreadKey,
    })
  ) {
    return <UnavailableThreadDraftRedirect environmentId={environmentId} />;
  }

  return withInspectorHeader(
    <ThreadUnavailableScreen
      reason={threadUnavailableReason({
        environmentRegistered: routeEnvironmentRuntime !== null,
        environmentEnabled: routeEnvironmentPresentation?.entry.enabled !== false,
        connectionState: routeConnectionState,
      })}
      environment={routeEnvironmentPresentation?.entry.target.label ?? environmentId}
      onReconnect={() => onReconnectEnvironment(environmentId)}
      onOpenConnections={() => {
        // bottega: Route to Connect when standalone Environments screen is hidden.
        if (isHidden("environments-page")) {
          openSettings(navigation, "SettingsEnvironments");
        } else {
          void navigation.navigate("Connections");
        }
      }}
      onAddEnvironment={() => {
        // bottega: Route to Connect instead of manual pairing-code onboarding when hidden.
        if (isHidden("non-account-pairing") || isHidden("environments-page")) {
          openSettings(navigation, "SettingsEnvironments");
        } else {
          void navigation.navigate("ConnectionsNew", { linked: environmentId });
        }
      }}
    />,
  );
}

function ThreadRouteHeader(
  props: Omit<
    ComponentProps<typeof ThreadHeader>,
    "subtitle" | "projectLabel" | "environmentLabel" | "statusLabel"
  > & {
    readonly project: EnvironmentProject | null;
    readonly statusLabel: string | null;
    readonly statusAccent: boolean;
    readonly environmentLabel: string | null;
    readonly originLabel: string | null;
  },
) {
  const m = useMessages();
  const projects = useProjects();
  const projectGroupingSettings = useMobileProjectGroupingSettings();
  const { project, statusLabel, statusAccent, environmentLabel, originLabel, ...headerProps } =
    props;
  const projectTitle = project
    ? (scratchProjectDefaultLabel(project, m) ??
      resolveProjectDisplayTitle(project, projects, projectGroupingSettings))
    : null;
  const subtitle =
    statusLabel ?? [projectTitle, environmentLabel, originLabel].filter(Boolean).join(" · ");
  return (
    <ThreadHeader
      {...headerProps}
      subtitle={subtitle}
      projectLabel={projectTitle ?? undefined}
      environmentLabel={environmentLabel ?? undefined}
      statusLabel={statusLabel}
      subtitleAccent={statusLabel !== null && statusAccent}
    />
  );
}

function ThreadRouteContent(
  props: ThreadRouteScreenProps & {
    readonly detailStatus: ReturnType<typeof useSelectedThreadDetailStatus>;
    readonly detailError: ThreadSyncError | null;
  },
) {
  const gt = useGT();
  const m = useMessages();
  const { layout, showInspector, toggleAuxiliaryPane } = useAdaptiveWorkspaceLayout();
  const onReconnectEnvironment = useRetryEnvironment();
  const {
    selectedThread,
    selectedThreadListed,
    selectedThreadCreation,
    selectedThreadDetailRef,
    selectedThreadProject,
    selectedEnvironmentConnection,
  } = useThreadSelection();
  useRememberThreadProject(selectedThreadProject);
  const canOperateThread = useEnvironmentScope(
    selectedThread?.environmentId ?? null,
    AuthOrchestrationOperateScope,
  );
  const canReadTerminal = useEnvironmentScope(
    selectedThread?.environmentId ?? null,
    AuthTerminalReadScope,
  );
  const canOperateTerminal = useEnvironmentScope(
    selectedThread?.environmentId ?? null,
    AuthTerminalOperateScope,
  );
  const selectedThreadDetail = useSelectedThreadOutline()?.projection ?? null;
  const retryablePreparation = useThreadStructureValue(
    selectedThreadDetailRef,
    selectRetryablePreparation,
  );
  const detailHistory = useSelectedThreadDetailHistory();
  const { selectedThreadCwd, selectedThreadWorktreePath } = useSelectedThreadWorktree();
  const startSideChat = useStartSideChat();
  const missingWorkspace = useMissingWorkspace(selectedThread);
  const composer = useThreadComposerState({
    startSideChat,
    workspaceMissing: missingWorkspace !== null,
  });
  const gitState = useSelectedThreadGitState();
  const gitActions = useSelectedThreadGitActions();
  const requests = useSelectedThreadRequests();
  useThreadStatusAnnouncements({
    threadKey:
      selectedThread === null || isProviderNativeSubagentThread(selectedThread.source)
        ? null
        : scopedThreadKey(selectedThread.environmentId, selectedThread.id),
    // A preview beside its host names its thread, so the two threads' statuses can't be confused.
    subject:
      props.inspectorPresentation !== undefined && "onMaximize" in props.inspectorPresentation
        ? (selectedThread?.title ?? null)
        : null,
    approvalRequestId: requests.activePendingApproval?.requestId ?? null,
    userInputRequestId: requests.activePendingUserInput?.requestId ?? null,
    shellRequestId: selectedThread?.source.pendingRuntimeRequest?.id ?? null,
    shellPendingUserInput: selectedThread?.hasPendingUserInput === true,
    working: composer.activeWorkStartedAt !== null || composer.isCompacting,
    run: composer.selectedThreadAnnouncedRun,
    detailBehind: composer.selectedThreadDetailBehindShell,
  });
  const interruptThreadTurn = useAtomCommand(threadEnvironment.interruptTurn, "thread interrupt");
  const resumeThreadQueue = useAtomCommand(threadEnvironment.resumeThreadQueue, {
    label: "resume queue",
    reportFailure: false,
  });
  const continueThreadRun = useAtomCommand(threadEnvironment.startTurn, {
    label: "continue thread",
    reportFailure: false,
  });
  const setThreadRuntimeMode = useAtomCommand(threadEnvironment.setRuntimeMode, {
    label: "set thread runtime mode",
    reportFailure: false,
  });
  const setThreadInteractionMode = useAtomCommand(threadEnvironment.setInteractionMode, {
    label: "set thread interaction mode",
    reportFailure: false,
  });
  const loadEarlierHistory = useAtomCommand(threadEnvironment.loadEarlierHistory, {
    label: "load earlier thread history",
    reportFailure: false,
  });
  const hasDeferredTurnWork = useQuietVisibleTurnItemsValue(
    selectedThreadDetailRef,
    selectHasDeferredTurnWork,
  );
  const historyControls = (() => {
    const history = detailHistory;
    if (!selectedThread) {
      return undefined;
    }
    const gaps = history.gaps ?? [];
    if (
      !history.hasMoreHistory &&
      history.error === null &&
      gaps.length === 0 &&
      !hasDeferredTurnWork
    ) {
      return undefined;
    }
    return {
      hasMoreHistory: history.hasMoreHistory,
      loading: history.loading,
      error: history.error === null ? null : threadErrorText(history.error, m),
      gaps,
      hasDeferredTurnWork,
      onLoadGap: (gapSeamItemId: string) =>
        loadEarlierHistory({
          environmentId: selectedThread.environmentId,
          input: { threadId: selectedThread.id, gapSeamItemId },
        }),
      onLoadEarlier: () => {
        void loadEarlierHistory({
          environmentId: selectedThread.environmentId,
          input: { threadId: selectedThread.id },
        });
      },
      onLoadThrough: (throughEntryId: string) => {
        void loadEarlierHistory({
          environmentId: selectedThread.environmentId,
          // The feed draws gaps, so a message far back loads as the page around it.
          input: { threadId: selectedThread.id, throughEntryId, detach: true },
        });
      },
    };
  })();
  const navigation = useNavigation();
  const selectDetail = useSelectWorkspaceDetail();
  const openPullRequest = useOpenPullRequest();
  const mergeBack = useAtomCommand(threadEnvironment.mergeBack, "merge thread back");
  const mergeBackTargetThreadId = resolveMergeBackTargetThreadId(selectedThreadDetail);
  const mergeBackRun =
    selectedThreadDetail === null ? null : resolveLatestMergeBackRun(selectedThreadDetail);
  const mergeBackBusyRef = useRef(false);
  const handleMergeBack = async () => {
    if (
      mergeBackBusyRef.current ||
      !selectedThread ||
      mergeBackTargetThreadId === null ||
      mergeBackRun === null
    ) {
      return;
    }
    mergeBackBusyRef.current = true;
    const result = await mergeBack({
      environmentId: selectedThread.environmentId,
      input: {
        sourceThreadId: selectedThread.id,
        targetThreadId: mergeBackTargetThreadId,
        runId: mergeBackRun.id,
        creationSource: "mobile",
      },
    });
    mergeBackBusyRef.current = false;
    if (result._tag !== "Success") return;
    selectDetail({
      name: "Thread",
      params: { environmentId: selectedThread.environmentId, threadId: mergeBackTargetThreadId },
    });
  };
  const params = props.route.params ?? {};
  const environmentIdRaw = firstRouteParam(params.environmentId);
  const environmentId = environmentIdRaw ? EnvironmentId.make(environmentIdRaw) : null;
  const threadId = firstRouteParam(params.threadId);
  const routeThreadIdentity =
    environmentIdRaw !== null && threadId !== null ? `${environmentIdRaw}:${threadId}` : null;
  // The chosen mode survives thread switches; "route" only applies while the route
  // supplies an inspector, which is also the default whenever it does.
  const [chosenInspectorMode, setChosenInspectorMode] = useState<ThreadInspectorMode | null>(null);
  const previewTarget = props.inspectorPresentation ? undefined : params.inspector;
  // bottega: A live thread always has an inspector launcher.
  const hasInspectorOverview = props.inspectorPresentation === undefined && selectedThread !== null;
  const inspectorMode = (() => {
    if (previewTarget) return "preview";
    const mode =
      props.renderInspector === undefined
        ? chosenInspectorMode === "route"
          ? null
          : chosenInspectorMode
        : chosenInspectorMode === null || chosenInspectorMode === "route"
          ? "route"
          : chosenInspectorMode;
    const defaultMode = hasInspectorOverview ? "overview" : null;
    return mode === "files" && selectedThreadCwd === null ? defaultMode : (mode ?? defaultMode);
  })();
  const revealPreview = useEffectEvent(() => showInspector());
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- opens the workspace navigator's inspector pane when route params bring a preview target
  useEffect(() => {
    if (previewTarget) revealPreview();
  }, [previewTarget]);
  const routeEnvironmentRuntime = useRemoteEnvironmentRuntime(environmentId);
  const routeConnectionState = useRouteConnectionState(
    environmentId,
    routeEnvironmentRuntime?.connectionState,
  );
  const routeConnectionError = routeEnvironmentRuntime
    ? runtimeConnectionErrorText(routeEnvironmentRuntime, m)
    : null;
  const selectedThreadWithDraftSettings = selectedThread
    ? {
        ...selectedThread,
        modelSelection: composer.modelSelection ?? selectedThread.modelSelection,
        runtimeMode: composer.runtimeMode ?? selectedThread.runtimeMode,
        interactionMode: composer.interactionMode ?? selectedThread.interactionMode,
      }
    : null;

  const usesNativeHeaderGlass = NATIVE_LIQUID_GLASS_SUPPORTED;
  const delegatedFrom = selectedThread?.delegatedFrom ?? null;
  const delegatedFromRef =
    delegatedFrom === null
      ? null
      : scopeThreadRef(delegatedFrom.environmentId, delegatedFrom.threadId);
  // The title it had at delegation, until this client sees the parent itself.
  const delegatedFromThread = useQuietThreadShell(delegatedFromRef);
  // A linked environment's delegated task names its parent; other linked work its origin.
  const headerOriginLabel =
    delegatedFrom !== null
      ? gt`Subagent of ${{ title: delegatedFromThread?.title ?? delegatedFrom.title }}`
      : selectedThread?.linkOrigin
        ? gt`From ${{ origin: selectedThread.linkOrigin.label }}`
        : null;
  const gitStatus = useEnvironmentQuery(
    selectedThread !== null && selectedThreadCwd !== null
      ? vcsEnvironment.status({
          environmentId: selectedThread.environmentId,
          input: { cwd: selectedThreadCwd },
        })
      : null,
  );
  const { sessions: knownTerminalSessions } = useKnownTerminalSessions({
    environmentId: selectedThread?.environmentId ?? null,
    threadId: selectedThread?.id ?? null,
  });
  const terminalMenuSessions = buildTerminalMenuSessions(
    {
      knownSessions: knownTerminalSessions ?? [],
      workspaceRoot: selectedThreadProject?.workspaceRoot ?? null,
    },
    m,
  );
  const selectedThreadDetailWorktreePath = selectedThreadDetail?.thread.worktreePath ?? null;
  const handleReconnectEnvironment = () => {
    if (!environmentId) {
      return;
    }
    onReconnectEnvironment(environmentId);
  };

  const gitActionProgressTarget = {
    environmentId: selectedThread?.environmentId ?? null,
    cwd: selectedThreadCwd,
  };
  const gitActionThreadRef =
    selectedThread === null
      ? null
      : { environmentId: selectedThread.environmentId, threadId: selectedThread.id };
  const gitActionProgress = useGitActionProgress(gitActionProgressTarget, gitActionThreadRef);

  const serverBrowserEnabled =
    routeEnvironmentRuntime?.serverConfig?.environment.capabilities.serverBrowser === true;
  const openInspectorMode = (mode: ThreadInspectorMode) => {
    navigation.setParams({ inspector: undefined });
    setChosenInspectorMode(mode);
    showInspector();
  };
  const handleOpenGitInspector = () => openInspectorMode("git");
  const openInspectorOverview = () => openInspectorMode("overview");
  const handleOpenFilesInspector = () => {
    if (selectedThread === null || selectedThreadCwd === null) {
      return;
    }
    openInspectorMode(props.renderInspector === undefined ? "files" : "route");
  };
  const handleOpenAgentsInspector = () => {
    if (selectedThread === null) {
      return;
    }
    openInspectorMode("agents");
  };
  // bottega: Route third-column surfaces via Bottega's wide-vs-compact dispatcher.
  const openInspectorSurface = useThreadInspectorDispatch({
    thread: selectedThread,
    hasWorkspace: selectedThreadCwd !== null,
    hasRouteInspector: props.renderInspector !== undefined,
    openInspectorMode,
  });
  const handleSelectInspectorFile = (path: string) => {
    if (selectedThread === null) {
      return;
    }
    const params = {
      environmentId: String(selectedThread.environmentId),
      threadId: String(selectedThread.id),
      path: projectPanelPath(path)
        .split("/")
        .filter((segment) => segment.length > 0),
    };
    navigation.navigate("ThreadFile", params);
  };
  const renderGitInspector = () => (
    <GitOverviewSheet
      presentation="inspector"
      route={{ params: { environmentId: environmentId!, threadId: threadId! } }}
    />
  );
  const renderAgentsInspector = () =>
    environmentId !== null && threadId !== null ? (
      <ThreadAgentsInspectorWhileVisible
        active={inspectorMode === "agents"}
        environmentId={environmentId}
        threadId={ThreadId.make(threadId)}
      />
    ) : null;
  const renderFilesInspector = () =>
    selectedThread !== null && selectedThreadCwd !== null ? (
      <InspectorSheetContext.Consumer>
        {(closeInspectorSheet) => (
          <ThreadFileNavigatorPane
            cwd={selectedThreadCwd}
            environmentId={selectedThread.environmentId}
            projectName={selectedThreadProject?.title ?? gt`Files`}
            selectedPath={null}
            onSelectFile={(path) =>
              closeInspectorSheet
                ? closeInspectorSheet(() => handleSelectInspectorFile(path))
                : handleSelectInspectorFile(path)
            }
          />
        )}
      </InspectorSheetContext.Consumer>
    ) : null;
  const renderPreviewInspector = () =>
    previewTarget ? (
      <ThreadInspectorPreviewWhileVisible
        target={previewTarget}
        onBack={
          previewTarget.type !== "pullRequest" && previewTarget.fromAgents
            ? handleOpenAgentsInspector
            : undefined
        }
        renderThread={(screen) => <ThreadRouteScreen {...screen} />}
        onClose={hasInspectorOverview ? openInspectorOverview : toggleAuxiliaryPane}
        // bottega: Allow PR previews opened from the Git inspector to return to Git on Back.
        onOpenGit={handleOpenGitInspector}
        onOpen={(inspector) => {
          if (
            inspector.type === "thread" &&
            inspector.environmentId === environmentId &&
            inspector.threadId === threadId
          ) {
            if (hasInspectorOverview) openInspectorOverview();
            else toggleAuxiliaryPane();
            return;
          }
          navigation.setParams({
            inspector:
              previewTarget.type !== "pullRequest" &&
              previewTarget.fromAgents &&
              inspector.type !== "pullRequest" &&
              inspector.fromAgents === undefined
                ? { ...inspector, fromAgents: true }
                : inspector,
          });
        }}
      />
    ) : null;

  const renderInspectorOverview = () =>
    selectedThread ? (
      <ThreadInspectorOverview
        key={routeThreadIdentity}
        environmentId={selectedThread.environmentId}
        threadId={selectedThread.id}
        hasWorkspace={selectedThreadCwd !== null}
        projectName={selectedThreadProject?.title ?? null}
        browserEnabled={serverBrowserEnabled}
        onOpen={(surface) => openInspectorSurface(surface, true)}
      />
    ) : null;
  const inspectorContent: InspectorContent | null =
    inspectorMode === null
      ? null
      : {
          active: inspectorMode,
          resetKeys: [routeThreadIdentity, selectedThreadCwd],
          ...(hasInspectorOverview ? { onOpenOverview: openInspectorOverview } : {}),
          panes: [
            // bottega: The overview drops its scroll view while the column is closed.
            ...(hasInspectorOverview
              ? [{ key: "overview", render: renderInspectorOverview, unmountOnHide: true }]
              : []),
            ...(inspectorMode === "preview"
              ? [
                  {
                    key: "preview",
                    render: renderPreviewInspector,
                    // bottega: Match ThreadInspectorPreviewWhileVisible.
                    unmountOnHide: true,
                  },
                ]
              : []),
            { key: "files", render: renderFilesInspector, prewarm: true },
            { key: "git", render: renderGitInspector, prewarm: true },
            // bottega: Match ThreadAgentsInspectorWhileVisible.
            { key: "agents", render: renderAgentsInspector, unmountOnHide: true },
            ...(props.renderInspector ? [{ key: "route", render: props.renderInspector }] : []),
          ],
        };

  const handleOpenConnectionEditor = () => {
    // bottega: Route to Connect when standalone Environments screen is hidden.
    if (isHidden("environments-page")) {
      openSettings(navigation, "SettingsEnvironments");
    } else {
      void navigation.navigate("Connections");
    }
  };
  const confirmedStopTargetsRef = useRef(new Set<string>());
  const handleStopThread = useStableCallback((threadKey: string, confirmedRunId: RunId | null) => {
    if (
      !selectedThread ||
      scopedThreadKey(selectedThread.environmentId, selectedThread.id) !== threadKey ||
      !readEnvironmentScope(selectedThread.environmentId, AuthOrchestrationOperateScope) ||
      composer.interruptibleRunId === null ||
      (confirmedRunId !== null && confirmedRunId !== composer.interruptibleRunId)
    ) {
      return;
    }
    confirmedStopTargetsRef.current.add(
      JSON.stringify([
        selectedThread.environmentId,
        selectedThread.id,
        composer.interruptibleRunId,
      ]),
    );
    return interruptThreadTurn({
      environmentId: selectedThread.environmentId,
      input: {
        threadId: selectedThread.id,
        runId: composer.interruptibleRunId,
      },
    });
  });

  const handleResumeQueue = async () => {
    if (!selectedThread || missingWorkspace) return;
    // bottega: A resume can itself dispatch a new turn.
    const permission = await aiSharing.authorize({
      environmentId: selectedThread.environmentId,
      threadId: selectedThread.id,
      projectId: selectedThread.projectId,
      includeQueue: composer.queueHeld || composer.resumableRunId === null,
      modelSelection:
        composer.resumableRunId === null ? undefined : (composer.modelSelection ?? undefined),
    });
    if (!permission) return;
    const result = await resumeThread({
      thread: selectedThread,
      resumableRunId: composer.resumableRunId,
      queueHeld: composer.queueHeld,
      runtimeMode: composer.runtimeMode ?? selectedThread.runtimeMode,
      interactionMode: composer.interactionMode ?? selectedThread.interactionMode,
      modelSelection: composer.modelSelection,
      messageId: MessageId.make(uuidv4()),
      createdAt: new Date().toISOString(),
      setRuntimeMode: setThreadRuntimeMode,
      setInteractionMode: setThreadInteractionMode,
      // bottega: A single resume may both continue the turn and release queued work.
      startTurn: (request) =>
        continueThreadRun({
          ...request,
          input: {
            ...request.input,
            ...(permission.approvedAi && { approvedAi: permission.approvedAi }),
          },
        }),
      resumeQueue: (request) =>
        resumeThreadQueue({
          ...request,
          input: { ...request.input, approvedQueue: permission.approvedQueue },
        }),
    });
    if (result._tag === "Failure") {
      if (!isAtomCommandInterrupted(result)) {
        const error = squashAtomCommandFailure(result);
        // bottega: The host can refuse a changed queue after continuation.
        Dialog.alert(gt`Could not resume thread`, queueErrorMessage(error, m) ?? gt`Try again.`);
      }
      return;
    }
    armAgentAwarenessLiveActivityForLocalWork({
      environmentId: selectedThread.environmentId,
      threadTitle: selectedThread.title,
      projectTitle: selectedEnvironmentConnection?.environmentLabel ?? BOTTEGA_NAME,
    });
  };

  const handleOpenTerminal = (nextTerminalId?: string | null) => {
    if (
      !selectedThread ||
      !selectedThreadProject?.workspaceRoot ||
      (!readEnvironmentScope(selectedThread.environmentId, AuthTerminalReadScope) &&
        !readEnvironmentScope(selectedThread.environmentId, AuthTerminalOperateScope))
    ) {
      return;
    }

    void navigation.navigate("ThreadTerminal", {
      environmentId: String(selectedThread.environmentId),
      threadId: String(selectedThread.id),
      ...(nextTerminalId ? { terminalId: nextTerminalId } : {}),
    });
  };

  const handleOpenNewTerminal = () => {
    if (
      !selectedThread ||
      !selectedThreadProject?.workspaceRoot ||
      !readEnvironmentScope(selectedThread.environmentId, AuthTerminalOperateScope)
    ) {
      return;
    }

    const nextId = nextOpenTerminalId({
      listedTerminalIds: terminalMenuSessions.map((session) => session.terminalId),
      ...(knownTerminalSessions === null ||
      !readEnvironmentScope(selectedThread.environmentId, AuthTerminalReadScope)
        ? { uniqueSuffix: uuidv4() }
        : {}),
    });
    void navigation.navigate("ThreadTerminal", {
      environmentId: String(selectedThread.environmentId),
      threadId: String(selectedThread.id),
      terminalId: nextId,
    });
  };

  const handleRunProjectScript = async (script: ProjectScript) => {
    if (
      !selectedThread ||
      !selectedThreadProject?.workspaceRoot ||
      !readEnvironmentScope(selectedThread.environmentId, AuthTerminalOperateScope)
    ) {
      return;
    }

    const targetTerminalId = resolveProjectScriptTerminalId({
      existingTerminalIds: terminalMenuSessions.map((session) => session.terminalId),
      ...(knownTerminalSessions === null ||
      !readEnvironmentScope(selectedThread.environmentId, AuthTerminalReadScope)
        ? { uniqueSuffix: uuidv4() }
        : {}),
      hasRunningTerminal: terminalMenuSessions.some(
        (session) => session.status === "running" || session.status === "starting",
      ),
    });
    const preferredWorktreePath = resolvePreferredThreadWorktreePath({
      threadShellWorktreePath: selectedThread.worktreePath ?? null,
      threadDetailWorktreePath: selectedThreadDetailWorktreePath,
    });
    const cwd = projectScriptCwd({
      project: { cwd: selectedThreadProject.workspaceRoot },
      worktreePath: preferredWorktreePath,
    });
    const env = projectScriptRuntimeEnv({
      project: { cwd: selectedThreadProject.workspaceRoot },
      worktreePath: preferredWorktreePath,
    });
    stagePendingTerminalLaunch({
      target: {
        environmentId: selectedThread.environmentId,
        threadId: selectedThread.id,
        terminalId: targetTerminalId,
      },
      launch: {
        cwd,
        worktreePath: preferredWorktreePath,
        env,
        initialInput: projectScriptTerminalInput(script.command),
        stopOnSettle: script.stopOnSettle ?? false,
      },
    });

    void navigation.navigate("ThreadTerminal", {
      environmentId: String(selectedThread.environmentId),
      threadId: String(selectedThread.id),
      terminalId: targetTerminalId,
    });
  };
  const threadGitControlProps = {
    environmentId: environmentIdRaw ?? "",
    threadId: threadId ?? "",
    onOpenFilesInspector: selectedThreadCwd !== null ? handleOpenFilesInspector : undefined,
    onOpenGitInspector: handleOpenGitInspector,
    onMergeBack:
      mergeBackTargetThreadId !== null && mergeBackRun !== null
        ? () => void handleMergeBack()
        : undefined,
    currentBranch: selectedThread?.branch ?? null,
    tracksRepositories: (selectedThreadProject?.trackedFolders?.length ?? 0) > 0,
    gitStatus: gitStatus.data,
    gitOperationLabel: gitState.gitOperationLabel,
    canOpenTerminal:
      !isHidden("terminal") &&
      Boolean(selectedThreadProject?.workspaceRoot) &&
      (canReadTerminal || canOperateTerminal),
    canOperateTerminal,
    canOpenFiles: Boolean(selectedThreadProject?.workspaceRoot),
    projectScripts: selectedThreadProject
      ? resolveProjectScripts(
          routeEnvironmentRuntime?.serverConfig?.settings ?? DEFAULT_SERVER_SETTINGS,
          selectedThreadProject,
        )
      : [],
    terminalSessions: terminalMenuSessions,
    onOpenTerminal: handleOpenTerminal,
    onOpenNewTerminal: handleOpenNewTerminal,
    onRunProjectScript: handleRunProjectScript,
    onPull: gitActions.onPullSelectedThreadBranch,
    onRunAction: gitActions.onRunSelectedThreadGitAction,
  };
  const handleEditFailedCreation = async () => {
    const creation = selectedThreadCreation?.message;
    if (!creation?.creation || routeThreadIdentity === null) {
      return;
    }
    // Open recovery by draft id or the sheet creates an empty draft and strands restored content.
    try {
      await recoverFailedThreadDraft(creation);
    } catch (error) {
      Dialog.alert(gt`Could not restore draft`, errorDisplayMessage(error, m) ?? String(error));
      return;
    }
    clearPendingThreadCreationOutcome(routeThreadIdentity);
    navigation.dispatch(
      StackActions.replace("Thread", {
        draft: {
          draftId: restoredNewTaskDraftKey(creation.messageId),
          environmentId: String(creation.environmentId),
          projectId: String(creation.creation.projectId),
          ...(selectedThreadProject ? { title: selectedThreadProject.title } : {}),
        },
      }),
    );
  };
  const setupTurnStartedAt = composer.selectedThreadActivityRun?.startedAt ?? null;
  const { visible: worktreeSetup } = useWorktreeSetup({
    environmentId: selectedThread?.environmentId ?? null,
    threadId: selectedThread?.id ?? null,
    preparing:
      composer.selectedThreadActivityRun?.status === "preparing" ||
      selectedThread?.runtime?.status === "preparing" ||
      (selectedThreadCreation?.message.creation?.workspaceMode === "worktree" &&
        selectedThreadCreation.outcome == null),
    hasWorktree: selectedThread?.worktreePath != null,
    retryablePreparation,
    runs: selectedThreadDetail?.runs ?? [],
    userMessages: [
      ...(selectedThreadDetail?.messages ?? []).flatMap((message) =>
        message.role === "user"
          ? [{ id: message.id, createdAt: DateTime.formatIso(message.createdAt) }]
          : [],
      ),
      ...(selectedThreadCreation !== null &&
      !selectedThreadDetail?.messages.some(
        (message) => message.id === selectedThreadCreation.message.messageId,
      )
        ? [
            {
              id: selectedThreadCreation.message.messageId,
              createdAt: selectedThreadCreation.message.createdAt,
            },
          ]
        : []),
      ...composer.selectedThreadPendingAcknowledgedMessages.map((message) => ({
        id: message.messageId,
        createdAt: message.createdAt,
      })),
      ...composer.selectedThreadQueuedMessages.map((message) => ({
        id: message.messageId,
        createdAt: message.createdAt,
      })),
    ],
  });
  const awaitingBootstrapTurn =
    worktreeSetup !== null
      ? worktreeSetup.phase === "running" && !worktreeSetupAgentStarted(worktreeSetup)
      : (selectedThreadDetail?.runs.some((run) => run.status === "preparing") ?? false);
  const cancelWorktreeSetup = useAtomCommand(vcsEnvironment.cancelWorktreeSetup);
  const handleCancelWorktreeSetup = () => {
    if (!selectedThread) return;
    return cancelWorktreeSetup({
      environmentId: selectedThread.environmentId,
      input: { threadId: selectedThread.id },
    });
  };
  const stopTarget =
    selectedThread && (awaitingBootstrapTurn || composer.interruptibleRunId !== null)
      ? JSON.stringify([
          selectedThread.environmentId,
          selectedThread.id,
          composer.interruptibleRunId ?? worktreeSetup?.startedAt,
        ])
      : null;
  const stopConfirmedRun = useStableCallback(async (target: string) => {
    if (!selectedThread || target !== stopTarget) return;
    confirmedStopTargetsRef.current.add(target);
    if (awaitingBootstrapTurn) {
      const result = await handleCancelWorktreeSetup();
      if (result?._tag !== "Success" || result.value.cancelled) return;
    }
    void handleStopThread(
      scopedThreadKey(selectedThread.environmentId, selectedThread.id),
      composer.interruptibleRunId,
    );
  });
  const handleRequestStopThread = () => {
    if (!selectedThread || stopTarget === null) return;
    if (confirmedStopTargetsRef.current.has(stopTarget)) {
      void stopConfirmedRun(stopTarget);
      return;
    }
    Dialog.confirm({
      title: gt`Stop agent?`,
      message: gt`Stop ${{ label: selectedThread.title }}?`,
      confirmText: gt({ context: "verb, confirm button" })`Stop`,
      destructive: true,
      onConfirm: () => void stopConfirmedRun(stopTarget),
    });
  };
  const startLocalThread = useAtomCommand(threadEnvironment.startTurn, "work locally");
  const localResendBusy = useRef(false);
  const setupMessage = selectedThreadDetail?.messages.find((message) => message.role === "user");
  const handleWorkLocally = async () => {
    if (!selectedThread || !selectedThreadProject || !setupMessage || localResendBusy.current)
      return;
    // bottega: Verify the recipient before cancelling setup and resending on another checkout.
    const recipient = {
      environmentId: selectedThread.environmentId,
      projectId: selectedThread.projectId,
      modelSelection: selectedThread.modelSelection,
    };
    if (!(await aiSharing.request(recipient))) return;
    const privacyDenial = sharingGuard(recipient, m);
    localResendBusy.current = true;
    const result = await cancelWorktreeSetup({
      environmentId: selectedThread.environmentId,
      input: { threadId: selectedThread.id },
    });
    if (result._tag !== "Success" || !result.value.cancelled) {
      localResendBusy.current = false;
      return;
    }
    // V2 accepts launch before setup; cancellation cannot reject that delivery, so reuse server-owned prompt and uploads.
    const metadata = makeTurnCommandMetadata();
    // bottega: Keep the cancelled setup's message in place if sharing was withdrawn.
    const denied = privacyDenial();
    if (denied) {
      localResendBusy.current = false;
      Dialog.alert(denied);
      return;
    }
    const launched = await startLocalThread({
      environmentId: selectedThread.environmentId,
      input: buildProjectThreadStartTurnInput(
        {
          ...metadata,
          projectId: selectedThread.projectId,
          projectCwd: selectedThreadProject.workspaceRoot,
          text: setupMessage.text,
          titleText: selectedThread.title,
          ...(setupMessage.context ? { context: setupMessage.context } : {}),
          uploadedAttachments: setupMessage.attachments,
          modelSelection: selectedThread.modelSelection,
          runtimeMode: selectedThread.runtimeMode,
          interactionMode: selectedThread.interactionMode,
          workspaceMode: "local",
          branch: null,
          worktreePath: null,
          startFromOrigin: false,
        },
        m,
      ),
    });
    localResendBusy.current = false;
    if (launched._tag !== "Success") return;
    armAgentAwarenessLiveActivityForLocalWork({
      environmentId: selectedThread.environmentId,
      threadTitle: selectedThread.title,
      projectTitle: selectedEnvironmentConnection?.environmentLabel ?? BOTTEGA_NAME,
    });
    navigation.dispatch(
      StackActions.replace("Thread", {
        environmentId: String(selectedThread.environmentId),
        threadId: metadata.threadId,
      }),
    );
  };
  const creationState = ((): ThreadDetailScreenProps["creationState"] => {
    if (selectedThreadCreation === null) {
      return awaitingBootstrapTurn
        ? { kind: "preparing", preparingWorktree: true, serverOwned: true }
        : null;
    }
    // The creation is held until its detail loads, so a failed load would read as preparing forever.
    if (
      selectedThreadCreation.outcome?.kind === "delivered" &&
      selectedThreadDetail === null &&
      props.detailError !== null
    ) {
      return null;
    }
    if (selectedThreadCreation.outcome?.kind === "failed") {
      return {
        kind: "failed",
        reason: selectedThreadCreation.outcome.reason,
        onEditTask: handleEditFailedCreation,
      };
    }
    return {
      kind: "preparing",
      preparingWorktree: selectedThreadCreation.message.creation?.workspaceMode === "worktree",
      serverOwned: false,
    };
  })();
  // bottega: A thread of a paused computer whose messages are not on this phone says why.
  const pausedThreadContent = usePausedThreadContent(environmentId, selectedThreadDetail !== null);
  // Queued creation displays its prompt before server creation; temporary not-found is expected.
  const contentPresentation =
    creationState !== null
      ? THREAD_CONTENT_READY
      : projectThreadContentPresentation(
          {
            hasDetail: selectedThreadDetail !== null,
            detailError: props.detailError === null ? null : threadErrorText(props.detailError, m),
            detailDeleted: props.detailStatus === "deleted",
            connectionState: routeConnectionState,
            resolve: m,
            // bottega: See pausedThreadContent above.
            paused: pausedThreadContent,
          },
          m,
        );
  const connectionRetrying =
    routeConnectionState === "connecting" || routeConnectionState === "reconnecting";
  // Connection failures survive retries and app suspension.
  const retryConnectionError = useDelayedStatus(
    `${environmentId}:${connectionRetrying && routeConnectionError !== null}`,
    connectionRetrying ? routeConnectionError : null,
    RECONNECT_ERROR_DELAY_MS,
  );
  // bottega: An authorization wait or a confirmed interruption replaces generic retry text.
  const { presentation: recoveryHost } = useEnvironmentPresentation(environmentId);
  const connectionStatusLabel =
    (connectionRetrying ? connectionRecoveryText(recoveryHost?.connection, m) : null) ??
    connectionRetryLabel(
      {
        connectionError: retryConnectionError,
        connectionState: routeConnectionState,
        connectionAwaitingApproval: routeEnvironmentRuntime?.connectionAwaitingApproval === true,
      },
      m,
    );
  const environmentUnconfirmed = useAtomValue(
    environmentId === null ? NO_ENVIRONMENT_ATOM : unconfirmedEnvironmentAtom(environmentId),
  );
  const syncError = props.detailError !== null;
  // A thread this client is creating has nothing older to sync, and cached messages only sync on
  // a connected host. One that reads live can still be behind while its socket has not answered
  // since the app came back.
  const threadSyncLabel =
    creationState === null &&
    connectionStatusLabel === null &&
    (routeConnectionState === "connected" || contentPresentation.kind !== "ready" || syncError)
      ? threadSyncStatusLabel(
          environmentUnconfirmed && props.detailStatus === "live"
            ? "synchronizing"
            : props.detailStatus,
          contentPresentation.kind,
          syncError,
          m,
        )
      : null;
  // bottega: Android shows the delayed status below its breadcrumb.
  // Transient states go in the header subtitle so the composer's status slot doesn't jump.
  const statusKey =
    selectedThread === null ? "" : scopedThreadKey(selectedThread.environmentId, selectedThread.id);
  const delayedConnectionLabel = useDelayedStatus(statusKey, connectionStatusLabel);
  const delayedSyncLabel = useDelayedStatus(statusKey, threadSyncLabel, SYNCING_SHOW_DELAY_MS);
  const threadStatusLabel = delayedConnectionLabel ?? delayedSyncLabel;
  const syncingMessages =
    delayedConnectionLabel === null &&
    delayedSyncLabel !== null &&
    contentPresentation.kind === "ready" &&
    !syncError;
  const inspectorHeader = props.inspectorPresentation ? (
    <ThreadInspectorHeader
      title={selectedThread?.title ?? gt`Thread`}
      statusLabel={threadStatusLabel}
      {...props.inspectorPresentation}
    />
  ) : null;
  if (!environmentId || !threadId || !selectedThread) {
    return (
      <>
        {inspectorHeader}
        <OpeningThreadLoadingScreen />
      </>
    );
  }

  const requiresWorktreePath =
    selectedThreadDetail === null ||
    selectedThreadCreation?.message.creation?.workspaceMode === "worktree" ||
    selectedThreadDetail.runs.findLast((run) => run.workspacePreparation !== undefined)
      ?.workspacePreparation?.type === "worktree";
  const serverConfig = routeEnvironmentRuntime?.serverConfig ?? null;
  return (
    <>
      {inspectorHeader}
      {!props.inspectorPresentation && inspectorContent ? (
        <ThreadWorkspaceInspector
          // A route's own inspector (files) opens once per thread; going back keeps the user's choice.
          revealKey={
            props.renderInspector !== undefined && selectedThreadCwd !== null
              ? (routeThreadIdentity ?? undefined)
              : undefined
          }
          content={inspectorContent}
          environmentId={selectedThread.environmentId}
          threadId={selectedThread.id}
          hasWorkspace={selectedThreadCwd !== null}
          mode={inspectorMode}
          previewTarget={previewTarget}
          onOpenSurface={openInspectorSurface}
        />
      ) : null}
      <GitActionProgressOverlay
        progress={gitActionProgress}
        onDismiss={() => dismissGitActionResult(gitActionThreadRef)}
        onOpenPullRequest={openPullRequest}
      />
      <ThreadScreenBinding
        header={
          props.inspectorPresentation ? null : (
            <ThreadRouteHeader
              {...(selectedThreadListed ? { thread: selectedThread } : {})}
              title={selectedThread.title}
              project={selectedThreadProject}
              projectIcon={
                selectedThreadProject ? (
                  <ProjectFavicon
                    environmentId={selectedThreadProject.environmentId}
                    workspaceRoot={selectedThreadProject.workspaceRoot}
                    projectTitle={selectedThreadProject.title}
                    faviconPath={selectedThreadProject.faviconPath}
                    projectIcon={selectedThreadProject.projectIcon}
                    size={16}
                  />
                ) : undefined
              }
              statusLabel={threadStatusLabel}
              statusAccent={syncingMessages}
              environmentLabel={selectedEnvironmentConnection?.environmentLabel ?? null}
              originLabel={headerOriginLabel}
              gitControls={threadGitControlProps}
              hasThreadCwd={selectedThreadCwd !== null}
              cwd={requiresWorktreePath ? selectedThreadWorktreePath : selectedThreadCwd}
              inspectorMode={inspectorMode}
              inspectorLauncher={{
                environmentId: selectedThread.environmentId,
                threadId: selectedThread.id,
                hasWorkspace: selectedThreadCwd !== null,
                projectName: selectedThreadProject?.title ?? null,
                browserEnabled: serverBrowserEnabled,
                onOpenSurface: openInspectorSurface,
              }}
              onOpenFilesInspector={handleOpenFilesInspector}
              onReturnToThread={props.onReturnToThread}
            />
          )
        }
        canOperateThread={canOperateThread}
        selectedThread={selectedThreadWithDraftSettings ?? selectedThread}
        selectedThreadDetailRef={selectedThreadDetailRef}
        onOpenAgentsInspector={props.inspectorPresentation ? undefined : handleOpenAgentsInspector}
        contentPresentation={contentPresentation}
        syncing={syncingMessages}
        screenTone={connectionTone(
          routeConnectionState,
          routeEnvironmentRuntime?.connectionAwaitingApproval === true,
          m,
        )}
        connectionError={routeConnectionError}
        environmentLabel={selectedEnvironmentConnection?.environmentLabel ?? null}
        feedbackSubmissions={composer.feedbackSubmissions}
        onDismissFeedback={composer.dismissFeedback}
        pendingCreationMessage={selectedThreadCreation?.message ?? null}
        pendingHandoff={composer.pendingHandoff}
        activityRun={composer.selectedThreadActivityRun}
        activeWorkStartedAt={
          creationState?.kind === "preparing" ||
          (worktreeSetup !== null && setupTurnStartedAt === null)
            ? null
            : composer.activeWorkStartedAt
        }
        isCompacting={composer.isCompacting}
        // bottega: Feeds the composer's context-and-usage ring.
        contextWindow={composer.contextWindow}
        compactBeforeSend={composer.compactBeforeSend}
        runlessWorkActive={composer.runlessWorkActive}
        extensionStatuses={composer.extensionStatuses}
        providerSubagentStatus={composer.providerSubagentStatus}
        creationState={creationState}
        worktreeSetup={
          worktreeSetup
            ? {
                environmentId: selectedThread.environmentId,
                snapshot: worktreeSetup,
                turnStarted: setupTurnStartedAt !== null,
                onCancel: () => void handleCancelWorktreeSetup(),
                onWorkLocally: setupMessage && selectedThreadProject ? handleWorkLocally : null,
              }
            : null
        }
        activePendingApproval={requests.activePendingApproval}
        activePendingApprovals={requests.activePendingApprovals}
        respondingApprovalId={requests.respondingApprovalId}
        activePendingUserInput={requests.activePendingUserInput}
        activePendingUserInputDrafts={requests.activePendingUserInputDrafts}
        activePendingUserInputAnswers={requests.activePendingUserInputAnswers}
        respondingUserInputId={requests.respondingUserInputId}
        connectionStateLabel={routeConnectionState}
        historyControls={historyControls}
        activeThreadBusy={composer.activeThreadBusy}
        canStopThread={stopTarget !== null}
        queuedRunEdit={composer.queuedRunEdit}
        composerDraftKey={composer.composerDraftKey}
        followUpBehavior={composer.followUpBehavior}
        canSteerActiveTurn={composer.canSteerActiveTurn}
        isSavingQueuedEdit={composer.isSavingQueuedEdit}
        onCancelQueuedRunEdit={composer.cancelQueuedRunEdit}
        onRemoveQueuedEditAttachment={composer.onRemoveQueuedEditAttachment}
        environmentId={selectedThread.environmentId}
        projectWorkspaceRoot={selectedThreadProject?.workspaceRoot ?? null}
        threadCwd={selectedThreadCwd}
        selectedThreadQueueCount={composer.selectedThreadQueueCount}
        promptSuggestion={composer.promptSuggestion}
        queuedMessages={
          selectedThreadCreation && selectedThreadCreation.outcome?.kind !== "delivered"
            ? [selectedThreadCreation.message, ...composer.selectedThreadQueuedMessages]
            : composer.selectedThreadQueuedMessages
        }
        dispatchingMessageId={composer.dispatchingQueuedMessageId}
        layoutVariant={layout.variant}
        usesAutomaticContentInsets={usesNativeHeaderGlass}
        onOpenConnectionEditor={handleOpenConnectionEditor}
        onChangeDraftMessage={composer.onChangeDraftMessage}
        onPickDraftMedia={composer.onPickDraftMedia}
        onPickDraftFiles={composer.onPickDraftFiles}
        onNativePasteImages={composer.onNativePasteImages}
        onAttachPreviewFile={composer.onAttachPreviewFile}
        onNativePasteText={composer.onNativePasteText}
        onRemoveDraftImage={composer.onRemoveDraftImage}
        serverConfig={serverConfig}
        onStopThread={handleRequestStopThread}
        missingWorkspace={missingWorkspace}
        onResumeQueue={composer.canResume && missingWorkspace === null ? handleResumeQueue : null}
        onSendMessage={composer.onSendMessage}
        offersSideChat={composer.sideChatUnavailableReason === null}
        onSendCommand={composer.onSendCommand}
        onReconnectEnvironment={handleReconnectEnvironment}
        canSwitchThreadProvider={composer.canSwitchThreadProvider}
        onRespondToApproval={requests.onRespondToApproval}
        onSelectUserInputOption={requests.onSelectUserInputOption}
        onChangeUserInputCustomAnswer={requests.onChangeUserInputCustomAnswer}
        onSubmitUserInput={requests.onSubmitUserInput}
        onDismissUserInput={requests.onDismissUserInput}
      />
    </>
  );
}

export function FullscreenThreadRouteScreen(
  props: StaticScreenProps<{
    readonly environmentId: string;
    readonly threadId: string;
  }>,
) {
  const navigation = useNavigation();
  return (
    <InspectorContentScope>
      <ThreadRouteScreen
        route={props.route}
        inspectorPresentation={{ onClose: () => navigation.goBack() }}
      />
    </InspectorContentScope>
  );
}

/** Reads the pane state itself, so a sidebar toggle doesn't re-render the whole thread screen. */
function ThreadInspectorPreviewWhileVisible(props: Parameters<typeof ThreadInspectorPreview>[0]) {
  const { panes } = useWorkspacePaneState();
  const inSheet = use(InspectorSheetContext) !== null;
  return panes.auxiliaryPaneVisible || inSheet ? <ThreadInspectorPreview {...props} /> : null;
}

/** Avoids keeping overview derivations and live timers active while the Agents pane is detached or hidden. */
function ThreadAgentsInspectorWhileVisible(props: {
  readonly active: boolean;
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
}) {
  const { panes } = useWorkspacePaneState();
  const closeInspectorSheet = use(InspectorSheetContext);
  if (!props.active || (!panes.auxiliaryPaneVisible && closeInspectorSheet === null)) return null;
  return (
    <ThreadAgentsSheet
      presentation="inspector"
      route={{ params: { environmentId: props.environmentId, threadId: props.threadId } }}
    />
  );
}
