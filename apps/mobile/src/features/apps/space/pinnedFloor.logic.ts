/**
 * [INPUT]: Space Base/Artifact items, host App catalogs, saved environment labels, localized labels, measured iOS header brand anchor, and pull/dismiss metrics.
 * [OUTPUT]: Pinned cards, tone palettes, grid sizing, iOS header and dock motion, and pull/dismiss physics.
 * [POS]: Shared cross-platform logic for the Threads pull-down Pinned second floor on phones, foldables, and iPads.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import {
  BOTTEGA_BASE_APP_ID,
  baseTableRoute,
  type OpenArtifactTypeId,
} from "@t3tools/contracts/bottega";

import type { AppSymbolName } from "../../../components/ui/AppSymbol";
import { collectPublishedDirectoryApps } from "./mobileAppsDirectory.logic";
import type { HostBaseCatalogSnapshot } from "./spaceScreen.logic";
import type { SpaceArtifactItem, SpaceCreationKind, SpaceItem } from "./spaceTypes";

export const PINNED_PULL_OPEN_THRESHOLD = 76;
export const PINNED_PULL_CLOSE_THRESHOLD = 64;
export const PINNED_PULL_CLOSE_VELOCITY = -480;
export const PINNED_PARKED_HEADER_HEIGHT = 60;
export const PINNED_IOS_NAV_ROW_HEIGHT = 44;
export const PINNED_IOS_PARKED_TOP_PADDING = 18;
export const PINNED_IOS_PARKED_HEADER_HEIGHT =
  PINNED_IOS_PARKED_TOP_PADDING + PINNED_IOS_NAV_ROW_HEIGHT;
export const PINNED_IOS_CURTAIN_RADIUS = 38;
export const PINNED_PULL_MAX_DISTANCE = 270;
const PINNED_NARROW_GRID_MAX_WIDTH = 320;
const PINNED_COMPACT_GRID_MAX_WIDTH = 390;
const PINNED_IOS_WIDE_PHONE_MIN_WIDTH = 414;

export interface PinnedHeaderFilterState {
  readonly hasChoices: boolean;
  readonly activeCount: number;
}

export interface PinnedFloorBounds {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface PinnedFloorGridMetrics {
  readonly columns: 2;
  readonly horizontalPadding: number;
  readonly gap: number;
  readonly cardPaddingHorizontal: number;
  readonly cardPaddingTop: number;
  readonly cardPaddingBottom: number;
  readonly cardWidth: number | undefined;
}

export function resolvePinnedGridMetrics(
  surfaceWidth: number,
  measuredGridWidth?: number,
): PinnedFloorGridMetrics {
  const safeWidth = Number.isFinite(surfaceWidth) && surfaceWidth > 0 ? surfaceWidth : 0;
  const narrowTwoColumn = safeWidth > 0 && safeWidth < PINNED_NARROW_GRID_MAX_WIDTH;
  const compactTwoColumn = safeWidth > 0 && safeWidth < PINNED_COMPACT_GRID_MAX_WIDTH;
  const horizontalPadding = narrowTwoColumn ? 10 : compactTwoColumn ? 12 : 16;
  const gap = compactTwoColumn ? 8 : 10;
  // Reserve 2pt when estimating from outer width so a split-column hairline divider never wraps row 1.
  const inner =
    measuredGridWidth !== undefined && Number.isFinite(measuredGridWidth) && measuredGridWidth > 0
      ? Math.floor(measuredGridWidth)
      : Math.max(0, Math.floor(safeWidth - horizontalPadding * 2 - 2));
  return {
    columns: 2,
    horizontalPadding,
    gap,
    cardPaddingHorizontal: narrowTwoColumn ? 9 : compactTwoColumn ? 10 : 12,
    cardPaddingTop: compactTwoColumn ? 10 : 12,
    cardPaddingBottom: compactTwoColumn ? 11 : 13,
    cardWidth: inner > 0 ? Math.floor((inner - gap) / 2) : undefined,
  };
}

export type PinnedCardTone = "blue" | "purple" | "orange" | "green" | "teal" | "rose";

export interface PinnedFloorLabels {
  readonly kindLabel: (kind: SpaceCreationKind) => string;
  readonly app: string;
}

export type PinnedFloorTarget =
  | {
      readonly kind: "app";
      readonly environmentId: EnvironmentId;
      readonly projectId: ProjectId;
      readonly appId: string;
      readonly route?: string;
      readonly tableId?: string;
      readonly tableName?: string;
      readonly projectName?: string;
      readonly environmentName?: string;
    }
  | {
      readonly kind: "artifact";
      readonly environmentId: EnvironmentId;
      readonly artifact: SpaceArtifactItem;
    };

export interface PinnedFloorCard {
  readonly key: string;
  readonly title: string;
  readonly subtitle: string;
  readonly kindLabel: string;
  readonly icon: AppSymbolName;
  readonly appIcon?: string;
  readonly tone: PinnedCardTone;
  readonly target: PinnedFloorTarget;
  readonly sortTimestamp: number;
}

export const PINNED_ICON_COLORS: Readonly<Record<PinnedCardTone, string>> = {
  blue: "#3689ed",
  purple: "#8460dc",
  orange: "#f18b37",
  green: "#20aa87",
  teal: "#299fae",
  rose: "#df5989",
};

function resolveArtifactCardTone(type: OpenArtifactTypeId): PinnedCardTone {
  switch (type) {
    case "slides":
      return "orange";
    case "sheets":
    case "data":
      return "green";
    case "docs":
      return "rose";
    case "motion":
      return "purple";
    case "design":
    case "design-system":
    case "whiteboard":
      return "teal";
  }
}

function resolveArtifactCardIcon(type: OpenArtifactTypeId): AppSymbolName {
  switch (type) {
    case "slides":
      return "rectangle.on.rectangle";
    case "sheets":
    case "data":
      return "tablecells";
    case "docs":
      return "doc.text";
    case "motion":
      return "film";
    case "design":
      return "paintbrush.pointed";
    case "design-system":
      return "square.grid.2x2";
    case "whiteboard":
      return "rectangle.3.group";
  }
}

function formatCardSubtitle(input: {
  readonly projectName: string;
  readonly environmentName: string;
  readonly multiHost: boolean;
}): string {
  const project = input.projectName.trim();
  const host = input.environmentName.trim();
  if (project.length > 0) {
    return input.multiHost && host.length > 0 && host !== project
      ? `${project} · ${host}`
      : project;
  }
  return host;
}

function comparePinnedCards(left: PinnedFloorCard, right: PinnedFloorCard): number {
  if (left.sortTimestamp !== right.sortTimestamp) {
    return right.sortTimestamp - left.sortTimestamp;
  }
  return left.title.localeCompare(right.title) || left.key.localeCompare(right.key);
}

export function buildPinnedFloorCards(input: {
  readonly spaceItems: readonly SpaceItem[];
  readonly baseCatalogs: readonly HostBaseCatalogSnapshot[];
  readonly openedAtByKey?: ReadonlyMap<string, number>;
  readonly environmentNames: ReadonlyMap<EnvironmentId, string>;
  readonly labels: PinnedFloorLabels;
}): readonly PinnedFloorCard[] {
  const distinctHosts = new Set<EnvironmentId>();
  for (const item of input.spaceItems) distinctHosts.add(item.environmentId);
  for (const catalog of input.baseCatalogs) distinctHosts.add(catalog.environmentId);
  const multiHost = distinctHosts.size > 1;

  const hostLabel = (environmentId: EnvironmentId) =>
    input.environmentNames.get(environmentId)?.trim() ?? "";

  const cards: PinnedFloorCard[] = [];
  const seen = new Set<string>();

  for (const item of input.spaceItems) {
    if (!item.pinned || seen.has(item.key)) continue;
    seen.add(item.key);
    const sortTimestamp = Math.max(item.openedAt, item.updatedAt, item.createdAt);
    if (item.kind === "base") {
      const environmentName = hostLabel(item.environmentId);
      const tableId = item.tableId?.trim() || undefined;
      cards.push({
        key: item.key,
        title: item.title,
        subtitle: formatCardSubtitle({
          projectName: item.projectName,
          environmentName,
          multiHost,
        }),
        kindLabel: input.labels.kindLabel("base"),
        icon: "tablecells",
        tone: "blue",
        target: {
          kind: "app",
          environmentId: item.environmentId,
          projectId: item.projectId,
          appId: BOTTEGA_BASE_APP_ID,
          route: baseTableRoute(item.tableName),
          ...(tableId ? { tableId } : {}),
          tableName: item.tableName,
          ...(item.projectName ? { projectName: item.projectName } : {}),
          ...(environmentName ? { environmentName } : {}),
        },
        sortTimestamp,
      });
    } else {
      cards.push({
        key: item.key,
        title: item.title,
        subtitle: formatCardSubtitle({
          projectName: item.projectName,
          environmentName: hostLabel(item.environmentId),
          multiHost,
        }),
        kindLabel: input.labels.kindLabel(item.artifactType),
        icon: resolveArtifactCardIcon(item.artifactType),
        tone: resolveArtifactCardTone(item.artifactType),
        target: {
          kind: "artifact",
          environmentId: item.environmentId,
          artifact: item,
        },
        sortTimestamp,
      });
    }
  }

  for (const { environmentId, apps } of input.baseCatalogs) {
    for (const app of apps) {
      if (app.appId !== BOTTEGA_BASE_APP_ID || !app.pinned) continue;
      const key = `base-app:${environmentId}:${app.projectId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const environmentName = hostLabel(environmentId);
      cards.push({
        key,
        title: input.labels.kindLabel("base"),
        subtitle: formatCardSubtitle({
          projectName: app.projectName,
          environmentName,
          multiHost,
        }),
        kindLabel: input.labels.kindLabel("base"),
        icon: "square.grid.2x2",
        tone: "blue",
        target: {
          kind: "app",
          environmentId,
          projectId: app.projectId,
          appId: BOTTEGA_BASE_APP_ID,
          ...(app.projectName ? { projectName: app.projectName } : {}),
          ...(environmentName ? { environmentName } : {}),
        },
        sortTimestamp: input.openedAtByKey?.get(key) ?? 0,
      });
    }
  }

  for (const app of collectPublishedDirectoryApps(input.baseCatalogs)) {
    if (!app.pinned) continue;
    const key = `app:${app.key}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const environmentName = hostLabel(app.environmentId);
    cards.push({
      key,
      title: app.name,
      subtitle: formatCardSubtitle({
        projectName: app.projectName,
        environmentName,
        multiHost,
      }),
      kindLabel: input.labels.app,
      icon: "macwindow",
      appIcon: app.icon,
      tone: "purple",
      target: {
        kind: "app",
        environmentId: app.environmentId,
        projectId: app.projectId,
        appId: app.appId,
        ...(app.projectName ? { projectName: app.projectName } : {}),
        ...(environmentName ? { environmentName } : {}),
      },
      sortTimestamp: input.openedAtByKey?.get(key) ?? 0,
    });
  }

  return cards.sort(comparePinnedCards);
}

export function rubberBandPullDistance(rawDeltaY: number): number {
  "worklet";
  if (rawDeltaY <= 0) return 0;
  const linearKnee = 90;
  const distance =
    rawDeltaY <= linearKnee ? rawDeltaY * 0.85 : linearKnee * 0.85 + (rawDeltaY - linearKnee) * 0.5;
  return Math.min(distance, PINNED_PULL_MAX_DISTANCE);
}

export function shouldArmPinnedPull(distance: number): boolean {
  "worklet";
  return distance >= PINNED_PULL_OPEN_THRESHOLD;
}

export function shouldClosePinnedFloor(deltaY: number, velocityY: number): boolean {
  "worklet";
  return deltaY <= -PINNED_PULL_CLOSE_THRESHOLD || velocityY <= PINNED_PULL_CLOSE_VELOCITY;
}

export function resolvePinnedScrollGestures(
  contentHeight: number,
  surfaceHeight: number,
  parkedHeight: number,
) {
  // Pixel rounding can make a grid that fits report a fractional point of overflow.
  const scrollEnabled = contentHeight > surfaceHeight + 1;
  return {
    scrollEnabled,
    dismissHitSlop: scrollEnabled ? { bottom: 0, height: parkedHeight } : 0,
  } as const;
}

export function iosPullOverscrollDistance(contentOffsetY: number, contentTopInset: number): number {
  "worklet";
  return Math.max(0, -(contentOffsetY + contentTopInset));
}

export function resolveIosScrollTopInset(
  nativeContentInsetTop: number | undefined,
  fallbackTopInset: number,
): number {
  if (
    typeof nativeContentInsetTop === "number" &&
    Number.isFinite(nativeContentInsetTop) &&
    nativeContentInsetTop > 0
  ) {
    return nativeContentInsetTop;
  }
  return Math.max(0, fallbackTopInset);
}

export interface IosPinnedHeaderAnchor {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface IosPinnedHeaderMetrics {
  readonly restTop: number;
  readonly restBarHeight: number;
  readonly rowHeight: number;
  readonly parkedTopPadding: number;
  readonly paddingStart: number;
  readonly paddingEnd: number;
}

export function resolveIosPinnedHeaderMetrics(input: {
  readonly safeAreaTop: number;
  readonly contentTopInset: number;
  readonly inSidebar: boolean;
  readonly surfaceWidth: number;
  readonly boundsLeft?: number | undefined;
  readonly measuredBrandAnchor?: IosPinnedHeaderAnchor | null | undefined;
}): IosPinnedHeaderMetrics {
  const safeTop = Math.max(0, Number.isFinite(input.safeAreaTop) ? input.safeAreaTop : 0);
  const contentTop = Math.max(
    safeTop + PINNED_IOS_NAV_ROW_HEIGHT,
    Number.isFinite(input.contentTopInset) ? input.contentTopInset : 0,
  );
  const narrowSidebar =
    input.inSidebar && input.surfaceWidth > 0 && input.surfaceWidth < PINNED_NARROW_GRID_MAX_WIDTH;
  const compactPhone =
    !input.inSidebar &&
    input.surfaceWidth > 0 &&
    input.surfaceWidth < PINNED_IOS_WIDE_PHONE_MIN_WIDTH;
  const fallbackPhoneMargin = compactPhone ? 16 : 20;

  const anchor = input.measuredBrandAnchor;
  const hasMeasuredAnchor =
    anchor !== null &&
    anchor !== undefined &&
    Number.isFinite(anchor.x) &&
    Number.isFinite(anchor.y) &&
    Number.isFinite(anchor.height) &&
    anchor.height > 0 &&
    anchor.y >= 0;

  const rowHeight = hasMeasuredAnchor
    ? Math.max(PINNED_IOS_NAV_ROW_HEIGHT, anchor.height)
    : PINNED_IOS_NAV_ROW_HEIGHT;
  const maxRestTop = Math.max(0, contentTop - rowHeight);
  // UIKit can constrain the titleView container slightly shorter than the 44pt nav bar row
  // (e.g. ~38.5pt centered vertically inside a 44pt bar), so align by vertical center rather than top edge.
  const restTop = hasMeasuredAnchor
    ? Math.min(maxRestTop, Math.max(0, anchor.y + anchor.height / 2 - rowHeight / 2))
    : input.inSidebar
      ? Math.min(safeTop + 8, maxRestTop)
      : Math.min(safeTop, maxRestTop);
  const restBarHeight = Math.max(rowHeight, contentTop - restTop);

  const boundsLeft = Number.isFinite(input.boundsLeft) ? (input.boundsLeft ?? 0) : 0;
  const measuredStart = hasMeasuredAnchor ? Math.max(0, anchor.x - boundsLeft) : null;
  const paddingStart =
    measuredStart !== null
      ? measuredStart
      : input.inSidebar
        ? narrowSidebar
          ? 14
          : 16
        : fallbackPhoneMargin;
  const paddingEnd = input.inSidebar ? 10 : fallbackPhoneMargin;

  return {
    restTop,
    restBarHeight,
    rowHeight,
    parkedTopPadding: PINNED_IOS_PARKED_TOP_PADDING,
    paddingStart,
    paddingEnd,
  };
}

export interface IosCurtainSync {
  readonly progress: number;
  readonly dockProgress: number;
  readonly headerBandHeight: number;
  readonly headerTopPadding: number;
  readonly curtainRadius: number;
  readonly listTranslateY: number;
}

export function resolveIosCurtainSync(input: {
  readonly curtainY: number;
  readonly restTop: number;
  readonly openOffset: number;
  readonly restBarHeight: number;
  readonly parkedHeight: number;
  readonly parkedTopPadding?: number | undefined;
  readonly overscroll?: number;
}): IosCurtainSync {
  "worklet";
  const travel = Math.max(1, input.openOffset - input.restTop);
  const rawDelta = Math.max(0, input.curtainY - input.restTop);
  const progress = Math.min(1, rawDelta / travel);
  // Expand top padding and corner radius quickly as the sheet detaches so the rounded edge
  // stays concentric with the glass pill and gives clear breathing room even on shallow pulls.
  const padding = Math.max(0, input.parkedTopPadding ?? PINNED_IOS_PARKED_TOP_PADDING);
  const detachProgress = Math.min(1, rawDelta / Math.min(48, travel));
  const detachEase = 1 - (1 - detachProgress) * (1 - detachProgress);
  const headerTopPadding = padding * detachEase;
  const curtainRadius = PINNED_IOS_CURTAIN_RADIUS * detachEase;
  const headerGrowth = Math.max(
    headerTopPadding,
    (input.parkedHeight - input.restBarHeight) * progress,
  );
  const dockStart = Math.min(200, travel * 0.35);
  const dockEnd = Math.min(512, travel * 0.8);
  const overscroll = Math.max(0, input.overscroll ?? 0);
  return {
    progress,
    dockProgress: Math.max(0, Math.min(1, (rawDelta - dockStart) / (dockEnd - dockStart))),
    headerBandHeight: input.restBarHeight + headerGrowth,
    headerTopPadding,
    curtainRadius,
    // Cancel remaining UIKit bounce overscroll once the header meets the list without snapping rows upward on release.
    listTranslateY: Math.max(0, rawDelta + headerGrowth - overscroll),
  };
}

export function resolveIosPinnedDockStyle(progress: number, dockHeight: number) {
  "worklet";
  // UIKit can omit the glass background when a tab bar attaches under a transparent parent.
  const translateY = Math.max(0, Math.min(1, progress)) * dockHeight;
  return { transform: [{ translateY }] };
}

export function resolvePullDotsCenterY(pullDistance: number, restTop: number): number {
  "worklet";
  return restTop + Math.min(92, Math.max(0, pullDistance) * 0.42);
}
