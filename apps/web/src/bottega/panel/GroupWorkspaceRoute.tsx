/**
 * [INPUT]: A group URL, live group membership and each member's own right panel.
 * [OUTPUT]: A resizable canvas with sibling conversation and tool columns.
 * [POS]: Owns group navigation, placement and focus independently of any conversation.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { filterVisibleThreadListThreads } from "@t3tools/client-runtime/state/thread-list";
import type { ScopedThreadRef, ThreadGroup } from "@t3tools/contracts";
import { Navigate } from "@tanstack/react-router";
import { type ReactNode, useLayoutEffect, useState, useSyncExternalStore } from "react";
import { useShallow } from "zustand/react/shallow";
import ChatView from "~/components/ChatView";
import { PoppedOutThreadState } from "~/components/ThreadPopoutHost";
import { useThreadPopoutStore } from "~/threadPopoutStore";
import { BackgroundThreadContext, HiddenThreadContext } from "~/components/chat/backgroundThread";
import { SidebarInset, useOptionalSidebarVisibility } from "~/components/ui/sidebar";
import { ComposerHandleContext, useComposerHandleContext } from "~/composerHandleContext";
import { selectThreadRightPanelState, useRightPanelStore } from "~/rightPanelStore";
import {
  useAllEnvironmentShellsBootstrapped,
  useDelegatedUnderParent,
  useServerConfigs,
  useVisibleThreadShells,
} from "~/state/entities";
import { environmentShell, liveShellEnvironmentIdsAtom } from "~/state/shell";
import { threadFamilies } from "~/state/threads";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import * as Option from "effect/Option";
import { buildThreadRouteParams } from "~/threadRoutes";
import { GroupMemberContext } from "./GroupMemberContext";
import { focusGroupMember, useRequestedMember, useGroupFocusTarget } from "./groupWorkspaceFocus";
import { deriveMultiColumnDeck } from "./multiColumnDeck.logic";
import {
  getMultiColumnGroupLayoutSnapshot,
  groupMemberKey,
  groupLayoutForEdit,
  groupThreadColumnKey,
  groupToolColumnKey,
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

function refOf(thread: EnvironmentThreadShell) {
  return scopeThreadRef(thread.environmentId, thread.id);
}

function GroupConversation({ thread }: { thread: EnvironmentThreadShell }) {
  const { environmentId, id: threadId } = thread;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- retain on-demand rows before the previous route releases its family
  useLayoutEffect(() => {
    const { snapshot } = appAtomRegistry.get(environmentShell.stateValueAtom(environmentId));
    if (Option.isSome(snapshot) && !snapshot.value.threads.some((row) => row.id === threadId)) {
      return threadFamilies.mount(appAtomRegistry, environmentId, threadId);
    }
  }, [environmentId, threadId]);
  return <ChatView routeKind="server" environmentId={environmentId} threadId={threadId} />;
}

export function GroupWorkspaceRoute({
  groupId,
  background,
}: {
  groupId: string;
  background: boolean;
}) {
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
  const membershipReady = ready && all.every((m) => configs.has(m.environmentId));
  const group = members.find((m) => m.group?.icon)?.group ?? members[0]?.group;
  if (!enabled || !group) {
    if (background || !membershipReady) return null;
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
        {(thread) => <GroupConversation thread={thread} />}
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
  const sidebarExpanded = useOptionalSidebarVisibility() ?? true;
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
  const memberKeys = new Set(members.map(groupMemberKey));
  const owners = new Map<string, ScopedThreadRef>();
  const visibleToolKeys: string[] = [];
  const minimizedCardIds: string[] = [];
  const needed = new Set<string>();
  for (const [index, ref] of refs.entries()) {
    const id = groupThreadColumnKey(ref);
    owners.set(id, ref);
    const panel = panels[index]!;
    if (!panel.surfaces.length || inOwnWindow.has(scopedThreadKey(ref))) continue;
    const deck = deriveMultiColumnDeck({
      surfaces: visibleToolSurfaces(ref, panel.surfaces, memberKeys),
      rightPanelOpen: panel.isOpen,
      minimizedSurfaceIds: panel.minimizedSurfaceIds ?? [],
      activeSurfaceId: panel.activeSurfaceId,
      groupMode: true,
      previewSessions: {},
      columnIdForCard: (cardId) => groupToolColumnKey(ref, cardId),
    });
    if (deck.allCards.length) needed.add(id);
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
    sidebarExpanded,
    live,
  });
  const editableLayout = ready ? layout : groupLayoutForEdit(previous, layout);
  const orderedColumnIds = layout.visibleColumnKeys;
  const { maximizedColumnId, renderedColumnIds, toggleMaximizeColumn, clearMaximize } =
    useColumnMaximize(groupId, orderedColumnIds);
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
      columnIds={renderedColumnIds}
      weightsById={layout.weightsByColumnKey}
      maximizedColumnId={maximizedColumnId}
      minimizedCardIds={minimizedCardIds}
      sortableItems={[...renderedColumnIds]}
      onDragEnd={({ active, over }) => {
        if (!over) return;
        const next = planReorderGroupLayoutColumns(
          editableLayout,
          String(active.id),
          String(over.id),
        );
        if (next) setMultiColumnGroupLayout(groupId, next);
      }}
      onCommitWeights={(weights) => updateMultiColumnGroupWeights(groupId, weights)}
      onResetWeights={() => resetMultiColumnGroupWeights(groupId, renderedColumnIds)}
      onTransitionSettled={() => setLayoutRevision((value) => value + 1)}
      shelf={
        <MultiColumnShelfFrame
          groupContext={actions.groupContext}
          dockRef={setDock}
          className="col-span-full row-start-1 -mr-1 [[data-sidebar-state=collapsed]:not([data-sidebar-drag-state=expanded])_&]:-ml-1 [[data-sidebar-drag-state=collapsed]_&]:-ml-1"
        />
      }
    >
      {members.map((thread) => {
        const ref = refOf(thread);
        const columnId = groupThreadColumnKey(ref);
        if (!needed.has(columnId)) return null;
        const ownsControls = scopedThreadKey(ref) === focusedKey;
        const member = {
          ...actions,
          thread,
          memberKeys,
          columnId,
          orderedColumnIds,
          renderedColumnIds,
          focusedColumnId,
          maximizedColumnId,
          ownsControls,
          layoutRevision,
          dock,
          focus: setFocused,
          hideColumn,
          clearMaximize,
          toggleMaximizeColumn,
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
