/**
 * [INPUT]: Active preview session metadata, thread state, merged Multi-column header insets, and authenticated Desktop Electron bridge events.
 * [OUTPUT]: Thread settled-send toast handling, Multi-column thread artifact toolbar inset sync (Desktop & Server), and Desktop Electron webview Ask agent / comment-send bridging with durable request replay.
 * [POS]: Keeps Open Artifact surface behavior consistent across local, relay, and desktop tunnel previews without trusting guest console output.
 * [PROTOCOL]: Update this header when making changes.
 */

import { RegistryContext, useAtomValue } from "@effect/atom-react";
import {
  OpenArtifactId,
  type OpenArtifactChanged,
  type OpenArtifactThreadState,
  type SpaceArtifactToolbarAction,
  type SpaceArtifactToolbarConfig,
  type SpaceArtifactToolbarHeaderStage,
} from "@t3tools/contracts/bottega";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type {
  DesktopPreviewArtifactBridgeConfig,
  DesktopPreviewArtifactBridgeEvent,
  DesktopPreviewSpaceToolbarDragRegion,
} from "@t3tools/contracts/ipc";
import type { PreviewSessionSnapshot, PreviewViewportSetting } from "@t3tools/contracts/preview";
import * as Schema from "effect/Schema";
import * as Atom from "effect/reactivity/Atom";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { useGT } from "gt-react";
import {
  useContext,
  useEffect,
  useEffectEvent,
  useRef,
  useSyncExternalStore,
  type ContextType,
  type RefObject,
} from "react";
import { withDesktopTab } from "~/browser/desktopTabLifetime";
import { toastManager } from "~/components/ui/toast";
import { useThreadPreviewState } from "~/previewStateStore";
import { useQuietThreadShell } from "~/state/entities";
import { openArtifactChanges, runAppCommand, setOpenArtifactToolbar } from "../apps/appRpc";
import {
  MultiColumnArtifactCardContext,
  type MultiColumnArtifactHeaderInsets,
} from "./artifactCardContext";

const isOpenArtifactId = Schema.is(OpenArtifactId);

const IDLE_OPEN_ARTIFACT_CHANGE = Atom.make<AsyncResult.AsyncResult<OpenArtifactChanged, unknown>>(
  AsyncResult.initial(),
);

const EMPTY_THREAD_ARTIFACT_TOOLBAR_LABELS: SpaceArtifactToolbarConfig["labels"] = {
  back: "",
  backAriaLabel: "",
  more: "",
  addToSidebar: "",
  removeFromSidebar: "",
  rename: "",
  delete: "",
};

const threadArtifactToolbars = new Map<
  string,
  { readonly config: SpaceArtifactToolbarConfig | null; readonly key: string }
>();
const threadArtifactToolbarListeners = new Set<() => void>();

function notifyThreadArtifactToolbarListeners(): void {
  for (const listener of threadArtifactToolbarListeners) listener();
}

function setThreadArtifactToolbarConfig(
  runtimeTabId: string,
  config: SpaceArtifactToolbarConfig | null,
): void {
  const key = JSON.stringify(config);
  const previous = threadArtifactToolbars.get(runtimeTabId);
  if (previous && previous.key === key) return;
  threadArtifactToolbars.set(runtimeTabId, { config, key });
  notifyThreadArtifactToolbarListeners();
}

export function clearThreadArtifactToolbarConfig(runtimeTabId: string): void {
  if (!threadArtifactToolbars.delete(runtimeTabId)) return;
  notifyThreadArtifactToolbarListeners();
}

function subscribeThreadArtifactToolbar(listener: () => void): () => void {
  threadArtifactToolbarListeners.add(listener);
  return () => {
    threadArtifactToolbarListeners.delete(listener);
  };
}

