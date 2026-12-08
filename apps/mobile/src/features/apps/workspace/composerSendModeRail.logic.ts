/**
 * [INPUT]: Trigger anchor geometry, overlay viewport bounds, follow-up options, and drag coordinates.
 * [OUTPUT]: Vertical send-mode rail layout, deterministic action ordering, drag hit-testing, and release outcomes.
 * [POS]: Pure geometry and state logic for the mobile long-press send rail on iOS and Android.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ActiveTurnComposerAction } from "@t3tools/client-runtime/state/composer-dispatch";

export interface SendRailOption {
  readonly id: ActiveTurnComposerAction;
  readonly title: string;
  readonly subtitle: string;
  readonly isDefault: boolean;
}

export interface SendRailRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface SendRailViewport {
  readonly width: number;
  readonly height: number;
}

export interface SendRailStopLayout {
  readonly index: number;
  readonly top: number;
  readonly height: number;
  readonly centerY: number;
}

export type SendRailPlacement = "above" | "below";

export interface SendRailLayout {
  readonly placement: SendRailPlacement;
  readonly anchorTop: number;
  readonly anchorCenterX: number;
  readonly anchorCenterY: number;
  readonly anchorHitSize: number;
  readonly anchorVisualSize: number;
  readonly railLeft: number;
  readonly railTop: number;
  readonly railWidth: number;
  readonly railHeight: number;
  readonly labelsOnLeft: boolean;
  readonly labelRailGap: number;
  readonly horizontalMargin: number;
  readonly cancelThresholdY: number;
  readonly showHeader: boolean;
  readonly stops: ReadonlyArray<SendRailStopLayout>;
}

export type SendRailGestureOutcome =
  | { readonly kind: "select"; readonly action: ActiveTurnComposerAction }
  | { readonly kind: "keep-open" }
  | { readonly kind: "cancel" };

const ACTION_RAIL_PRIORITY: Record<ActiveTurnComposerAction, number> = {
  restart: 0,
  steer: 1,
  queue: 2,
};

const HORIZONTAL_MARGIN = 12;
const TOP_HEADER_CLEARANCE = 72;
const MIN_TOP_MARGIN = 8;
const MIN_RAIL_ANCHOR_GAP = 6;
const MIN_STOP_GAP = 6;
const MIN_STOP_SIZE = 24;
const CANCEL_BUFFER = 10;
const MIN_SEND_RAIL_SLIDE_PX = 8;

/**
 * Keeps vertical stops in a fixed spatial order: safe queuing stays lowest (closest to the
 * thumb above Cancel) while interrupting actions sit higher and require a deliberate upward slide.
 */
export function orderSendRailOptions(
  options: ReadonlyArray<SendRailOption>,
): ReadonlyArray<SendRailOption> {
  return [...options].sort((a, b) => ACTION_RAIL_PRIORITY[a.id] - ACTION_RAIL_PRIORITY[b.id]);
}

export function sendRailActionIcon(
  action: ActiveTurnComposerAction,
): "arrow.turn.left.up" | "list.number" {
  return action === "queue" ? "list.number" : "arrow.turn.left.up";
}

export function hasSendRailSlideEngaged(input: {
  readonly translationY: number;
  readonly originTranslationY: number;
  readonly placement: SendRailPlacement;
}): boolean {
  const travelTowardRail =
    input.placement === "below"
      ? input.translationY - input.originTranslationY
      : input.originTranslationY - input.translationY;
  return travelTowardRail >= MIN_SEND_RAIL_SLIDE_PX;
}

