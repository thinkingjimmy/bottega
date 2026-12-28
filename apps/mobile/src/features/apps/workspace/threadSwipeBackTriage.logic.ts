/**
 * [INPUT]: Active swipe-back coordinates, screen bounds, safe-area inset, layout direction, navigation state, and thread triage eligibility.
 * [OUTPUT]: Worklet-safe bottom-right stacked pill geometry (upper Snooze, lower primary Settle/Reopen/Wake), hysteresis hit testing, route guards, and release actions.
 * [POS]: Shared state and geometry contract for iOS native interactive-pop triage and Android swipe-back triage.
 * [PROTOCOL]: Update this header when making changes.
 */

export type SwipeBackPrimaryActionId = "settleThread" | "unsettleThread" | "unsnoozeThread";
export type SwipeBackTriageSlot = "snooze" | "primary";

export interface SwipeBackTriageActionSpec {
  readonly snooze: boolean;
  readonly primary: SwipeBackPrimaryActionId | null;
}

export interface SwipeBackTriageGeometryInput {
  readonly x: number;
  readonly y: number;
  readonly startY: number;
  readonly dx: number;
  readonly width: number;
  readonly height: number;
  readonly safeBottom: number;
  readonly isRTL?: boolean;
  readonly hasSnooze: boolean;
  readonly hasPrimary: boolean;
  readonly previousArmed: SwipeBackTriageSlot | null;
}

export interface SwipeBackTriageEvaluation {
  readonly reveal: number;
  readonly armed: SwipeBackTriageSlot | null;
}

export type SwipeBackReleaseOutcome =
  | { readonly kind: "none" }
  | { readonly kind: "open-snooze-sheet" }
  | { readonly kind: "run-primary"; readonly shouldGoBack: boolean };

export interface SwipeBackNavigationRouteLike {
  readonly name: string;
  readonly params?: unknown;
}

export interface SwipeBackNavigationStateLike {
  readonly index: number;
  readonly routes: ReadonlyArray<SwipeBackNavigationRouteLike>;
}

export interface SwipeBackThreadIdentity {
  readonly environmentId: string;
  readonly threadId: string;
}

/** Vertical pill metrics shared across iOS native overlay and Android glass pills. */
export const SWIPE_BACK_PILL_HEIGHT = 50;
export const SWIPE_BACK_PILL_GAP = 10;
export const SWIPE_BACK_BOTTOM_OFFSET = 18;
export const SWIPE_BACK_TRAILING_OFFSET = 16;

const SWIPE_BACK_TRIAGE_REVEAL_START = 20;
const SWIPE_BACK_TRIAGE_REVEAL_END = 68;
const ARM_MIN_REVEAL = 0.35;
const HORIZONTAL_ARM_RATIO = 0.48;
const HORIZONTAL_DISARM_RATIO = 0.4;
const VERTICAL_INTENT_THRESHOLD = 24;
const VERTICAL_DISARM_TOP_PADDING = 28;
const VERTICAL_DISARM_BOTTOM_PADDING = 24;
const SLOT_SWITCH_HYSTERESIS = 6;

