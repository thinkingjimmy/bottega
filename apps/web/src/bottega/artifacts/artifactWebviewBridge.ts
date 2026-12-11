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
  OpenArtifactChanged,
  OpenArtifactThreadState,
  PreviewSessionSnapshot,
  ScopedThreadRef,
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

const spaceArtifactThreadStates = new Map<string, OpenArtifactThreadState>();
const spaceArtifactStateListeners = new Set<() => void>();

export function setSpaceArtifactBridgeThreadState(
  artifactId: string,
  threadState: OpenArtifactThreadState | null,
): void {
  const previous = spaceArtifactThreadStates.get(artifactId);
  if (threadState === null) {
    if (!spaceArtifactThreadStates.has(artifactId)) return;
    spaceArtifactThreadStates.delete(artifactId);
  } else {
    if (previous === threadState) return;
    spaceArtifactThreadStates.set(artifactId, threadState);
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

function useSpaceArtifactBridgeThreadState(artifactId: string | null): OpenArtifactThreadState {
  return useSyncExternalStore(
    subscribeSpaceArtifactBridgeState,
    () => (artifactId ? (spaceArtifactThreadStates.get(artifactId) ?? "none") : "none"),
    () => "none",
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
  threadRef,
  tabId,
  runtimeTabId,
  webviewGeneration,
}: {
  readonly webviewRef: RefObject<HTMLElement | null>;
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
  const spaceThreadState = useSpaceArtifactBridgeThreadState(
    isArtifactTab && isSpaceSurface ? spaceArtifactId : null,
  );
  const threadState: OpenArtifactThreadState = isSpaceSurface
    ? spaceThreadState
    : !shell || shell.deletedAt != null
      ? "none"
      : shell.archivedAt != null
        ? "archived"
        : shell.settledAt != null || shell.settledOverride === "settled"
          ? "settled"
          : "active";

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
      }
    });
  }, [gt, isArtifactTab, runtimeTabId]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Pushes updated Thread/Space Open Artifact rules to Electron main process without resetting pending replay state.
  useEffect(() => {
    if (!isArtifactTab || !shellOrigin || webviewGeneration < 0) return;
    const webview = webviewRef.current;
    const previewApi = window.desktopBridge?.preview;
    if (!webview || !previewApi?.setArtifactBridge) return;

    const config: DesktopPreviewArtifactBridgeConfig = {
      mode: isSpaceSurface ? "space" : "thread",
      artifactId: spaceArtifactId,
      threadState,
      shellOrigin,
    };

    const syncBridge = () => {
      withDesktopTab(runtimeTabId, () => previewApi.setArtifactBridge!(runtimeTabId, config));
    };

    webview.addEventListener("dom-ready", syncBridge);
    syncBridge();
    return () => {
      webview.removeEventListener("dom-ready", syncBridge);
    };
  }, [
    isArtifactTab,
    isSpaceSurface,
    runtimeTabId,
    shellOrigin,
    spaceArtifactId,
    threadState,
    webviewGeneration,
    webviewRef,
  ]);
}
