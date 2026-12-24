/**
 * [INPUT]: Artifact preview entry origin, bound thread metadata/live shell state, and collaboration trigger kind.
 * [OUTPUT]: Pure visibility and dispatch rules for mobile Open Artifact Ask agent and Send to agent flows.
 * [POS]: Shared decision layer for LocalPreview artifact collaboration and its unit tests.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ThreadId } from "@t3tools/contracts/baseSchemas";

import { resolveArtifactThreadState } from "../space/spaceScreen.logic";
import type { SpaceArtifactItem, SpaceArtifactThreadState } from "../space/spaceTypes";

export type ArtifactPreviewEntryOrigin = "thread" | "space" | "pinned";

export interface LocalPreviewSpaceArtifact {
  readonly artifact: SpaceArtifactItem;
  readonly openedFrom: "space" | "pinned";
}

export type ArtifactCollaborationTrigger = "ask-agent" | "send-to-agent";

export type ArtifactCollaborationDecision =
  | { readonly kind: "navigate-thread"; readonly threadId: ThreadId }
  | { readonly kind: "adopt-new-thread" }
  | {
      readonly kind: "prompt-reopen-or-adopt";
      readonly threadState: "settled" | "archived";
      readonly threadTitle: string | null;
    }
  | { readonly kind: "blocked-settled-thread" }
  | { readonly kind: "allow-thread-send" }
  | { readonly kind: "noop" };

export interface LiveThreadStateHint {
  readonly title?: string | null | undefined;
  readonly archivedAt?: string | null | undefined;
  readonly settledAt?: string | null | undefined;
  readonly settledOverride?: "settled" | "active" | null | undefined;
}

export function resolveArtifactPreviewEntryOrigin(input: {
  readonly hasThreadArtifact: boolean;
  readonly spaceArtifact?: LocalPreviewSpaceArtifact | undefined;
}): ArtifactPreviewEntryOrigin | null {
  if (input.spaceArtifact) return input.spaceArtifact.openedFrom;
  if (input.hasThreadArtifact) return "thread";
  return null;
}

/**
 * Ask agent is shown only when opening an Open Artifact outside a thread (Space, pinned sidebar, or Home Dock).
 * When opened from inside a thread, Back already returns directly to the thread composer.
 */
export function shouldShowAskAgentButton(origin: ArtifactPreviewEntryOrigin | null): boolean {
  return origin === "space" || origin === "pinned";
}

export function resolveArtifactCollaborationThread(input: {
  readonly artifact?:
    | Pick<SpaceArtifactItem, "threadId" | "threadState" | "threadTitle">
    | undefined;
  readonly fallbackThreadId?: ThreadId | undefined;
  readonly liveShell?: LiveThreadStateHint | null | undefined;
}): {
  readonly threadId: ThreadId | undefined;
  readonly threadState: SpaceArtifactThreadState;
  readonly threadTitle: string | null;
} {
  const threadId = input.artifact?.threadId ?? input.fallbackThreadId;
  const threadState = resolveArtifactThreadState({
    threadState: input.artifact?.threadState,
    threadId,
    archivedAt: input.liveShell?.archivedAt,
    settledAt: input.liveShell?.settledAt,
    settledOverride: input.liveShell?.settledOverride,
  });
  const rawTitle = input.liveShell?.title ?? input.artifact?.threadTitle ?? null;
  const threadTitle =
    typeof rawTitle === "string" && rawTitle.trim().length > 0 ? rawTitle.trim() : null;
  return { threadId, threadState, threadTitle };
}

export function resolveArtifactCollaborationDecision(input: {
  readonly origin: ArtifactPreviewEntryOrigin | null;
  readonly trigger: ArtifactCollaborationTrigger;
  readonly threadId?: ThreadId | undefined;
  readonly threadState: SpaceArtifactThreadState;
  readonly threadTitle?: string | null | undefined;
}): ArtifactCollaborationDecision {
  const { origin, trigger, threadId, threadState } = input;
  const threadTitle =
    typeof input.threadTitle === "string" && input.threadTitle.trim().length > 0
      ? input.threadTitle.trim()
      : null;

  if (origin === null) return { kind: "noop" };

  if (origin === "thread") {
    if (trigger === "ask-agent") return { kind: "noop" };
    if (threadState === "settled") return { kind: "blocked-settled-thread" };
    return { kind: "allow-thread-send" };
  }

  // Space / pinned sidebar / Home Dock entry: unify Ask agent & Send to agent dispatch by threadState.
  if (threadState === "active") {
    return threadId ? { kind: "navigate-thread", threadId } : { kind: "adopt-new-thread" };
  }
  if (threadState === "none") {
    return { kind: "adopt-new-thread" };
  }
  return {
    kind: "prompt-reopen-or-adopt",
    threadState,
    threadTitle,
  };
}
