/**
 * [INPUT]: Enabled navigation tabs, localized title strings, container width, font scale, and measured tab bounds.
 * [OUTPUT]: Track header presentation mode, width-aware PR label selection, active underline metrics, and cross-tab glide detection.
 * [POS]: Pure layout and transition logic for Proposal A's editorial dual-title Track header switcher.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { NavigationTab, SharedSlotTab } from "../../layout/workspace/navigation-tab-order";

export type TrackHeaderMode = "tabs" | "single";

export interface TrackHeaderTabLayout {
  readonly x: number;
  readonly width: number;
}

export interface TrackHeaderIndicatorMetrics {
  readonly x: number;
  readonly width: number;
}

export const TRACK_HEADER_MAX_FONT_SCALE = 1.4;

const INDICATOR_MIN_WIDTH = 18;
const INDICATOR_MAX_WIDTH = 28;
const INDICATOR_WIDTH_RATIO = 0.34;
const ESTIMATED_WIDTH_BUFFER = 8;

export function resolveTrackHeaderMode(enabledTabs: readonly NavigationTab[]): TrackHeaderMode {
  const hasPullRequests = enabledTabs.includes("pullRequests");
  const hasIssues = enabledTabs.includes("issues");
  return hasPullRequests && hasIssues ? "tabs" : "single";
}

function estimateTitleWidth(label: string, fontSize: number): number {
  let units = 0;
  for (const char of label.trim()) {
    const code = char.codePointAt(0) ?? 0;
    if (char === " ") units += 0.32;
    else if (code >= 0x2e80) units += 1.02;
    else units += 0.58;
  }
  return Math.ceil(units * fontSize);
}

/**
 * Prefers the full Pull requests title so the editorial header avoids abbreviations,
 * falling back to the compact PR label only when a narrow pane, Dynamic Type scale,
 * or long locale cannot fit both titles.
 */
export function resolveTrackHeaderPullRequestsLabel(input: {
  readonly fullLabel: string;
  readonly compactLabel: string;
  readonly issuesLabel: string;
  readonly availableWidth: number;
  readonly fontSize: number;
  readonly fontScale?: number;
  readonly maxFontSizeMultiplier?: number;
  readonly gap: number;
}): string {
  if (input.fullLabel === input.compactLabel || input.availableWidth <= 0) {
    return input.fullLabel;
  }
  const maxScale = input.maxFontSizeMultiplier ?? TRACK_HEADER_MAX_FONT_SCALE;
  const effectiveFontScale = Math.min(Math.max(input.fontScale ?? 1, 1), maxScale);
  const effectiveFontSize = input.fontSize * effectiveFontScale;
  const requiredWidth =
    estimateTitleWidth(input.fullLabel, effectiveFontSize) +
    input.gap +
    estimateTitleWidth(input.issuesLabel, effectiveFontSize) +
    ESTIMATED_WIDTH_BUFFER;
  return requiredWidth <= input.availableWidth ? input.fullLabel : input.compactLabel;
}

export function computeTrackHeaderIndicator(
  measured: Partial<Record<SharedSlotTab, TrackHeaderTabLayout>>,
  activeTab: SharedSlotTab,
): TrackHeaderIndicatorMetrics | null {
  const slot = measured[activeTab];
  if (!slot || slot.width <= 0) return null;
  const preferredWidth = Math.min(
    INDICATOR_MAX_WIDTH,
    Math.max(INDICATOR_MIN_WIDTH, Math.round(slot.width * INDICATOR_WIDTH_RATIO)),
  );
  const width = Math.min(slot.width, preferredWidth);
  return {
    x: slot.x + (slot.width - width) / 2,
    width,
  };
}

/**
 * Returns the sibling Track tab to glide the indicator from when switching directly between
 * Pull requests and Issues—both in a shared visible app bar (Android) and across retained
 * per-tab headers (iOS)—and null when returning to the same tab from another dock section.
 */
export function resolveTrackHeaderTransitionFrom(input: {
  readonly wasActive: boolean;
  readonly isActive: boolean;
  readonly previousTab: SharedSlotTab | null;
  readonly tab: SharedSlotTab;
  readonly lastActiveTrackTab: SharedSlotTab | null;
}): SharedSlotTab | null {
  if (!input.isActive) return null;
  if (input.wasActive) {
    return input.previousTab !== null && input.previousTab !== input.tab ? input.previousTab : null;
  }
  if (input.lastActiveTrackTab === null || input.lastActiveTrackTab === input.tab) return null;
  return input.lastActiveTrackTab;
}
