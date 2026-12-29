/**
 * [INPUT]: Projected mobile thread list items, active sidebar row layout, selection state, and pinned disclosure state.
 * [OUTPUT]: Route C zero-leading-icon line layout, group template mode, collapsible Pinned/Inbox section headers, proximity-aware section top breaks, and smart multi-line row hairlines with selected-pill avoidance.
 * [POS]: Centralizes Bottega Route C layout, section spacing, and hairline rules shared across phone Home and iPad split sidebars.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  applySidebarRowPreset,
  detectSidebarRowPreset,
  type readSidebarRows,
} from "@t3tools/client-runtime/bottega/sidebar-templates";
import type {
  SidebarRowLayout,
  SidebarRowToken,
  SidebarRowVisibleLine,
} from "@t3tools/client-runtime/thread-row-layout";

import { scopedThreadKey } from "../../../lib/scopedEntities";
import { isSelectedPendingTask } from "./projectFolderRows";
import type { MobileSectionTopBreak } from "./threadListRowInsets";
import type { ThreadListListItem } from "../../threads/threadList";

export type { MobileSectionTopBreak };

const VISIBLE_LINES: readonly SidebarRowVisibleLine[] = ["top", "middle", "bottom"];

export type MobileGroupTemplateMode = "minimal" | "compact" | "three-line";

type MobileSectionFamily = "pinned" | "inbox" | "project" | "utility-shelf";

type MobileSectionHeaderItem = Extract<
  ThreadListListItem,
  {
    readonly type:
      | "pinned-shelf"
      | "inbox-shelf"
      | "project-folder"
      | "working-shelf"
      | "snoozed-shelf"
      | "settled-shelf";
  }
>;

function sectionFamilyOf(item: ThreadListListItem): MobileSectionFamily | null {
  switch (item.type) {
    case "pinned-shelf":
      return "pinned";
    case "inbox-shelf":
      return "inbox";
    case "project-folder":
      return "project";
    case "working-shelf":
    case "snoozed-shelf":
    case "settled-shelf":
      return "utility-shelf";
    default:
      return null;
  }
}

function isSectionHeaderItem(item: ThreadListListItem): item is MobileSectionHeaderItem {
  return sectionFamilyOf(item) !== null;
}

/** Stamps proximity-aware topBreak onto section headers: contiguous siblings get zero dead margin, true section transitions get a divider break. */
function withSectionTopBreak(
  previous: ThreadListListItem | undefined,
  current: ThreadListListItem,
): ThreadListListItem | null {
  if (!isSectionHeaderItem(current)) return null;
  const topBreak: MobileSectionTopBreak =
    previous === undefined
      ? "first"
      : sectionFamilyOf(previous) === sectionFamilyOf(current)
        ? "compact"
        : "section";
  return current.topBreak === topBreak ? current : { ...current, topBreak };
}

export interface RouteCSidebarLinePlan {
  readonly layout: SidebarRowLayout;
  readonly titleLine: SidebarRowVisibleLine;
  /** Non-title line where Route C relocates a compact inline project icon + name when outside a project folder. */
  readonly inlineProjectLine: SidebarRowVisibleLine | null;
  /** Whether the relocated compact project chip should also include projectName (when projectName was hidden in the mobile default). */
  readonly injectProjectName: boolean;
  /** Whether the secondary line's environment field is only from the default mobile compact layout and can be omitted on single-machine online rows when projectName is injected. */
  readonly preferProjectOverSingleEnvironment: boolean;
}

/** Whether the active template renders more than one line on regular conversation cards. */
export function isMultiLineSidebarLayout(layout: SidebarRowLayout): boolean {
  const nonEmptyLines = VISIBLE_LINES.filter((line) =>
    layout[line].some((token) => token.id !== "spacer"),
  );
  return nonEmptyLines.length > 1;
}

/** Keeps pinned/unfoldered rows project-aware when the list is organized by project. */
export function resolveRouteCUnfolderedLayout(
  layout: SidebarRowLayout,
  input: Parameters<typeof readSidebarRows>[0],
): SidebarRowLayout {
  if (!input.folders) return layout;
  const preset = detectSidebarRowPreset(layout, input);
  if (preset !== "custom") {
    return applySidebarRowPreset(layout, preset, { ...input, folders: false });
  }
  const hasProjectIdentity = VISIBLE_LINES.some((line) =>
    layout[line].some((token) => token.id === "projectIcon" || token.id === "projectName"),
  );
  if (hasProjectIdentity) return layout;
  const titleLine =
    VISIBLE_LINES.find((line) => layout[line].some((token) => token.id === "title")) ?? "top";
  const injected: SidebarRowToken = {
    id: "projectIcon",
    form: "compact",
    key: "route-c-pinned-project-icon",
  };
  if (!isMultiLineSidebarLayout(layout)) {
    const tokens = layout[titleLine];
    const spacerIndex = tokens.findIndex((token) => token.id === "spacer");
    const insertAt =
      spacerIndex >= 0
        ? spacerIndex + 1
        : Math.max(
            0,
            tokens.findIndex((token) => token.id === "title"),
          ) + 1;
    return {
      ...layout,
      [titleLine]: [...tokens.slice(0, insertAt), injected, ...tokens.slice(insertAt)],
    };
  }
  return {
    ...layout,
    [titleLine]: [injected, ...layout[titleLine]],
  };
}

