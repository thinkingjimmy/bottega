/**
 * [INPUT]: @t3tools/client-runtime/thread-row-layout's layout engine.
 * [OUTPUT]: LaneRowItemNodes type, laneRowItemNode, laneRowTitleLine, resolveLaneRowLines.
 * [POS]: Pure model of bottega/sidebar/rows: maps tokens to item nodes and places actions on the first visible line.
 * [PROTOCOL]: Update this header when making changes.
 */
import { resolveTemplateLines } from "@t3tools/client-runtime/bottega/sidebar-templates";
import type { ReactNode } from "react";

import type {
  SidebarRowLayout,
  SidebarRowToken,
  SidebarRowVisibleLine,
} from "@t3tools/client-runtime/thread-row-layout";

/** The row builds each item once; the lanes only arrange them. Forms pick wide or compact. */
export interface LaneRowItemNodes {
  readonly projectIcon: ReactNode;
  readonly projectName: ReactNode;
  readonly environmentWide: ReactNode;
  readonly environmentCompact: ReactNode;
  readonly branchWide: ReactNode;
  readonly branchCompact: ReactNode;
  readonly terminals: ReactNode;
  readonly devices: ReactNode;
  readonly subagents: ReactNode;
  readonly pullRequest: ReactNode;
  readonly issues: ReactNode;
  readonly agents: ReactNode;
  /** The status label, or the activity time when the thread has no status. */
  readonly time: ReactNode;
  readonly title: ReactNode;
}

/** The node one token renders, or null when this thread has nothing for it. */
export function laneRowItemNode(token: SidebarRowToken, items: LaneRowItemNodes): ReactNode {
  switch (token.id) {
    case "projectIcon":
      return items.projectIcon;
    case "projectName":
      return items.projectName;
    case "environment":
      return token.form === "compact" ? items.environmentCompact : items.environmentWide;
    case "branch":
      return token.form === "compact" ? items.branchCompact : items.branchWide;
    case "terminals":
      return items.terminals;
    case "devices":
      return items.devices;
    case "subagents":
      return items.subagents;
    case "pullRequest":
      return items.pullRequest;
    case "issues":
      return items.issues;
    case "agents":
      return items.agents;
    case "time":
      return items.time;
    case "title":
      return items.title;
    case "spacer":
      // The renderer substitutes its own flex span.
      return true;
  }
}

/** A spacer left at a line's edge by the folder merge would only pad it, so it drops out. */
function withoutStraySpacers(
  tokens: ReadonlyArray<SidebarRowToken>,
): ReadonlyArray<SidebarRowToken> {
  let start = 0;
  let end = tokens.length;
  while (start < end && tokens[start]!.id === "spacer") start++;
  while (end > start && tokens[end - 1]!.id === "spacer") end--;
  return tokens.slice(start, end);
}

/**
 * Drops trailing spacers (and absent items behind them) so a line ending before an `ml-auto`
 * status slot or empty right edge never lets a leftover spacer steal flex width or gap.
 */
function withoutTrailingVisibleSpacers(
  tokens: ReadonlyArray<SidebarRowToken>,
  hasContent: (token: SidebarRowToken) => boolean,
): ReadonlyArray<SidebarRowToken> {
  let lastVisible = tokens.length - 1;
  while (lastVisible >= 0) {
    const token = tokens[lastVisible]!;
    if (token.id !== "spacer" && hasContent(token)) break;
    lastVisible--;
  }
  return tokens.slice(0, lastVisible + 1);
}

const VISIBLE_LINES = ["top", "middle", "bottom"] as const;

/** The line the title sits on; middle when a broken layout has none. */
export function laneRowTitleLine(layout: SidebarRowLayout): SidebarRowVisibleLine {
  return (
    VISIBLE_LINES.find((line) => layout[line].some((token) => token.id === "title")) ?? "middle"
  );
}

export interface LaneRowLinesResult {
  readonly lines: Record<SidebarRowVisibleLine, ReadonlyArray<SidebarRowToken> | null>;
  readonly titleLine: SidebarRowVisibleLine;
  /** The time token when it closes the top line; the card renders it in the status slot. */
  readonly slotTime: SidebarRowToken | undefined;
  /** True when the status belongs in the corner slot: the time is there or hidden. */
  readonly statusInSlot: boolean;
}

/**
 * What each visible line of a row holds. Folder rows drop the project,
 * title and time items (the row draws them itself), merge every line but the title's into one
 * line under it, and keep it whenever any of the card's lines is kept.
 */
export function resolveLaneRowLines(
  layout: SidebarRowLayout,
  variant: "card" | "slim" | "folder" | "folder-multiline",
  hasContent: (token: SidebarRowToken) => boolean,
): LaneRowLinesResult {
  const titleLine = laneRowTitleLine(layout);
  const inFolderVariant = variant === "folder" || variant === "folder-multiline";
  const withoutFolderItems = (tokens: ReadonlyArray<SidebarRowToken>) =>
    tokens.filter(
      (token) =>
        token.id !== "projectIcon" &&
        token.id !== "projectName" &&
        token.id !== "title" &&
        token.id !== "time",
    );
  const resolved = resolveTemplateLines(
    inFolderVariant
      ? {
          lines: {
            top: [],
            middle: withoutFolderItems(layout[titleLine]),
            bottom: withoutStraySpacers(
              VISIBLE_LINES.filter((line) => line !== titleLine).flatMap((line) =>
                withoutFolderItems(layout[line]),
              ),
            ),
          },
          titleLine: "middle",
          keepLines: layout.keepLines.length > 0 ? ["bottom"] : [],
          hasContent,
        }
      : {
          lines: layout,
          titleLine,
          keepLines: layout.keepLines,
          hasContent,
        },
  );
  const trimLine = (
    tokens: ReadonlyArray<SidebarRowToken> | null,
    allowEmpty: boolean,
  ): ReadonlyArray<SidebarRowToken> | null => {
    if (tokens === null) return null;
    const trimmed = withoutTrailingVisibleSpacers(tokens, hasContent);
    // Keep the row height when configured data is missing.
    if (!allowEmpty && trimmed.length === 0) return tokens;
    return trimmed;
  };
  // Cards own their action slot on the first visible line, even when the template starts lower.
  if (variant === "card" && resolved.top === null) {
    const first = resolved.middle !== null ? "middle" : "bottom";
    resolved.top = resolved[first];
    resolved[first] = null;
  }
  const last = resolved.top?.at(-1);
  const slotTime = last?.id === "time" ? last : undefined;
  const statusInSlot = slotTime !== undefined || layout.hidden.some((token) => token.id === "time");
  const topTokens =
    inFolderVariant || resolved.top === null
      ? resolved.top
      : trimLine(
          resolved.top.filter((token) => token !== slotTime),
          true,
        );
  return {
    lines: {
      top: topTokens,
      middle: trimLine(resolved.middle, inFolderVariant),
      bottom: trimLine(resolved.bottom, false),
    },
    titleLine: inFolderVariant ? "middle" : titleLine,
    slotTime,
    statusInSlot,
  };
}
