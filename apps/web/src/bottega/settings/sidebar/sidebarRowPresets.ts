/**
 * [INPUT]: Sidebar row layout primitives and helpers from ~/components/sidebar/sidebarRowLayout.
 * [OUTPUT]: Built-in sidebar thread row presets, preset detection, preset application, and uniform-height helpers.
 * [POS]: Pure layout preset logic for apps/web/src/bottega/settings/sidebar.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  DEFAULT_SIDEBAR_ROW_LAYOUT,
  resolveSidebarRowLayout,
  setSidebarRowLineKept,
  type SidebarRowLayout,
  type SidebarRowLine,
  type StoredSidebarRowLayout,
} from "~/components/sidebar/sidebarRowLayout";

export const SIDEBAR_ROW_PRESET_IDS = ["minimal", "compact", "standard", "developer"] as const;
export type SidebarRowPresetId = (typeof SIDEBAR_ROW_PRESET_IDS)[number];
export const DEFAULT_SIDEBAR_ROW_PRESET_ID: SidebarRowPresetId = "minimal";

const LINES: readonly SidebarRowLine[] = ["top", "middle", "bottom", "hidden"];

const PRESET_STORED_LAYOUTS: Record<SidebarRowPresetId, StoredSidebarRowLayout> = {
  minimal: {},
  compact: {
    top: ["projectIcon", "title", "spacer", "time"],
    middle: [],
    bottom: ["projectName", "spacer", "pullRequest", "agents"],
    hidden: ["environment:wide", "branch:wide", "terminals", "devices", "subagents", "issues"],
  },
  standard: {
    top: ["projectIcon", "projectName", "spacer", "time"],
    middle: ["title"],
    bottom: [
      "environment:wide",
      "spacer",
      "terminals",
      "devices",
      "subagents",
      "pullRequest",
      "issues",
      "agents",
    ],
    hidden: ["branch:wide"],
  },
  developer: {
    top: ["projectIcon", "projectName", "spacer", "time"],
    middle: ["title"],
    bottom: [
      "environment:compact",
      "branch:wide",
      "spacer",
      "terminals",
      "devices",
      "subagents",
      "pullRequest",
      "issues",
      "agents",
    ],
    hidden: [],
  },
};

function lineSignature(layout: SidebarRowLayout): string {
  return LINES.map((line) =>
    layout[line].map((token) => (token.form ? `${token.id}:${token.form}` : token.id)).join(","),
  ).join("|");
}

const PRESET_RESOLVED_LAYOUTS: Record<SidebarRowPresetId, SidebarRowLayout> = {
  minimal: DEFAULT_SIDEBAR_ROW_LAYOUT,
  compact: resolveSidebarRowLayout(PRESET_STORED_LAYOUTS.compact),
  standard: resolveSidebarRowLayout(PRESET_STORED_LAYOUTS.standard),
  developer: resolveSidebarRowLayout(PRESET_STORED_LAYOUTS.developer),
};

const PRESET_SIGNATURES: Record<SidebarRowPresetId, string> = {
  minimal: lineSignature(PRESET_RESOLVED_LAYOUTS.minimal),
  compact: lineSignature(PRESET_RESOLVED_LAYOUTS.compact),
  standard: lineSignature(PRESET_RESOLVED_LAYOUTS.standard),
  developer: lineSignature(PRESET_RESOLVED_LAYOUTS.developer),
};

/** Detects which built-in preset matches the row lines, ignoring `keepLines` so uniform-height toggles preserve preset selection. */
export function detectSidebarRowPreset(layout: SidebarRowLayout): SidebarRowPresetId | "custom" {
  const sig = lineSignature(layout);
  for (const id of SIDEBAR_ROW_PRESET_IDS) {
    if (PRESET_SIGNATURES[id] === sig) return id;
  }
  return "custom";
}

/** Applies a built-in preset while preserving the user's current uniform card height setting. */
export function applySidebarRowPreset(
  current: SidebarRowLayout,
  presetId: SidebarRowPresetId,
): SidebarRowLayout {
  const target = PRESET_RESOLVED_LAYOUTS[presetId];
  return {
    ...target,
    keepLines: [...current.keepLines],
  };
}

export function isUniformCardHeight(layout: SidebarRowLayout): boolean {
  return layout.keepLines.length > 0;
}

export function setUniformCardHeight(layout: SidebarRowLayout, enabled: boolean): SidebarRowLayout {
  return setSidebarRowLineKept(setSidebarRowLineKept(layout, "middle", enabled), "bottom", enabled);
}

/** True when any visible or hidden lane differs from Bottega's built-in default lanes (independent of `keepLines`). */
export function hasCustomRowLines(layout: SidebarRowLayout): boolean {
  return detectSidebarRowPreset(layout) !== DEFAULT_SIDEBAR_ROW_PRESET_ID;
}
