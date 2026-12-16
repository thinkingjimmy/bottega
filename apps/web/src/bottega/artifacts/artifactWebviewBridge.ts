/**
 * [INPUT]: Active preview session metadata, thread state, and authenticated Desktop Electron bridge events.
 * [OUTPUT]: Thread settled-send toast handling and Desktop Electron webview Ask agent / comment-send bridging with durable request replay.
 * [POS]: Keeps Open Artifact surface behavior consistent across local, relay, and desktop tunnel previews without trusting guest console output.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import type {
  DesktopPreviewArtifactBridgeConfig,
  DesktopPreviewArtifactBridgeEvent,
  DesktopPreviewSpaceToolbarDragRegion,
  OpenArtifactChanged,
  OpenArtifactThreadState,
  PreviewSessionSnapshot,
  ScopedThreadRef,
  SpaceArtifactToolbarAction,
  SpaceArtifactToolbarConfig,
} from "@t3tools/contracts";
import { Atom } from "effect/reactivity";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { useGT } from "gt-react";
import { useEffect, useRef, useSyncExternalStore, type RefObject } from "react";
import { withDesktopTab } from "~/browser/desktopTabLifetime";
import { toastManager } from "~/components/ui/toast";
import { useThreadPreviewState } from "~/previewStateStore";
import { useQuietThreadShell } from "~/state/entities";
import { openArtifactChanges } from "../apps/appRpc";

const IDLE_OPEN_ARTIFACT_CHANGE = Atom.make<AsyncResult.AsyncResult<OpenArtifactChanged, unknown>>(
  AsyncResult.initial(),
);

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
    if (
      latestChange.reason !== "settled_send_blocked" ||
      latestChange.threadId !== targetThreadId
    ) {
      return;
    }
    handledEventIdRef.current = latestChange.eventId;
    toastManager.add({
      type: "info",
      title: gt`This conversation is settled. Unsettle it to send to agent.`,
    });
  }, [gt, isThreadArtifact, latestChange, targetThreadId]);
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
  const ownsSpaceToolbar = isSpaceSurface && snapshot?.runtime === "desktop";
  const spaceToolbar = ownsSpaceToolbar ? spaceBridgeState.spaceToolbar : undefined;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Clears desktop main-process bridge state only when the artifact tab unmounts or switches tabs.
  useEffect(() => {
    if (!isArtifactTab) return;
    const previewApi = window.desktopBridge?.preview;
    if (!previewApi?.setArtifactBridge) return;
    return () => {
      withDesktopTab(runtimeTabId, () => previewApi.setArtifactBridge!(runtimeTabId, null));
    };
  }, [isArtifactTab, runtimeTabId]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Keeps Electron desktop bridge event handling subscribed across threadState transitions.
  useEffect(() => {
    if (!isArtifactTab) return;
    const previewApi = window.desktopBridge?.preview;
    if (!previewApi?.onArtifactBridgeEvent) return;
    return previewApi.onArtifactBridgeEvent((event: DesktopPreviewArtifactBridgeEvent) => {
      if (event.tabId !== runtimeTabId) return;
      if (event.kind === "settled_send_blocked") {
        toastManager.add({
          type: "info",
          title: gt`This conversation is settled. Unsettle it to send to agent.`,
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
      } else if (
        (event.kind === "space_back" ||
          event.kind === "space_toggle_pin" ||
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
  }, [gt, isArtifactTab, runtimeTabId, tabId]);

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
