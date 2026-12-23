/**
 * [INPUT]: Stage and sidebar window layout metrics, target thread card bounds, and preview thread ordering.
 * [OUTPUT]: computeSidebarPreviewCamera (Z1 whole-sidebar camera zoom & vertical centering) and orderedFocusablePreviewThreadIds.
 * [POS]: Pure camera geometry and stepper ordering helpers for apps/web/src/bottega/settings/sidebar/SidebarPreviewStage.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { SidebarProjectSortOrder } from "@t3tools/contracts/settings";

import {
  sortPreviewProjects,
  type PreviewThreadStatus,
  type SidebarPreviewProject,
  type SidebarPreviewThread,
} from "./sidebarPreviewData";

export const Z1_ZOOM_SCALE = 1.19;
const Z1_MAX_TRANSLATE_Y = -6;
const Z1_BOTTOM_DOCK_CLEARANCE = 42;

export interface SidebarPreviewCameraInput {
  readonly zoomed: boolean;
  readonly stageHeight: number;
  readonly windowHeight: number;
  readonly windowBaseTop: number;
  readonly scrollTopInWindow: number;
  readonly cardTopInScroll: number;
  readonly cardHeight: number;
  readonly maxScrollTop: number;
}

export interface SidebarPreviewCameraResult {
  readonly scale: number;
  readonly translateY: number;
  readonly scrollTop: number;
}

/**
 * Computes Z1 whole-sidebar camera framing: magnifies the entire real sidebar window and pans
 * vertically so the active thread card sits cleanly centered above the bottom dock without exposing
 * a floating bottom edge.
 */
export function computeSidebarPreviewCamera(
  input: SidebarPreviewCameraInput,
): SidebarPreviewCameraResult {
  if (!input.zoomed) {
    return { scale: 1, translateY: 0, scrollTop: 0 };
  }

  const scale = Z1_ZOOM_SCALE;
  const cardCenterInWindow = input.scrollTopInWindow + input.cardTopInScroll + input.cardHeight / 2;
  const targetCenterY = (input.stageHeight - Z1_BOTTOM_DOCK_CLEARANCE) * 0.49;
  const idealTranslateY = targetCenterY - input.windowBaseTop - cardCenterInWindow * scale;

  const minTranslateY = Math.min(
    0,
    input.stageHeight - input.windowBaseTop - input.windowHeight * scale,
  );
  const maxTranslateY = Math.min(Z1_MAX_TRANSLATE_Y, Math.max(minTranslateY, Z1_MAX_TRANSLATE_Y));
  const translateY = Math.max(minTranslateY, Math.min(maxTranslateY, idealTranslateY));

  const desiredScrollTop = Math.max(0, (translateY - idealTranslateY) / scale);
  const scrollTop = Math.max(0, Math.min(Math.max(0, input.maxScrollTop), desiredScrollTop));

  return {
    scale,
    translateY: Math.round(translateY * 10) / 10,
    scrollTop: Math.round(scrollTop),
  };
}

const INBOX_STATUS_RANK: Record<PreviewThreadStatus, number> = {
  attention: 0,
  done: 1,
  working: 2,
  idle: 3,
};

/** Returns lane-rendered preview thread IDs in exact top-to-bottom visual sidebar order. */
export function orderedFocusablePreviewThreadIds(input: {
  readonly threads: readonly SidebarPreviewThread[];
  readonly projects: readonly SidebarPreviewProject[];
  readonly boringSidebarEnabled: boolean;
  readonly workingShelfEnabled: boolean;
  readonly projectSortOrder: SidebarProjectSortOrder;
}): readonly string[] {
  const pinned = input.threads.filter((thread) => thread.pinned);
  const unpinned = input.threads.filter((thread) => !thread.pinned);

  if (!input.boringSidebarEnabled) {
    const main = unpinned
      .filter((thread) => (input.workingShelfEnabled ? thread.status !== "working" : true))
      .toSorted((a, b) => INBOX_STATUS_RANK[a.status] - INBOX_STATUS_RANK[b.status]);
    return [...pinned, ...main].map((thread) => thread.id);
  }

  const orderedProjects = sortPreviewProjects(input.projects, input.projectSortOrder);
  const inFolders = orderedProjects.flatMap((project) =>
    unpinned.filter((thread) => thread.projectId === project.id),
  );
  return [...pinned, ...inFolders].map((thread) => thread.id);
}
