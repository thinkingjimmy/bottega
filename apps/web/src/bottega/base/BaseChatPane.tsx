/**
 * [INPUT]: Base table identity, owning project, creation thread metadata, adjacent Base route navigation, and live thread shells.
 * [OUTPUT]: The third-column Base conversation pane with title dropdown switcher, locked-project new thread view, pop-out guard, and workbench card routing.
 * [POS]: Mounted beside Base inside AppPage when the table's conversation column is open.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { resolveThreadActivityTimestamp } from "@t3tools/client-runtime/state/thread-sort";
import type { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { BOTTEGA_BASE_APP_ID } from "@t3tools/contracts/bottega";
import { useNavigate } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import {
  CheckIcon,
  ChevronDownIcon,
  MessageSquareIcon,
  PlusIcon,
  SquarePenIcon,
  XIcon,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import ChatView from "~/components/ChatView";
import { PoppedOutThreadState } from "~/components/ThreadPopoutHost";
import { BackgroundThreadContext } from "~/components/chat/backgroundThread";
import type { ChatComposerHandle } from "~/components/chat/ChatComposer";
import { RelativeTimeLabel } from "~/components/sidebar/SidebarThreadRow";
import { Button } from "~/components/ui/button";
import {
  Menu,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuPopup,
  MenuSeparator,
  MenuTrigger,
} from "~/components/ui/menu";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";
import { ComposerHandleContext } from "~/composerHandleContext";
import { useComposerDraftStore, type DraftId } from "~/composerDraftStore";
import { readThreadShell, useQuietThreadShells } from "~/state/entities";
import { primaryEnvironmentIdAtom } from "~/state/primaryEnvironment";
import { useThreadPopout } from "~/threadPopoutStore";
import {
  SpaceWorkbenchCardTargetContext,
  type SpaceWorkbenchCardTarget,
} from "../space/spaceWorkbenchContext";
import { provisionBaseTableDraft, useBaseChatStore } from "./baseChatStore";
import {
  baseTableDraftLogicalKey,
  baseTableScopeKey,
  DEFAULT_BASE_TABLE_CHAT_STATE,
  isThreadShellSettled,
  resolveBaseTableThreads,
  type StableBaseTableIdentity,
} from "./baseChatStore.logic";

export function BaseChatPane({
  environmentId,
  projectId,
  tableName,
  tableId,
  createdByThreadId,
  focusSignal,
  presentation = "split",
  onClose,
  onOpenBaseRoute,
}: {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly tableName: string;
  readonly tableId: string;
  readonly createdByThreadId?: ThreadId | undefined;
  readonly focusSignal: number;
  readonly presentation?: "split" | "overlay";
  readonly onClose?: (() => void) | undefined;
  readonly onOpenBaseRoute?: ((route: string) => void) | undefined;
}) {
  const gt = useGT();
  const navigate = useNavigate();
  const primaryEnvironmentId = useAtomValue(primaryEnvironmentIdAtom);
  const identity: StableBaseTableIdentity = { tableName, tableId };
  const tableKey = baseTableScopeKey(environmentId, projectId, identity);
  const draftLogicalKey = baseTableDraftLogicalKey(environmentId, projectId, identity);
  const shells = useQuietThreadShells();
  const tableState = useBaseChatStore(
    (store) => store.byTable[tableKey] ?? DEFAULT_BASE_TABLE_CHAT_STATE,
  );
  const selectionVersion = useBaseChatStore(
    (store) => store.selectionVersionByTable[tableKey] ?? 0,
  );
  const selectNew = useBaseChatStore((store) => store.selectNew);
  const selectThread = useBaseChatStore((store) => store.selectThread);
  const adoptLaunchedThread = useBaseChatStore((store) => store.adoptLaunchedThread);
  const composerRef = useRef<ChatComposerHandle | null>(null);
  const [launchedThreadId, setLaunchedThreadId] = useState<ThreadId | null>(null);

  const { activeThreads, settledThreads, selection } = resolveBaseTableThreads({
    environmentId,
    projectId,
    tableName,
    tableId,
    createdByThreadId,
    shells,
    state: tableState,
  });

  const activeThread = selection.kind === "thread" ? selection.thread : null;
  const launchedThreadShell =
    launchedThreadId !== null
      ? (shells.find(
          (shell) => shell.environmentId === environmentId && shell.id === launchedThreadId,
        ) ?? readThreadShell(scopeThreadRef(environmentId, launchedThreadId)))
      : null;

  // Retire the pre-shell launch handoff as soon as the thread shell arrives so later settle, archive,
  // or delete restores New thread cleanly instead of falling back to the retired launch ID.
  if (launchedThreadId !== null && launchedThreadShell !== null) {
    setLaunchedThreadId(null);
  }

  // Keep a freshly launched thread mounted in server mode only during the tick before its shell arrives.
  const pendingServerThreadId =
    tableState.mode === "thread" &&
    tableState.threadId !== null &&
    tableState.threadId === launchedThreadId &&
    launchedThreadShell === null
      ? launchedThreadId
      : null;
  const activeThreadId = pendingServerThreadId ?? activeThread?.id ?? null;
  const activeThreadRef = activeThreadId ? scopeThreadRef(environmentId, activeThreadId) : null;
  const activeThreadPoppedOut = useThreadPopout(activeThreadRef) !== undefined;

  const mappedDraftId = useComposerDraftStore(
    (store) => store.logicalProjectDraftThreadKeyByLogicalProjectKey[draftLogicalKey] ?? null,
  );
  const mappedDraft = useComposerDraftStore((store) =>
    mappedDraftId ? (store.draftThreadsByThreadKey[mappedDraftId] ?? null) : null,
  );
  // Keep the mapped draft mounted while promotedTo is set during an in-flight launch so a failure
  // restores the same draft with its table mapping intact instead of provisioning a duplicate.
  const usableDraft =
    mappedDraftId &&
    mappedDraft &&
    mappedDraft.environmentId === environmentId &&
    mappedDraft.projectId === projectId &&
    readThreadShell(scopeThreadRef(mappedDraft.environmentId, mappedDraft.threadId)) === null
      ? { draftId: mappedDraftId as DraftId, threadId: mappedDraft.threadId }
      : null;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Ensures an isolated draft session exists in the store whenever the Base pane shows New thread.
  useEffect(() => {
    if (activeThreadId !== null || usableDraft !== null) return;
    provisionBaseTableDraft(environmentId, projectId, { tableName, tableId });
  }, [activeThreadId, environmentId, projectId, tableId, tableName, usableDraft]);

  const activeViewKey = activeThreadId
    ? `${environmentId}:${activeThreadId}`
    : usableDraft
      ? `${environmentId}:${usableDraft.threadId}`
      : null;

  const focusRequestKey = activeViewKey ? `${activeViewKey}:${focusSignal}` : null;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Focuses the embedded composer when opening the third column or switching conversations.
  useEffect(() => {
    if (!focusRequestKey) return;
    const frame = window.requestAnimationFrame(() => {
      composerRef.current?.focusAtEnd();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [focusRequestKey]);

  const handleStartNew = () => {
    setLaunchedThreadId(null);
    provisionBaseTableDraft(environmentId, projectId, identity);
    selectNew(tableKey);
  };

  const handleThreadCreated = (threadId: ThreadId) => {
    if (adoptLaunchedThread(tableKey, threadId, selectionVersion)) {
      setLaunchedThreadId(threadId);
    }
  };

  const workbenchCardTarget: SpaceWorkbenchCardTarget = {
    openBase: ({ projectId: targetProjectId, route: targetRoute }) => {
      if (targetProjectId === projectId && onOpenBaseRoute) {
        onOpenBaseRoute(targetRoute);
        return;
      }
      void navigate({
        to: "/apps/$projectId/$appId",
        params: { projectId: targetProjectId, appId: BOTTEGA_BASE_APP_ID },
        search: {
          route: targetRoute,
          ...(environmentId === primaryEnvironmentId ? {} : { environmentId }),
        },
      });
    },
    openArtifact: ({ artifactId }) => {
      void navigate({
        to: "/apps/space/artifact/$artifactId",
        params: { artifactId },
        search: environmentId === primaryEnvironmentId ? {} : { environmentId },
      });
    },
  };

  const isNewThread = activeThreadId === null;
  const headerTitle =
    activeThreadId !== null ? activeThread?.title || gt`Conversation` : gt`New thread`;

  const isOverlay = presentation === "overlay";

  return (
    <aside
      data-side-chat-pane=""
      data-base-chat-pane={tableName}
      data-base-chat-presentation={presentation}
      aria-label={gt`Conversation`}
      className={
        isOverlay
          ? "absolute inset-0 z-30 flex min-h-0 min-w-0 flex-col bg-background"
          : "flex min-h-0 min-w-0 shrink-0 flex-col border-s border-border bg-background w-[380px] xl:w-[420px]"
      }
    >
      <div
        className={`flex h-[var(--workspace-topbar-height)] min-h-[var(--workspace-topbar-height)] shrink-0 items-center justify-between gap-2 border-b border-border/70 pl-2 ${
          onClose ? "pr-2" : "pr-11"
        }`}
      >
        <Menu>
          <MenuTrigger
            render={
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-label={gt`Switch conversation`}
                className="min-w-0 max-w-full justify-start"
              />
            }
          >
            {isNewThread ? (
              <SquarePenIcon
                aria-hidden="true"
                className="size-3.5 shrink-0 text-muted-foreground"
              />
            ) : (
              <MessageSquareIcon
                aria-hidden="true"
                className="size-3.5 shrink-0 text-muted-foreground"
              />
            )}
            <span className="min-w-0 truncate">{headerTitle}</span>
            <ChevronDownIcon
              aria-hidden="true"
              className="size-3.5 shrink-0 text-muted-foreground"
            />
          </MenuTrigger>
          <MenuPopup align="start" className="w-80 max-w-[calc(100vw-2rem)]">
            <MenuItem onClick={handleStartNew} className="justify-between">
              <span className="flex min-w-0 items-center gap-2 font-medium">
                <PlusIcon aria-hidden="true" className="size-4 shrink-0" />
                <span className="truncate">
                  <T>New thread</T>
                </span>
              </span>
              {isNewThread ? (
                <CheckIcon aria-hidden="true" className="size-3.5 shrink-0 text-foreground" />
              ) : null}
            </MenuItem>

            {activeThreads.length > 0 ? (
              <>
                <MenuSeparator />
                <MenuGroup>
                  <MenuGroupLabel>
                    <T>Active</T>
                  </MenuGroupLabel>
                  {activeThreads.map((thread) => {
                    const selected = activeThreadId === thread.id;
                    return (
                      <MenuItem
                        key={thread.id}
                        onClick={() => {
                          setLaunchedThreadId(null);
                          selectThread(tableKey, thread.id, { explicitSettled: false });
                        }}
                        className="justify-between"
                      >
                        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                          <span className="truncate text-sm text-foreground">
                            {thread.title || gt`Conversation`}
                          </span>
                          <span className="text-xs text-muted-foreground">
                            <RelativeTimeLabel timestamp={resolveThreadActivityTimestamp(thread)} />
                          </span>
                        </span>
                        {selected ? (
                          <CheckIcon
                            aria-hidden="true"
                            className="size-3.5 shrink-0 text-foreground"
                          />
                        ) : null}
                      </MenuItem>
                    );
                  })}
                </MenuGroup>
              </>
            ) : null}

            {settledThreads.length > 0 ? (
              <>
                <MenuSeparator />
                <MenuGroup>
                  <MenuGroupLabel>
                    <T>Settled</T>
                  </MenuGroupLabel>
                  {settledThreads.map((thread) => {
                    const selected = activeThreadId === thread.id;
                    const settled = isThreadShellSettled(thread);
                    return (
                      <MenuItem
                        key={thread.id}
                        onClick={() => {
                          setLaunchedThreadId(null);
                          selectThread(tableKey, thread.id, { explicitSettled: settled });
                        }}
                        className="justify-between"
                      >
                        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                          <span className="truncate text-sm text-muted-foreground">
                            {thread.title || gt`Conversation`}
                          </span>
                          <span className="text-xs text-muted-foreground">
                            <RelativeTimeLabel timestamp={resolveThreadActivityTimestamp(thread)} />
                          </span>
                        </span>
                        {selected ? (
                          <CheckIcon
                            aria-hidden="true"
                            className="size-3.5 shrink-0 text-foreground"
                          />
                        ) : null}
                      </MenuItem>
                    );
                  })}
                </MenuGroup>
              </>
            ) : null}
          </MenuPopup>
        </Menu>

        {!isNewThread || onClose ? (
          <div className="flex shrink-0 items-center gap-1.5">
            {!isNewThread ? (
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="ghost-muted"
                      aria-label={gt`New thread`}
                      onClick={handleStartNew}
                    />
                  }
                >
                  <PlusIcon className="size-4" />
                </TooltipTrigger>
                <TooltipPopup side="bottom">
                  <T>New thread</T>
                </TooltipPopup>
              </Tooltip>
            ) : null}
            {!isNewThread ? <span aria-hidden="true" className="h-3.5 w-px bg-border" /> : null}
            {onClose ? (
              <Button
                type="button"
                size="icon-xs"
                variant="ghost-muted"
                aria-label={gt`Hide conversation`}
                onClick={onClose}
              >
                <XIcon className="size-4" />
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <SpaceWorkbenchCardTargetContext value={workbenchCardTarget}>
          <BackgroundThreadContext value>
            <ComposerHandleContext value={composerRef}>
              {activeThreadRef && activeThreadPoppedOut ? (
                <PoppedOutThreadState threadRef={activeThreadRef} />
              ) : activeThreadId ? (
                <ChatView
                  key={`${environmentId}:${activeThreadId}`}
                  environmentId={environmentId}
                  threadId={activeThreadId}
                  routeKind="server"
                  embedded={{
                    hostRef: scopeThreadRef(environmentId, activeThreadId),
                  }}
                />
              ) : usableDraft ? (
                <ChatView
                  key={`${environmentId}:${usableDraft.threadId}`}
                  environmentId={environmentId}
                  threadId={usableDraft.threadId}
                  draftId={usableDraft.draftId}
                  routeKind="draft"
                  embedded={{
                    hostRef: scopeThreadRef(environmentId, usableDraft.threadId),
                    lockProject: true,
                    baseChat: {
                      tableName,
                      tableId,
                      onThreadCreated: handleThreadCreated,
                    },
                  }}
                />
              ) : null}
            </ComposerHandleContext>
          </BackgroundThreadContext>
        </SpaceWorkbenchCardTargetContext>
      </div>
    </aside>
  );
}