function clamp(value: number, min: number, max: number): number {
  "worklet";
  return Math.max(min, Math.min(max, value));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  "worklet";
  if (edge1 <= edge0) return x >= edge1 ? 1 : 0;
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Evaluates bottom-trailing stacked pills (upper Snooze, lower primary) with arm/switch hysteresis. */
export function evaluateSwipeBackTriage(
  input: SwipeBackTriageGeometryInput,
): SwipeBackTriageEvaluation {
  "worklet";
  const { width, height, hasSnooze, hasPrimary, previousArmed } = input;
  if ((!hasSnooze && !hasPrimary) || width <= 0 || height <= 0) {
    return { reveal: 0, armed: null };
  }

  const reveal = smoothstep(
    SWIPE_BACK_TRIAGE_REVEAL_START,
    SWIPE_BACK_TRIAGE_REVEAL_END,
    Math.max(0, input.dx),
  );
  if (reveal < ARM_MIN_REVEAL) {
    return { reveal, armed: null };
  }

  // Normalize horizontal coordinate so `progressX` increases toward the trailing edge
  // (right edge in LTR, left edge in RTL).
  const progressX = input.isRTL ? width - input.x : input.x;
  const bottomAnchorY = height - Math.max(0, input.safeBottom) - SWIPE_BACK_BOTTOM_OFFSET;

  const hasBoth = hasSnooze && hasPrimary;
  const stackHeight = hasBoth
    ? SWIPE_BACK_PILL_HEIGHT * 2 + SWIPE_BACK_PILL_GAP
    : SWIPE_BACK_PILL_HEIGHT;
  const stackTopY = bottomAnchorY - stackHeight;
  const disarmTopY = stackTopY - VERTICAL_DISARM_TOP_PADDING;
  const disarmBottomY = bottomAnchorY + VERTICAL_DISARM_BOTTOM_PADDING;
  const splitY = bottomAnchorY - SWIPE_BACK_PILL_HEIGHT - SWIPE_BACK_PILL_GAP / 2;

  const armMinX = width * HORIZONTAL_ARM_RATIO;
  const disarmMinX = width * HORIZONTAL_DISARM_RATIO;

  if (previousArmed === null) {
    // Require deliberate vertical travel into the visible pill stack so straight horizontal
    // swipe-backs near the bottom of the screen still return Home untouched.
    if (
      progressX < armMinX ||
      input.y < stackTopY ||
      input.y > bottomAnchorY ||
      Math.abs(input.y - input.startY) < VERTICAL_INTENT_THRESHOLD
    ) {
      return { reveal, armed: null };
    }
    if (!hasBoth) {
      return { reveal, armed: hasSnooze ? "snooze" : "primary" };
    }
    return { reveal, armed: input.y <= splitY ? "snooze" : "primary" };
  }

  // Already armed: require leaving the wider hysteresis boundary before disarming.
  if (progressX < disarmMinX || input.y < disarmTopY || input.y > disarmBottomY) {
    return { reveal, armed: null };
  }

  if (!hasBoth) {
    const onlySlot: SwipeBackTriageSlot = hasSnooze ? "snooze" : "primary";
    return { reveal, armed: onlySlot };
  }

  if (previousArmed === "snooze" && input.y > splitY + SLOT_SWITCH_HYSTERESIS) {
    return { reveal, armed: "primary" };
  }
  if (previousArmed === "primary" && input.y < splitY - SLOT_SWITCH_HYSTERESIS) {
    return { reveal, armed: "snooze" };
  }

  return { reveal, armed: previousArmed };
}

/** True only when the focused route is a Thread pushed directly on top of Home. */
export function isSwipeBackToHomeRoute(
  state: SwipeBackNavigationStateLike | null | undefined,
): boolean {
  if (!state || state.index <= 0) return false;
  const current = state.routes[state.index];
  const previous = state.routes[state.index - 1];
  return current?.name === "Thread" && previous?.name === "Home";
}

/** True only when the focused Home->Thread route still points at the same thread identity. */
export function isFocusedThreadRoute(
  state: SwipeBackNavigationStateLike | null | undefined,
  target: SwipeBackThreadIdentity,
): boolean {
  if (!isSwipeBackToHomeRoute(state) || !state) return false;
  const params = state.routes[state.index]?.params;
  if (typeof params !== "object" || params === null) return false;
  const record = params as { readonly environmentId?: unknown; readonly threadId?: unknown };
  return (
    String(record.environmentId ?? "") === target.environmentId &&
    String(record.threadId ?? "") === target.threadId
  );
}

/** Resolves the post-release navigation and triage side effect when the user lifts their finger. */
export function resolveSwipeBackReleaseOutcome(input: {
  readonly armed: SwipeBackTriageSlot | null;
  readonly popped: boolean;
}): SwipeBackReleaseOutcome {
  if (input.armed === "snooze") {
    return { kind: "open-snooze-sheet" };
  }
  if (input.armed === "primary") {
    return { kind: "run-primary", shouldGoBack: !input.popped };
  }
  return { kind: "none" };
}

/** Resolves which swipe-back triage actions are available on the current thread screen. */
export function resolveSwipeBackTriageActions(input: {
  readonly enabled: boolean;
  readonly menu:
    | {
        readonly snooze: boolean;
        readonly primary: SwipeBackPrimaryActionId;
      }
    | null
    | undefined;
  readonly group?:
    | {
        readonly canSnoozeGroup: boolean;
        readonly canWakeGroup: boolean;
        readonly canSettleCurrent: boolean;
        readonly canReopenCurrent: boolean;
      }
    | null
    | undefined;
}): SwipeBackTriageActionSpec {
  if (!input.enabled) {
    return { snooze: false, primary: null };
  }
  if (input.group) {
    const primary: SwipeBackPrimaryActionId | null = input.group.canWakeGroup
      ? "unsnoozeThread"
      : input.group.canSettleCurrent
        ? "settleThread"
        : input.group.canReopenCurrent
          ? "unsettleThread"
          : null;
    return {
      snooze: !input.group.canWakeGroup && input.group.canSnoozeGroup,
      primary,
    };
  }
  if (!input.menu) {
    return { snooze: false, primary: null };
  }
  return {
    snooze: input.menu.snooze,
    primary: input.menu.primary,
  };
}