/** Maps any sidebar thread row layout into the matching single-row group presentation mode. */
export function resolveMobileGroupTemplateMode(
  layout: SidebarRowLayout,
  inFolder: boolean,
): {
  readonly mode: MobileGroupTemplateMode;
  readonly preferBranch: boolean;
} {
  const activeLines = VISIBLE_LINES.filter((line) =>
    layout[line].some((token) => token.id !== "spacer"),
  );
  const preferBranch = VISIBLE_LINES.some((line) =>
    layout[line].some((token) => token.id === "branch"),
  );
  if (activeLines.length <= 1) {
    return { mode: "minimal", preferBranch };
  }
  const titleLine =
    VISIBLE_LINES.find((line) => layout[line].some((t) => t.id === "title")) ?? "top";
  if (!inFolder && titleLine === "middle" && activeLines.length >= 3) {
    return { mode: "three-line", preferBranch };
  }
  return { mode: "compact", preferBranch };
}

/** Keeps title lines free of leading icons and relocates compact project metadata onto Line 2 outside folders. */
export function relocateRouteCSidebarLines(
  layout: SidebarRowLayout,
  inFolder: boolean,
  hasExplicitTemplate = false,
): RouteCSidebarLinePlan {
  const titleLine =
    VISIBLE_LINES.find((line) => layout[line].some((token) => token.id === "title")) ?? "top";
  const stripToken = (tokens: readonly SidebarRowToken[], id: SidebarRowToken["id"]) =>
    tokens.filter((token) => token.id !== id);

  if (inFolder) {
    return {
      layout,
      titleLine,
      inlineProjectLine: null,
      injectProjectName: false,
      preferProjectOverSingleEnvironment: false,
    };
  }

  const titleIndex = layout[titleLine].findIndex((token) => token.id === "title");
  const titleHasLeadingProjectIcon = layout[titleLine].some(
    (token, index) => token.id === "projectIcon" && (titleIndex < 0 || index < titleIndex),
  );
  if (!titleHasLeadingProjectIcon) {
    return {
      layout,
      titleLine,
      inlineProjectLine: null,
      injectProjectName: false,
      preferProjectOverSingleEnvironment: false,
    };
  }

  const nextLayout: SidebarRowLayout = {
    ...layout,
    [titleLine]: stripToken(layout[titleLine], "projectIcon"),
  };

  // Find the first non-title line carrying content (e.g. compact's middle or bottom line).
  const secondaryLine =
    VISIBLE_LINES.find(
      (line) => line !== titleLine && nextLayout[line].some((token) => token.id !== "spacer"),
    ) ?? null;

  if (secondaryLine === null) {
    // Minimal 1-line mode: pure flush title on Line 1 without a leading icon.
    return {
      layout: nextLayout,
      titleLine,
      inlineProjectLine: null,
      injectProjectName: false,
      preferProjectOverSingleEnvironment: false,
    };
  }

  const hasProjectNameAnywhere = VISIBLE_LINES.some((line) =>
    nextLayout[line].some((token) => token.id === "projectName"),
  );
  const secondaryHasEnvironment = nextLayout[secondaryLine].some(
    (token) => token.id === "environment",
  );

  return {
    layout: nextLayout,
    titleLine,
    inlineProjectLine: secondaryLine,
    injectProjectName: !hasProjectNameAnywhere,
    preferProjectOverSingleEnvironment:
      !hasExplicitTemplate && !hasProjectNameAnywhere && secondaryHasEnvironment,
  };
}

function isPinnedRow(item: ThreadListListItem): boolean {
  if (item.type === "thread") return item.item.variant === "card" && item.item.pinned;
  if (item.type === "group") {
    return item.mobileGroup?.section === "pinned" || item.heading.section === "pinned";
  }
  return false;
}

function isSelectedListItem(
  item: ThreadListListItem,
  selectedThreadKey: string | null,
  selectedPendingKey: string | null | undefined,
): boolean {
  if (item.type === "pending") {
    return isSelectedPendingTask(item.pendingTask, selectedPendingKey, selectedThreadKey);
  }
  if (item.type === "thread") {
    return (
      selectedThreadKey !== null &&
      scopedThreadKey(item.item.thread.environmentId, item.item.thread.id) === selectedThreadKey
    );
  }
  if (item.type === "group" && item.mobileGroup) {
    return (
      item.mobileGroup.isSelected ||
      (selectedThreadKey !== null &&
        item.mobileGroup.members.some(
          (member) => scopedThreadKey(member.environmentId, member.id) === selectedThreadKey,
        ))
    );
  }
  return false;
}

