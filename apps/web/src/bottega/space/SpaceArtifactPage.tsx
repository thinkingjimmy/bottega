/**
 * [INPUT]: Open Artifact ID, environment ID, entry source (Space vs sidebar), and live Open Artifact events.
 * [OUTPUT]: Symmetric Space workbench with a single-or-multi-tab creation pane and an on-demand right-hand Chat pane.
 * [POS]: Mounted at /apps/space/artifact/$artifactId for both Space-launched and sidebar-pinned artifacts.
 * [PROTOCOL]: Update this header when making changes.
 */

import { RegistryContext, useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import {
  AuthOrchestrationReadScope,
  AuthPreviewOperateScope,
  BOTTEGA_BASE_APP_ID,
  ThreadId,
  type EnvironmentId,
  type OpenArtifactChanged,
  type OpenArtifactId,
  type OpenArtifactSummary,
  type OpenArtifactThreadState,
  type OpenArtifactTypeId,
  type ProjectId,
} from "@t3tools/contracts";
import { Link, useNavigate } from "@tanstack/react-router";
import { Atom } from "effect/reactivity";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { T, useGT } from "gt-react";
import {
  ChevronLeftIcon,
  EllipsisIcon,
  PencilIcon,
  PinIcon,
  PinOffIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react";
import { useContext, useEffect, useEffectEvent, useRef, useState } from "react";
import { usePreviewAvailable } from "~/browser/previewRuntime";
import { WorkspacePageHeader } from "~/components/WorkspacePageHeader";
import { PreviewView } from "~/components/preview/PreviewView";
import { Button } from "~/components/ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "~/components/ui/menu";
import { SidebarInset } from "~/components/ui/sidebar";
import { toastManager } from "~/components/ui/toast";
import { isElectron } from "~/env";
import { cn } from "~/lib/utils";
import { applyPreviewServerSnapshot } from "~/previewStateStore";
import { primaryEnvironmentIdAtom } from "~/state/primaryEnvironment";
import { useQuietThreadShell } from "~/state/entities";
import { previewEnvironment } from "~/state/preview";
import { useEnvironmentScope } from "~/state/session";
import { AppView } from "../apps/AppPage";
import {
  deleteOpenArtifact,
  openArtifactChanges,
  openOpenArtifact,
  resolveOpenArtifactChat,
  restoreOpenArtifact,
  runAppCommand,
  updateOpenArtifact,
} from "../apps/appRpc";
import {
  resolveDesktopArtifactBridgeRequest,
  setSpaceArtifactBridgeThreadState,
  type SpaceDesktopCommentNeedsChatDetail,
} from "../artifacts/artifactWebviewBridge";
import { artifactPreviewRuntime } from "../artifacts/openArtifactPreview";
import { RenameItemDialog } from "./RenameItemDialog";
import { SpaceAskAgentControl } from "./SpaceAskAgentControl";
import { SpaceChatPane } from "./SpaceChatPane";
import { SpaceTypeIcon } from "./spaceTypes";
import {
  SpaceWorkbenchCardTargetContext,
  type SpaceWorkbenchCardTarget,
} from "./spaceWorkbenchContext";

// Match AppPage's pinned-Base rule: hide the top bar on desktop when opened directly from
// a pinned sidebar item with a single creation, while keeping it visible on mobile, collapsed sidebar, or WCO.
const PINNED_ARTIFACT_PAGE_HEADER_CLASS =
  "md:[[data-workspace-frame=card]:not([data-workspace-top-tabs=true])[data-sidebar-state=expanded]:not([data-sidebar-drag-state=collapsed])_&]:hidden md:[[data-workspace-frame=card]:not([data-workspace-top-tabs=true])[data-sidebar-drag-state=expanded]_&]:hidden wco:flex!";

const IDLE_OPEN_ARTIFACT_CHANGE = Atom.make<AsyncResult.AsyncResult<OpenArtifactChanged, unknown>>(
  AsyncResult.initial(),
);

type SpaceArtifactTab = {
  readonly id: string;
  readonly kind: "artifact";
  readonly artifactId: typeof OpenArtifactId.Type;
  readonly title: string;
  readonly type: OpenArtifactTypeId;
  readonly summary: OpenArtifactSummary | null;
  readonly previewTabId: string | null;
  readonly error: string | null;
};

type SpaceBaseTab = {
  readonly id: string;
  readonly kind: "base";
  readonly projectId: ProjectId;
  readonly route: string;
  readonly title: string;
};

type SpaceWorkbenchTab = SpaceArtifactTab | SpaceBaseTab;

type PendingArtifactFeedback =
  | { readonly kind: "server"; readonly pendingRequestId: string }
  | { readonly kind: "desktop"; readonly tabId: string; readonly replayId: string };

function discardPendingFeedback(current: PendingArtifactFeedback | null): void {
  if (current?.kind === "desktop") {
    resolveDesktopArtifactBridgeRequest(current.tabId, current.replayId, "discard");
  }
}

function artifactTabKey(artifactId: typeof OpenArtifactId.Type): string {
  return `artifact:${artifactId}`;
}

function baseTabKey(projectId: ProjectId, route: string): string {
  return `base:${projectId}:${route}`;
}

export function SpaceArtifactPage({
  artifactId,
  environmentId: requestedEnvironmentId,
  fromSpace = false,
}: {
  artifactId: typeof OpenArtifactId.Type;
  environmentId?: EnvironmentId | undefined;
  fromSpace?: boolean;
}) {
  const primaryEnvironmentId = useAtomValue(primaryEnvironmentIdAtom);
  const environmentId = requestedEnvironmentId ?? primaryEnvironmentId;
  return (
    <SpaceArtifactWorkbench
      key={environmentId ?? ""}
      artifactId={artifactId}
      environmentId={environmentId}
      fromSpace={fromSpace}
    />
  );
}

function SpaceArtifactTabPane({
  tab,
  environmentId,
  visible,
  onOpened,
  onError,
}: {
  readonly tab: SpaceArtifactTab;
  readonly environmentId: EnvironmentId | null;
  readonly visible: boolean;
  readonly onOpened: (
    artifactId: typeof OpenArtifactId.Type,
    summary: OpenArtifactSummary,
    previewTabId: string,
  ) => void;
  readonly onError: (artifactId: typeof OpenArtifactId.Type, message: string) => void;
}) {
  const gt = useGT();
  const registry = useContext(RegistryContext);
  const syntheticThreadId = ThreadId.make(`space-artifact-${tab.artifactId}`);
  const threadRef = environmentId ? scopeThreadRef(environmentId, syntheticThreadId) : null;
  const previewAvailable = usePreviewAvailable(environmentId);
  const canOperatePreview = useEnvironmentScope(environmentId, AuthPreviewOperateScope);
  const canReadLibrary = useEnvironmentScope(environmentId, AuthOrchestrationReadScope);
  const canOpenArtifact = canOperatePreview && canReadLibrary;

  const reportOpened = useEffectEvent(onOpened);
  const reportError = useEffectEvent(onError);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Boots the server preview session for this artifact tab and always closes it on unmount or late cancellation.
  useEffect(() => {
    if (!environmentId || !canOpenArtifact) return;
    let cancelled = false;
    let openedPreviewTabId: string | null = null;
    const closePreview = (previewTabId: string) => {
      void runAtomCommand(
        registry,
        previewEnvironment.close,
        {
          environmentId,
          input: {
            threadId: ThreadId.make(`space-artifact-${tab.artifactId}`),
            tabId: previewTabId,
          },
        },
        { reportFailure: false },
      );
    };
    void runAppCommand(registry, openOpenArtifact, {
      environmentId,
      input: {
        id: tab.artifactId,
        runtime: artifactPreviewRuntime(environmentId),
      },
    })
      .then((opened) => {
        if (cancelled) {
          closePreview(opened.preview.tabId);
          return;
        }
        openedPreviewTabId = opened.preview.tabId;
        const ref = scopeThreadRef(
          environmentId,
          ThreadId.make(`space-artifact-${tab.artifactId}`),
        );
        applyPreviewServerSnapshot(ref, opened.preview);
        reportOpened(tab.artifactId, opened.artifact, opened.preview.tabId);
      })
      .catch((cause) => {
        if (cancelled) return;
        reportError(
          tab.artifactId,
          cause instanceof Error && cause.message.trim()
            ? cause.message
            : gt`Could not open this artifact.`,
        );
      });
    return () => {
      cancelled = true;
      if (openedPreviewTabId) {
        closePreview(openedPreviewTabId);
      }
    };
  }, [canOpenArtifact, environmentId, gt, registry, tab.artifactId]);

  if (tab.error) {
    return (
      <div
        className={cn(
          "grid min-h-0 flex-1 place-items-center p-6 text-center",
          !visible && "hidden",
        )}
      >
        <div className="space-y-2">
          <p role="alert" className="text-sm text-muted-foreground">
            {tab.error}
          </p>
          <Button size="sm" variant="outline" render={<Link to="/apps/space" />}>
            <T>Back to Space</T>
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div
      data-space-tab-pane={tab.id}
      className={cn("flex min-h-0 min-w-0 flex-1 flex-col", !visible && "hidden")}
    >
      {!previewAvailable || !canOpenArtifact ? (
        <div className="grid min-h-0 flex-1 place-items-center p-6 text-center text-sm text-muted-foreground">
          <T>This preview is not available in this session.</T>
        </div>
      ) : threadRef && tab.previewTabId ? (
        <PreviewView threadRef={threadRef} tabId={tab.previewTabId} visible={visible} />
      ) : (
        <div className="grid min-h-0 flex-1 place-items-center p-6 text-center text-sm text-muted-foreground">
          <T>Opening artifact…</T>
        </div>
      )}
    </div>
  );
}

function SpaceArtifactWorkbench({
  artifactId,
  environmentId,
  fromSpace,
}: {
  artifactId: typeof OpenArtifactId.Type;
  environmentId: EnvironmentId | null;
  fromSpace: boolean;
}) {
  const gt = useGT();
  const registry = useContext(RegistryContext);
  const navigate = useNavigate();

  const initialTabId = artifactTabKey(artifactId);
  const [tabs, setTabs] = useState<ReadonlyArray<SpaceWorkbenchTab>>(() => [
    {
      id: initialTabId,
      kind: "artifact",
      artifactId,
      title: "",
      type: "design",
      summary: null,
      previewTabId: null,
      error: null,
    },
  ]);
  const [activeTabId, setActiveTabId] = useState<string>(initialTabId);
  const [chatThreadId, setChatThreadId] = useState<ThreadId | null>(null);
  const [chatFocusSignal, setChatFocusSignal] = useState(0);
  const [askPopoverOpen, setAskPopoverOpen] = useState(false);
  const [pendingFeedback, setPendingFeedback] = useState<PendingArtifactFeedback | null>(null);
  const [resolvingChat, setResolvingChat] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const syncedUrlArtifactIdRef = useRef<typeof OpenArtifactId.Type>(artifactId);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Resets the workbench when navigating externally to a different artifact while preserving multi-tab state on internal URL sync.
  useEffect(() => {
    if (artifactId === syncedUrlArtifactIdRef.current) return;
    syncedUrlArtifactIdRef.current = artifactId;
    const nextTabId = artifactTabKey(artifactId);
    setTabs([
      {
        id: nextTabId,
        kind: "artifact",
        artifactId,
        title: "",
        type: "design",
        summary: null,
        previewTabId: null,
        error: null,
      },
    ]);
    setActiveTabId(nextTabId);
    setChatThreadId(null);
    setAskPopoverOpen(false);
    setPendingFeedback((previous) => {
      discardPendingFeedback(previous);
      return null;
    });
  }, [artifactId]);

  const activeTab = tabs.find((tab) => tab.id === activeTabId) ?? tabs[0]!;
  const activeArtifactTab = activeTab.kind === "artifact" ? activeTab : null;
  const activeArtifact = activeArtifactTab?.summary ?? null;
  const activeOwnerShell = useQuietThreadShell(
    environmentId && activeArtifact?.threadId
      ? scopeThreadRef(environmentId, activeArtifact.threadId)
      : null,
  );
  const liveThreadState: OpenArtifactThreadState = activeOwnerShell
    ? activeOwnerShell.deletedAt != null
      ? "none"
      : activeOwnerShell.archivedAt != null
        ? "archived"
        : activeOwnerShell.settledAt != null || activeOwnerShell.settledOverride === "settled"
          ? "settled"
          : "active"
    : (activeArtifact?.threadState ?? "none");
  const liveThreadId = liveThreadState === "none" ? null : (activeArtifact?.threadId ?? null);
  const liveThreadTitle =
    liveThreadState === "none"
      ? null
      : (activeOwnerShell?.title ?? activeArtifact?.threadTitle ?? null);
  const isMultiTab = tabs.length > 1;
  const hideHeaderForPinnedSidebarEntry = Boolean(
    !fromSpace && !isMultiTab && activeArtifact?.pinned && !activeArtifactTab?.error,
  );

  const changeStream = useAtomValue(
    environmentId ? openArtifactChanges({ environmentId, input: {} }) : IDLE_OPEN_ARTIFACT_CHANGE,
  );
  const latestChange = changeStream._tag === "Success" ? changeStream.value : null;
  const handledEventIdRef = useRef<string | null>(null);

  function updateArtifactTab(
    targetArtifactId: typeof OpenArtifactId.Type,
    updater: (tab: SpaceArtifactTab) => SpaceArtifactTab,
  ) {
    setTabs((current) =>
      current.map((tab) =>
        tab.kind === "artifact" && tab.artifactId === targetArtifactId ? updater(tab) : tab,
      ),
    );
  }

  function focusChat(nextThreadId: ThreadId) {
    setChatThreadId(nextThreadId);
    setChatFocusSignal((count) => count + 1);
  }

  async function resolveAndOpenChat(
    targetArtifactId: typeof OpenArtifactId.Type,
    mode: "new" | "reopen",
    pending?: PendingArtifactFeedback | null,
  ) {
    if (!environmentId || resolvingChat) return;
    setResolvingChat(true);
    setAskPopoverOpen(false);
    let succeeded = false;
    try {
      const resolved = await runAppCommand(registry, resolveOpenArtifactChat, {
        environmentId,
        input: {
          id: targetArtifactId,
          mode,
          ...(pending?.kind === "server" ? { pendingRequestId: pending.pendingRequestId } : {}),
        },
      });
      succeeded = true;
      setPendingFeedback(null);
      updateArtifactTab(targetArtifactId, (tab) => ({
        ...tab,
        title: resolved.artifact.title,
        type: resolved.artifact.type,
        summary: resolved.artifact,
      }));
      focusChat(resolved.threadId);
      if (resolved.pendingFeedbackDelivered === false) {
        toastManager.add({
          type: "error",
          title: gt`Could not deliver your pending comment. Please send it again.`,
        });
      }
      if (pending?.kind === "desktop") {
        resolveDesktopArtifactBridgeRequest(pending.tabId, pending.replayId, "replay");
      }
    } catch (cause) {
      toastManager.add({
        type: "error",
        title:
          cause instanceof Error && cause.message.trim()
            ? cause.message
            : gt`Could not open conversation.`,
      });
    }
    if (!succeeded) {
      discardPendingFeedback(pending ?? null);
      setPendingFeedback(null);
    }
    setResolvingChat(false);
  }

  function triggerAskFlow(input: {
    readonly artifactId: typeof OpenArtifactId.Type;
    readonly threadId: ThreadId | null;
    readonly threadState: OpenArtifactThreadState;
    readonly toggleIfActive: boolean;
    readonly pending?: PendingArtifactFeedback | null;
  }) {
    if (input.threadState === "active" && input.threadId !== null) {
      if (input.toggleIfActive && chatThreadId === input.threadId) {
        setChatThreadId(null);
      } else {
        focusChat(input.threadId);
      }
      return;
    }
    if (input.threadState === "none") {
      void resolveAndOpenChat(input.artifactId, "new", input.pending);
      return;
    }
    setPendingFeedback((previous) => {
      discardPendingFeedback(previous);
      return input.pending ?? null;
    });
    setAskPopoverOpen(true);
  }

  const handleServerArtifactEvent = useEffectEvent((event: NonNullable<typeof latestChange>) => {
    if (!activeArtifactTab || event.id !== activeArtifactTab.artifactId) return;
    const mergedThreadId =
      event.threadId !== undefined ? event.threadId : (activeArtifact?.threadId ?? null);
    const mergedThreadState: OpenArtifactThreadState =
      event.threadState ?? activeArtifact?.threadState ?? "none";
    const mergedThreadTitle =
      event.threadTitle !== undefined ? event.threadTitle : (activeArtifact?.threadTitle ?? null);

    if (
      event.threadId !== undefined ||
      event.threadState !== undefined ||
      event.threadTitle !== undefined
    ) {
      updateArtifactTab(activeArtifactTab.artifactId, (tab) =>
        tab.summary
          ? {
              ...tab,
              summary: {
                ...tab.summary,
                threadId: mergedThreadId,
                threadState: mergedThreadState,
                threadTitle: mergedThreadTitle,
              },
            }
          : tab,
      );
    }

    if (event.reason === "ask_agent") {
      triggerAskFlow({
        artifactId: activeArtifactTab.artifactId,
        threadId: mergedThreadId,
        threadState: mergedThreadState,
        toggleIfActive: true,
      });
    } else if (event.reason === "comment_sent" && mergedThreadId !== null) {
      focusChat(mergedThreadId);
    } else if (event.reason === "comment_needs_chat") {
      triggerAskFlow({
        artifactId: activeArtifactTab.artifactId,
        threadId: mergedThreadId,
        threadState: mergedThreadState,
        toggleIfActive: false,
        pending: event.pendingRequestId
          ? { kind: "server", pendingRequestId: event.pendingRequestId }
          : null,
      });
    }
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Reacts once per eventId to server-emitted Ask agent and comment send events for the active artifact.
  useEffect(() => {
    if (!latestChange || !latestChange.eventId) return;
    if (handledEventIdRef.current === latestChange.eventId) return;
    handledEventIdRef.current = latestChange.eventId;
    handleServerArtifactEvent(latestChange);
  }, [latestChange]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Keeps the Desktop Electron webview bridge in sync with the active artifact's live threadState.
  useEffect(() => {
    if (!activeArtifactTab) return;
    setSpaceArtifactBridgeThreadState(activeArtifactTab.artifactId, liveThreadState);
    return () => {
      setSpaceArtifactBridgeThreadState(activeArtifactTab.artifactId, null);
    };
  }, [activeArtifactTab, liveThreadState]);

  const handleDesktopAskEvent = useEffectEvent((event: Event) => {
    const detail = (event as CustomEvent<{ readonly artifactId?: string }>).detail;
    if (!activeArtifactTab || detail?.artifactId !== activeArtifactTab.artifactId) return;
    triggerAskFlow({
      artifactId: activeArtifactTab.artifactId,
      threadId: liveThreadId,
      threadState: liveThreadState,
      toggleIfActive: true,
    });
  });

  const handleDesktopCommentSentEvent = useEffectEvent((event: Event) => {
    const detail = (event as CustomEvent<{ readonly artifactId?: string }>).detail;
    if (!activeArtifactTab || detail?.artifactId !== activeArtifactTab.artifactId) return;
    if (liveThreadId !== null) {
      focusChat(liveThreadId);
    }
  });

  const handleDesktopCommentNeedsChatEvent = useEffectEvent((event: Event) => {
    const detail = (event as CustomEvent<SpaceDesktopCommentNeedsChatDetail>).detail;
    if (!activeArtifactTab || detail?.artifactId !== activeArtifactTab.artifactId) return;
    triggerAskFlow({
      artifactId: activeArtifactTab.artifactId,
      threadId: liveThreadId,
      threadState: liveThreadState,
      toggleIfActive: false,
      pending: detail.replayId
        ? { kind: "desktop", tabId: detail.tabId, replayId: detail.replayId }
        : null,
    });
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Bridges Electron desktop webview Ask agent and comment-send events into the Space workbench flow.
  useEffect(() => {
    window.addEventListener("bottega:space-ask-agent", handleDesktopAskEvent);
    window.addEventListener("bottega:space-comment-sent", handleDesktopCommentSentEvent);
    window.addEventListener("bottega:space-comment-needs-chat", handleDesktopCommentNeedsChatEvent);
    return () => {
      window.removeEventListener("bottega:space-ask-agent", handleDesktopAskEvent);
      window.removeEventListener("bottega:space-comment-sent", handleDesktopCommentSentEvent);
      window.removeEventListener(
        "bottega:space-comment-needs-chat",
        handleDesktopCommentNeedsChatEvent,
      );
    };
  }, []);

  function selectTab(nextTabId: string) {
    setActiveTabId(nextTabId);
    setAskPopoverOpen(false);
    setPendingFeedback((previous) => {
      discardPendingFeedback(previous);
      return null;
    });
  }

  function closeTab(targetTabId: string) {
    const current = tabs;
    if (current.length <= 1) return;
    const index = current.findIndex((tab) => tab.id === targetTabId);
    if (index === -1) return;
    const closingTab = current[index]!;
    const nextTabs = current.filter((tab) => tab.id !== targetTabId);
    const fallback = nextTabs[Math.min(index, nextTabs.length - 1)]!;

    setTabs(nextTabs);
    if (activeTabId === targetTabId) {
      setActiveTabId(fallback.id);
      setAskPopoverOpen(false);
      setPendingFeedback((previous) => {
        discardPendingFeedback(previous);
        return null;
      });
    }

    // Keep the browser URL synchronized whenever the URL's artifact tab is closed or deleted.
    if (closingTab.kind === "artifact" && closingTab.artifactId === artifactId) {
      const nextArtifactTab =
        fallback.kind === "artifact"
          ? fallback
          : nextTabs.find((tab): tab is SpaceArtifactTab => tab.kind === "artifact");
      if (nextArtifactTab) {
        syncedUrlArtifactIdRef.current = nextArtifactTab.artifactId;
        void navigate({
          to: "/apps/space/artifact/$artifactId",
          params: { artifactId: nextArtifactTab.artifactId },
          search: {
            ...(environmentId ? { environmentId } : {}),
            ...(fromSpace ? { from: "space" as const } : {}),
          },
          replace: true,
        });
      } else {
        void navigate({ to: "/apps/space", replace: true });
      }
    }
  }

  const workbenchCardTarget: SpaceWorkbenchCardTarget = {
    openArtifact(input) {
      const nextId = artifactTabKey(input.artifactId);
      setTabs((current) => {
        if (current.some((tab) => tab.id === nextId)) return current;
        return [
          ...current,
          {
            id: nextId,
            kind: "artifact",
            artifactId: input.artifactId,
            title: input.title,
            type: input.type ?? "design",
            summary: null,
            previewTabId: null,
            error: null,
          },
        ];
      });
      selectTab(nextId);
    },
    openBase(input) {
      const nextId = baseTabKey(input.projectId, input.route);
      setTabs((current) => {
        if (current.some((tab) => tab.id === nextId)) return current;
        return [
          ...current,
          {
            id: nextId,
            kind: "base",
            projectId: input.projectId,
            route: input.route,
            title: input.title,
          },
        ];
      });
      selectTab(nextId);
    },
  };

  async function handleTogglePin() {
    if (!environmentId || !activeArtifact) return;
    try {
      const updated = await runAppCommand(registry, updateOpenArtifact, {
        environmentId,
        input: { id: activeArtifact.id, pinned: !activeArtifact.pinned },
      });
      updateArtifactTab(activeArtifact.id, (tab) => ({ ...tab, summary: updated }));
    } catch {
      toastManager.add({ type: "error", title: gt`Could not update the sidebar.` });
    }
  }

  async function handleRename(nextTitle: string) {
    if (!environmentId || !activeArtifact) return;
    const updated = await runAppCommand(registry, updateOpenArtifact, {
      environmentId,
      input: { id: activeArtifact.id, title: nextTitle },
    });
    updateArtifactTab(activeArtifact.id, (tab) => ({
      ...tab,
      title: updated.title,
      summary: updated,
    }));
  }

  async function handleDelete() {
    if (!environmentId || !activeArtifact) return;
    const deletedTitle = activeArtifact.title;
    const deletedId = activeArtifact.id;
    try {
      await runAppCommand(registry, deleteOpenArtifact, {
        environmentId,
        input: { id: deletedId },
      });
      toastManager.add({
        type: "info",
        title: gt`Moved "${{ name: deletedTitle }}" to trash`,
        actionProps: {
          children: gt`Undo`,
          onClick: () => {
            void runAppCommand(registry, restoreOpenArtifact, {
              environmentId,
              input: { id: deletedId },
            }).catch(() => {
              toastManager.add({
                type: "error",
                title: gt`Could not restore "${{ name: deletedTitle }}".`,
              });
            });
          },
        },
      });
      if (tabs.length > 1) {
        closeTab(artifactTabKey(deletedId));
      } else {
        await navigate({ to: "/apps/space", replace: true });
      }
    } catch {
      toastManager.add({
        type: "error",
        title: gt`Could not delete "${{ name: deletedTitle }}".`,
      });
    }
  }

  const askPopoverProps = activeArtifact
    ? {
        threadTitle: liveThreadTitle,
        busy: resolvingChat,
        popoverOpen: askPopoverOpen,
        onPopoverOpenChange: (nextOpen: boolean) => {
          setAskPopoverOpen(nextOpen);
          if (!nextOpen) {
            setPendingFeedback((previous) => {
              discardPendingFeedback(previous);
              return null;
            });
          }
        },
        onAdoptNew: () => {
          void resolveAndOpenChat(activeArtifact.id, "new", pendingFeedback);
        },
        onReopenOriginal: () => {
          void resolveAndOpenChat(activeArtifact.id, "reopen", pendingFeedback);
        },
      }
    : null;

  return (
    <SidebarInset>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col lg:flex-row">
        <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
          <WorkspacePageHeader
            electron={isElectron}
            data-pinned-artifact-header={hideHeaderForPinnedSidebarEntry ? "hidden" : undefined}
            className={cn(
              "border-b border-border/60",
              hideHeaderForPinnedSidebarEntry && PINNED_ARTIFACT_PAGE_HEADER_CLASS,
            )}
          >
            {fromSpace ? (
              <Link
                to="/apps/space"
                className="[-webkit-app-region:no-drag] flex shrink-0 items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
              >
                <ChevronLeftIcon className="size-4" />
                <T>Space</T>
              </Link>
            ) : null}

            {isMultiTab ? (
              <div
                role="tablist"
                aria-label={gt`Open creations`}
                data-space-workbench-tabs=""
                className="[-webkit-app-region:no-drag] flex min-w-0 flex-1 items-center gap-1 overflow-x-auto"
              >
                {tabs.map((tab) => {
                  const selected = tab.id === activeTab.id;
                  const label = tab.title || (tab.kind === "base" ? "Base" : gt`Untitled`);
                  return (
                    <div
                      key={tab.id}
                      role="presentation"
                      data-space-tab={tab.id}
                      data-active={selected ? "true" : "false"}
                      className={cn(
                        "group flex max-w-52 shrink-0 items-center gap-1 rounded-md border px-2 py-1 text-xs transition-colors",
                        selected
                          ? "border-border bg-muted/70 font-medium text-foreground"
                          : "border-transparent text-muted-foreground hover:bg-muted/40 hover:text-foreground",
                      )}
                    >
                      <button
                        type="button"
                        role="tab"
                        aria-selected={selected}
                        className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                        onClick={() => selectTab(tab.id)}
                      >
                        {tab.kind === "artifact" ? (
                          <SpaceTypeIcon type={tab.type} className="size-3.5 shrink-0" tinted />
                        ) : (
                          <SpaceTypeIcon type="base" className="size-3.5 shrink-0" tinted />
                        )}
                        <span className="truncate">{label}</span>
                      </button>
                      <button
                        type="button"
                        aria-label={gt`Close ${{ name: label }}`}
                        className="rounded p-0.5 text-muted-foreground opacity-70 hover:bg-background/80 hover:text-foreground hover:opacity-100"
                        onClick={() => closeTab(tab.id)}
                      >
                        <XIcon className="size-3" />
                      </button>
                    </div>
                  );
                })}
              </div>
            ) : activeArtifact ? (
              <h1 className="flex min-w-0 flex-1 items-center gap-1.5 text-sm font-medium">
                <SpaceTypeIcon type={activeArtifact.type} className="size-4" tinted />
                <span className="truncate">{activeArtifact.title}</span>
              </h1>
            ) : (
              <div className="flex-1" />
            )}

            {activeArtifact ? (
              <div className="[-webkit-app-region:no-drag] shrink-0">
                <Menu>
                  <MenuTrigger
                    render={
                      <Button
                        type="button"
                        size="icon-xs"
                        variant="ghost-muted"
                        aria-label={gt`More options for ${{ name: activeArtifact.title }}`}
                      />
                    }
                  >
                    <EllipsisIcon className="size-4" />
                  </MenuTrigger>
                  <MenuPopup align="end">
                    <MenuItem onClick={() => void handleTogglePin()}>
                      {activeArtifact.pinned ? <PinOffIcon /> : <PinIcon />}
                      {activeArtifact.pinned ? <T>Remove from sidebar</T> : <T>Add to sidebar</T>}
                    </MenuItem>
                    <MenuItem onClick={() => setRenameOpen(true)}>
                      <PencilIcon />
                      <T>Rename</T>
                    </MenuItem>
                    <MenuItem variant="destructive" onClick={() => void handleDelete()}>
                      <Trash2Icon />
                      <T>Delete</T>
                    </MenuItem>
                  </MenuPopup>
                </Menu>
              </div>
            ) : null}
          </WorkspacePageHeader>

          {askPopoverProps ? (
            <div className="pointer-events-none absolute bottom-14 left-1/2 z-30 -translate-x-1/2">
              <div className="pointer-events-auto">
                <SpaceAskAgentControl {...askPopoverProps} />
              </div>
            </div>
          ) : null}

          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            {tabs.map((tab) => {
              const visible = tab.id === activeTab.id;
              if (tab.kind === "artifact") {
                return (
                  <SpaceArtifactTabPane
                    key={tab.id}
                    tab={tab}
                    environmentId={environmentId}
                    visible={visible}
                    onOpened={(openedId, summary, previewTabId) => {
                      updateArtifactTab(openedId, (current) => ({
                        ...current,
                        title: summary.title,
                        type: summary.type,
                        summary,
                        previewTabId,
                        error: null,
                      }));
                    }}
                    onError={(erroredId, message) => {
                      updateArtifactTab(erroredId, (current) => ({
                        ...current,
                        error: message,
                      }));
                    }}
                  />
                );
              }
              return (
                <div
                  key={tab.id}
                  data-space-tab-pane={tab.id}
                  className={cn("flex min-h-0 min-w-0 flex-1 flex-col", !visible && "hidden")}
                >
                  <AppView
                    app={{ projectId: tab.projectId, appId: BOTTEGA_BASE_APP_ID }}
                    environmentId={environmentId}
                    surface="panel"
                    route={tab.route}
                  />
                </div>
              );
            })}
          </div>
        </div>

        {chatThreadId && environmentId ? (
          <SpaceWorkbenchCardTargetContext value={workbenchCardTarget}>
            <SpaceChatPane
              environmentId={environmentId}
              threadId={chatThreadId}
              focusSignal={chatFocusSignal}
              onClose={() => setChatThreadId(null)}
            />
          </SpaceWorkbenchCardTargetContext>
        ) : null}
      </div>

      {activeArtifact ? (
        <RenameItemDialog
          key={`${activeArtifact.id}:${activeArtifact.title}:${renameOpen ? "1" : "0"}`}
          open={renameOpen}
          initialTitle={activeArtifact.title}
          onOpenChange={setRenameOpen}
          onConfirm={handleRename}
        />
      ) : null}
    </SidebarInset>
  );
}
