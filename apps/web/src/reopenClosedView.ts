import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
// bottega: Restore a canvas through the same preview path as its original link.
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { openArtifactPreview } from "./bottega/artifacts/openArtifactPreview";

import type { OpenPreviewMutation } from "./browser/openFileInPreview";
import type { ClosedView, ClosedViewEntry } from "./closedViewStore";
import { openPreviewSession } from "./components/preview/openPreviewSession";
import {
  rightPanelHostRef,
  type RightPanelSurface,
  selectThreadRightPanelState,
  type ThreadRightPanelState,
  useRightPanelStore,
} from "./rightPanelStore";

export interface ReopenOwnerState {
  environmentKnown: boolean;
  catalogReady: boolean;
  ownerExists: boolean;
  /** False only for a side chat tab whose thread is gone, or a workflow run gone from its list. */
  sideChatExists: boolean;
  shellLive: boolean;
  panel: ThreadRightPanelState;
}

export function planNextReopen(
  entries: readonly ClosedViewEntry[],
  ownerState: (entry: ClosedViewEntry) => ReopenOwnerState,
): { drop: ClosedViewEntry[]; restore: ClosedViewEntry | null } {
  const drop: ClosedViewEntry[] = [];
  for (const entry of entries) {
    const owner = ownerState(entry);
    if (!owner.environmentKnown) {
      if (!owner.catalogReady) break;
      drop.push(entry);
      continue;
    }
    if (!owner.ownerExists || !owner.sideChatExists) {
      if (owner.shellLive) continue;
      break;
    }
    const alreadyOpen =
      entry.kind === "panel-tab"
        ? owner.panel.isOpen && owner.panel.surfaces.some((s) => s.id === entry.surface.id)
        : owner.panel.surfaces.some(
            (s) => s.kind === "preview" && s.resourceId === entry.snapshot.tabId,
          );
    if (alreadyOpen) {
      drop.push(entry);
      continue;
    }
    return { drop, restore: entry };
  }
  return { drop, restore: null };
}

export function pullRequestsSearchForRestore<S extends object>(
  preferences: S,
  selected: RightPanelSurface | null,
) {
  if (selected?.kind !== "pull-request") return preferences;
  return {
    ...preferences,
    repository: selected.repository,
    number: selected.number,
    selectedProjectId: selected.projectId as ProjectId,
    ...(selected.host === undefined ? {} : { selectedHost: selected.host }),
    ...(selected.environmentId === undefined
      ? {}
      : { selectedEnvironmentId: selected.environmentId as EnvironmentId }),
  };
}

export function issuesSearchForRestore<S extends object>(
  preferences: S,
  selected: RightPanelSurface | null,
) {
  if (selected?.kind !== "issue") return preferences;
  return {
    ...preferences,
    ...(selected.environmentId === undefined
      ? {}
      : { selectedEnvironmentId: selected.environmentId as EnvironmentId }),
    selectedProjectId: selected.projectId as ProjectId,
    ...(selected.host === undefined ? {} : { selectedHost: selected.host }),
    tracker: selected.tracker,
    scope: selected.scope,
    key: selected.key,
  };
}

export async function reopenClosedView(
  view: ClosedView,
  options: {
    openPreview: OpenPreviewMutation;
    workspaceAvailable: boolean;
  },
): Promise<boolean> {
  const panels = useRightPanelStore.getState();
  const ref = view.threadRef;

  if (view.kind === "browser") {
    // bottega: A design is identified by its source item, even when its preview URL has expired.
    if (view.snapshot.artifactItemId !== undefined) {
      const source = view.snapshot.artifactThreadId
        ? scopeThreadRef(ref.environmentId, view.snapshot.artifactThreadId)
        : ref;
      const result = await openArtifactPreview(
        source,
        view.snapshot.artifactItemId,
        view.panelHostThreadRef ?? ref,
        ref,
      );
      return result._tag === "Success";
    }
    const url = view.snapshot.navStatus._tag === "Idle" ? undefined : view.snapshot.navStatus.url;
    const result = await openPreviewSession({
      openPreview: options.openPreview,
      threadRef: ref,
      ...(url === undefined ? {} : { url }),
      ...(view.snapshot.viewport === undefined ? {} : { viewport: view.snapshot.viewport }),
      ...(view.snapshot.profileId === undefined ? {} : { profileId: view.snapshot.profileId }),
      ...(view.snapshot.zoomFactor === undefined ? {} : { zoomFactor: view.snapshot.zoomFactor }),
      ...(view.snapshot.colorScheme === undefined
        ? {}
        : { colorScheme: view.snapshot.colorScheme }),
    });
    if (result._tag === "Failure") return false;
    // bottega: Reopen inherited or cross-thread previews back into their closing panel host while preserving owner threadRef.
    if (view.panelHostThreadRef) {
      panels.openBrowser(view.panelHostThreadRef, result.value.tabId, ref);
    } else {
      panels.openBrowser(ref, result.value.tabId);
    }
    return true;
  }
  const surface = view.surface;
  if (
    !options.workspaceAvailable &&
    (surface.kind === "files" || (surface.kind === "file" && !surface.attachment))
  )
    return false;
  switch (surface.kind) {
    case "preview":
      if (surface.resourceId !== null) return false;
      panels.openBrowser(ref, null);
      break;
    case "file":
      if (surface.attachment) panels.openAttachment(ref, surface.attachment);
      else {
        // bottega: Keep identically named files in different checkouts separate on reopen.
        panels.openFile(
          ref,
          surface.relativePath,
          surface.revealLine ?? undefined,
          "kept",
          surface.targetThreadRef,
        );
        if (typeof surface.folderTrail === "string") {
          panels.navigateFolder(ref, surface.id, surface.relativePath, surface.folderTrail);
        }
      }
      break;
    case "files": {
      const rootAlreadyExists = selectThreadRightPanelState(
        panels.byThreadKey,
        rightPanelHostRef(ref),
        // bottega: Each checkout has its own Files card and breadcrumb trail.
      ).surfaces.some((current) => current.id === surface.id);
      panels.open(ref, "files", surface.targetThreadRef);
      if (!rootAlreadyExists && typeof surface.folderTrail === "string") {
        panels.navigateFolder(ref, surface.id, "", surface.folderTrail);
      }
      break;
    }
    // bottega: Restore the diff of the original group member.
    case "diff":
      panels.open(ref, "diff", surface.targetThreadRef);
      break;
    case "device":
      if (surface.target) {
        panels.openDevice(ref, surface.target);
        if (surface.title) panels.renameDevice(ref, surface.id, surface.title, surface.title);
      } else panels.open(ref, "device");
      break;
    case "pull-request":
      panels.openPullRequest(ref, surface);
      break;
    case "issue":
      panels.openIssue(ref, surface);
      break;
    // bottega: Reopen Apps in their original thread panel.
    case "app":
      panels.openApp(ref, surface);
      break;
    case "thread":
      panels.openThread(ref, surface.threadId);
      break;
    case "linked-thread":
      panels.openLinkedThread(ref, surface);
      break;
    case "workflow-run":
      return false;
    default:
      panels.open(ref, surface.kind);
  }
  return true;
}
