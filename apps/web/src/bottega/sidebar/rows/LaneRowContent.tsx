/**
 * [INPUT]: ./laneRowModel's line resolution, components/sidebar/sidebarRowLayout's flex classes, react.
 * [OUTPUT]: LaneRowContentResult type, renderLaneRowLines, laneRowTitleFlexClassName, LANE_LINE_CLASS_NAME.
 * [POS]: Renderer of bottega/sidebar/rows: arranges the item nodes SidebarThreadRow builds into the layout's lines.
 * [PROTOCOL]: Update this header when making changes.
 */
import { Fragment, type ReactNode } from "react";

import { cn } from "../../../lib/utils";

import type { SidebarRowToken } from "@t3tools/client-runtime/thread-row-layout";
import { sidebarRowItemFlexClassName } from "../../../components/sidebar/sidebarRowLayout";
import {
  laneRowItemNode,
  laneRowTitleLine,
  resolveLaneRowLines,
  type LaneRowItemNodes,
} from "./laneRowModel";

export interface LaneRowContentResult {
  /** Items of the top line, without the closing time the status slot shows. */
  readonly topItems: ReactNode;
  /** Items of the title's line, or null when it folds. */
  readonly middleItems: ReactNode;
  /** Items of the bottom line, or null when it folds. Folder rows merge everything here. */
  readonly bottomItems: ReactNode;
  /** What the corner status slot shows at rest, or null when the time item draws inline. */
  readonly slotContent: ReactNode;
  readonly middleFolds: boolean;
  readonly bottomFolds: boolean;
  readonly titleWraps: boolean;
  /** True when a wrapped title may take a second line only as it needs one. */
  readonly titleGrows: boolean;
  readonly titleLine: "top" | "middle" | "bottom";
}

/**
 * Arranges the items once per row render. Pure in the nodes it is given, so the row calls it
 * inside its own render and embeds the pieces in its shells.
 */
export function renderLaneRowLines(props: {
  readonly layout: Parameters<typeof resolveLaneRowLines>[0];
  readonly variant: "card" | "slim" | "folder" | "folder-multiline";
  readonly items: LaneRowItemNodes;
  readonly hasStatus: boolean;
  readonly titleStretches?: boolean;
}): LaneRowContentResult {
  const { layout, variant, items } = props;
  const titleLine = laneRowTitleLine(layout);
  const titleToken = layout[titleLine].find((token) => token.id === "title");
  const titleWraps = titleToken?.form === "wrap";
  const titleStretches = titleWraps || Boolean(props.titleStretches);

  // Each item builds once per render, though line folding asks for it before the line draws it.
  const builtNodes = new Map<string, ReactNode>();
  const nodeFor = (token: SidebarRowToken): ReactNode => {
    if (!builtNodes.has(token.key)) builtNodes.set(token.key, laneRowItemNode(token, items));
    return builtNodes.get(token.key) ?? null;
  };

  const hasContent = (token: SidebarRowToken) => nodeFor(token) !== null;
  const resolved = resolveLaneRowLines(layout, variant, hasContent);
  const tokensFor = (line: "top" | "middle" | "bottom") => resolved.lines[line] ?? [];
  // Text items split a crowded line by their flex class; badges keep their natural size.
  const flexed = (token: SidebarRowToken) =>
    token.id === "title" ||
    token.id === "projectName" ||
    ((token.id === "environment" || token.id === "branch") && token.form !== "compact");
  const itemsFor = (tokens: ReadonlyArray<SidebarRowToken>) =>
    tokens
      .map((token) => ({ token, node: nodeFor(token) }))
      .filter((item) => item.node !== null)
      .map((item) =>
        item.token.id === "spacer" ? (
          <span
            key={item.token.key}
            className={cn(
              sidebarRowItemFlexClassName(item.token, titleStretches),
              // An empty spacer still adds a gap, which would cut a truncated title short.
              "-ms-(--sidebar-control-gap)",
            )}
          />
        ) : flexed(item.token) ? (
          <span
            key={item.token.key}
            className={cn(
              "flex min-w-0 items-center gap-(--sidebar-control-gap)",
              sidebarRowItemFlexClassName(item.token, titleStretches),
            )}
          >
            {item.node}
          </span>
        ) : (
          <Fragment key={item.token.key}>{item.node}</Fragment>
        ),
      );

  const middleFolds = resolved.lines.middle === null;
  const bottomFolds = resolved.lines.bottom === null;
  return {
    topItems: itemsFor(tokensFor("top")),
    middleItems: middleFolds ? null : itemsFor(tokensFor("middle")),
    bottomItems: bottomFolds ? null : itemsFor(tokensFor("bottom")),
    slotContent:
      resolved.statusInSlot && (resolved.slotTime || props.hasStatus) ? items.time : null,
    middleFolds,
    bottomFolds,
    titleWraps,
    titleGrows: titleWraps && titleLine !== "top" && layout.keepLines.length === 0,
    titleLine: resolved.titleLine,
  };
}

/**
 * Flex classes for the row-owned title when it sits directly beside lane items on outline/folder
 * rows. Keeps `min-w-0` so narrow rows with badges do not push the status slot past the edge.
 */
export function laneRowTitleFlexClassName(props: {
  readonly variant: "card" | "slim" | "folder" | "folder-multiline" | "outline";
  readonly hasLaneLayout: boolean;
  readonly titleWraps: boolean;
}): string {
  if (
    props.hasLaneLayout &&
    (props.variant === "folder-multiline" || props.variant === "outline")
  ) {
    return cn(
      sidebarRowItemFlexClassName({ id: "title", form: null, key: "title" }, props.titleWraps),
      "min-w-0",
    );
  }
  return "min-w-0 flex-1";
}

/** Text items of a lane line share this text size, gap and clipping, with right margin for corner icon overhang. */
export const LANE_LINE_CLASS_NAME =
  "mt-0.5 -mr-1 flex min-h-4 min-w-0 items-center gap-(--sidebar-control-gap) overflow-x-clip pr-1 text-secondary-label text-xs";