function isMultiLineCardRow(item: ThreadListListItem, multiLineTemplate: boolean): boolean {
  if (!multiLineTemplate) return false;
  if (item.type === "pending") return true;
  if (item.type === "thread") return item.item.variant === "card";
  if (item.type === "group" && item.mobileGroup) {
    return !item.mobileGroup.isSnoozed && !item.mobileGroup.isSettled;
  }
  return false;
}

function isActiveUnpinnedInboxRow(item: ThreadListListItem): boolean {
  if (item.type === "thread") {
    return item.item.variant === "card" && !item.item.pinned && !item.item.snoozed;
  }
  if (item.type === "group" && item.mobileGroup) {
    return item.mobileGroup.section === "active";
  }
  return false;
}

/** Adds collapsible Pinned and static Inbox headers and computes smart multi-line hairlines that avoid selected rows. */
export function decorateMobileThreadListItems(input: {
  readonly items: readonly ThreadListListItem[];
  readonly folderMode: boolean;
  readonly searching: boolean;
  readonly pinnedShelfExpanded: boolean;
  readonly shelfDisabled: boolean;
  readonly multiLineTemplate: boolean;
  readonly selectedThreadKey: string | null;
  readonly selectedPendingKey?: string | null | undefined;
}): ThreadListListItem[] {
  const { items, folderMode, searching, pinnedShelfExpanded, shelfDisabled, multiLineTemplate } =
    input;

  let working: ThreadListListItem[] = [...items];

  if (!searching) {
    const pinnedRows: ThreadListListItem[] = [];
    const restRows: ThreadListListItem[] = [];
    for (const row of working) {
      if (isPinnedRow(row)) pinnedRows.push(row);
      else restRows.push(row);
    }

    if (pinnedRows.length > 0) {
      const visiblePinned = pinnedShelfExpanded
        ? pinnedRows
        : pinnedRows.filter((row) =>
            isSelectedListItem(row, input.selectedThreadKey, input.selectedPendingKey),
          );
      const next: ThreadListListItem[] = [
        {
          type: "pinned-shelf",
          key: "pinned-shelf",
          count: pinnedRows.length,
          expanded: pinnedShelfExpanded,
          disabled: shelfDisabled,
        },
        ...visiblePinned,
      ];

      // In Inbox mode, keep Unsent drafts separate and insert "Inbox" directly before active rows.
      if (!folderMode) {
        let firstActiveIndex = -1;
        for (let index = 0; index < restRows.length; index += 1) {
          const row = restRows[index]!;
          if (row.type === "pending") continue;
          if (isActiveUnpinnedInboxRow(row)) firstActiveIndex = index;
          break;
        }
        if (firstActiveIndex >= 0) {
          next.push(
            ...restRows.slice(0, firstActiveIndex),
            { type: "inbox-shelf", key: "inbox-shelf" },
            ...restRows.slice(firstActiveIndex),
          );
        } else {
          next.push(...restRows);
        }
      } else {
        next.push(...restRows);
      }
      working = next;
    }
  }

  return working.map((entry, index) => {
    const decoratedHeader = withSectionTopBreak(working[index - 1], entry);
    if (decoratedHeader !== null) return decoratedHeader;

    const canHaveDivider =
      entry.type === "thread" ||
      entry.type === "pending" ||
      (entry.type === "group" && entry.mobileGroup !== undefined);
    if (!canHaveDivider) return entry;

    const next = working[index + 1];
    const currentMulti = isMultiLineCardRow(entry, multiLineTemplate);
    const sameBucket =
      next !== undefined && (entry.type === "pending") === (next.type === "pending");
    const nextMulti =
      sameBucket &&
      !(next.type === "pending" && next.showPendingDivider) &&
      isMultiLineCardRow(next, multiLineTemplate);
    const currentSelected = isSelectedListItem(
      entry,
      input.selectedThreadKey,
      input.selectedPendingKey,
    );
    const nextSelected =
      next !== undefined &&
      isSelectedListItem(next, input.selectedThreadKey, input.selectedPendingKey);

    const showTrailingDivider = currentMulti && nextMulti && !currentSelected && !nextSelected;
    if (entry.type === "pending") {
      const pendingTopBreak: MobileSectionTopBreak | undefined = entry.showPendingDivider
        ? index === 0
          ? "first"
          : "section"
        : undefined;
      if (
        entry.showTrailingDivider === showTrailingDivider &&
        entry.pendingTopBreak === pendingTopBreak
      ) {
        return entry;
      }
      return { ...entry, showTrailingDivider, pendingTopBreak };
    }
    if (entry.showTrailingDivider === showTrailingDivider) return entry;
    return { ...entry, showTrailingDivider };
  });
}