export function computeSendRailLayout(input: {
  readonly anchor: SendRailRect;
  readonly overlay: SendRailViewport;
  readonly topInset: number;
  readonly optionCount: number;
  readonly isRTL: boolean;
  readonly isAndroid: boolean;
  readonly scale: number;
}): SendRailLayout {
  const scale = Math.max(0.85, input.scale);
  const preferredRailWidth = Math.round(56 * scale);
  const preferredStopGap = Math.round(10 * scale);
  const railAnchorGap = Math.round(16 * scale);
  const anchorHitSize = Math.max(44, Math.round((input.isAndroid ? 48 : 44) * scale));
  const anchorVisualSize = Math.round(44 * scale);
  const labelRailGap = Math.round(16 * scale);

  const count = Math.max(1, input.optionCount);
  const rawAnchorCenterX = input.anchor.x + input.anchor.width / 2;
  const anchorCenterY = input.anchor.y + input.anchor.height / 2;
  const cancelVisualTop = anchorCenterY - anchorVisualSize / 2;
  const cancelVisualBottom = anchorCenterY + anchorVisualSize / 2;

  const preferredRailHeight =
    count * preferredRailWidth + Math.max(0, count - 1) * preferredStopGap;
  const preferredRailBottom = anchorCenterY - anchorHitSize / 2 - railAnchorGap;
  const hardMinRailTop = input.topInset + MIN_TOP_MARGIN;
  const maxRailBottomAbove = cancelVisualTop - MIN_RAIL_ANCHOR_GAP;
  const availableAbove = Math.max(0, maxRailBottomAbove - hardMinRailTop);
  const minCompactHeight = count * MIN_STOP_SIZE + Math.max(0, count - 1) * 2;

  // Match each end stop's height to the capsule width so circular pucks stay concentric with the end caps.
  let placement: SendRailPlacement = "above";
  let railWidth = preferredRailWidth;
  let stopHeight = railWidth;
  let stopGap = preferredStopGap;
  let railHeight = preferredRailHeight;
  let railTop = preferredRailBottom - railHeight;

  if (railTop < hardMinRailTop) {
    if (availableAbove < minCompactHeight) {
      // Extreme top-anchored fallback: flip the rail cleanly below Cancel when stops cannot fit above it.
      placement = "below";
      const minRailTopBelow = cancelVisualBottom + MIN_RAIL_ANCHOR_GAP;
      const preferredRailTopBelow = anchorCenterY + anchorHitSize / 2 + railAnchorGap;
      const availableBelow = Math.max(0, input.overlay.height - MIN_TOP_MARGIN - minRailTopBelow);
      if (preferredRailHeight <= availableBelow) {
        railTop = Math.min(
          preferredRailTopBelow,
          Math.max(minRailTopBelow, input.overlay.height - MIN_TOP_MARGIN - railHeight),
        );
      } else if (
        count * preferredRailWidth + Math.max(0, count - 1) * MIN_STOP_GAP <=
        availableBelow
      ) {
        stopGap =
          count > 1
            ? Math.min(
                preferredStopGap,
                Math.floor((availableBelow - count * stopHeight) / (count - 1)),
              )
            : 0;
        railHeight = count * stopHeight + Math.max(0, count - 1) * stopGap;
        railTop = minRailTopBelow;
      } else {
        stopGap =
          count > 1
            ? Math.min(MIN_STOP_GAP, Math.max(2, Math.floor(availableBelow / (count * 8))))
            : 0;
        const maxFittingStopSize = Math.floor(
          (availableBelow - Math.max(0, count - 1) * stopGap) / count,
        );
        railWidth = Math.max(MIN_STOP_SIZE, Math.min(preferredRailWidth, maxFittingStopSize));
        stopHeight = railWidth;
        railHeight = count * stopHeight + Math.max(0, count - 1) * stopGap;
        railTop = minRailTopBelow;
      }
    } else if (
      count * preferredRailWidth + Math.max(0, count - 1) * MIN_STOP_GAP <=
      availableAbove
    ) {
      // On short layouts (such as landscape with the keyboard open), fit every stop strictly above Cancel.
      stopGap =
        count > 1
          ? Math.min(
              preferredStopGap,
              Math.floor((availableAbove - count * stopHeight) / (count - 1)),
            )
          : 0;
      railHeight = count * stopHeight + Math.max(0, count - 1) * stopGap;
      railTop = Math.max(
        hardMinRailTop,
        Math.min(preferredRailBottom, maxRailBottomAbove) - railHeight,
      );
    } else {
      stopGap =
        count > 1
          ? Math.min(MIN_STOP_GAP, Math.max(2, Math.floor(availableAbove / (count * 8))))
          : 0;
      const maxFittingStopSize = Math.floor(
        (availableAbove - Math.max(0, count - 1) * stopGap) / count,
      );
      railWidth = Math.max(MIN_STOP_SIZE, Math.min(preferredRailWidth, maxFittingStopSize));
      stopHeight = railWidth;
      railHeight = count * stopHeight + Math.max(0, count - 1) * stopGap;
      railTop = Math.max(hardMinRailTop, maxRailBottomAbove - railHeight);
    }
  }

  const minRailLeft = HORIZONTAL_MARGIN;
  const maxRailLeft = Math.max(minRailLeft, input.overlay.width - HORIZONTAL_MARGIN - railWidth);
  const railLeft = Math.min(maxRailLeft, Math.max(minRailLeft, rawAnchorCenterX - railWidth / 2));

  const stops: SendRailStopLayout[] = [];
  for (let index = 0; index < count; index += 1) {
    const top = railTop + index * (stopHeight + stopGap);
    stops.push({
      index,
      top,
      height: stopHeight,
      centerY: top + stopHeight / 2,
    });
  }

  // Keep the cancel anchor centered on the rail axis even when a near-edge trigger clamps the rail inward.
  const railCenterX = railLeft + railWidth / 2;
  // Float labels toward the open side of the screen (left of the rail in LTR, mirrored in RTL or left panes).
  const labelsOnLeft =
    Math.abs(railCenterX - input.overlay.width / 2) < 1
      ? !input.isRTL
      : railCenterX >= input.overlay.width / 2;

  const railBottom = railTop + railHeight;
  const cancelThresholdY =
    placement === "below"
      ? Math.max(
          cancelVisualBottom,
          railTop -
            Math.min(CANCEL_BUFFER, Math.round(Math.max(0, railTop - cancelVisualBottom) / 2)),
        )
      : Math.min(
          cancelVisualTop,
          railBottom +
            Math.min(CANCEL_BUFFER, Math.round(Math.max(0, cancelVisualTop - railBottom) / 2)),
        );
  const showHeader = placement === "above" && railTop >= input.topInset + TOP_HEADER_CLEARANCE;

  return {
    placement,
    anchorTop: input.anchor.y,
    anchorCenterX: railCenterX,
    anchorCenterY,
    anchorHitSize,
    anchorVisualSize,
    railLeft,
    railTop,
    railWidth,
    railHeight,
    labelsOnLeft,
    labelRailGap,
    horizontalMargin: HORIZONTAL_MARGIN,
    cancelThresholdY,
    showHeader,
    stops,
  };
}

