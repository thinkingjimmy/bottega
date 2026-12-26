/**
 * [INPUT]: Stored thread rows, local sidebar profiles, and the client's layout defaults.
 * [OUTPUT]: Organization choices, portable presets, line folding, and independent inbox and folder edits.
 * [POS]: Shared sidebar preferences and row projection for web and native clients.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { SidebarRowProfiles } from "@t3tools/contracts/settings";
import { msg } from "gt-i18n";
import {
  MOBILE_DEFAULT_STORED_LAYOUT,
  SIDEBAR_ROW_ITEMS,
  storedSidebarRowLayout,
  withoutSidebarRowItem,
  type SidebarRowItemId,
  type SidebarRowToken,
  type SidebarRowVisibleLine,
  DEFAULT_SIDEBAR_ROW_LAYOUT,
  resolveSidebarRowLayout,
  type resolveSidebarRowLines,
  setSidebarRowLineKept,
  type SidebarRowLayout,
  type StoredSidebarRowLayout,
} from "../threadRowLayout.ts";

export const SIDEBAR_ROW_PRESET_IDS = ["minimal", "compact", "standard", "developer"] as const;
export type SidebarRowPresetId = (typeof SIDEBAR_ROW_PRESET_IDS)[number];
export const DEFAULT_SIDEBAR_ROW_PRESET_ID: SidebarRowPresetId = "minimal";

const LINES: readonly SidebarRowVisibleLine[] = ["top", "middle", "bottom"];

// Compact rows use the second editor line, leaving the third available for new fields.
const MOBILE_ROWS = {
  ...MOBILE_DEFAULT_STORED_LAYOUT,
  middle: MOBILE_DEFAULT_STORED_LAYOUT.bottom,
  bottom: [],
};
const PRESET_STORED_LAYOUTS: Record<SidebarRowPresetId, StoredSidebarRowLayout> = {
  minimal: {},
  compact: {
    top: ["projectIcon", "title", "spacer", "time"],
    middle: ["projectName", "spacer", "pullRequest", "agents"],
    bottom: [],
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

// Use shorter labels for chips in the editor. Reuse the full labels everywhere else.
export function sidebarFieldLabel(id: SidebarRowItemId) {
  switch (id) {
    case "branch":
      return msg("Branch");
    case "terminals":
      return msg("Terminals");
    case "devices":
      return msg("Devices");
    case "subagents":
      return msg("Subagents");
    default:
      return SIDEBAR_ROW_ITEMS.find((item) => item.id === id)!.label;
  }
}

export const ORGANIZATIONS = [
  { id: "projects", label: msg({ context: "sidebar thread organization mode" })`Projects` },
  { id: "inbox", label: msg("Inbox · One list") },
  { id: "working", label: msg("Inbox · Working group") },
] as const;
export type SidebarOrganization = (typeof ORGANIZATIONS)[number]["id"];
export function sidebarOrganization(folders: boolean, working: boolean): SidebarOrganization {
  return folders ? "projects" : working ? "working" : "inbox";
}

export const TEMPLATE_LABELS = {
  minimal: msg({ context: "sidebar thread row preset" })`Minimal`,
  compact: msg({ context: "sidebar thread row preset" })`Compact`,
  standard: msg({ context: "sidebar thread row preset" })`Standard`,
  developer: msg({ context: "sidebar thread row developer preset" })`Dev`,
  custom: msg({ context: "sidebar thread row preset" })`Custom`,
};
export const TEMPLATE_IDS = [...SIDEBAR_ROW_PRESET_IDS, "custom"] as const;

export interface SidebarScope {
  readonly folders?: boolean;
  readonly mobile?: boolean;
}
export interface SidebarPreferences extends SidebarScope {
  readonly stored?: StoredSidebarRowLayout;
  readonly profiles?: SidebarRowProfiles;
}

export function editableLines(folders: boolean): readonly SidebarRowVisibleLine[] {
  return folders ? ["top", "bottom"] : LINES;
}

export function isFolderField(token: SidebarRowToken) {
  return token.id !== "projectIcon" && token.id !== "projectName";
}

function projectRows(layout: SidebarRowLayout): SidebarRowLayout {
  const all = [...layout.top, ...layout.middle, ...layout.bottom, ...layout.hidden];
  const title = all.find((t) => t.id === "title")!;
  const time = all.find((t) => t.id === "time")!;
  const titleLine = LINES.find((line) => layout[line].includes(title))!;
  const fields = (line: SidebarRowVisibleLine) => {
    const tokens = layout[line].filter((t) => isFolderField(t) && t !== title && t !== time);
    // Omit a spacer left behind by a project heading before merging the remaining lines.
    if (layout[line].some((t) => !isFolderField(t)) && tokens.every((t) => t.id === "spacer"))
      return [];
    return tokens;
  };
  return {
    top: [title, ...fields(titleLine), time],
    middle: [],
    bottom: LINES.filter((line) => line !== titleLine).flatMap(fields),
    hidden: [
      ...layout.hidden.filter((t) => t !== time && isFolderField(t)),
      ...all.filter((t) => !isFolderField(t)),
    ],
    keepLines: layout.keepLines,
  };
}

function normalize(layout: SidebarRowLayout, scope: SidebarScope) {
  const available =
    scope.mobile && !layout.hidden.some((t) => t.id === "terminals")
      ? withoutSidebarRowItem(layout, "terminals")
      : layout;
  return scope.folders ? projectRows(available) : available;
}

function preset(id: SidebarRowPresetId, scope: SidebarScope): SidebarRowLayout {
  const rows = PRESET_STORED_LAYOUTS[id];
  if (scope.mobile && id === "compact")
    return normalize(resolveSidebarRowLayout({}, MOBILE_ROWS), scope);
  if (scope.folders && id === "compact")
    return normalize(
      resolveSidebarRowLayout({ ...rows, middle: ["pullRequest", "spacer", "agents"] }),
      scope,
    );
  const layout = id === "minimal" ? DEFAULT_SIDEBAR_ROW_LAYOUT : resolveSidebarRowLayout(rows);
  return normalize(layout, scope);
}

function lineSignature(layout: SidebarRowLayout): string {
  return LINES.map((line) =>
    layout[line].map((token) => (token.form ? `${token.id}:${token.form}` : token.id)).join(","),
  ).join("|");
}

export function detectSidebarRowPreset(
  layout: SidebarRowLayout,
  scope: SidebarScope = {},
): SidebarRowPresetId | "custom" {
  const signature = lineSignature(layout);
  return (
    SIDEBAR_ROW_PRESET_IDS.find((id) => lineSignature(preset(id, scope)) === signature) ?? "custom"
  );
}

export function applySidebarRowPreset(
  current: SidebarRowLayout,
  id: SidebarRowPresetId,
  scope: SidebarScope = {},
): SidebarRowLayout {
  return { ...preset(id, scope), keepLines: current.keepLines };
}

export function isUniformCardHeight(layout: SidebarRowLayout): boolean {
  return layout.keepLines.length > 0;
}

export function setUniformCardHeight(layout: SidebarRowLayout, enabled: boolean): SidebarRowLayout {
  return setSidebarRowLineKept(setSidebarRowLineKept(layout, "middle", enabled), "bottom", enabled);
}

export function hasCustomRowLines(layout: SidebarRowLayout): boolean {
  return detectSidebarRowPreset(layout) !== DEFAULT_SIDEBAR_ROW_PRESET_ID;
}

/** Reserve space for missing values only on configured lines. Never move fields between lines. */
export const resolveTemplateLines: typeof resolveSidebarRowLines = (input) => {
  const resolve = (line: SidebarRowVisibleLine) => {
    const tokens = input.lines[line];
    if (line === input.titleLine) return tokens;
    const keep = line === "top" ? input.keepLines.length > 0 : input.keepLines.includes(line);
    return tokens.some((token) => token.id !== "spacer" && (keep || input.hasContent(token)))
      ? tokens
      : null;
  };
  return { top: resolve("top"), middle: resolve("middle"), bottom: resolve("bottom") };
};

