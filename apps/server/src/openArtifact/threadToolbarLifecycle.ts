/**
 * [INPUT]: Optional FeedbackAuthorization service, ServerBrowser tab control/viewer snapshots, and preview open snapshots.
 * [OUTPUT]: Lifecycle helpers for pre-registering, controller-syncing, and clearing thread Open Artifact merged-header toolbars.
 * [POS]: Keeps Bottega thread-artifact toolbar lifecycle logic out of inherited apps/server/src/preview/ServerBrowser.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { PreviewSessionSnapshot } from "@t3tools/contracts/preview";

import type { FeedbackAuthorization } from "./FeedbackAuthorization.ts";

type ArtifactFeedbackService = FeedbackAuthorization["Service"];

interface ThreadToolbarTabIdentity {
  readonly threadId: string;
  readonly tabId: string;
}

interface ThreadToolbarControlledTab extends ThreadToolbarTabIdentity {
  readonly control: {
    readonly controller: string | null;
    readonly generation: number;
  };
  readonly viewers: ReadonlySet<{
    readonly id: string;
    readonly authSessionId?: string | undefined;
  }>;
}

function isSpaceArtifactThread(threadId: string): boolean {
  return threadId.startsWith("space-artifact-");
}

export function syncThreadArtifactToolbarController(
  artifactFeedback: ArtifactFeedbackService | undefined,
  tab: ThreadToolbarControlledTab,
): void {
  if (!artifactFeedback || isSpaceArtifactThread(tab.threadId)) return;
  let controllerViewer: { readonly authSessionId?: string | undefined } | undefined;
  if (tab.control.controller !== null) {
    for (const viewer of tab.viewers) {
      if (viewer.id === tab.control.controller) {
        controllerViewer = viewer;
        break;
      }
    }
  }
  artifactFeedback.syncThreadToolbarController({
    tabId: tab.tabId,
    controllerSessionId: controllerViewer ? (controllerViewer.authSessionId ?? "local") : null,
    controllerViewerId: tab.control.controller,
    controlGeneration: tab.control.generation,
  });
}

export function clearThreadArtifactToolbar(
  artifactFeedback: ArtifactFeedbackService | undefined,
  tab: ThreadToolbarTabIdentity,
): void {
  if (!artifactFeedback || isSpaceArtifactThread(tab.threadId)) return;
  artifactFeedback.clearThreadToolbar(tab.tabId);
}

export async function withThreadArtifactToolbarOpen(
  artifactFeedback: ArtifactFeedbackService | undefined,
  snapshot: PreviewSessionSnapshot,
  ensure: () => Promise<unknown>,
): Promise<void> {
  const isThreadArtifact =
    artifactFeedback !== undefined &&
    snapshot.artifactItemId !== undefined &&
    !isSpaceArtifactThread(snapshot.threadId) &&
    "url" in snapshot.navStatus;
  if (isThreadArtifact && "url" in snapshot.navStatus) {
    artifactFeedback.registerThreadToolbar({
      url: snapshot.navStatus.url,
      tabId: snapshot.tabId,
    });
  }
  try {
    await ensure();
  } catch {
    if (isThreadArtifact) artifactFeedback.clearThreadToolbar(snapshot.tabId);
  }
}