export function hitTestSendRailDrag(input: {
  readonly pointerY: number;
  readonly layout: SendRailLayout;
  readonly options: ReadonlyArray<SendRailOption>;
}): ActiveTurnComposerAction | null {
  const { pointerY, layout, options } = input;
  if (options.length === 0 || layout.stops.length === 0) return null;
  if (
    layout.placement === "below"
      ? pointerY < layout.cancelThresholdY
      : pointerY > layout.cancelThresholdY
  ) {
    return null;
  }

  const count = Math.min(options.length, layout.stops.length);
  for (let index = 0; index < count - 1; index += 1) {
    const current = layout.stops[index]!;
    const next = layout.stops[index + 1]!;
    const midpoint = (current.centerY + next.centerY) / 2;
    if (pointerY <= midpoint) {
      return options[index]!.id;
    }
  }
  return options[count - 1]!.id;
}

export function resolveSendRailRelease(input: {
  readonly focusedAction: ActiveTurnComposerAction | null;
  readonly didDragIntoRail: boolean;
  readonly cancelled: boolean;
}): SendRailGestureOutcome {
  if (input.cancelled) return { kind: "cancel" };
  if (input.focusedAction !== null) return { kind: "select", action: input.focusedAction };
  if (input.didDragIntoRail) return { kind: "cancel" };
  return { kind: "keep-open" };
}
