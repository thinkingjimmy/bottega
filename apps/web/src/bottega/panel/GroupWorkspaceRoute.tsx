/**
 * [INPUT]: A group URL, saved member references, live group membership and each member's own right panel.
 * [OUTPUT]: A resizable canvas with ordered conversations and tools, and a shared shelf for the focused thread.
 * [POS]: Owns group navigation, placement and focus independently of any conversation.
 * [PROTOCOL]: Update this header when making changes.
 */
import { RegistryContext, useAtomValue } from "@effect/atom-react";
import {
  parseScopedThreadKey,
  scopeThreadRef,
  scopedThreadKey,
} from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { filterVisibleThreadListThreads } from "@t3tools/client-runtime/state/thread-list";
import { threadFamilyRead } from "@t3tools/client-runtime/state/threads";
import { AuthPreviewOperateScope } from "@t3tools/contracts/auth";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ThreadGroup } from "@t3tools/contracts/orchestrationV2";
import { Navigate } from "@tanstack/react-router";
import * as Option from "effect/Option";
import * as Atom from "effect/reactivity/Atom";
import { T, useMessages } from "gt-react";
import { type ReactNode, use, useLayoutEffect, useState, useSyncExternalStore } from "react";
import { useShallow } from "zustand/react/shallow";
import ChatView from "~/components/ChatView";
import { agentControlledBrowserCloseConfirmation } from "~/components/ChatView.logic";
import { dockFloatingPreviewInPanel } from "~/components/preview/agentOpenedPreviews";
import { closePreviewSession } from "~/components/preview/closePreviewSession";
import { PoppedOutThreadState } from "~/components/ThreadPopoutHost";
import { useThreadPopoutStore } from "~/threadPopoutStore";
import { BackgroundThreadContext, HiddenThreadContext } from "~/components/chat/backgroundThread";
import { SidebarInset, useOptionalSidebarVisibility } from "~/components/ui/sidebar";
import { ComposerHandleContext, useComposerHandleContext } from "~/composerHandleContext";
import { readLocalApi } from "~/localApi";
import {
  previewStateAtom,
  readThreadPreviewState,
  setActivePreviewTab,
  type DesktopPreviewOverlay,
  type ThreadPreviewState,
} from "~/previewStateStore";
import {
  selectActiveRightPanelSurface,
  selectThreadRightPanelState,
  useRightPanelStore,
  type RightPanelSurface,
  type ThreadRightPanelState,
} from "~/rightPanelStore";
import {
  readThreadShell,
  useAllEnvironmentShellsBootstrapped,
  useDelegatedUnderParent,
  useServerConfigs,
  useVisibleThreadShells,
} from "~/state/entities";
import { previewEnvironment } from "~/state/preview";
import { environmentSession, sessionHasScope } from "~/state/session";
import { environmentShell, liveShellEnvironmentIdsAtom } from "~/state/shell";
import { threadFamilies } from "~/state/threads";
import { environmentServerConfigsAtom } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";
import { Button } from "~/components/ui/button";
import { Empty, EmptyTitle, EmptyHeader } from "~/components/ui/empty";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { buildThreadRouteParams } from "~/threadRoutes";
import { useUiStateStore } from "~/uiStateStore";
import { GroupMemberContext } from "./GroupMemberContext";
import { focusGroupMember, useRequestedMember, useGroupFocusTarget } from "./groupWorkspaceFocus";
import { MultiColumnClosedMenu } from "./MultiColumnClosedMenu";
import {
  canRevealMultiColumnCard,
  deriveMultiColumnDeck,
  type MultiColumnCard,
  type MultiColumnDeck,
} from "./multiColumnDeck.logic";
import {
  groupArtifactSurfaceKey,
  resolveMemberPreviewSessions,
  resolveMultiColumnGroupArtifacts,
  type MultiColumnGroupArtifactPeer,
  type MultiColumnGroupArtifactSourceActivity,
} from "./multiColumnGroupArtifacts.logic";
import type { MultiColumnGroupArtifactLookup } from "./multiColumnGroupTypes";
import {
  getMultiColumnGroupLayoutSnapshot,
  groupMemberKey,
  groupLayoutForEdit,
  groupThreadColumnKey,
  groupToolColumnKey,
  planCloseColumnFromGroupLayout,
  planHideColumnFromGroupLayout,
  planOpenGroupThreadInLayout,
  planReorderGroupLayoutColumns,
  reconcileMultiColumnGroupLayout,
  resetMultiColumnGroupWeights,
  focusedGroupColumn,
  setMultiColumnGroupLayout,
  subscribeMultiColumnGroupLayouts,
  updateMultiColumnGroupWeights,
} from "./multiColumnGroupWorkspace.logic";
import { MultiColumnShelfFrame } from "./MultiColumnTopShelf";
import {
  GroupWindowColumn,
  MultiColumnCanvas,
  useColumnMaximize,
  visibleToolSurfaces,
} from "./MultiColumnWorkspaceShell";
import { useGroupWorkspaceEnabled } from "./OpenGroupMember";
import { useGroupWorkspaceActions } from "./useGroupWorkspaceActions";
import { useColumnDropLayout, useRemovingColumn } from "./ThreadGroupDragPreview";

