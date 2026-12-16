/**
 * [INPUT]: Enabled navigation tabs.
 * [OUTPUT]: Track header presentation mode (PRs | Issues capsule vs single-capability plain title).
 * [POS]: Pure degradation logic for Proposal 1's header-embedded PRs | Issues capsule.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { NavigationTab } from "../../layout/workspace/navigation-tab-order";

export type TrackHeaderMode = "capsule" | "single";

export function resolveTrackHeaderMode(enabledTabs: readonly NavigationTab[]): TrackHeaderMode {
  const hasPullRequests = enabledTabs.includes("pullRequests");
  const hasIssues = enabledTabs.includes("issues");
  return hasPullRequests && hasIssues ? "capsule" : "single";
}