export function readSidebarRows(
  input: SidebarPreferences,
  restoreCustom = false,
): SidebarRowLayout {
  const defaults = input.mobile ? MOBILE_ROWS : undefined;
  const inbox = resolveSidebarRowLayout(input.stored ?? {}, defaults);
  const custom = input.folders ? input.profiles?.customFolders : input.profiles?.customInbox;
  const saved =
    (restoreCustom ? custom : undefined) ?? (input.folders ? input.profiles?.folders : undefined);
  const layout = saved ? resolveSidebarRowLayout(saved, defaults) : inbox;
  return normalize({ ...layout, keepLines: inbox.keepLines }, input);
}

export function saveSidebarRows(input: SidebarPreferences, next: SidebarRowLayout, reset = false) {
  const defaults = input.mobile ? MOBILE_ROWS : undefined;
  const store = (layout: SidebarRowLayout) => storedSidebarRowLayout(layout, defaults);
  const layout = normalize(next, input);
  const inbox = input.folders
    ? { ...resolveSidebarRowLayout(input.stored ?? {}, defaults), keepLines: next.keepLines }
    : layout;
  // Snapshot the previous projection before changing the inbox for the first time.
  const folders = input.folders ? layout : readSidebarRows({ ...input, folders: true });
  const profiles: { -readonly [K in keyof SidebarRowProfiles]: SidebarRowProfiles[K] } = {
    ...input.profiles,
  };
  const stored = store(inbox);
  const projected = readSidebarRows({ mobile: input.mobile === true, folders: true, stored });
  if (lineSignature(folders) === lineSignature(projected)) delete profiles.folders;
  else profiles.folders = store(folders);
  const key = input.folders ? "customFolders" : "customInbox";
  const previous = readSidebarRows(input);
  if (reset) delete profiles[key];
  else if (detectSidebarRowPreset(layout, input) === "custom") profiles[key] = store(layout);
  else if (detectSidebarRowPreset(previous, input) === "custom") profiles[key] = store(previous);
  return { stored, profiles };
}

/** Two strokes per sketch. Both clients use the same 56 x 24 view box. */
export const SIDEBAR_SKETCHES = {
  projects: ["M3 4h5l2 2h5v7H3z M21 8h31", "M9 16v5h5 M21 15h23 M21 21h16"],
  inbox: ["M14 5h37", "M5 5h2 M5 12h2 M5 19h2 M14 12h27 M14 19h32"],
  working: ["M14 4h37", "M5 4h2 M5 10h2 M14 10h27 M5 19h2 M14 19h19 M46 17l3 3 3-3"],
  minimal: ["M5 12h28", "M46 12h5"],
  compact: ["M5 8h24", "M5 16h10 M46 8h5 M46 16h5"],
  standard: ["M5 8h31", "M5 16h12 M46 8h5 M38 16h3 M46 16h5"],
  developer: ["M5 8h23", "M5 16h1 M11 16h13 M46 8h5 M38 16h3 M46 16h5"],
  custom: ["M21 6h4 M29 6h6 M27 4v4 M21 12h8 M33 12h2 M31 10v4 M21 18h2 M27 18h8 M25 16v4", ""],
} as const;
export type SidebarChoice = keyof typeof SIDEBAR_SKETCHES;