const EMPTY_SUPPRESSED_SURFACE_IDS: ReadonlySet<string> = new Set();

const groupPreviewStatesAtom = Atom.family((keysJson: string) => {
  const keys = JSON.parse(keysJson) as readonly string[];
  return Atom.make<Readonly<Record<string, ThreadPreviewState>>>((get) => {
    const byThreadKey: Record<string, ThreadPreviewState> = {};
    for (const key of keys) {
      byThreadKey[key] = get(previewStateAtom(key));
    }
    return byThreadKey;
  });
});

function refOf(thread: EnvironmentThreadShell) {
  return scopeThreadRef(thread.environmentId, thread.id);
}

// The initial shell can omit older settled threads. Keep their rows mounted as long as the
// group is open, even if the sidebar collapses its Settled section.
const savedMembershipAtom = Atom.family((keysJson: string) => {
  const refs = (JSON.parse(keysJson) as string[])
    .map(parseScopedThreadKey)
    .filter((ref) => ref !== null);
  return Atom.make((get) => {
    const configs = get(environmentServerConfigsAtom);
    let pending = false;
    const failed: ScopedThreadRef[] = [];
    for (const ref of refs) {
      const { environmentId, threadId } = ref;
      const shell = get(environmentShell.stateValueAtom(environmentId));
      if (
        Option.isNone(shell.snapshot) ||
        shell.removedAt.has(threadId) ||
        shell.snapshot.value.threads.some((thread) => thread.id === threadId)
      )
        continue;
      const config = configs.get(environmentId);
      if (!config) {
        if (shell.status === "live") pending = true;
        continue;
      }
      if (!config.shellThreadFamilies || !config.settings.threadGroupsEnabled) continue;
      get(threadFamilies.mountAtom(environmentId, threadId, "group"));
      const state = threadFamilyRead(get(threadFamilies.familyAtom(environmentId, threadId)));
      if (state === "pending") pending = true;
      if (state === "failed") failed.push(ref);
    }
    if (!failed.length) return pending ? "pending" : "ready";
    return failed;
  }).pipe(Atom.setIdleTTL(0));
});

