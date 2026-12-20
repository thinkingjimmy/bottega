/**
 * [INPUT]: The parent thread's navigation state and workspace inspector availability.
 * [OUTPUT]: Targets and actions for opening a preview without replacing the parent thread.
 * [POS]: Shared navigation for subagents, linked threads, and inspector previews.
 * [PROTOCOL]: Update this header when making changes.
 */

import { StackActions, useNavigation, type NavigationState } from "@react-navigation/native";
import { createContext, use } from "react";

import { resolveMobileSideThreadPresentation } from "@t3tools/client-runtime/side-thread";

// bottega: Import pane state directly from adaptive-workspace-context to keep the workspace graph acyclic.
import { useWorkspacePaneState } from "../layout/adaptive-workspace-context";
// bottega: Carry optional Open Artifact card metadata on localPreview inspector targets.
import type { LocalPreviewArtifactRef } from "../apps/artifacts/artifactOpenMode.logic";
// bottega: Carry pull request route parameters for third-column pull request previews.
import type { PullRequestParams } from "../pull-requests/usePullRequestDiff";

export type ThreadInspectorMode = "overview" | "route" | "git" | "files" | "agents" | "preview";

type BaseThreadInspectorTarget = {
  /** "linkedThread" is a thread on a linked environment, read through `linked.viaEnvironmentId`. */
  // bottega: Agents lives in its own inspector mode rather than a preview target.
  readonly type: "thread" | "linkedThread" | "browser" | "device" | "localPreview";
  readonly environmentId: string;
  readonly threadId: string;
  /** Opened from the Agents inspector pane, so the preview header offers a Back button to Agents. */
  readonly fromAgents?: boolean;
  readonly linked?: {
    readonly viaEnvironmentId: string;
    readonly label: string;
    readonly title?: string;
  };
  readonly deviceKey?: string;
  readonly tabId?: string;
  /** The environment's localhost page a "localPreview" shows. */
  readonly url?: string;
  // bottega: Present when a "localPreview" opened from an Open Artifact card.
  readonly artifact?: LocalPreviewArtifactRef;
  // bottega: Stable native WebView pool key so third-column and full-screen share the live page without reloading.
  readonly sessionKey?: string;
};

// bottega: Require pull request route params on third-column pull request targets.
export type PullRequestInspectorTarget = {
  readonly type: "pullRequest";
  readonly environmentId: string;
  readonly threadId: string;
  readonly pullRequest: PullRequestParams;
  readonly returnToMode?: "git";
};

// bottega: Support opening a thread's pull request inside the third-column inspector.
export type ThreadInspectorTarget = BaseThreadInspectorTarget | PullRequestInspectorTarget;

export const ThreadInspectorNavigationContext = createContext<
  ((target: ThreadInspectorTarget) => void) | null
>(null);

export function useOpenThreadInspector() {
  const navigation = useNavigation();
  const { fileInspector } = useWorkspacePaneState();
  const openInInspector = use(ThreadInspectorNavigationContext);
  return (
    source: { readonly environmentId: string; readonly threadId: string },
    target: ThreadInspectorTarget,
  ) => {
    const presentation = resolveMobileSideThreadPresentation({
      // bottega: Only wide windows with a third column host inspector previews; phones open dedicated full-screen routes.
      inspectorAvailable: fileInspector.supported,
    });
    if (presentation === "full-screen") return false;
    if (openInInspector) openInInspector(target);
    else {
      if (!isNearestThreadRoute(navigation.getState(), source)) return false;
      navigation.dispatch(
        StackActions.popTo("Thread", { ...source, inspector: target }, { merge: true }),
      );
    }
    return true;
  };
}

/** Return to the chat under the file stack, whether it opened the file directly or in its inspector. */
export function fileReturnToThread(
  state: NavigationState | undefined,
  thread: { readonly environmentId: string; readonly threadId: string },
) {
  if (state) {
    let index = state.index;
    while (state.routes[index]?.name === "ThreadFile") index--;
    const host = state.routes[index];
    if (host?.name === "Thread" && index < state.index) {
      const { inspector } = (host.params ?? {}) as { inspector?: ThreadInspectorTarget };
      const revealInspector = inspector?.type === "thread" && matchesThread(inspector, thread);
      if (revealInspector || matchesThread(host.params, thread)) {
        // The file screen's text-selection guard swallows POP but re-dispatches POP_TO.
        return {
          action: StackActions.popTo("Thread", undefined, { merge: true }),
          revealInspector,
        };
      }
    }
  }
  return { action: StackActions.replace("Thread", thread), revealInspector: false };
}

/** Closes the screens above `thread`, or opens it when the nearest thread route is another one. */
export function useReturnToThread() {
  const navigation = useNavigation();
  return (thread: { readonly environmentId: string; readonly threadId: string }) =>
    navigation.dispatch(
      isNearestThreadRoute(navigation.getState(), thread)
        ? StackActions.popTo("Thread", thread, { merge: true })
        : StackActions.replace("Thread", thread),
    );
}

/** Goes back to `thread` when it is the nearest thread route, so it is not stacked twice. */
export function useOpenThread() {
  const navigation = useNavigation();
  return (thread: { readonly environmentId: string; readonly threadId: string }) =>
    navigation.dispatch(
      isNearestThreadRoute(navigation.getState(), thread)
        ? StackActions.popTo("Thread", thread, { merge: true })
        : StackActions.push("Thread", thread),
    );
}

// `Thread` has no `getId`, so `popTo("Thread")` lands on the nearest one whatever thread it shows.
function isNearestThreadRoute(
  state:
    | { readonly routes: ReadonlyArray<{ readonly name: string; readonly params?: object }> }
    | undefined,
  thread: { readonly environmentId: string; readonly threadId: string },
) {
  const params = state?.routes.findLast((route) => route.name === "Thread")?.params;
  return matchesThread(params, thread);
}

function matchesThread(
  params: object | undefined,
  thread: { readonly environmentId: string; readonly threadId: string },
) {
  return (
    params !== undefined &&
    "environmentId" in params &&
    params.environmentId === thread.environmentId &&
    "threadId" in params &&
    params.threadId === thread.threadId
  );
}
