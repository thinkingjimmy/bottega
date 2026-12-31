/**
 * [INPUT]: Multi-column layout state (threadKey, cardsActive, shelfActive, columnIds, fractions, minimizedCardIds) and settled callback.
 * [OUTPUT]: Grid measurements and interruptible transitions with matching frames for departing cards.
 * [POS]: Drives layout motion for MultiColumnWorkspaceShell without causing extra React re-renders or touching App iframe DOM nodes.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useEffect, useEffectEvent, useLayoutEffect, useRef, type RefObject } from "react";

import { useMediaQuery } from "~/hooks/useMediaQuery";
import { useClientSettings } from "~/hooks/useSettings";
import { usePanelAnimationSettings } from "~/panelAnimations";

import { MULTI_COLUMN_CARD_FRAME_CLASS } from "./insetPanelFrame";
import {
  computeColumnWidthsFromFractions,
  MULTI_COLUMN_TRANSITION_EASING,
  parseGridTrackPixels,
  planMultiColumnLayoutTransition,
  resolveMultiColumnTransitionDurationMs,
  resolveRemLayoutMetrics,
  type MultiColumnExitGhost,
  type MultiColumnLayoutSnapshot,
} from "./multiColumnMotion.logic";
import { animateColumnShelf, measureColumnShelf } from "./multiColumnShelfMotion";

interface StoredLayoutSnapshot extends MultiColumnLayoutSnapshot {
  readonly shelf: ReturnType<typeof measureColumnShelf>;
  readonly fractions: readonly number[];
  readonly rootFontSizePx: number;
}

interface ActiveTransition {
  readonly clearShelf: () => void;
  readonly generation: number;
  readonly container: HTMLDivElement;
  readonly ghostHost: HTMLSpanElement | null;
  readonly animations: readonly Animation[];
  readonly removeResizeListener: () => void;
}

function readRootFontSizePx(container: HTMLDivElement, fallbackPx: number): number {
  const parsed = Number.parseFloat(
    getComputedStyle(container.ownerDocument.documentElement).fontSize,
  );
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallbackPx;
}

function readWindowTopbarHeightPx(computed: CSSStyleDeclaration): number {
  const parsed = Number.parseFloat(
    computed.getPropertyValue("--workspace-window-topbar-height").trim(),
  );
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 52;
}

function readContainerMetrics(
  container: HTMLDivElement,
  fallbackRootFontSizePx: number,
): {
  readonly paddingTopPx: number;
  readonly paddingLeftPx: number;
  readonly paddingRightPx: number;
  readonly paddingBottomPx: number;
  readonly containerWidthPx: number;
  readonly containerHeightPx: number;
  readonly rootFontSizePx: number;
  readonly remMetrics: {
    readonly gutterPx: number;
    readonly idlePaddingTopPx: number;
    readonly shelfHeightPx: number;
  };
  readonly computed: CSSStyleDeclaration;
} {
  const computed = getComputedStyle(container);
  const paddingTopPx = Number.parseFloat(computed.paddingTop) || 0;
  const paddingLeftPx = Number.parseFloat(computed.paddingLeft) || 0;
  const paddingRightPx = Number.parseFloat(computed.paddingRight) || 0;
  const paddingBottomPx = Number.parseFloat(computed.paddingBottom) || 0;
  const containerWidthPx = Math.max(0, container.clientWidth - paddingLeftPx - paddingRightPx);
  const containerHeightPx = container.clientHeight;
  const rootFontSizePx = readRootFontSizePx(container, fallbackRootFontSizePx);
  const remMetrics = resolveRemLayoutMetrics({
    rootFontSizePx,
    windowTopbarHeightPx: readWindowTopbarHeightPx(computed),
  });
  return {
    paddingTopPx,
    paddingLeftPx,
    paddingRightPx,
    paddingBottomPx,
    containerWidthPx,
    containerHeightPx,
    rootFontSizePx,
    remMetrics,
    computed,
  };
}

function escapeAttributeValue(value: string): string {
  if (typeof CSS !== "undefined" && typeof CSS.escape === "function") {
    return CSS.escape(value);
  }
  return value.replaceAll(/["\\]/g, "\\$&");
}

function createGhostElement(doc: Document, ghost: MultiColumnExitGhost): HTMLSpanElement {
  const el = doc.createElement("span");
  el.setAttribute("aria-hidden", "true");
  el.dataset.multiColumnExitGhost = ghost.id;
  el.className = `pointer-events-none absolute bg-background/85 ${MULTI_COLUMN_CARD_FRAME_CLASS}`;
  el.style.left = `${ghost.leftPx}px`;
  el.style.top = `${ghost.topPx}px`;
  el.style.width = `${ghost.widthPx}px`;
  el.style.height = `${ghost.heightPx}px`;
  return el;
}

function setTransitionMarkers(container: HTMLDivElement, shelfEntering: boolean): void {
  container.dataset.multiColumnTransitioning = "true";
  if (shelfEntering) {
    container.dataset.multiColumnShelfEntering = "true";
  }
}

function clearTransitionMarkers(
  container: HTMLDivElement,
  ghostHost: HTMLSpanElement | null,
): void {
  delete container.dataset.multiColumnTransitioning;
  delete container.dataset.multiColumnShelfEntering;
  ghostHost?.replaceChildren();
}

function stopActiveTransition(
  activeTransitionRef: RefObject<ActiveTransition | null>,
  generationRef: RefObject<number>,
): void {
  const active = activeTransitionRef.current;
  if (!active) return;
  activeTransitionRef.current = null;
  generationRef.current += 1;
  active.removeResizeListener();
  active.clearShelf();
  for (const animation of active.animations) {
    animation.onfinish = null;
    animation.oncancel = null;
    animation.cancel();
  }
  clearTransitionMarkers(active.container, active.ghostHost);
}

export function useMultiColumnTransition(input: {
  readonly threadKey: string | null;
  readonly cardsActive: boolean;
  readonly shelfActive: boolean;
  readonly columnIds: readonly string[];
  readonly fractions: readonly number[];
  readonly minimizedCardIds: readonly string[];
  readonly onMeasureGrid?: (container: HTMLDivElement) => void;
  readonly onTransitionSettled?: (() => void) | undefined;
}): {
  readonly shellRef: RefObject<HTMLDivElement | null>;
  readonly ghostHostRef: RefObject<HTMLSpanElement | null>;
} {
  const prefersReducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const panelAnimationDurationMs = useClientSettings(
    (settings) => settings.panelAnimationDurationMs,
  );
  const fontSizeInterface = useClientSettings((settings) => settings.fontSizeInterface);
  const panelAnimations = usePanelAnimationSettings();
  const suppressed =
    panelAnimationDurationMs > 0 && !prefersReducedMotion && !panelAnimations.active;
  const durationMs = resolveMultiColumnTransitionDurationMs({
    prefersReducedMotion,
    suppressed,
    panelAnimationDurationMs,
  });

  const shellRef = useRef<HTMLDivElement | null>(null);
  const ghostHostRef = useRef<HTMLSpanElement | null>(null);
  const prevSnapshotRef = useRef<StoredLayoutSnapshot | null>(null);
  const activeTransitionRef = useRef<ActiveTransition | null>(null);
  const generationRef = useRef(0);
  const measureGrid = useEffectEvent((container: HTMLDivElement) =>
    input.onMeasureGrid?.(container),
  );
  const handleTransitionSettled = useEffectEvent(() => {
    input.onTransitionSettled?.();
  });

  const { threadKey, cardsActive, shelfActive } = input;
  const columnKey = input.columnIds.join("\0");
  const fractionsKey = input.fractions.join(",");
  const minimizedKey = input.minimizedCardIds.join("\0");

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- cancels in-flight WAAPI animations and removes ghost DOM nodes on unmount
  useEffect(() => () => stopActiveTransition(activeTransitionRef, generationRef), []);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- measures pre-paint grid geometry and runs interruptible WAAPI layout transitions across column count and shelf changes
  useLayoutEffect(() => {
    const container = shellRef.current;
    const ghostHost = ghostHostRef.current;

    if (!container || !cardsActive || threadKey === null) {
      stopActiveTransition(activeTransitionRef, generationRef);
      prevSnapshotRef.current = null;
      return;
    }

    const columnIds = columnKey.length > 0 ? columnKey.split("\0") : [];
    const fractions = fractionsKey.length > 0 ? fractionsKey.split(",").map(Number) : [];
    const minimizedCardIds = new Set(minimizedKey.length > 0 ? minimizedKey.split("\0") : []);

    const prev = prevSnapshotRef.current;
    const metricsBeforeCancel = readContainerMetrics(container, fontSizeInterface);
    const active = activeTransitionRef.current;
    const activeInFlight =
      active !== null &&
      active.animations[0] !== undefined &&
      (active.animations[0].playState === "running" || active.animations[0].playState === "paused");

    const sameThreadAndActive = prev !== null && prev.cardsActive && prev.threadKey === threadKey;
    const sameOrderedColumns =
      prev !== null &&
      prev.columnIds.length === columnIds.length &&
      prev.columnIds.every((id, index) => id === columnIds[index]);
    const sameFractions =
      prev !== null &&
      prev.fractions.length === fractions.length &&
      prev.fractions.every((fraction, index) => fraction === fractions[index]);
    const shelfChanged = prev !== null && prev.shelfActive !== shelfActive;
    const fontScaleChanged =
      prev !== null && Math.abs(prev.rootFontSizePx - metricsBeforeCancel.rootFontSizePx) > 0.01;

    // Preserve an in-flight transition only when ordered columns, weights, shelf state, and font scale are unchanged.
    if (
      activeInFlight &&
      sameThreadAndActive &&
      sameOrderedColumns &&
      sameFractions &&
      !shelfChanged &&
      !fontScaleChanged
    ) {
      if (container.dataset.multiColumnResizing === "true") {
        stopActiveTransition(activeTransitionRef, generationRef);
      } else {
        return;
      }
    }

    // Capture live mid-flight geometry before cancelling an interrupted transition,
    // or recompute from previous fractions against current CSS dimensions.
    let effectivePrev: MultiColumnLayoutSnapshot | null = null;
    if (prev !== null) {
      if (activeInFlight) {
        const liveColTracks = parseGridTrackPixels(
          metricsBeforeCancel.computed.gridTemplateColumns,
        );
        const liveRowTracks = parseGridTrackPixels(metricsBeforeCancel.computed.gridTemplateRows);
        const requiredTrackCount = prev.columnIds.length * 2 + 1;
        let columnWidthsPx: Readonly<Record<string, number>> = prev.columnWidthsPx;
        let gutterWidthsPx: readonly number[] = prev.gutterWidthsPx;
        // Read the leading gap and the old columns, ignoring any implicit tracks appended on restore.
        if (requiredTrackCount > 0 && liveColTracks.length >= requiredTrackCount) {
          const liveWidths: Record<string, number> = {};
          const liveGutters: number[] = [];
          for (let index = 0; index < prev.columnIds.length; index += 1) {
            liveWidths[prev.columnIds[index]!] = liveColTracks[index * 2 + 1] ?? 0;
            if (index < prev.columnIds.length - 1) {
              liveGutters.push(liveColTracks[index * 2 + 2] ?? 0);
            }
          }
          columnWidthsPx = liveWidths;
          gutterWidthsPx = liveGutters;
        }
        effectivePrev = {
          ...prev,
          columnOffsetPx: liveColTracks[0] ?? 0,
          shelfHeightPx: liveRowTracks[0] ?? prev.shelfHeightPx,
          paddingTopPx: metricsBeforeCancel.paddingTopPx,
          paddingLeftPx: metricsBeforeCancel.paddingLeftPx,
          paddingBottomPx: metricsBeforeCancel.paddingBottomPx,
          containerWidthPx: metricsBeforeCancel.containerWidthPx,
          containerHeightPx: metricsBeforeCancel.containerHeightPx,
          columnWidthsPx,
          gutterWidthsPx,
        };
      } else {
        const recomputed = computeColumnWidthsFromFractions(
          prev.columnIds,
          prev.fractions,
          metricsBeforeCancel.containerWidthPx,
          metricsBeforeCancel.remMetrics.gutterPx,
        );
        const refreshedShelfHeightPx = prev.shelfActive
          ? fontScaleChanged || prev.shelfHeightPx <= 0
            ? metricsBeforeCancel.remMetrics.shelfHeightPx
            : prev.shelfHeightPx
          : 0;
        const refreshedPaddingTopPx = prev.shelfActive
          ? 0
          : fontScaleChanged
            ? metricsBeforeCancel.remMetrics.idlePaddingTopPx
            : prev.paddingTopPx;
        effectivePrev = {
          ...prev,
          shelfHeightPx: refreshedShelfHeightPx,
          paddingTopPx: refreshedPaddingTopPx,
          paddingLeftPx: metricsBeforeCancel.paddingLeftPx,
          paddingBottomPx: metricsBeforeCancel.paddingBottomPx,
          containerWidthPx: metricsBeforeCancel.containerWidthPx,
          containerHeightPx: metricsBeforeCancel.containerHeightPx,
          columnWidthsPx: recomputed.columnWidthsPx,
          gutterWidthsPx: recomputed.gutterWidthsPx,
        };
      }
    }

    if (active !== null) {
      stopActiveTransition(activeTransitionRef, generationRef);
    }

    // Only here is the grid at its destination, free of both the interrupted and next animations.
    measureGrid(container);
    const metrics = readContainerMetrics(container, fontSizeInterface);
    const shelfEl = shelfActive
      ? container.querySelector<HTMLElement>("[data-multi-column-top-shelf]")
      : null;
    const measuredShelfHeight = shelfEl ? shelfEl.getBoundingClientRect().height : 0;
    const nextShelfHeightPx = shelfActive
      ? measuredShelfHeight > 0
        ? measuredShelfHeight
        : metrics.remMetrics.shelfHeightPx
      : 0;
    const nextPaddingTopPx = metrics.paddingTopPx;
    const computedNextTracks = parseGridTrackPixels(metrics.computed.gridTemplateColumns);
    const nextGutterPx =
      columnIds.length > 1 && computedNextTracks.length >= 3 && computedNextTracks[2]! > 0
        ? computedNextTracks[2]!
        : metrics.remMetrics.gutterPx;
    const nextWidths = computeColumnWidthsFromFractions(
      columnIds,
      fractions,
      metrics.containerWidthPx,
      nextGutterPx,
    );

    const nextSnapshot: StoredLayoutSnapshot = {
      shelf: measureColumnShelf(container),
      threadKey,
      cardsActive,
      shelfActive,
      shelfHeightPx: nextShelfHeightPx,
      paddingTopPx: nextPaddingTopPx,
      paddingLeftPx: metrics.paddingLeftPx,
      paddingBottomPx: metrics.paddingBottomPx,
      containerWidthPx: metrics.containerWidthPx,
      containerHeightPx: metrics.containerHeightPx,
      columnIds,
      columnWidthsPx: nextWidths.columnWidthsPx,
      gutterWidthsPx: nextWidths.gutterWidthsPx,
      fractions,
      rootFontSizePx: metrics.rootFontSizePx,
    };
    prevSnapshotRef.current = nextSnapshot;

    if (
      !prev ||
      effectivePrev === null ||
      durationMs <= 0 ||
      container.dataset.multiColumnResizing === "true" ||
      typeof container.animate !== "function"
    ) {
      return;
    }

    const plan = planMultiColumnLayoutTransition(effectivePrev, nextSnapshot, minimizedCardIds);
    if (!plan) return;

    const generation = (generationRef.current += 1);
    const animations: Animation[] = [];

    setTransitionMarkers(container, plan.shelfTransition === "enter");

    const shelf = animateColumnShelf({
      canvas: container,
      plan,
      previous: prev.shelf,
      current: nextSnapshot.shelf,
      duration: durationMs,
    });
    const containerAnim = container.animate(
      [
        {
          gridTemplateColumns: plan.fromGridTemplateColumns,
          gridTemplateRows: plan.fromGridTemplateRows,
          paddingTop: plan.fromPaddingTop,
        },
        {
          gridTemplateColumns: plan.toGridTemplateColumns,
          gridTemplateRows: plan.toGridTemplateRows,
          paddingTop: plan.toPaddingTop,
        },
      ],
      shelf.gridTiming,
    );
    animations.push(containerAnim);

    if (plan.shelfTransition === "enter" && shelfEl && typeof shelfEl.animate === "function") {
      animations.push(
        shelfEl.animate(
          [
            { opacity: 0, transform: "translateY(-4px)" },
            { opacity: 1, transform: "translateY(0px)" },
          ],
          {
            duration: Math.max(1, Math.round(durationMs * 0.9)),
            easing: MULTI_COLUMN_TRANSITION_EASING,
          },
        ),
      );
    }

    for (const cardId of plan.enteringCardIds) {
      if (shelf.cards.has(cardId)) continue;
      const cardEl = container.querySelector<HTMLElement>(
        `[data-multi-column-card="${escapeAttributeValue(cardId)}"]`,
      );
      if (!cardEl || typeof cardEl.animate !== "function") continue;
      const category = cardEl.dataset.multiColumnCardCategory;
      const isPreview = category === "browser" || category === "artifact";
      animations.push(
        cardEl.animate(
          isPreview
            ? [{ opacity: 0 }, { opacity: 0.5, offset: 0.28 }, { opacity: 1 }]
            : [
                { opacity: 0, transform: "scale(0.97)" },
                { opacity: 0.45, transform: "scale(0.988)", offset: 0.28 },
                { opacity: 1, transform: "scale(1)" },
              ],
          {
            duration: durationMs,
            easing: MULTI_COLUMN_TRANSITION_EASING,
          },
        ),
      );
    }

    if (ghostHost && plan.exitingGhosts.length > 0) {
      ghostHost.replaceChildren();
      const ghostDuration = Math.max(1, Math.round(durationMs * 0.65));
      for (const ghost of plan.exitingGhosts) {
        if (shelf.cards.has(ghost.id)) continue;
        const ghostEl = createGhostElement(container.ownerDocument, ghost);
        ghostHost.append(ghostEl);
        if (typeof ghostEl.animate === "function") {
          animations.push(
            ghostEl.animate(
              ghost.kind === "minimize"
                ? [
                    { opacity: 0.85, transform: "translate3d(0, 0, 0) scale(1)" },
                    { opacity: 0, transform: "translate3d(0, -14px, 0) scale(0.94)" },
                  ]
                : [
                    { opacity: 0.85, transform: "scale(1)" },
                    { opacity: 0, transform: "scale(0.96)" },
                  ],
              {
                duration: ghostDuration,
                easing: MULTI_COLUMN_TRANSITION_EASING,
                fill: "forwards",
              },
            ),
          );
        }
      }
    }

    const ownerWindow = container.ownerDocument.defaultView;
    const handleWindowResize = () => {
      if (activeTransitionRef.current?.generation === generation) {
        stopActiveTransition(activeTransitionRef, generationRef);
      }
    };
    ownerWindow?.addEventListener("resize", handleWindowResize);
    const removeResizeListener = () => {
      ownerWindow?.removeEventListener("resize", handleWindowResize);
    };

    activeTransitionRef.current = {
      clearShelf: shelf.clear,
      generation,
      container,
      ghostHost,
      animations,
      removeResizeListener,
    };

    const finalize = (notifySettled: boolean) => {
      if (activeTransitionRef.current?.generation !== generation) return;
      activeTransitionRef.current = null;
      removeResizeListener();
      shelf.clear();
      for (const animation of animations) {
        animation.onfinish = null;
        animation.oncancel = null;
      }
      clearTransitionMarkers(container, ghostHost);
      if (notifySettled) {
        handleTransitionSettled();
      }
    };

    containerAnim.onfinish = () => finalize(true);
    containerAnim.oncancel = () => finalize(false);
  }, [
    cardsActive,
    columnKey,
    durationMs,
    fontSizeInterface,
    fractionsKey,
    minimizedKey,
    shelfActive,
    threadKey,
  ]);

  return { shellRef, ghostHostRef };
}