export function GroupWorkspaceRoute({
  groupId,
  background,
}: {
  groupId: string;
  background: boolean;
}) {
  const requested = useRequestedMember(groupId);
  const savedKeys = useSyncExternalStore(
    subscribeMultiColumnGroupLayouts,
    () => getMultiColumnGroupLayoutSnapshot(groupId)?.knownMemberKeys,
  );
  const keys = new Set(savedKeys);
  if (requested) keys.add(requested.key);
  // Mount before reading the list. A cached response can add rows synchronously.
  const restored = useAtomValue(savedMembershipAtom(JSON.stringify([...keys].sort())));
  const shells = useVisibleThreadShells();
  const delegatedUnderParent = useDelegatedUnderParent();
  const ready = useAllEnvironmentShellsBootstrapped();
  const live = useAtomValue(liveShellEnvironmentIdsAtom);
  const configs = useServerConfigs();
  const enabled = useGroupWorkspaceEnabled();
  const focused = useGroupFocusTarget(groupId);
  const listed = filterVisibleThreadListThreads(shells, { delegatedUnderParent }).filter(
    (m) => m.archivedAt === null,
  );
  const all = listed.filter((m) => m.group?.id === groupId);
  const members = all.filter(
    (m) => configs.get(m.environmentId)?.settings.threadGroupsEnabled === true,
  );

  const membershipReady =
    ready && restored === "ready" && all.every((m) => configs.has(m.environmentId));

  const group = members.find((m) => m.group?.icon)?.group ?? members[0]?.group;
  if (!enabled || !group) {
    if (background) return null;
    if (Array.isArray(restored))
      return (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>
              <T>Could not load this thread</T>
            </EmptyTitle>
          </EmptyHeader>
          <Button
            onClick={() => {
              for (const ref of restored)
                threadFamilies.refresh(appAtomRegistry, ref.environmentId, ref.threadId);
            }}
          >
            <T>Retry</T>
          </Button>
        </Empty>
      );
    if (!membershipReady) return null;
    // A dissolved group can return to the surviving conversation the user was interacting with.
    const current = focused && listed.find((m) => groupMemberKey(m) === scopedThreadKey(focused));
    const destination = current ?? all[0];
    return destination ? (
      <Navigate
        replace
        to="/$environmentId/$threadId"
        params={buildThreadRouteParams(refOf(destination))}
      />
    ) : (
      <Navigate replace to="/" />
    );
  }
  return (
    <SidebarInset
      className="h-svh min-h-0 overflow-hidden overscroll-y-none md:h-dvh"
      inert={background}
    >
      <GroupWorkspace
        group={group}
        members={members}
        initialFocus={focused}
        ready={membershipReady}
        background={background}
        live={members.every((m) => live.has(m.environmentId))}
      >
        {(thread) => (
          <ChatView routeKind="server" environmentId={thread.environmentId} threadId={thread.id} />
        )}
      </GroupWorkspace>
    </SidebarInset>
  );
}