function useThreadArtifactToolbarConfig(
  runtimeTabId: string | null,
): SpaceArtifactToolbarConfig | null | undefined {
  return useSyncExternalStore(
    subscribeThreadArtifactToolbar,
    () => (runtimeTabId ? threadArtifactToolbars.get(runtimeTabId)?.config : undefined),
    () => undefined,
  );
}

function buildThreadArtifactToolbarConfig(
  insets: MultiColumnArtifactHeaderInsets,
  closeCardLabel?: string,
  moreToolsLabel?: string,
  headerStage?: SpaceArtifactToolbarHeaderStage,
): SpaceArtifactToolbarConfig {
  return {
    showBack: false,
    showMore: false,
    pinned: false,
    insetLeft: insets.insetLeft,
    insetRight: insets.insetRight,
    toolbarHeight: insets.toolbarHeight,
    ...(headerStage ? { headerStage } : {}),
    labels: {
      ...EMPTY_THREAD_ARTIFACT_TOOLBAR_LABELS,
      ...(moreToolsLabel ? { more: moreToolsLabel } : {}),
      ...(closeCardLabel ? { closeCard: closeCardLabel } : {}),
    },
  };
}

function extractThreadArtifactId(
  snapshot: PreviewSessionSnapshot | null,
): typeof OpenArtifactId.Type | null {
  if (!snapshot?.artifactItemId || !("url" in snapshot.navStatus)) return null;
  const parsed = URL.parse(snapshot.navStatus.url);
  if (!parsed || !parsed.pathname.startsWith("/a/")) return null;
  const candidate = parsed.pathname.slice("/a/".length);
  return isOpenArtifactId(candidate) ? candidate : null;
}

interface ServerToolbarDesiredState {
  readonly key: string;
  readonly artifactId: typeof OpenArtifactId.Type;
  readonly tabId: string;
  readonly config: SpaceArtifactToolbarConfig | null;
  readonly serialized: string;
  readonly controlGeneration: number | undefined;
  readonly readyState: string;
}

interface ServerToolbarConfirmedState {
  readonly key: string;
  readonly artifactId: typeof OpenArtifactId.Type;
  readonly tabId: string;
  readonly serialized: string;
  readonly controlGeneration: number | undefined;
}

interface ServerToolbarReconcilerState {
  desired: ServerToolbarDesiredState | null;
  confirmed: ServerToolbarConfirmedState | null;
  inFlight: boolean;
  failedAttempt: string | null;
  registry: ContextType<typeof RegistryContext>;
  environmentId: ScopedThreadRef["environmentId"];
}

function reconcileServerToolbarState(state: ServerToolbarReconcilerState): void {
  if (state.inFlight) return;
  const { desired, confirmed, registry, environmentId } = state;
  if (desired === null) {
    // Lost control: do not clear another controller's toolbar; server resets unclaimed tabs.
    state.confirmed = null;
    state.failedAttempt = null;
    return;
  }
  if (confirmed && confirmed.key !== desired.key) {
    state.inFlight = true;
    void runAppCommand(registry, setOpenArtifactToolbar, {
      environmentId,
      input: {
        id: confirmed.artifactId,
        tabId: confirmed.tabId,
        spaceToolbar: null,
        ...(confirmed.controlGeneration !== undefined
          ? { controlGeneration: confirmed.controlGeneration }
          : {}),
      },
    })
      .catch(() => undefined)
      .finally(() => {
        state.confirmed = null;
        state.inFlight = false;
        reconcileServerToolbarState(state);
      });
    return;
  }
  if (desired.config === null) {
    if (!confirmed) {
      state.failedAttempt = null;
      return;
    }
    state.inFlight = true;
    void runAppCommand(registry, setOpenArtifactToolbar, {
      environmentId,
      input: {
        id: confirmed.artifactId,
        tabId: confirmed.tabId,
        spaceToolbar: null,
        ...(desired.controlGeneration !== undefined
          ? { controlGeneration: desired.controlGeneration }
          : confirmed.controlGeneration !== undefined
            ? { controlGeneration: confirmed.controlGeneration }
            : {}),
      },
    })
      .catch(() => undefined)
      .finally(() => {
        state.confirmed = null;
        state.failedAttempt = null;
        state.inFlight = false;
        reconcileServerToolbarState(state);
      });
    return;
  }
  if (
    confirmed &&
    confirmed.key === desired.key &&
    confirmed.serialized === desired.serialized &&
    confirmed.controlGeneration === desired.controlGeneration
  ) {
    return;
  }
  const attemptKey = `${desired.key}:${desired.serialized}:${desired.controlGeneration ?? "none"}:${desired.readyState}`;
  if (state.failedAttempt === attemptKey) {
    return;
  }
  state.inFlight = true;
  const sent = desired;
  void runAppCommand(registry, setOpenArtifactToolbar, {
    environmentId,
    input: {
      id: sent.artifactId,
      tabId: sent.tabId,
      spaceToolbar: sent.config,
      ...(sent.controlGeneration !== undefined
        ? { controlGeneration: sent.controlGeneration }
        : {}),
    },
  })
    .then(() => {
      state.failedAttempt = null;
      state.confirmed = {
        key: sent.key,
        artifactId: sent.artifactId,
        tabId: sent.tabId,
        serialized: sent.serialized,
        controlGeneration: sent.controlGeneration,
      };
    })
    .catch(() => {
      state.failedAttempt = attemptKey;
    })
    .finally(() => {
      state.inFlight = false;
      reconcileServerToolbarState(state);
    });
}

