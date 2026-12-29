/**
 * [INPUT]: Active swipe-back coordinates, screen bounds, safe-area inset, layout direction, navigation state, and thread triage eligibility.
 * [OUTPUT]: Worklet-safe bottom-trailing quarter-arc orb placement (70° Snooze, 20° primary Settle/Reopen/Wake), radial hysteresis hit testing, route guards, and release actions.
 * [POS]: Shared state and geometry contract for iOS native interactive-pop triage and Android swipe-back triage.
 * [PROTOCOL]: Update this header when making changes.
 */

export type SwipeBackPrimaryActionId = "settleThread" | "unsettleThread" | "unsnoozeThread";
export type SwipeBackTriageSlot = "snooze" | "primary";

export interface SwipeBackTriageActionSpec {
  readonly snooze: boolean;
  readonly primary: SwipeBackPrimaryActionId | null;
}

export interface SwipeBackOrbPoint {
  readonly x: number;
  readonly y: number;
}

export interface SwipeBackOrbLayoutInput {
  readonly width: number;
  readonly height: number;
  readonly safeBottom: number;
  readonly isRTL?: boolean;
  readonly hasSnooze: boolean;
  readonly hasPrimary: boolean;
}

export interface SwipeBackOrbLayout {
  readonly pivotX: number;
  readonly pivotY: number;
  readonly snooze: SwipeBackOrbPoint | null;
  readonly primary: SwipeBackOrbPoint | null;
}

export interface SwipeBackTriageGeometryInput extends SwipeBackOrbLayoutInput {
  readonly x: number;
  readonly y: number;
  readonly startY: number;
  readonly dx: number;
  readonly previousArmed: SwipeBackTriageSlot | null;
}

export interface SwipeBackTriageEvaluation {
  readonly reveal: number;
  readonly armed: SwipeBackTriageSlot | null;
}

export type SwipeBackReleaseOutcome =
  | { readonly kind: "none" }
  | { readonly kind: "open-snooze-sheet" }
  | { readonly kind: "handoff-snooze-to-home" }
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

/** Shared circular orb dimensions and tight corner-arc placement metrics (pt/dp). */
export const SWIPE_BACK_ORB_SIZE = 56;
export const SWIPE_BACK_ORB_ARMED_HEIGHT = 58;
export const SWIPE_BACK_RADIAL_RADIUS = 114;
export const SWIPE_BACK_SINGLE_ORB_RADIUS = 76;
export const SWIPE_BACK_PIVOT_TRAILING_OFFSET = 8;
export const SWIPE_BACK_PIVOT_BOTTOM_OFFSET = 16;

const SWIPE_BACK_TRIAGE_REVEAL_START = 20;
const SWIPE_BACK_TRIAGE_REVEAL_END = 68;
const ARM_MIN_REVEAL = 0.35;
const VERTICAL_INTENT_THRESHOLD = 24;
const ORB_HIT_RADIUS = 46;
const ORB_KEEP_RADIUS = 70;
const ORB_SWITCH_RADIUS = 42;

// Quarter-circle angles measured upward from the bottom edge (0° = bottom edge, 90° = trailing edge).
const SNOOZE_ARC_RAD = (70 * Math.PI) / 180;
const PRIMARY_ARC_RAD = (20 * Math.PI) / 180;
const SINGLE_ARC_RAD = (45 * Math.PI) / 180;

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

function hypot2(dx: number, dy: number): number {
  "worklet";
  return Math.sqrt(dx * dx + dy * dy);
}

/** Computes the exact centers of active quarter-arc orbs tucked near the bottom-trailing corner. */
export function computeSwipeBackOrbLayout(input: SwipeBackOrbLayoutInput): SwipeBackOrbLayout {
  "worklet";
  const pivotX = input.isRTL
    ? SWIPE_BACK_PIVOT_TRAILING_OFFSET
    : input.width - SWIPE_BACK_PIVOT_TRAILING_OFFSET;
  const pivotY = input.height - Math.max(0, input.safeBottom) - SWIPE_BACK_PIVOT_BOTTOM_OFFSET;
  const inwardSign = input.isRTL ? 1 : -1;

  const pointAt = (rad: number, radius: number): SwipeBackOrbPoint => ({
    x: pivotX + inwardSign * radius * Math.cos(rad),
    y: pivotY - radius * Math.sin(rad),
  });

  if (input.hasSnooze && input.hasPrimary) {
    return {
      pivotX,
      pivotY,
      snooze: pointAt(SNOOZE_ARC_RAD, SWIPE_BACK_RADIAL_RADIUS),
      primary: pointAt(PRIMARY_ARC_RAD, SWIPE_BACK_RADIAL_RADIUS),
    };
  }
  if (input.hasSnooze) {
    return {
      pivotX,
      pivotY,
      snooze: pointAt(SINGLE_ARC_RAD, SWIPE_BACK_SINGLE_ORB_RADIUS),
      primary: null,
    };
  }
  if (input.hasPrimary) {
    return {
      pivotX,
      pivotY,
      snooze: null,
      primary: pointAt(SINGLE_ARC_RAD, SWIPE_BACK_SINGLE_ORB_RADIUS),
    };
  }
  return { pivotX, pivotY, snooze: null, primary: null };
}

/** Evaluates radial proximity to the bottom-trailing quarter-arc orbs with sticky lock hysteresis. */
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

  const layout = computeSwipeBackOrbLayout(input);
  const dSnooze =
    layout.snooze !== null
      ? hypot2(input.x - layout.snooze.x, input.y - layout.snooze.y)
      : Infinity;
  const dPrimary =
    layout.primary !== null
      ? hypot2(input.x - layout.primary.x, input.y - layout.primary.y)
      : Infinity;

  if (previousArmed === null) {
    // Require deliberate vertical travel toward the bottom corner so straight horizontal
    // swipe-backs at any height still return Home untouched.
    if (Math.abs(input.y - input.startY) < VERTICAL_INTENT_THRESHOLD) {
      return { reveal, armed: null };
    }
    if (dSnooze <= ORB_HIT_RADIUS && dSnooze <= dPrimary) {
      return { reveal, armed: "snooze" };
    }
    if (dPrimary <= ORB_HIT_RADIUS) {
      return { reveal, armed: "primary" };
    }
    return { reveal, armed: null };
  }

  if (previousArmed === "snooze") {
    if (dPrimary <= ORB_SWITCH_RADIUS) {
      return { reveal, armed: "primary" };
    }
    if (dSnooze > ORB_KEEP_RADIUS) {
      return { reveal, armed: null };
    }
    return { reveal, armed: "snooze" };
  }

  if (dSnooze <= ORB_SWITCH_RADIUS) {
    return { reveal, armed: "snooze" };
  }
  if (dPrimary > ORB_KEEP_RADIUS) {
    return { reveal, armed: null };
  }
  return { reveal, armed: "primary" };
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
    return input.popped ? { kind: "handoff-snooze-to-home" } : { kind: "open-snooze-sheet" };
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