export function GroupWorkspace({
  group,
  members,
  initialFocus,
  ready = true,
  background,
  live,
  children,
}: {
  children: (thread: EnvironmentThreadShell) => ReactNode;
  group: ThreadGroup;
  members: readonly EnvironmentThreadShell[];
  initialFocus: ScopedThreadRef | null;
  ready?: boolean;
  background: boolean;
  live: boolean;
}) {
  const groupId = group.id;
  const registry = use(RegistryContext);
  const messages = useMessages();
  const sidebarExpanded = useOptionalSidebarVisibility() ?? true;
  const localLastVisitedAtById = useUiStateStore((state) => state.threadLastVisitedAtById);
  const previous = useSyncExternalStore(
    subscribeMultiColumnGroupLayouts,
    () => getMultiColumnGroupLayoutSnapshot(groupId),
    () => null,
  );
  const popouts = useThreadPopoutStore((state) => state.popouts);
  const inOwnWindow = new Set(popouts.map((popout) => popout.key));
  const refs = members.map(refOf);
  const panels = useRightPanelStore(
    useShallow((state) => refs.map((ref) => selectThreadRightPanelState(state.byThreadKey, ref))),
  );
  const closePreview = useAtomCommand(previewEnvironment.close, "preview close");
  const memberKeys = new Set(members.map(groupMemberKey));
  const memberInputs = refs.map((ref, index) => {
    const memberKey = scopedThreadKey(ref);
    const panel = panels[index]!;
    const surfaces =
      !panel.surfaces.length || inOwnWindow.has(memberKey)
        ? []
        : visibleToolSurfaces(ref, panel.surfaces, memberKeys);
    return { ref, memberKey, panel, surfaces };
  });
  const previewOwnerKeySet = new Set<string>();
  for (const { memberKey, surfaces } of memberInputs) {
    for (const surface of surfaces) {
      if (surface.kind !== "preview" || !surface.resourceId) continue;
      previewOwnerKeySet.add(
        surface.targetThreadRef ? scopedThreadKey(surface.targetThreadRef) : memberKey,
      );
    }
  }
  const activePreviewSessionsByThreadKey = useAtomValue(
    groupPreviewStatesAtom(JSON.stringify([...previewOwnerKeySet].sort())),
  );
  const memberByKey = new Map(members.map((member) => [groupMemberKey(member), member]));
  const getSourceThreadActivity = (
    sourceRef: ScopedThreadRef,
  ): MultiColumnGroupArtifactSourceActivity => {
    const shell = memberByKey.get(scopedThreadKey(sourceRef)) ?? readThreadShell(sourceRef);
    if (shell == null) return "unknown";
    return shell.deletedAt == null &&
      shell.archivedAt == null &&
      shell.settledAt == null &&
      shell.settledOverride !== "settled"
      ? "active"
      : "inactive";
  };
  const groupArtifacts = resolveMultiColumnGroupArtifacts({
    members: memberInputs,
    activePreviewSessionsByThreadKey,
    existingVisibleColumnKeys: new Set(previous?.visibleColumnKeys ?? []),
    existingShelvedColumnKeys: new Set((previous?.shelvedColumns ?? []).map((entry) => entry.key)),
    getSourceThreadActivity,
  });
  const resolveSuppressedSurfaceIds = (
    targetMemberKey: string,
    proposedPanel: ThreadRightPanelState,
  ): ReadonlySet<string> => {
    const livePopouts = new Set(
      useThreadPopoutStore.getState().popouts.map((popout) => popout.key),
    );
    const storeByThreadKey = useRightPanelStore.getState().byThreadKey;
    const liveInputs = refs.map((ref) => {
      const key = scopedThreadKey(ref);
      const panel =
        key === targetMemberKey
          ? proposedPanel
          : selectThreadRightPanelState(storeByThreadKey, ref);
      const surfaces =
        !panel.surfaces.length || livePopouts.has(key)
          ? []
          : visibleToolSurfaces(ref, panel.surfaces, memberKeys);
      return { ref, memberKey: key, panel, surfaces };
    });
    const livePreviewStates: Record<string, ThreadPreviewState> = {};
    for (const { memberKey: key, surfaces } of liveInputs) {
      for (const surface of surfaces) {
        if (surface.kind !== "preview" || !surface.resourceId) continue;
        const ownerKey = surface.targetThreadRef ? scopedThreadKey(surface.targetThreadRef) : key;
        if (!(ownerKey in livePreviewStates)) {
          const fromRegistry = registry.get(previewStateAtom(ownerKey));
          livePreviewStates[ownerKey] =
            Object.keys(fromRegistry.sessions).length > 0
              ? fromRegistry
              : readThreadPreviewState(surface.targetThreadRef ?? parseScopedThreadKey(ownerKey)!);
        }
      }
    }
    const latestLayout = getMultiColumnGroupLayoutSnapshot(groupId) ?? previous;
    const plan = resolveMultiColumnGroupArtifacts({
      members: liveInputs,
      activePreviewSessionsByThreadKey: livePreviewStates,
      existingVisibleColumnKeys: new Set(latestLayout?.visibleColumnKeys ?? []),
      existingShelvedColumnKeys: new Set(
        (latestLayout?.shelvedColumns ?? []).map((entry) => entry.key),
      ),
      getSourceThreadActivity,
    });
    return (
      plan.suppressedSurfaceIdsByMemberKey.get(targetMemberKey) ?? EMPTY_SUPPRESSED_SURFACE_IDS
    );
  };
  const owners = new Map<string, ScopedThreadRef>();
  const decksByMemberKey = new Map<string, MultiColumnDeck>();
  const visibleToolKeys: string[] = [];
  const retainedToolKeys: string[] = [];
  const minimizedCardIds: string[] = [];
  const needed = new Set<string>();
  for (const { ref, memberKey, panel, surfaces } of memberInputs) {
    const id = groupThreadColumnKey(ref);
    owners.set(id, ref);
    if (!surfaces.length) continue;
    const suppressedSurfaceIds = groupArtifacts.suppressedSurfaceIdsByMemberKey.get(memberKey);
    const effectiveSurfaces = suppressedSurfaceIds
      ? surfaces.filter((surface) => !suppressedSurfaceIds.has(surface.id))
      : surfaces;
    const deck = deriveMultiColumnDeck({
      surfaces: effectiveSurfaces,
      rightPanelOpen: panel.isOpen,
      minimizedSurfaceIds: panel.minimizedSurfaceIds ?? [],
      activeSurfaceId: panel.activeSurfaceId,
      groupMode: true,
      previewSessions: resolveMemberPreviewSessions(
        ref,
        effectiveSurfaces,
        activePreviewSessionsByThreadKey,
      ),
      columnIdForCard: (cardId) => groupToolColumnKey(ref, cardId),
    });
    decksByMemberKey.set(memberKey, deck);
    if (deck.allCards.length) needed.add(id);
    for (const card of deck.allCards) retainedToolKeys.push(card.id);
    for (const card of deck.visibleCards) {
      visibleToolKeys.push(card.id);
      owners.set(card.id, ref);
    }
    for (const card of deck.minimizedCards) minimizedCardIds.push(card.id);
  }
  const request = useRequestedMember(groupId);
  const layout = reconcileMultiColumnGroupLayout({
    reveal: request?.key ?? null,
    fromUngrouped: request?.fromUngrouped,
    existingLayout: previous,
    members,
    visibleToolKeys,
    retainedToolKeys,
    localLastVisitedAtById,
    sidebarExpanded,
    live,
  });
  const editableLayout = ready ? layout : groupLayoutForEdit(previous, layout);
  const orderedColumnIds = layout.visibleColumnKeys;
  const removing = useRemovingColumn(groupId);
  const previewColumns =
    removing && orderedColumnIds.length > 1
      ? orderedColumnIds.filter((id) => id !== removing)
      : orderedColumnIds;
  const requestedRef = request ? parseScopedThreadKey(request.key) : null;
  const requestedColumnId = requestedRef ? groupThreadColumnKey(requestedRef) : null;
  const { maximizedColumnId, renderedColumnIds, toggleMaximizeColumn, clearMaximize } =
    useColumnMaximize(groupId, previewColumns, undefined, {
      watchThreadKeys: [...memberKeys],
      groupMode: true,
      requestToken: request ?? null,
      requestColumnId: requestedColumnId,
    });
  const { reserved, columnIds } = useColumnDropLayout(null, groupId, renderedColumnIds);
  const [focused, setFocused] = useState(() =>
    initialFocus ? groupThreadColumnKey(initialFocus) : null,
  );
  // A pop-out owns its own commands. Keep the shared controls on an interactive column.
  const interactive = renderedColumnIds.filter(
    (id) => !inOwnWindow.has(scopedThreadKey(owners.get(id)!)),
  );
  const focusedColumnId = focusedGroupColumn(
    interactive.length ? interactive : renderedColumnIds,
    focused,
  )!;
  const focusedThreadRef = owners.get(focusedColumnId)!;
  const focusedKey = scopedThreadKey(focusedThreadRef);
  if (focused !== focusedColumnId && (ready || !request)) setFocused(focusedColumnId);
  const [dock, setDock] = useState<HTMLDivElement | null>(null);
  const [layoutRevision, setLayoutRevision] = useState(0);
  const composer = useComposerHandleContext();

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- publish focus to keyboard commands outside the group
  useLayoutEffect(() => {
    focusGroupMember(groupId, focusedKey, ready);
  }, [ready, groupId, focusedKey]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- save reconciled geometry only after the group has committed
  useLayoutEffect(() => {
    // Other environments may still be restoring their columns.
    if (ready && previous !== layout && getMultiColumnGroupLayoutSnapshot(groupId) === previous)
      setMultiColumnGroupLayout(groupId, layout);
  }, [ready, groupId, layout, previous]);

  const openGroupThreadByRef = (ref: ScopedThreadRef) => {
    const next = planOpenGroupThreadInLayout(
      getMultiColumnGroupLayoutSnapshot(groupId) ?? layout,
      ref,
    );
    if (!next.alreadyVisible) setMultiColumnGroupLayout(groupId, next.layout);
    clearMaximize();
    setFocused(groupThreadColumnKey(ref));
  };
  const actions = useGroupWorkspaceActions({
    group,
    members,
    layout,
    focusedThreadRef,
    openGroupThreadByRef,
    clearMaximize,
  });
  const groupArtifactsLookup: MultiColumnGroupArtifactLookup = {
    getEntryState: (environmentId, artifactId) => {
      const entry = groupArtifacts.canonicalByArtifactKey.get(
        `${environmentId}:artifact:${artifactId}`,
      );
      if (!entry) return null;
      const ownerDeck = decksByMemberKey.get(entry.canonical.memberKey);
      const canReveal = entry.canonical.visible
        ? true
        : entry.canonical.surfaceMinimized
          ? ownerDeck
            ? canRevealMultiColumnCard(ownerDeck, "artifact").allowed
            : true
          : true;
      return {
        visible: entry.canonical.visible,
        minimized: entry.canonical.minimized,
        canReveal,
        onFocus: () => {
          clearMaximize();
          useRightPanelStore
            .getState()
            .activateSurface(entry.canonical.memberRef, entry.canonical.surface.id);
          dockFloatingPreviewInPanel(entry.canonical.memberRef);
          setActivePreviewTab(
            entry.canonical.surface.targetThreadRef ?? entry.canonical.memberRef,
            entry.canonical.surface.resourceId,
          );
          setFocused(entry.canonical.columnKey);
        },
        onRestore: () => {
          if (!canReveal) return;
          clearMaximize();
          useRightPanelStore
            .getState()
            .restoreSurfaces(
              entry.canonical.memberRef,
              [entry.canonical.surface.id],
              entry.canonical.surface.id,
            );
          dockFloatingPreviewInPanel(entry.canonical.memberRef);
          setActivePreviewTab(
            entry.canonical.surface.targetThreadRef ?? entry.canonical.memberRef,
            entry.canonical.surface.resourceId,
          );
          setFocused(entry.canonical.columnKey);
        },
      };
    },
  };
  const focusedDeck = decksByMemberKey.get(focusedKey);
  const groupContext = {
    ...actions.groupContext,
    collapsedCardCount: focusedDeck?.collapsedWithRetained ? focusedDeck.retainedCount : 0,
    groupArtifacts: groupArtifactsLookup,
  };
  const minimizeGroupCard = (threadRef: ScopedThreadRef, card: MultiColumnCard) => {
    const entry = groupArtifacts.canonicalByColumnKey.get(card.id);
    const store = useRightPanelStore.getState();
    if (entry && entry.peers.length > 1) {
      // Minimize only currently open visible peers so collapsed sibling panels stay collapsed.
      for (const peer of entry.peers) {
        if (!peer.visible) continue;
        store.minimizeSurfaces(peer.memberRef, [peer.surface.id]);
      }
      return;
    }
    store.minimizeSurfaces(threadRef, card.surfaceIds);
  };
  const closeGroupSurface = (threadRef: ScopedThreadRef, surfaceId: string): boolean => {
    const entry = groupArtifacts.canonicalBySurfaceKey.get(
      groupArtifactSurfaceKey(scopedThreadKey(threadRef), surfaceId),
    );
    if (!entry || entry.peers.length <= 1) return false;
    const store = useRightPanelStore.getState();
    const livePeers = entry.peers.filter((peer) =>
      selectThreadRightPanelState(store.byThreadKey, peer.memberRef).surfaces.some(
        (surface) => surface.id === peer.surface.id,
      ),
    );
    if (livePeers.length === 0) return true;

    const executeClose = () => {
      const currentStore = useRightPanelStore.getState();
      const closedPeers: MultiColumnGroupArtifactPeer[] = [];
      for (const peer of livePeers) {
        const panel = selectThreadRightPanelState(currentStore.byThreadKey, peer.memberRef);
        if (!panel.surfaces.some((surface) => surface.id === peer.surface.id)) continue;
        currentStore.closeSurfaces(peer.memberRef, [peer.surface.id]);
        closedPeers.push(peer);
        const nextActive = selectActiveRightPanelSurface(
          useRightPanelStore.getState().byThreadKey,
          peer.memberRef,
        );
        if (nextActive?.kind === "preview" && nextActive.resourceId) {
          setActivePreviewTab(peer.memberRef, nextActive.resourceId);
        }
      }

      // Deduplicate by unique (preview owner, tabId) so a fork and its owner sharing one session
      // only issue one preview close request, while preserving canonical closed-view history.
      const uniqueSessions = new Map<
        string,
        { readonly peer: MultiColumnGroupArtifactPeer; readonly isCanonical: boolean }
      >();
      for (const peer of closedPeers) {
        const previewRef = peer.surface.targetThreadRef ?? peer.memberRef;
        const sessionKey = `${scopedThreadKey(previewRef)}\0${peer.surface.resourceId}`;
        const isCanonical = peer.columnKey === entry.canonical.columnKey;
        const existing = uniqueSessions.get(sessionKey);
        if (!existing || isCanonical) {
          uniqueSessions.set(sessionKey, { peer, isCanonical });
        }
      }
      const releaseOrder = [...uniqueSessions.values()].toSorted(
        (left, right) => Number(left.isCanonical) - Number(right.isCanonical),
      );
      for (const { peer, isCanonical } of releaseOrder) {
        const previewRef = peer.surface.targetThreadRef ?? peer.memberRef;
        if (
          sessionHasScope(
            registry.get(environmentSession.sessionStateAtom(previewRef.environmentId)),
            AuthPreviewOperateScope,
          )
        ) {
          const snapshot =
            activePreviewSessionsByThreadKey[scopedThreadKey(previewRef)]?.sessions[
              peer.surface.resourceId
            ] ??
            readThreadPreviewState(previewRef).sessions[peer.surface.resourceId] ??
            null;
          void closePreviewSession({
            closePreview,
            snapshot,
            tabId: peer.surface.resourceId,
            threadRef: previewRef,
            panelHostThreadRef: peer.surface.targetThreadRef ? peer.memberRef : undefined,
            rememberClosed: isCanonical,
          });
        }
      }
    };

    const desktopOverlayByTabId: Record<string, DesktopPreviewOverlay> = {};
    const surfacesToConfirm: RightPanelSurface[] = [];
    const seenConfirmSessionKeys = new Set<string>();
    for (const peer of livePeers) {
      const previewRef = peer.surface.targetThreadRef ?? peer.memberRef;
      const sessionKey = `${scopedThreadKey(previewRef)}\0${peer.surface.resourceId}`;
      if (seenConfirmSessionKeys.has(sessionKey)) continue;
      seenConfirmSessionKeys.add(sessionKey);
      const overlay =
        activePreviewSessionsByThreadKey[scopedThreadKey(previewRef)]?.desktopByTabId[
          peer.surface.resourceId
        ] ?? readThreadPreviewState(previewRef).desktopByTabId[peer.surface.resourceId];
      if (overlay) {
        desktopOverlayByTabId[peer.surface.resourceId] = overlay;
      }
      surfacesToConfirm.push(peer.surface);
    }
    const confirmation = agentControlledBrowserCloseConfirmation(
      surfacesToConfirm,
      desktopOverlayByTabId,
      messages,
    );
    if (!confirmation) {
      executeClose();
      return true;
    }
    const localApi = readLocalApi();
    if (!localApi) return true;
    void localApi.dialogs.confirm(confirmation, { variant: "destructive" }).then(
      (confirmed) => {
        if (confirmed) executeClose();
      },
      () => undefined,
    );
    return true;
  };
  const isVisibleDuplicateSurface = (threadRef: ScopedThreadRef, surfaceId: string): boolean => {
    const memberKey = scopedThreadKey(threadRef);
    const entry = groupArtifacts.canonicalBySurfaceKey.get(
      groupArtifactSurfaceKey(memberKey, surfaceId),
    );
    return (
      entry !== undefined &&
      entry.canonical.visible &&
      (entry.canonical.memberKey !== memberKey || entry.canonical.surface.id !== surfaceId)
    );
  };
  const reorder = (from: string, to: string) => {
    const next = planReorderGroupLayoutColumns(editableLayout, from, to);
    if (next) setMultiColumnGroupLayout(groupId, next);
  };
  const hideColumn = (id: string) => {
    if (orderedColumnIds.length <= 1) return;
    const next = planHideColumnFromGroupLayout(editableLayout, id);
    if (!next) return;
    // Explicitly hiding a deep-linked conversation consumes its pending reveal.
    if (request && request.key === scopedThreadKey(owners.get(id)!))
      focusGroupMember(groupId, focusedKey);
    clearMaximize();
    setMultiColumnGroupLayout(groupId, next);
  };
  const closeColumn = (id: string) => {
    if (orderedColumnIds.length <= 1) return;
    const next = planCloseColumnFromGroupLayout(editableLayout, id);
    if (!next) return;
    if (request && request.key === scopedThreadKey(owners.get(id)!))
      focusGroupMember(groupId, focusedKey);
    clearMaximize();
    setMultiColumnGroupLayout(groupId, next);
  };

  // Keep visited chats mounted for drafts and scroll position without loading every group member.
  const [mounted, setMounted] = useState<ReadonlySet<string>>(() => new Set());
  for (const id of orderedColumnIds) needed.add(groupThreadColumnKey(owners.get(id)!));
  for (const id of mounted) if (owners.has(id)) needed.add(id);
  if (needed.size !== mounted.size || [...needed].some((id) => !mounted.has(id)))
    setMounted(needed);
  return (
    <MultiColumnCanvas
      groupId={groupId}
      scope={`group:${groupId}`}
      cardsActive
      shelfActive
      groupActions={actions}
      removingColumn={removing !== null}
      columnIds={columnIds}
      reserved={reserved}
      weightsById={layout.weightsByColumnKey}
      maximizedColumnId={maximizedColumnId}
      minimizedCardIds={minimizedCardIds}
      onReorder={reorder}
      onCommitWeights={(weights) => updateMultiColumnGroupWeights(groupId, weights)}
      onResetWeights={() => resetMultiColumnGroupWeights(groupId, renderedColumnIds)}
      onTransitionSettled={() => setLayoutRevision((value) => value + 1)}
      shelf={
        <MultiColumnShelfFrame
          groupContext={groupContext}
          dockRef={setDock}
          trailingControls={
            interactive.length === 0 ? (
              <MultiColumnClosedMenu
                threadRef={focusedThreadRef}
                groupContext={groupContext}
                previewSessions={{}}
                onBeforeReopen={clearMaximize}
                onReopenTerminal={groupContext.onAddTerminalForThread}
              />
            ) : undefined
          }
          className="col-span-full row-start-1 -mr-1 [[data-sidebar-state=collapsed]:not([data-sidebar-drag-state=expanded])_&]:-ml-1 [[data-sidebar-drag-state=collapsed]_&]:-ml-1"
        />
      }
    >
      {members.map((thread) => {
        const ref = refOf(thread);
        const memberKey = scopedThreadKey(ref);
        const columnId = groupThreadColumnKey(ref);
        if (!needed.has(columnId)) return null;
        const ownsControls = memberKey === focusedKey;
        const member = {
          ...actions,
          groupContext,
          thread,
          memberKeys,
          suppressedSurfaceIds:
            groupArtifacts.suppressedSurfaceIdsByMemberKey.get(memberKey) ??
            EMPTY_SUPPRESSED_SURFACE_IDS,
          columnId,
          orderedColumnIds: previewColumns,
          renderedColumnIds: columnIds,
          focusedColumnId,
          maximizedColumnId,
          ownsControls,
          layoutRevision,
          dock,
          focus: setFocused,
          hideColumn,
          closeColumn,
          clearMaximize,
          toggleMaximizeColumn,
          minimizeGroupCard,
          closeGroupSurface,
          isVisibleDuplicateSurface,
          resolveSuppressedSurfaceIds,
        };
        if (inOwnWindow.has(scopedThreadKey(ref)))
          return (
            <GroupWindowColumn key={columnId} member={member}>
              <PoppedOutThreadState threadRef={ref} />
            </GroupWindowColumn>
          );
        return (
          <GroupMemberContext key={columnId} value={member}>
            <BackgroundThreadContext value={background || !ownsControls}>
              <HiddenThreadContext value={background}>
                <ComposerHandleContext value={ownsControls ? composer : null}>
                  {children(thread)}
                </ComposerHandleContext>
              </HiddenThreadContext>
            </BackgroundThreadContext>
          </GroupMemberContext>
        );
      })}
    </MultiColumnCanvas>
  );
}
