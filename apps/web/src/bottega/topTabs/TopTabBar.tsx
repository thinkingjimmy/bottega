/**
 * [INPUT]: Thread projections, project groups, unsent drafts, client settings, and navigation/thread actions.
 * [OUTPUT]: TopTabBar rendering the horizontal desktop workspace navigation bar.
 * [POS]: Alternative desktop chrome enabled by Settings -> Labs -> Top tab bar, rotating the sidebar 90 degrees.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  scopeProjectRef,
  scopeThreadRef,
  scopedThreadKey,
} from "@t3tools/client-runtime/environment";
import {
  buildProjectGroups,
  memberIconFallbacks,
  pickableProjectGroups,
  selectProjectGroupingSettings,
} from "@t3tools/client-runtime/state/project-grouping";
import {
  isAtomCommandInterrupted,
  settlePromise,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import {
  asLaunchingThread,
  createInboxReturnTracker,
} from "@t3tools/client-runtime/state/thread-inbox";
import { partitionThreadList } from "@t3tools/client-runtime/state/thread-list";
import {
  resolveListedAncestorThreadRef,
  type OlderSettledScope,
} from "@t3tools/client-runtime/state/threads";
import { ProjectId, type EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ContextMenuSource } from "@t3tools/contracts/ipc";
import { assistantCitationsToPlainText } from "@t3tools/shared/assistantCitations";
import { replaceComposerContextReferences } from "@t3tools/shared/composerContextReferences";
import { composerFileLinksToPlainText } from "@t3tools/shared/composerInlineTokens";
import { useLocation, useRouter } from "@tanstack/react-router";
import { plural, part, useGT, useMessages } from "gt-react";
import { PlusIcon, SearchIcon, SettingsIcon, SquarePenIcon } from "~/bottega/icons";
import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type MouseEvent as ReactMouseEvent,
  type WheelEvent as ReactWheelEvent,
} from "react";

import { isCommandPaletteOpen, openCommandPalette } from "~/commandPaletteBus";
import { sidebarProviderEntriesAtom } from "~/components/Sidebar";
import {
  groupSidebarThreadsByProject,
  resolveAdjacentThreadId,
  resolveScopedNewThreadProjectRef,
  shouldCreateNewThreadInCurrentProject,
  shouldNavigateAfterThreadPark,
  sidebarFolderExpansionKeys,
  threadShortcutContext,
  useSnoozeWakeClock,
} from "~/components/Sidebar.logic";
import { useCloseAppModal } from "~/components/sidebar/mainAppLocation";
import { SidebarThreadUndoNotice } from "~/components/sidebar/SidebarThreadUndoNotice";
import { SidebarUpdatePill } from "~/components/sidebar/SidebarUpdatePill";
import { Kbd } from "~/components/ui/kbd";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { SidebarMenu } from "~/components/ui/sidebar";
import { TooltipProvider } from "~/components/ui/tooltip";
import { stackedThreadToast, toastManager } from "~/components/ui/toast";
import {
  composerDraftHasUserContent,
  DraftId,
  useComposerDraftStore,
  usePromotingDraftThreadKeys,
  type DraftSessionState,
} from "~/composerDraftStore";
import { isElectron } from "~/env";
import { useCopyToClipboard } from "~/hooks/useCopyToClipboard";
import { useHandleNewThread } from "~/hooks/useHandleNewThread";
import { useNowMinute } from "~/hooks/useNowMinute";
import { useProjectPin } from "~/hooks/useProjectGroupUpdate";
import { useClientSettings } from "~/hooks/useSettings";
import { useShownThreadRouteTarget } from "~/hooks/useShownThreadRouteTarget";
import { useSidebarProjectGroups } from "~/hooks/useSidebarProjectGroups";
import { useStableCallback } from "~/hooks/useStableCallback";
import { useThreadActions } from "~/hooks/useThreadActions";
import {
  resolveShortcutCommand,
  shortcutLabelForCommand,
  threadJumpIndexFromCommand,
  threadTraversalDirectionFromCommand,
} from "~/keybindings";
import { resolveThreadActionProjectRef, startNewThreadFromContext } from "~/lib/chatThreadActions";
import { terminalContextDisplayLabels } from "~/lib/terminalContext";
import { cn } from "~/lib/utils";
import { readLocalApi } from "~/localApi";
import { isModelPickerOpen } from "~/modelPickerVisibility";
import { registerSettleAndAdvance } from "~/settleAndAdvance";
import { blockConfirmationShortcut, isInsideKeybindingCapture } from "~/shortcuts/dispatcher";
import {
  buildSidebarProjectPickerEntries,
  filterSidebarProjectScopeKeysByEnvironment,
  getSidebarProjectSettingsKey,
  resolveSidebarProjectScopeKey,
  resolveSidebarProjectScopeKeys,
  type SidebarProjectSnapshot,
} from "~/sidebarProjectGrouping";
import {
  readThreadShell,
  useAllEnvironmentProjectSnapshotsReady,
  useDelegatedUnderParent,
  useProjects,
  useQuietThreadShells,
  useServerConfigs,
} from "~/state/entities";
import {
  useEnvironmentIdentities,
  useEnvironmentMachines,
  useEnvironmentAvailabilityById,
  usePrimaryEnvironmentId,
} from "~/state/environments";
import { useOlderSettledShelf, useOlderSettledShelfGrowth } from "~/state/olderSettledShelf";
import { environmentProjects } from "~/state/projects";
import { primaryServerKeybindingsAtom } from "~/state/server";
import {
  buildThreadRouteParams,
  resolveActiveThreadRouteRef,
  resolveThreadRouteTarget,
} from "~/threadRoutes";
import { resolveProjectExpanded, useUiStateStore } from "~/uiStateStore";
import { playSettleConfetti } from "../sidebar/confetti/settleConfetti";
import { isSettingsPage } from "../sidebar/SidebarSurfaces";
import { TopTabAppsMenu } from "./TopTabAppsMenu";
import { isBaseTableDraftLogicalKey } from "../base/baseChatStore.logic";
import {
  TOP_TAB_GROUP_VISIBLE_LIMIT,
  buildTopTabBarModel,
  resolveNextTabKeyAfterSettle,
} from "./topTabBar.logic";
import { TopTabProjectGroup } from "./TopTabProjectGroup";
import { TopTabProjectScopeMenu } from "./TopTabProjectScopeMenu";
import {
  buildProjectMoveContextMenuItems,
  handleProjectMoveContextMenuAction,
} from "../projectMove/projectMoveMenu";
import { TopTabSettledMenu } from "./TopTabSettledMenu";
import { TopTabThreadItem, classifyThreadAttention } from "./TopTabThreadItem";

const SETTLED_INITIAL_COUNT = 25;
const SETTLED_PAGE_COUNT = 25;
const topBarInboxReturns = createInboxReturnTracker();

function threadShellKey(thread: { readonly environmentId: EnvironmentId; readonly id: string }) {
  return scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id as never));
}

function olderSettledScopes(
  environmentIds: ReadonlyArray<EnvironmentId>,
  scopedProjectKeys: ReadonlySet<string> | null,
): ReadonlyArray<OlderSettledScope> {
  if (scopedProjectKeys === null) {
    return environmentIds.map((environmentId) => ({ environmentId, projectIds: null }));
  }
  return environmentIds.flatMap((environmentId) => {
    const prefix = `${environmentId}:`;
    const projectIds = [...scopedProjectKeys].flatMap((key) =>
      key.startsWith(prefix) ? [ProjectId.make(key.slice(prefix.length))] : [],
    );
    return projectIds.length === 0 ? [] : [{ environmentId, projectIds }];
  });
}

function readCurrentRouteThreadKey(router: ReturnType<typeof useRouter>): string | null {
  const target = resolveThreadRouteTarget(router.state.matches.at(-1)?.params ?? {});
  const draft =
    target?.kind === "draft"
      ? useComposerDraftStore.getState().getDraftSession(target.draftId)
      : null;
  const ref = resolveActiveThreadRouteRef(target, draft);
  return ref === null ? null : scopedThreadKey(ref);
}

function TopTabDraftChips({
  scopedProjectKeys,
  excludedEnvironmentIds,
  routeDraftId,
  onNavigateToDraft,
}: {
  readonly scopedProjectKeys: ReadonlySet<string> | null;
  readonly excludedEnvironmentIds?: ReadonlySet<string>;
  readonly routeDraftId: DraftId | null;
  readonly onNavigateToDraft: (draftId: DraftId) => void;
}) {
  const gt = useGT();
  const messages = useMessages();
  const draftThreadsByThreadKey = useComposerDraftStore((store) => store.draftThreadsByThreadKey);
  const draftsByThreadKey = useComposerDraftStore((store) => store.draftsByThreadKey);
  const entries: Array<{ draftId: DraftId; label: string; session: DraftSessionState }> = [];
  for (const [draftKey, session] of Object.entries(draftThreadsByThreadKey)) {
    if (session.promotedTo != null || excludedEnvironmentIds?.has(session.environmentId)) continue;
    if (isBaseTableDraftLogicalKey(session.logicalProjectKey)) continue;
    const composer = draftsByThreadKey[draftKey];
    if (!composer || !composerDraftHasUserContent(composer)) continue;
    if (
      scopedProjectKeys !== null &&
      !scopedProjectKeys.has(`${session.environmentId}:${session.projectId}`)
    ) {
      continue;
    }
    const terminalLabels = terminalContextDisplayLabels(composer.terminalContexts, messages);
    const promptPreview =
      assistantCitationsToPlainText(
        composerFileLinksToPlainText(
          replaceComposerContextReferences(
            composer.prompt,
            (occurrence) =>
              (occurrence.kind === "terminal"
                ? terminalLabels.get(occurrence.contextId)
                : undefined) ?? occurrence.label,
          ),
        ),
      )
        .trim()
        .split("\n", 1)[0] ?? "";
    const attachmentCount =
      Math.max(composer.images.length, composer.persistedAttachments.length) +
      composer.files.length +
      composer.terminalContexts.length +
      composer.previewAnnotations.length +
      composer.reviewComments.length;
    const label =
      promptPreview.length > 0
        ? promptPreview
        : gt`${plural({ count: attachmentCount }, { one: part`${{ count: attachmentCount }} attachment`, other: part`${{ count: attachmentCount }} attachments` })}`;
    entries.push({ draftId: DraftId.make(draftKey), label, session });
  }

  if (entries.length === 0) return null;

  return entries.map(({ draftId, label }) => {
    const isActive = routeDraftId === draftId;
    return (
      <SharedTooltipTrigger
        key={draftId}
        render={
          <button
            type="button"
            aria-current={isActive ? "page" : undefined}
            data-top-tab-draft={draftId}
            onClick={() => onNavigateToDraft(draftId)}
            className={cn(
              "inline-flex min-w-28 max-w-44 shrink-0 cursor-pointer items-center gap-1.5 border px-2.5 text-left text-xs font-medium transition-colors [-webkit-app-region:no-drag] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
              isActive
                ? "z-10 h-8.5 self-end rounded-t-lg border-border/80 border-b-background bg-background pb-0.5 text-foreground"
                : "mb-1 h-7 rounded-md border-transparent text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground",
            )}
          />
        }
        label={label}
        side="bottom"
      >
        <SquarePenIcon aria-hidden className="size-3 shrink-0 text-sidebar-muted-foreground" />
        <span className="min-w-0 flex-1 truncate">{label}</span>
      </SharedTooltipTrigger>
    );
  });
}

export function TopTabBar() {
  const gt = useGT();
  const m = useMessages();
  const router = useRouter();
  const closeSettings = useCloseAppModal();
  const pathname = useLocation({ select: (location) => location.pathname });
  const settingsOpen = isSettingsPage(pathname);
  const onUtilityRoute =
    settingsOpen ||
    pathname === "/apps" ||
    pathname.startsWith("/apps/") ||
    pathname.startsWith("/projects/");

  const excludedIds = useUiStateStore((s) => s.sidebarExcludedEnvironmentIds);
  const excludedEnvironmentIds = new Set(excludedIds);
  const projects = useProjects();
  const environments = useEnvironmentIdentities();
  const allServerConfigs = useServerConfigs();
  const serverConfigs =
    excludedEnvironmentIds.size === 0
      ? allServerConfigs
      : new Map([...allServerConfigs].filter(([id]) => !excludedEnvironmentIds.has(id)));
  const providerEntriesByEnvironment = useAtomValue(sidebarProviderEntriesAtom);
  const projectGroups = useSidebarProjectGroups(excludedEnvironmentIds);
  const delegatedUnderParent = useDelegatedUnderParent();
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const environmentMachineById = useEnvironmentMachines();
  const environmentAvailabilityById = useEnvironmentAvailabilityById();
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const projectGroupingSettings = useClientSettings(selectProjectGroupingSettings);
  const boringSidebarEnabled = useClientSettings((s) => s.boringSidebarEnabled);
  const workingShelfSetting = useClientSettings((s) => s.sidebarWorkingShelfEnabled);
  const workingShelfEnabled = workingShelfSetting && !boringSidebarEnabled;

  const projectExpandedById = useUiStateStore((s) => s.projectExpandedById);
  const setProjectExpanded = useUiStateStore((s) => s.setProjectExpanded);
  const persistedProjectScopeKeys = useUiStateStore((s) => s.sidebarProjectScopeKeys);
  const setPersistedProjectScopeKeys = useUiStateStore((s) => s.setSidebarProjectScopeKeys);
  const allProjectSnapshotsReady = useAllEnvironmentProjectSnapshotsReady();
  const allProjectConfigsReady = useAtomValue(environmentProjects.projectConfigsReadyAtom);

  const newThreadContext = useHandleNewThread();
  const { handleNewThread } = newThreadContext;
  const { settleThread, unsettleThread, unsnoozeThread } = useThreadActions();
  const { canPinProjectGroup, setProjectGroupPinned } = useProjectPin();
  const { copyToClipboard: copyPathToClipboard } = useCopyToClipboard<{ path: string }>({
    onError: (error) => {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt`Failed to copy path`,
          description: thrownErrorMessage(error, m) ?? gt`An error occurred.`,
        }),
      );
    },
  });

  const routeTarget = useShownThreadRouteTarget().shownTarget;
  const routeDraftId = routeTarget?.kind === "draft" ? routeTarget.draftId : null;
  const routeDraftThread = useComposerDraftStore((store) =>
    routeTarget?.kind === "draft" ? store.getDraftSession(routeTarget.draftId) : null,
  );
  const routeDraftRedirect = useComposerDraftStore((store) =>
    routeTarget?.kind === "draft" ? store.getPromotedDraftRedirect(routeTarget.draftId) : null,
  );
  const routeThreadRef = resolveActiveThreadRouteRef(
    routeTarget,
    routeDraftThread,
    routeDraftRedirect,
  );

  const allThreads = useQuietThreadShells();
  const threads =
    excludedEnvironmentIds.size === 0
      ? allThreads
      : allThreads.filter((thread) => !excludedEnvironmentIds.has(thread.environmentId));
  const promotingDraftThreadKeys = usePromotingDraftThreadKeys();
  const listedThreads =
    promotingDraftThreadKeys.length === 0
      ? threads
      : threads.map((thread) =>
          promotingDraftThreadKeys.includes(threadShellKey(thread))
            ? asLaunchingThread(thread)
            : thread,
        );
  const routeRowThreadKey =
    routeThreadRef === null
      ? null
      : scopedThreadKey(resolveListedAncestorThreadRef(routeThreadRef, threads));
  const activeTabThreadKey = onUtilityRoute ? null : routeRowThreadKey;
  const exactRouteThreadKey =
    onUtilityRoute || routeThreadRef === null ? null : scopedThreadKey(routeThreadRef);
  const activeTabDraftId = onUtilityRoute ? null : routeDraftId;

  const environmentLabelById = new Map(
    environments.map((environment) => [environment.environmentId, environment.label] as const),
  );
  const projectByKey = new Map<string, (typeof projects)[number]>(
    projects.map((project) => [`${project.environmentId}:${project.id}`, project] as const),
  );
  const projectIconFallbacksByKey = new Map<string, ReadonlyArray<(typeof projects)[number]>>(
    buildProjectGroups({
      projects,
      settings: projectGroupingSettings,
      preferredEnvironmentId: primaryEnvironmentId,
      groupScratchProjects: true,
    }).flatMap((group) => {
      const members = group.members.map((member) => member.project);
      return members.flatMap((member) => {
        const fallbacks = memberIconFallbacks(members, group.representative, member);
        return fallbacks.length > 0
          ? [[`${member.environmentId}:${member.id}`, fallbacks] as const]
          : [];
      });
    }),
  );
  const projectDisplayNameByKey = new Map<string, string>(
    projectGroups.flatMap((group) =>
      group.memberProjectRefs.map(
        (project) => [`${project.environmentId}:${project.projectId}`, group.displayName] as const,
      ),
    ),
  );

  const scopeGroups = pickableProjectGroups(projectGroups);
  const archivedProjectKeys = new Set(
    projectGroups.filter((project) => project.archived).map((project) => project.projectKey),
  );
  const projectScopeKeys = resolveSidebarProjectScopeKeys({
    groups: projectGroups,
    keys: persistedProjectScopeKeys,
    settings: projectGroupingSettings,
    canClearMissingScope: allProjectSnapshotsReady && allProjectConfigsReady,
  }).filter((key) => !archivedProjectKeys.has(key));
  const scopedProjectGroups = scopeGroups.filter((project) =>
    projectScopeKeys.includes(project.projectKey),
  );
  const scopedProjectKeys =
    scopedProjectGroups.length === 0
      ? null
      : new Set(
          scopedProjectGroups.flatMap((project) =>
            project.memberProjectRefs.map(
              (projectRef) => `${projectRef.environmentId}:${projectRef.projectId}`,
            ),
          ),
        );
  const projectScopeKey = JSON.stringify([projectScopeKeys, excludedIds]);
  const changeEnvironmentFilter = useStableCallback((next: ReadonlySet<EnvironmentId>) => {
    const keys = filterSidebarProjectScopeKeysByEnvironment({
      groups: projectGroups,
      environmentIds: environments.map((environment) => environment.environmentId),
      keys: persistedProjectScopeKeys,
      settings: projectGroupingSettings,
      excludedEnvironmentIds: next,
    });
    useUiStateStore.setState({
      sidebarExcludedEnvironmentIds: [...next],
      sidebarProjectScopeKeys: [...keys],
    });
  });

  // Re-evaluate time-dependent snooze wakes and inbox returns cleanly without polling.
  const nowMinute = useNowMinute();
  const snoozeWakeClock = useSnoozeWakeClock(listedThreads);
  const inboxReturnsVersion = useSyncExternalStore(
    topBarInboxReturns.subscribe,
    topBarInboxReturns.getSnapshot,
  );
  void inboxReturnsVersion;

  const nowMinuteMs = Date.parse(`${nowMinute}:00.000Z`);
  const preciseNow = new Date(
    Number.isFinite(nowMinuteMs) ? Math.max(snoozeWakeClock, nowMinuteMs) : snoozeWakeClock,
  ).toISOString();
  const inboxObservation = topBarInboxReturns.observe(workingShelfEnabled ? listedThreads : null);
  const {
    visibleThreads,
    pinnedThreads,
    activeThreads,
    workingThreads,
    snoozedThreads,
    settledThreads,
  } = partitionThreadList({
    threads: listedThreads,
    now: preciseNow,
    scopedProjectKeys,
    delegatedUnderParent,
    workingShelfEnabled,
    sortActiveBySend: boringSidebarEnabled,
    isWorking: inboxObservation.isWorking,
    inboxReturnAt: inboxObservation.returnedAt,
  });

  const [settledMenuOpen, setSettledMenuOpen] = useState(false);
  const [settledTail, setSettledTail] = useState({
    scopeKey: projectScopeKey,
    count: SETTLED_INITIAL_COUNT,
  });
  if (settledTail.scopeKey !== projectScopeKey) {
    setSettledTail({ scopeKey: projectScopeKey, count: SETTLED_INITIAL_COUNT });
  }
  const settledVisibleCount =
    settledTail.scopeKey === projectScopeKey ? settledTail.count : SETTLED_INITIAL_COUNT;
  const olderSettledShelf = useOlderSettledShelf({
    scopes: olderSettledScopes([...serverConfigs.keys()], scopedProjectKeys),
    expanded: settledMenuOpen,
    visibleCount: settledVisibleCount,
  });
  const listedSettledThreads = settledThreads.filter(olderSettledShelf.isListed);
  useOlderSettledShelfGrowth(olderSettledShelf, listedSettledThreads);
  const visibleSettledThreads = listedSettledThreads.slice(0, settledVisibleCount);
  const settledCount = settledThreads.length + olderSettledShelf.unloadedCount(visibleThreads);
  const hiddenSettledCount = Math.max(0, settledCount - visibleSettledThreads.length);

  const folderGroups = boringSidebarEnabled
    ? scopedProjectGroups.length === 0
      ? [...scopeGroups, ...projectGroups.filter((project) => project.archived)]
      : scopedProjectGroups
    : [];
  const rawProjectGroups = boringSidebarEnabled
    ? groupSidebarThreadsByProject(
        folderGroups,
        activeThreads,
        (group) => scopedProjectGroups.length > 0 || (group.pinned && !group.archived),
      ).map((folder) => ({
        group: folder.group,
        collapsed: !resolveProjectExpanded(
          projectExpandedById,
          sidebarFolderExpansionKeys(folder.group),
        ),
        threads: folder.threads,
      }))
    : [];

  const model = buildTopTabBarModel({
    mode: boringSidebarEnabled ? "projects" : "inbox",
    pinnedThreads,
    activeThreads,
    workingThreads,
    snoozedThreads,
    settledThreads,
    projectGroups: rawProjectGroups,
    routeThreadKey: activeTabThreadKey,
    projectGroupLimit: TOP_TAB_GROUP_VISIBLE_LIMIT,
    keyOf: threadShellKey,
    classifyAttention: (thread) =>
      classifyThreadAttention(thread, environmentAvailabilityById.get(thread.environmentId)),
  });

  const threadByKey = new Map(
    listedThreads.map((thread) => [threadShellKey(thread), thread] as const),
  );
  const settlingKeysRef = useRef(new Set<string>());

  const navigateToThread = useStableCallback((threadRef: ScopedThreadRef) => {
    void router.navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(threadRef),
    });
  });

  const navigateToDraft = useStableCallback((draftId: DraftId) => {
    void router.navigate({
      to: "/draft/$draftId",
      params: { draftId },
    });
  });

  const openProjectSettings = useStableCallback((group: SidebarProjectSnapshot) => {
    void router.navigate({
      to: "/projects/$projectKey",
      params: {
        projectKey: getSidebarProjectSettingsKey(group, projectGroupingSettings, projects),
      },
    });
  });

  const toggleProjectFolder = useStableCallback((group: SidebarProjectSnapshot) => {
    const keys = sidebarFolderExpansionKeys(group);
    setProjectExpanded(keys, !resolveProjectExpanded(projectExpandedById, keys));
  });

  const startThreadInProjectFolder = useStableCallback((group: SidebarProjectSnapshot) => {
    const [entry] = buildSidebarProjectPickerEntries({
      groups: [group],
      preferredProjectRef: resolveThreadActionProjectRef({
        ...newThreadContext,
        activeThread: newThreadContext.activeThread ?? undefined,
      }),
    });
    const target = entry?.targetProject ?? group;
    void handleNewThread(scopeProjectRef(target.environmentId, target.id));
  });

  const handleProjectGroupContextMenu = useStableCallback(
    (
      group: SidebarProjectSnapshot,
      position: { x: number; y: number },
      source: ContextMenuSource,
    ) => {
      const api = readLocalApi();
      if (!api) return;
      void (async () => {
        const clicked = await settlePromise(() =>
          api.contextMenu.show(
            [
              { id: "new-thread", label: gt`New thread`, icon: "message-square-plus" },
              { id: "copy-path", label: gt`Copy path`, icon: "copy" },
              ...(canPinProjectGroup(group)
                ? [
                    group.pinned
                      ? { id: "unpin", label: gt`Unpin project`, icon: "pin-off" }
                      : { id: "pin", label: gt`Pin project`, icon: "pin" },
                  ]
                : []),
              ...buildProjectMoveContextMenuItems({
                group,
                resolve: m,
                environmentLabelById,
              }),
              { id: "project-settings", label: gt`Project settings`, icon: "settings" },
            ],
            position,
            source,
          ),
        );
        if (clicked._tag === "Failure") return;
        if (handleProjectMoveContextMenuAction(clicked.value, group)) return;
        switch (clicked.value) {
          case "new-thread":
            startThreadInProjectFolder(group);
            return;
          case "copy-path":
            copyPathToClipboard(group.workspaceRoot, { path: group.workspaceRoot });
            return;
          case "pin":
          case "unpin":
            setProjectGroupPinned(group, clicked.value === "pin");
            return;
          case "project-settings":
            openProjectSettings(group);
            return;
        }
      })();
    },
  );

  const attemptSettle = useStableCallback(
    (threadRef: ScopedThreadRef, opts: { celebrate?: boolean } = {}) => {
      void (async () => {
        const threadKey = scopedThreadKey(threadRef);
        if (settlingKeysRef.current.has(threadKey)) return;
        settlingKeysRef.current.add(threadKey);
        const currentKey = readCurrentRouteThreadKey(router);
        const nextKey = resolveNextTabKeyAfterSettle({
          orderedActiveKeys: model.orderedActiveKeys,
          settlingKey: threadKey,
          currentRouteKey: currentKey,
        });
        const settledShell = threadByKey.get(threadKey);
        const result = await settleThread(threadRef);
        settlingKeysRef.current.delete(threadKey);
        if (result._tag === "Failure") {
          if (!isAtomCommandInterrupted(result)) {
            const error = squashAtomCommandFailure(result);
            toastManager.add(
              stackedThreadToast({
                type: "error",
                title: gt`Failed to settle thread`,
                description: thrownErrorMessage(error, m) ?? gt`An error occurred.`,
              }),
            );
          }
          return;
        }
        if (opts.celebrate) void playSettleConfetti();
        if (
          shouldNavigateAfterThreadPark({
            threadKey,
            currentThreadKey: readCurrentRouteThreadKey(router),
            action: "settle",
            now: new Date().toISOString(),
            thread: readThreadShell(threadRef),
          })
        ) {
          const nextThread = nextKey ? threadByKey.get(nextKey) : null;
          if (nextThread) {
            navigateToThread(scopeThreadRef(nextThread.environmentId, nextThread.id));
          } else if (settledShell) {
            void handleNewThread(
              scopeProjectRef(settledShell.environmentId, settledShell.projectId),
            );
          } else {
            void router.navigate({ to: "/" });
          }
        }
      })();
    },
  );

  const handleSettleButton = useStableCallback((threadRef: ScopedThreadRef) =>
    attemptSettle(threadRef, { celebrate: true }),
  );

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- registers top tab bar's settle handler when the vertical sidebar is unmounted
  useEffect(() => registerSettleAndAdvance((ref) => attemptSettle(ref)), [attemptSettle]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes to window keydown for thread navigation shortcuts while the vertical sidebar is unmounted
  useEffect(() => {
    const onWindowKeyDown = (event: KeyboardEvent, capture: boolean) => {
      if (event.defaultPrevented || event.repeat || isCommandPaletteOpen() || isModelPickerOpen()) {
        return;
      }
      if (isInsideKeybindingCapture(event.target)) return;
      const command = resolveShortcutCommand(event, keybindings, {
        platform: navigator.platform,
        context: threadShortcutContext(routeThreadRef),
      });
      const navigateToThreadKey = (targetThreadKey: string | null) => {
        if (!targetThreadKey) return false;
        const targetThread = threadByKey.get(targetThreadKey);
        if (!targetThread) return false;
        event.preventDefault();
        event.stopPropagation();
        navigateToThread(scopeThreadRef(targetThread.environmentId, targetThread.id));
        return true;
      };
      // Traversal runs before a focused editor can consume the key; numbered jumps wait for bubble.
      const traversalDirection = capture ? threadTraversalDirectionFromCommand(command) : null;
      const jumpIndex = capture ? null : threadJumpIndexFromCommand(command ?? "");
      if (traversalDirection === null && jumpIndex === null) return;
      if (blockConfirmationShortcut(event)) return;
      if (traversalDirection !== null) {
        navigateToThreadKey(
          resolveAdjacentThreadId({
            threadIds: model.orderedNavigationKeys,
            currentThreadId: routeRowThreadKey,
            direction: traversalDirection,
          }),
        );
        return;
      }
      if (jumpIndex === null) return;
      navigateToThreadKey(model.orderedNavigationKeys[jumpIndex] ?? null);
    };
    const onCaptureKeyDown = (event: KeyboardEvent) => onWindowKeyDown(event, true);
    const onBubbleKeyDown = (event: KeyboardEvent) => onWindowKeyDown(event, false);
    window.addEventListener("keydown", onCaptureKeyDown, true);
    window.addEventListener("keydown", onBubbleKeyDown);
    return () => {
      window.removeEventListener("keydown", onCaptureKeyDown, true);
      window.removeEventListener("keydown", onBubbleKeyDown);
    };
  }, [
    keybindings,
    model.orderedNavigationKeys,
    navigateToThread,
    routeRowThreadKey,
    routeThreadRef,
    threadByKey,
  ]);

  const handleUnsettle = useStableCallback((threadRef: ScopedThreadRef) => {
    void unsettleThread(threadRef).then((result) => {
      if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
        const error = squashAtomCommandFailure(result);
        toastManager.add(
          stackedThreadToast({
            type: "error",
            title: gt`Failed to un-settle thread`,
            description: thrownErrorMessage(error, m) ?? gt`An error occurred.`,
          }),
        );
      }
    });
  });

  const handleUnsnooze = useStableCallback((threadRef: ScopedThreadRef) => {
    void unsnoozeThread(threadRef).then((result) => {
      if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
        const error = squashAtomCommandFailure(result);
        toastManager.add(
          stackedThreadToast({
            type: "error",
            title: gt`Failed to wake thread`,
            description: thrownErrorMessage(error, m) ?? gt`An error occurred.`,
          }),
        );
      }
    });
  });

  const hasEnvironmentFilter = excludedEnvironmentIds.size > 0;
  const canReuseCurrentProject = shouldCreateNewThreadInCurrentProject(
    hasEnvironmentFilter,
    scopeGroups.length,
    projectGroups.length,
  );
  const handleNewThreadClick = (event?: ReactMouseEvent) => {
    const scopedProjectRef = resolveScopedNewThreadProjectRef({
      shiftKey: event?.shiftKey ?? false,
      scopedProjectGroups:
        hasEnvironmentFilter && scopeGroups.length === 1
          ? scopeGroups
          : boringSidebarEnabled
            ? []
            : scopedProjectGroups,
      viewed: newThreadContext.activeThread ?? newThreadContext.activeDraftThread,
    });
    if (scopedProjectRef) {
      void handleNewThread(
        scopeProjectRef(
          scopedProjectRef.environmentId as EnvironmentId,
          ProjectId.make(scopedProjectRef.projectId),
        ),
      );
      return;
    }
    if (event?.shiftKey || canReuseCurrentProject) {
      void startNewThreadFromContext({
        activeDraftThread: newThreadContext.activeDraftThread,
        activeThread: newThreadContext.activeThread ?? undefined,
        defaultProjectRef: newThreadContext.defaultProjectRef,
        handleNewThread,
      }).then((started) => {
        if (!started) openCommandPalette({ open: "new-thread-in" });
      });
      return;
    }
    openCommandPalette({ open: "new-thread-in" });
  };

  const scrollStripRef = useRef<HTMLDivElement | null>(null);
  const handleStripWheel = (event: ReactWheelEvent<HTMLDivElement>) => {
    const container = scrollStripRef.current;
    if (!container) return;
    if (container.scrollWidth <= container.clientWidth) return;
    if (Math.abs(event.deltaY) > Math.abs(event.deltaX) && event.deltaY !== 0) {
      container.scrollLeft += event.deltaY;
    }
  };

  const searchShortcutLabel = shortcutLabelForCommand(keybindings, "commandPalette.toggle");
  const newThreadShortcutLabel =
    shortcutLabelForCommand(keybindings, "chat.new") ??
    (canReuseCurrentProject ? shortcutLabelForCommand(keybindings, "chat.newLocal") : undefined);

  const serverConfigEnvironments = new Set<string>(serverConfigs.keys());
  const toggleScopeKey = (key: string) =>
    setPersistedProjectScopeKeys(
      projectScopeKeys.includes(key)
        ? persistedProjectScopeKeys.filter(
            (candidate) =>
              resolveSidebarProjectScopeKey({
                groups: projectGroups,
                key: candidate,
                settings: projectGroupingSettings,
              }) !== key,
          )
        : [...persistedProjectScopeKeys, key],
    );

  return (
    <nav
      aria-label={gt`Workspace tabs`}
      data-slot="top-tab-bar"
      data-top-tab-mode={model.mode}
      className={cn(
        "relative z-20 -mb-px hidden h-(--workspace-top-tabs-height) w-full shrink-0 items-end gap-1.5 bg-muted surface-grain pl-(--workspace-controls-left) pr-(--workspace-controls-right) select-none dark:bg-sidebar md:flex",
        isElectron && "drag-region",
      )}
    >
      {/* Left fixed cluster: Add folder / Project scope, Search, Apps */}
      <div className="mb-1 flex h-7 shrink-0 items-center gap-0.5 [-webkit-app-region:no-drag]">
        <TopTabProjectScopeMenu
          environments={environments}
          excludedEnvironmentIds={excludedEnvironmentIds}
          onChangeEnvironmentFilter={changeEnvironmentFilter}
          hasProjects={projects.length > 0 || excludedIds.length > 0}
          projectGroups={projectGroups}
          scopedProjectGroups={scopedProjectGroups}
          projectScopeKeys={projectScopeKeys}
          primaryEnvironmentId={primaryEnvironmentId}
          environmentMachineById={environmentMachineById}
          onSetScopeKeys={setPersistedProjectScopeKeys}
          onToggleScopeKey={toggleScopeKey}
          onOpenProjectSettings={openProjectSettings}
          onProjectContextMenu={handleProjectGroupContextMenu}
        />
        <SharedTooltipTrigger
          render={
            <button
              type="button"
              aria-label={gt`Search`}
              data-top-tab-search=""
              onClick={() => openCommandPalette()}
              className="inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            />
          }
          label={
            <span className="flex items-center gap-2">
              {gt`Search`}
              {searchShortcutLabel ? <Kbd>{searchShortcutLabel}</Kbd> : null}
            </span>
          }
          side="bottom"
        >
          <SearchIcon className="size-3.5" />
        </SharedTooltipTrigger>
        <TopTabAppsMenu />
      </div>

      <span aria-hidden className="mb-1 flex h-7 shrink-0 items-center">
        <span className="h-3.5 w-px bg-foreground/[0.12]" />
      </span>

      {/* Center flexible thread strip + trailing + button */}
      <div
        ref={scrollStripRef}
        onWheel={handleStripWheel}
        data-top-tab-strip=""
        className="flex h-full min-w-0 flex-1 items-end gap-1.5 overflow-x-auto px-2.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        <TooltipProvider delay={150} closeDelay={0} timeout={400}>
          <TopTabDraftChips
            scopedProjectKeys={scopedProjectKeys}
            excludedEnvironmentIds={excludedEnvironmentIds}
            routeDraftId={activeTabDraftId}
            onNavigateToDraft={navigateToDraft}
          />

          {model.pinnedThreads.length > 0 ? (
            <div className="flex h-full shrink-0 items-end gap-1.5" data-top-tab-pinned="">
              {model.pinnedThreads.map((thread) => {
                const ref = scopeThreadRef(thread.environmentId, thread.id);
                const key = scopedThreadKey(ref);
                const projectKey = `${thread.environmentId}:${thread.projectId}`;
                const projectIconFallbacks = projectIconFallbacksByKey.get(projectKey);
                const providerEntries = providerEntriesByEnvironment.get(thread.environmentId);
                return (
                  <TopTabThreadItem
                    key={key}
                    thread={thread}
                    project={projectByKey.get(projectKey) ?? null}
                    {...(projectIconFallbacks ? { projectIconFallbacks } : {})}
                    projectDisplayName={projectDisplayNameByKey.get(projectKey) ?? null}
                    environmentLabel={environmentLabelById.get(thread.environmentId) ?? null}
                    environmentMachine={
                      environmentMachineById.get(thread.environmentId) ?? "server"
                    }
                    environmentAvailability={environmentAvailabilityById.get(thread.environmentId)}
                    {...(providerEntries ? { providerEntryByInstanceId: providerEntries } : {})}
                    variant="pinned"
                    isActive={activeTabThreadKey === key}
                    isRouteThread={exactRouteThreadKey === key}
                    settlementSupported={serverConfigEnvironments.has(thread.environmentId)}
                    onSelect={navigateToThread}
                    onSettle={handleSettleButton}
                    onUnsettle={handleUnsettle}
                    onUnsnooze={handleUnsnooze}
                  />
                );
              })}
            </div>
          ) : null}

          {model.mode === "inbox" ? (
            <>
              {model.inboxActiveThreads.map((thread) => {
                const ref = scopeThreadRef(thread.environmentId, thread.id);
                const key = scopedThreadKey(ref);
                const projectKey = `${thread.environmentId}:${thread.projectId}`;
                const projectIconFallbacks = projectIconFallbacksByKey.get(projectKey);
                const providerEntries = providerEntriesByEnvironment.get(thread.environmentId);
                return (
                  <TopTabThreadItem
                    key={key}
                    thread={thread}
                    project={projectByKey.get(projectKey) ?? null}
                    {...(projectIconFallbacks ? { projectIconFallbacks } : {})}
                    projectDisplayName={projectDisplayNameByKey.get(projectKey) ?? null}
                    environmentLabel={environmentLabelById.get(thread.environmentId) ?? null}
                    environmentMachine={
                      environmentMachineById.get(thread.environmentId) ?? "server"
                    }
                    environmentAvailability={environmentAvailabilityById.get(thread.environmentId)}
                    {...(providerEntries ? { providerEntryByInstanceId: providerEntries } : {})}
                    variant="tab"
                    isActive={activeTabThreadKey === key}
                    isRouteThread={exactRouteThreadKey === key}
                    settlementSupported={serverConfigEnvironments.has(thread.environmentId)}
                    onSelect={navigateToThread}
                    onSettle={handleSettleButton}
                    onUnsettle={handleUnsettle}
                    onUnsnooze={handleUnsnooze}
                  />
                );
              })}
              {model.inboxWorkingThreads.map((thread) => {
                const ref = scopeThreadRef(thread.environmentId, thread.id);
                const key = scopedThreadKey(ref);
                const projectKey = `${thread.environmentId}:${thread.projectId}`;
                const projectIconFallbacks = projectIconFallbacksByKey.get(projectKey);
                const providerEntries = providerEntriesByEnvironment.get(thread.environmentId);
                return (
                  <TopTabThreadItem
                    key={key}
                    thread={thread}
                    project={projectByKey.get(projectKey) ?? null}
                    {...(projectIconFallbacks ? { projectIconFallbacks } : {})}
                    projectDisplayName={projectDisplayNameByKey.get(projectKey) ?? null}
                    environmentLabel={environmentLabelById.get(thread.environmentId) ?? null}
                    environmentMachine={
                      environmentMachineById.get(thread.environmentId) ?? "server"
                    }
                    environmentAvailability={environmentAvailabilityById.get(thread.environmentId)}
                    {...(providerEntries ? { providerEntryByInstanceId: providerEntries } : {})}
                    variant="tab"
                    isActive={activeTabThreadKey === key}
                    isRouteThread={exactRouteThreadKey === key}
                    settlementSupported={serverConfigEnvironments.has(thread.environmentId)}
                    onSelect={navigateToThread}
                    onSettle={handleSettleButton}
                    onUnsettle={handleUnsettle}
                    onUnsnooze={handleUnsnooze}
                  />
                );
              })}
            </>
          ) : (
            model.projectGroups.map((entry) => (
              <TopTabProjectGroup
                key={entry.group.projectKey}
                entry={entry}
                routeRowThreadKey={activeTabThreadKey}
                exactRouteThreadKey={exactRouteThreadKey}
                projectByKey={projectByKey}
                projectIconFallbacksByKey={projectIconFallbacksByKey}
                projectDisplayNameByKey={projectDisplayNameByKey}
                environmentLabelById={environmentLabelById}
                environmentMachineById={environmentMachineById}
                environmentAvailabilityById={environmentAvailabilityById}
                providerEntriesByEnvironment={providerEntriesByEnvironment}
                serverConfigEnvironments={serverConfigEnvironments}
                onToggleCollapse={toggleProjectFolder}
                onNewThreadInProject={startThreadInProjectFolder}
                onGroupContextMenu={handleProjectGroupContextMenu}
                onSelectThread={navigateToThread}
                onSettleThread={handleSettleButton}
                onUnsettleThread={handleUnsettle}
                onUnsnoozeThread={handleUnsnooze}
              />
            ))
          )}

          {model.transientRouteThread
            ? (() => {
                const transientThread = model.transientRouteThread.thread;
                const projectKey = `${transientThread.environmentId}:${transientThread.projectId}`;
                const projectIconFallbacks = projectIconFallbacksByKey.get(projectKey);
                const providerEntries = providerEntriesByEnvironment.get(
                  transientThread.environmentId,
                );
                return (
                  <TopTabThreadItem
                    key={threadShellKey(transientThread)}
                    thread={transientThread}
                    project={projectByKey.get(projectKey) ?? null}
                    {...(projectIconFallbacks ? { projectIconFallbacks } : {})}
                    projectDisplayName={projectDisplayNameByKey.get(projectKey) ?? null}
                    environmentLabel={
                      environmentLabelById.get(transientThread.environmentId) ?? null
                    }
                    environmentMachine={
                      environmentMachineById.get(transientThread.environmentId) ?? "server"
                    }
                    environmentAvailability={environmentAvailabilityById.get(
                      transientThread.environmentId,
                    )}
                    {...(providerEntries ? { providerEntryByInstanceId: providerEntries } : {})}
                    variant={
                      model.transientRouteThread.section === "snoozed"
                        ? "transient-snoozed"
                        : "transient-settled"
                    }
                    isActive
                    isRouteThread={exactRouteThreadKey === threadShellKey(transientThread)}
                    settlementSupported={serverConfigEnvironments.has(
                      transientThread.environmentId,
                    )}
                    onSelect={navigateToThread}
                    onSettle={handleSettleButton}
                    onUnsettle={handleUnsettle}
                    onUnsnooze={handleUnsnooze}
                  />
                );
              })()
            : null}
        </TooltipProvider>

        {/* Sticky + button right after the last thread */}
        <div className="sticky right-0 mb-1 flex h-7 shrink-0 items-center bg-gradient-to-r from-transparent via-muted/90 to-muted pl-1.5 dark:via-sidebar/90 dark:to-sidebar [-webkit-app-region:no-drag]">
          <SharedTooltipTrigger
            render={
              <button
                type="button"
                aria-label={gt`New thread`}
                data-top-tab-new-thread=""
                disabled={projects.length === 0}
                onClick={handleNewThreadClick}
                className="inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40"
              />
            }
            label={
              newThreadShortcutLabel
                ? gt`New thread (${{ shortcut: newThreadShortcutLabel }})`
                : gt`New thread`
            }
            side="bottom"
          >
            <PlusIcon className="size-3.5" />
          </SharedTooltipTrigger>
        </div>
      </div>

      <span aria-hidden className="mb-1 flex h-7 shrink-0 items-center">
        <span className="h-3.5 w-px bg-foreground/[0.12]" />
      </span>

      {/* Right fixed cluster: Undo, Settled, Settings, Update */}
      <div className="mb-1 flex h-7 shrink-0 items-center gap-0.5 [-webkit-app-region:no-drag]">
        <SidebarMenu className="w-auto flex-row items-center empty:hidden">
          <SidebarThreadUndoNotice />
        </SidebarMenu>
        <TopTabSettledMenu
          open={settledMenuOpen}
          onOpenChange={setSettledMenuOpen}
          settledThreads={visibleSettledThreads}
          settledCount={settledCount}
          hiddenSettledCount={hiddenSettledCount}
          isLoadingMoreSettled={olderSettledShelf.loading}
          snoozedThreads={snoozedThreads}
          nowIso={preciseNow}
          routeRowThreadKey={activeTabThreadKey}
          projectByKey={projectByKey}
          projectIconFallbacksByKey={projectIconFallbacksByKey}
          projectDisplayNameByKey={projectDisplayNameByKey}
          onSelectThread={navigateToThread}
          onUnsettleThread={handleUnsettle}
          onUnsnoozeThread={handleUnsnooze}
          onShowMoreSettled={() =>
            setSettledTail((current) => ({
              scopeKey: current.scopeKey,
              count: current.count + SETTLED_PAGE_COUNT,
            }))
          }
        />
        <SharedTooltipTrigger
          render={
            <button
              type="button"
              aria-label={gt`Settings`}
              data-top-tab-settings=""
              onClick={() => {
                if (settingsOpen) {
                  void closeSettings();
                } else {
                  void router.navigate({ to: "/settings" });
                }
              }}
              className={cn(
                "inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md border transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                settingsOpen
                  ? "border-border/80 bg-background text-foreground shadow-2xs"
                  : "border-transparent text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground",
              )}
            />
          }
          label={gt`Settings`}
          side="bottom"
        >
          <SettingsIcon className="size-3.5" />
        </SharedTooltipTrigger>
        <SidebarMenu className="w-auto flex-row items-center empty:hidden" data-top-tab-update="">
          <SidebarUpdatePill placement="top-bar" />
        </SidebarMenu>
      </div>
    </nav>
  );
}