export function useMultiColumnArtifactToolbarSync({
  threadRef,
  runtimeTabId,
  tabId,
  snapshot,
  viewport,
  canControlServerToolbar,
  serverControlGeneration,
  streamSettled,
}: {
  readonly threadRef: ScopedThreadRef;
  readonly runtimeTabId: string | null;
  readonly tabId: string | null;
  readonly snapshot: PreviewSessionSnapshot | null;
  readonly viewport: PreviewViewportSetting;
  readonly canControlServerToolbar: boolean;
  readonly serverControlGeneration?: number | undefined;
  readonly streamSettled: boolean;
}): boolean {
  const gt = useGT();
  const registry = useContext(RegistryContext);
  const cardContext = useContext(MultiColumnArtifactCardContext);
  const isThreadArtifact =
    snapshot?.artifactItemId !== undefined && !threadRef.threadId.startsWith("space-artifact-");
  const runtime = isThreadArtifact ? (snapshot?.runtime ?? null) : null;
  const artifactId = isThreadArtifact ? extractThreadArtifactId(snapshot) : null;
  const serverReadyState = `${snapshot?.navStatus._tag ?? "none"}:${streamSettled ? "1" : "0"}`;
  const onServerControlChange = cardContext?.onServerControlChange;
  const onCloseCard = cardContext?.onCloseCard;
  const closeCardLabel = onCloseCard ? gt`Close preview` : undefined;
  const moreToolsLabel = gt`More tools`;
  const handleCardClose = useEffectEvent(() => {
    onCloseCard?.();
  });
  const cardCloseChangeStream = useAtomValue(
    isThreadArtifact && runtime === "server" && onCloseCard
      ? openArtifactChanges({ environmentId: threadRef.environmentId, input: {} })
      : IDLE_OPEN_ARTIFACT_CHANGE,
  );
  const latestCardCloseChange =
    cardCloseChangeStream._tag === "Success" ? cardCloseChangeStream.value : null;
  const handledCardCloseEventIdRef = useRef<string | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Handles Open Artifact title-menu Close preview actions from Desktop webview bridge.
  useEffect(() => {
    if (!isThreadArtifact || runtime !== "desktop" || !onCloseCard || !runtimeTabId) return;
    const onDesktopCardClose = (event: Event) => {
      const detail = (event as CustomEvent<{ readonly runtimeTabId?: string }>).detail;
      if (detail?.runtimeTabId === runtimeTabId) handleCardClose();
    };
    window.addEventListener("bottega:thread-artifact-card-close", onDesktopCardClose);
    return () => {
      window.removeEventListener("bottega:thread-artifact-card-close", onDesktopCardClose);
    };
  }, [isThreadArtifact, onCloseCard, runtime, runtimeTabId]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Handles Open Artifact title-menu Close preview actions from Server stream bridge.
  useEffect(() => {
    if (
      !isThreadArtifact ||
      runtime !== "server" ||
      !onCloseCard ||
      !latestCardCloseChange?.eventId
    ) {
      return;
    }
    if (handledCardCloseEventIdRef.current === latestCardCloseChange.eventId) return;
    if (latestCardCloseChange.reason !== "card_close") return;
    const matchesTab =
      latestCardCloseChange.tabId !== undefined &&
      tabId !== null &&
      latestCardCloseChange.tabId === tabId;
    const matchesArtifact =
      latestCardCloseChange.tabId === undefined &&
      artifactId !== null &&
      latestCardCloseChange.id === artifactId;
    if (!matchesTab && !matchesArtifact) return;
    handledCardCloseEventIdRef.current = latestCardCloseChange.eventId;
    handleCardClose();
  }, [artifactId, isThreadArtifact, latestCardCloseChange, onCloseCard, runtime, tabId]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Reports live server toolbar control (streamed controller or native desktop owner) to MultiColumnCardFrame.
  useEffect(() => {
    if (!onServerControlChange || !tabId || runtime !== "server") return;
    onServerControlChange(tabId, canControlServerToolbar);
    return () => {
      onServerControlChange(tabId, false);
    };
  }, [canControlServerToolbar, onServerControlChange, runtime, tabId]);

  const canMerge =
    cardContext !== null &&
    isThreadArtifact &&
    viewport._tag === "fill" &&
    (runtime === "desktop" || (runtime === "server" && canControlServerToolbar));
  const insetLeft = canMerge ? cardContext.insets.insetLeft : null;
  const insetRight = canMerge ? cardContext.insets.insetRight : null;
  const toolbarHeight = canMerge ? cardContext.insets.toolbarHeight : null;
  const headerStage = canMerge ? cardContext.headerStage : undefined;

  const pushedDesktopTabRef = useRef<string | null>(null);
  const serverReconcilerRef = useRef<ServerToolbarReconcilerState | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Keeps Desktop webview thread artifact merged-header insets synchronized and resets on exit.
  useEffect(() => {
    const config =
      insetLeft !== null && insetRight !== null && toolbarHeight !== null
        ? buildThreadArtifactToolbarConfig(
            { insetLeft, insetRight, toolbarHeight },
            closeCardLabel,
            moreToolsLabel,
            headerStage,
          )
        : null;
    if (runtime !== "desktop" || !runtimeTabId) {
      if (pushedDesktopTabRef.current) {
        setThreadArtifactToolbarConfig(pushedDesktopTabRef.current, null);
        pushedDesktopTabRef.current = null;
      }
      return;
    }
    if (pushedDesktopTabRef.current && pushedDesktopTabRef.current !== runtimeTabId) {
      setThreadArtifactToolbarConfig(pushedDesktopTabRef.current, null);
      pushedDesktopTabRef.current = null;
    }
    if (config !== null) {
      pushedDesktopTabRef.current = runtimeTabId;
      setThreadArtifactToolbarConfig(runtimeTabId, config);
    } else if (pushedDesktopTabRef.current === runtimeTabId) {
      setThreadArtifactToolbarConfig(runtimeTabId, null);
      pushedDesktopTabRef.current = null;
    }
  }, [
    closeCardLabel,
    headerStage,
    insetLeft,
    insetRight,
    moreToolsLabel,
    runtime,
    runtimeTabId,
    toolbarHeight,
  ]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Resets Desktop thread artifact merged-header insets if the card unmounts while the webview stays hosted.
  useEffect(() => {
    return () => {
      if (pushedDesktopTabRef.current) {
        setThreadArtifactToolbarConfig(pushedDesktopTabRef.current, null);
        pushedDesktopTabRef.current = null;
      }
    };
  }, []);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Serializes server-streamed thread artifact merged-header updates so pending RPCs converge cleanly across rapid switches and unmount.
  useEffect(() => {
    const state =
      serverReconcilerRef.current ??
      (serverReconcilerRef.current = {
        desired: null,
        confirmed: null,
        inFlight: false,
        failedAttempt: null,
        registry,
        environmentId: threadRef.environmentId,
      });
    state.registry = registry;
    state.environmentId = threadRef.environmentId;
    const config =
      insetLeft !== null && insetRight !== null && toolbarHeight !== null
        ? buildThreadArtifactToolbarConfig(
            { insetLeft, insetRight, toolbarHeight },
            closeCardLabel,
            moreToolsLabel,
            headerStage,
          )
        : null;
    if (!canControlServerToolbar) {
      state.desired = null;
    } else if (runtime !== "server" || !artifactId || !tabId) {
      const activeTarget = state.confirmed ?? state.desired;
      state.desired = activeTarget
        ? {
            key: activeTarget.key,
            artifactId: activeTarget.artifactId,
            tabId: activeTarget.tabId,
            config: null,
            serialized: "null",
            controlGeneration: serverControlGeneration,
            readyState: serverReadyState,
          }
        : null;
    } else {
      state.desired = {
        key: `${artifactId}:${tabId}`,
        artifactId,
        tabId,
        config,
        serialized: JSON.stringify(config),
        controlGeneration: serverControlGeneration,
        readyState: serverReadyState,
      };
    }
    reconcileServerToolbarState(state);
  }, [
    artifactId,
    canControlServerToolbar,
    closeCardLabel,
    headerStage,
    insetLeft,
    insetRight,
    moreToolsLabel,
    registry,
    runtime,
    serverControlGeneration,
    serverReadyState,
    tabId,
    threadRef.environmentId,
    toolbarHeight,
  ]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Clears server thread artifact merged-header insets on unmount, including after any still-pending initial RPC settles.
  useEffect(() => {
    return () => {
      const state = serverReconcilerRef.current;
      if (!state) return;
      if (state.desired && state.desired.config !== null) {
        state.desired = {
          ...state.desired,
          config: null,
          serialized: "null",
        };
      }
      reconcileServerToolbarState(state);
    };
  }, []);

  return canMerge;
}

export interface SpaceDesktopCommentNeedsChatDetail {
  readonly artifactId: string;
  readonly tabId: string;
  readonly replayId?: string | undefined;
}

export interface SpaceDesktopToolbarActionDetail {
  readonly artifactId: string;
  readonly tabId: string;
  readonly action: SpaceArtifactToolbarAction;
}

export interface SpaceDesktopToolbarDragRegionDetail {
  readonly artifactId: string;
  readonly tabId: string;
  readonly dragRegion: DesktopPreviewSpaceToolbarDragRegion | null;
}

export interface SpaceDesktopToolbarReadyDetail {
  readonly artifactId: string;
  readonly tabId: string;
}

export interface SpaceDesktopToolbarErrorDetail {
  readonly artifactId: string;
  readonly tabId: string;
}

export interface SpaceArtifactBridgeState {
  readonly threadState: OpenArtifactThreadState;
  readonly spaceToolbar: SpaceArtifactToolbarConfig | null;
}

const DEFAULT_SPACE_ARTIFACT_BRIDGE_STATE: SpaceArtifactBridgeState = {
  threadState: "none",
  spaceToolbar: null,
};

const spaceArtifactBridgeStates = new Map<
  string,
  { readonly state: SpaceArtifactBridgeState; readonly toolbarKey: string }
>();
const spaceArtifactStateListeners = new Set<() => void>();

export function setSpaceArtifactBridgeState(
  artifactId: string,
  state: SpaceArtifactBridgeState | null,
): void {
  const previous = spaceArtifactBridgeStates.get(artifactId);
  if (state === null) {
    if (!previous) return;
    spaceArtifactBridgeStates.delete(artifactId);
  } else {
    const toolbarKey = JSON.stringify(state.spaceToolbar);
    if (
      previous &&
      previous.state.threadState === state.threadState &&
      previous.toolbarKey === toolbarKey
    ) {
      return;
    }
    spaceArtifactBridgeStates.set(artifactId, { state, toolbarKey });
  }
  for (const listener of spaceArtifactStateListeners) listener();
}

export function resolveDesktopArtifactBridgeRequest(
  tabId: string,
  replayId: string,
  action: "replay" | "discard",
): void {
  const resolver = window.desktopBridge?.preview.resolveArtifactBridgeRequest;
  if (!resolver) return;
  withDesktopTab(tabId, () => resolver(tabId, replayId, action));
}

function subscribeSpaceArtifactBridgeState(listener: () => void): () => void {
  spaceArtifactStateListeners.add(listener);
  return () => {
    spaceArtifactStateListeners.delete(listener);
  };
}

function useSpaceArtifactBridgeState(artifactId: string | null): SpaceArtifactBridgeState {
  return useSyncExternalStore(
    subscribeSpaceArtifactBridgeState,
    () =>
      artifactId
        ? (spaceArtifactBridgeStates.get(artifactId)?.state ?? DEFAULT_SPACE_ARTIFACT_BRIDGE_STATE)
        : DEFAULT_SPACE_ARTIFACT_BRIDGE_STATE,
    () => DEFAULT_SPACE_ARTIFACT_BRIDGE_STATE,
  );
}

export function useThreadArtifactSettledNotice({
  threadRef,
  snapshot,
}: {
  readonly threadRef: ScopedThreadRef;
  readonly snapshot: PreviewSessionSnapshot | null;
}) {
  const gt = useGT();
  const isThreadArtifact =
    snapshot?.artifactItemId !== undefined && !threadRef.threadId.startsWith("space-artifact-");
  const targetThreadId = snapshot?.artifactThreadId ?? threadRef.threadId;
  const snapshotTabId = snapshot?.tabId;
  const snapshotArtifactId = (() => {
    if (!snapshot || !("url" in snapshot.navStatus)) return null;
    const parsed = URL.parse(snapshot.navStatus.url);
    return parsed?.pathname.startsWith("/a/")
      ? parsed.pathname.slice("/a/".length).split("/")[0] || null
      : null;
  })();
  const changeStream = useAtomValue(
    isThreadArtifact
      ? openArtifactChanges({ environmentId: threadRef.environmentId, input: {} })
      : IDLE_OPEN_ARTIFACT_CHANGE,
  );
  const latestChange = changeStream._tag === "Success" ? changeStream.value : null;
  const handledEventIdRef = useRef<string | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Displays a toast once per eventId when a settled thread blocks Open Artifact send-to-agent.
  useEffect(() => {
    if (!isThreadArtifact || !latestChange?.eventId) return;
    if (handledEventIdRef.current === latestChange.eventId) return;
    if (latestChange.reason !== "settled_send_blocked") return;
    const matchesTab = latestChange.tabId !== undefined && latestChange.tabId === snapshotTabId;
    const matchesArtifact =
      latestChange.tabId === undefined &&
      latestChange.id !== undefined &&
      snapshotArtifactId !== null &&
      latestChange.id === snapshotArtifactId;
    const matchesThread =
      latestChange.tabId === undefined &&
      latestChange.id === undefined &&
      latestChange.threadId === targetThreadId;
    if (!matchesTab && !matchesArtifact && !matchesThread) {
      return;
    }
    handledEventIdRef.current = latestChange.eventId;
    const isLinkedOwnerConversation =
      latestChange.threadId != null && latestChange.threadId !== threadRef.threadId;
    toastManager.add({
      type: "info",
      title: isLinkedOwnerConversation
        ? gt`The linked conversation for this artifact is settled. Unsettle it to send to agent.`
        : gt`This conversation is settled. Unsettle it to send to agent.`,
    });
  }, [
    gt,
    isThreadArtifact,
    latestChange,
    snapshotArtifactId,
    snapshotTabId,
    targetThreadId,
    threadRef.threadId,
  ]);
}

export function useArtifactWebviewBridge({
  webviewRef,
  webviewReady = true,
  threadRef,
  tabId,
  runtimeTabId,
  webviewGeneration,
}: {
  readonly webviewRef: RefObject<HTMLElement | null>;
  readonly webviewReady?: boolean;
  readonly threadRef: ScopedThreadRef;
  readonly tabId: string;
  readonly runtimeTabId: string;
  readonly webviewGeneration: number;
}) {
  const gt = useGT();
  const snapshot = useThreadPreviewState(threadRef).sessions[tabId] ?? null;
  const isArtifactTab = snapshot?.artifactItemId !== undefined;
  const shellOrigin =
    snapshot && "url" in snapshot.navStatus
      ? (URL.parse(snapshot.navStatus.url)?.origin ?? null)
      : null;
  const isSpaceSurface = threadRef.threadId.startsWith("space-artifact-");
  const spaceArtifactId = isSpaceSurface
    ? threadRef.threadId.slice("space-artifact-".length)
    : null;
  const shell = useQuietThreadShell(isArtifactTab && !isSpaceSurface ? threadRef : null);
  const spaceBridgeState = useSpaceArtifactBridgeState(
    isArtifactTab && isSpaceSurface ? spaceArtifactId : null,
  );
  const threadState: OpenArtifactThreadState = isSpaceSurface
    ? spaceBridgeState.threadState
    : !shell || shell.deletedAt != null
      ? "none"
      : shell.archivedAt != null
        ? "archived"
        : shell.settledAt != null || shell.settledOverride === "settled"
          ? "settled"
          : "active";
  const threadToolbarConfig = useThreadArtifactToolbarConfig(
    isArtifactTab && !isSpaceSurface ? runtimeTabId : null,
  );
  const ownsSpaceToolbar =
    snapshot?.runtime === "desktop" && (isSpaceSurface || threadToolbarConfig !== undefined);
  const spaceToolbar = ownsSpaceToolbar
    ? isSpaceSurface
      ? spaceBridgeState.spaceToolbar
      : (threadToolbarConfig ?? null)
    : undefined;

  const handleBridgeEvent = useEffectEvent((event: DesktopPreviewArtifactBridgeEvent) => {
    if (event.tabId !== runtimeTabId) return;
    if (event.kind === "settled_send_blocked") {
      toastManager.add({
        type: "info",
        title:
          threadState === "settled"
            ? gt`This conversation is settled. Unsettle it to send to agent.`
            : gt`The linked conversation for this artifact is settled. Unsettle it to send to agent.`,
      });
    } else if (event.kind === "ask_agent" && event.artifactId) {
      window.dispatchEvent(
        new CustomEvent("bottega:space-ask-agent", {
          detail: { artifactId: event.artifactId },
        }),
      );
    } else if (event.kind === "comment_sent" && event.artifactId) {
      window.dispatchEvent(
        new CustomEvent("bottega:space-comment-sent", {
          detail: { artifactId: event.artifactId },
        }),
      );
    } else if (event.kind === "comment_needs_chat" && event.artifactId) {
      const detail: SpaceDesktopCommentNeedsChatDetail = {
        artifactId: event.artifactId,
        tabId: runtimeTabId,
        ...(event.replayId !== undefined ? { replayId: event.replayId } : {}),
      };
      window.dispatchEvent(new CustomEvent("bottega:space-comment-needs-chat", { detail }));
    } else if (event.kind === "card_close") {
      window.dispatchEvent(
        new CustomEvent("bottega:thread-artifact-card-close", {
          detail: { runtimeTabId, artifactId: event.artifactId },
        }),
      );
    } else if (
      (event.kind === "space_back" ||
        event.kind === "space_toggle_pin" ||
        event.kind === "space_move_to_folder" ||
        event.kind === "space_rename" ||
        event.kind === "space_delete") &&
      event.artifactId
    ) {
      const detail: SpaceDesktopToolbarActionDetail = {
        artifactId: event.artifactId,
        tabId,
        action: event.kind,
      };
      window.dispatchEvent(new CustomEvent("bottega:space-toolbar-action", { detail }));
    } else if (event.kind === "space_toolbar_drag_region" && event.artifactId) {
      const detail: SpaceDesktopToolbarDragRegionDetail = {
        artifactId: event.artifactId,
        tabId,
        dragRegion: event.dragRegion ?? null,
      };
      window.dispatchEvent(new CustomEvent("bottega:space-toolbar-drag-region", { detail }));
    } else if (event.kind === "space_toolbar_ready" && event.artifactId) {
      const detail: SpaceDesktopToolbarReadyDetail = {
        artifactId: event.artifactId,
        tabId,
      };
      window.dispatchEvent(new CustomEvent("bottega:space-toolbar-ready", { detail }));
    } else if (event.kind === "space_toolbar_error" && event.artifactId) {
      const detail: SpaceDesktopToolbarErrorDetail = {
        artifactId: event.artifactId,
        tabId,
      };
      window.dispatchEvent(new CustomEvent("bottega:space-toolbar-error", { detail }));
    }
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Clears desktop main-process bridge state only when the artifact tab unmounts or switches tabs.
  useEffect(() => {
    if (!isArtifactTab) return;
    const previewApi = window.desktopBridge?.preview;
    if (!previewApi?.setArtifactBridge) return;
    return () => {
      clearThreadArtifactToolbarConfig(runtimeTabId);
      withDesktopTab(runtimeTabId, () => previewApi.setArtifactBridge!(runtimeTabId, null));
    };
  }, [isArtifactTab, runtimeTabId]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Keeps Electron desktop bridge event handling subscribed across threadState transitions.
  useEffect(() => {
    if (!isArtifactTab) return;
    const previewApi = window.desktopBridge?.preview;
    if (!previewApi?.onArtifactBridgeEvent) return;
    return previewApi.onArtifactBridgeEvent(handleBridgeEvent);
  }, [isArtifactTab]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Pushes updated Thread/Space Open Artifact rules to Electron main process without resetting pending replay state.
  useEffect(() => {
    if (!isArtifactTab || !shellOrigin || webviewGeneration < 0) return;
    const previewApi = window.desktopBridge?.preview;
    if (!previewApi?.setArtifactBridge) return;

    const config: DesktopPreviewArtifactBridgeConfig = {
      mode: isSpaceSurface ? "space" : "thread",
      artifactId: spaceArtifactId,
      threadState,
      shellOrigin,
      ...(ownsSpaceToolbar ? { spaceToolbar: spaceToolbar ?? null } : {}),
    };

    const syncBridge = () => {
      withDesktopTab(runtimeTabId, () => previewApi.setArtifactBridge!(runtimeTabId, config));
    };

    const webview = webviewReady ? webviewRef.current : null;
    webview?.addEventListener("dom-ready", syncBridge);
    syncBridge();
    return () => {
      webview?.removeEventListener("dom-ready", syncBridge);
    };
  }, [
    isArtifactTab,
    isSpaceSurface,
    ownsSpaceToolbar,
    runtimeTabId,
    shellOrigin,
    spaceArtifactId,
    spaceToolbar,
    threadState,
    webviewGeneration,
    webviewReady,
    webviewRef,
  ]);
}
