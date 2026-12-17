/**
 * [INPUT]: Mobile thread swipe preferences, thread shell metadata, and default swipe actions.
 * [OUTPUT]: Swipe preference schema, bidirectional conflict swap logic, menu choices, row button resolution, and hint/descriptor helpers.
 * [POS]: Pure state logic shared by Appearance swipe settings, preference persistence, and thread rows.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  threadRuntimeCanArchive,
  type EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/models";
import * as Schema from "effect/Schema";
import { msg, type Msg } from "gt-react-native";

type DefaultThreadSwipePrimary = "archive" | "settle" | "unsettle" | "unsnooze";

interface DefaultThreadSwipeActions {
  readonly primary: DefaultThreadSwipePrimary;
  readonly secondary: "snooze" | null;
}

export const THREAD_SWIPE_ACTIONS = [
  "settle",
  "pin",
  "copy-thread",
  "mark-unread",
  "snooze",
] as const;

export type ThreadSwipeActionId = (typeof THREAD_SWIPE_ACTIONS)[number];
export type ThreadSwipeSlot = "full" | "secondary";

export const ThreadSwipePreferences = Schema.Struct({
  full: Schema.Literals(THREAD_SWIPE_ACTIONS),
  secondary: Schema.Literals(THREAD_SWIPE_ACTIONS),
}).check(Schema.makeFilter(({ full, secondary }) => full !== secondary));
export type ThreadSwipePreferences = typeof ThreadSwipePreferences.Type;

export const DEFAULT_THREAD_SWIPES: ThreadSwipePreferences = {
  full: "settle",
  secondary: "snooze",
};

export function hasDefaultThreadSwipes(preferences: ThreadSwipePreferences): boolean {
  return (
    preferences.full === DEFAULT_THREAD_SWIPES.full &&
    preferences.secondary === DEFAULT_THREAD_SWIPES.secondary
  );
}

export interface ThreadSwipeChangeResult {
  readonly next: ThreadSwipePreferences;
  readonly swapped: boolean;
}

/**
 * Updates either swipe slot. Picking the action currently assigned to the other
 * slot swaps the two slots cleanly so every action stays selectable from both menus.
 */
export function updateThreadSwipe(
  current: ThreadSwipePreferences,
  slot: ThreadSwipeSlot,
  id: string,
): ThreadSwipeChangeResult {
  const action = THREAD_SWIPE_ACTIONS.find((choice) => choice === id);
  if (!action || current[slot] === action) {
    return { next: current, swapped: false };
  }
  const otherSlot: ThreadSwipeSlot = slot === "full" ? "secondary" : "full";
  if (action === current[otherSlot]) {
    return {
      next:
        slot === "full"
          ? { full: action, secondary: current.full }
          : { full: current.secondary, secondary: action },
      swapped: true,
    };
  }
  return {
    next:
      slot === "full"
        ? { full: action, secondary: current.secondary }
        : { full: current.full, secondary: action },
    swapped: false,
  };
}

export interface ThreadSwipeMenuChoice {
  readonly id: ThreadSwipeActionId;
  readonly selected: boolean;
  readonly swapsWith: ThreadSwipeSlot | null;
}

export function buildThreadSwipeMenuChoices(
  preferences: ThreadSwipePreferences,
  slot: ThreadSwipeSlot,
): readonly ThreadSwipeMenuChoice[] {
  const otherSlot: ThreadSwipeSlot = slot === "full" ? "secondary" : "full";
  return THREAD_SWIPE_ACTIONS.map((id) => ({
    id,
    selected: id === preferences[slot],
    swapsWith: id === preferences[otherSlot] ? otherSlot : null,
  }));
}

export type ResolvedThreadSwipeButton =
  | DefaultThreadSwipePrimary
  | "snooze"
  | "pin"
  | "unpin"
  | "copy-thread"
  | "mark-unread";

/**
 * Mark unread rewinds the visit to just before the latest run ended, and a stopped or cancelled
 * run or a scheduled check that said nothing never reads as unread, so none of those can be
 * marked unread.
 */
export function canMarkThreadUnread(
  thread: Pick<EnvironmentThreadShell, "latestRun" | "runtime"> & {
    readonly source?: Pick<EnvironmentThreadShell["source"], "latestRunQuiet"> | undefined;
  },
): boolean {
  const run = thread.latestRun;
  return (
    run?.completedAt != null &&
    run.status !== "interrupted" &&
    run.status !== "cancelled" &&
    thread.source?.latestRunQuiet !== true &&
    threadRuntimeCanArchive(thread.runtime)
  );
}

export function resolveThreadSwipeButtons(
  defaults: DefaultThreadSwipeActions,
  preferences: ThreadSwipePreferences = DEFAULT_THREAD_SWIPES,
  thread: Pick<EnvironmentThreadShell, "pinnedAt" | "latestRun" | "runtime"> & {
    readonly source?: Pick<EnvironmentThreadShell["source"], "latestRunQuiet"> | undefined;
  },
  canOperate: boolean,
  pinningSupported: boolean,
): {
  readonly primary: ResolvedThreadSwipeButton | null;
  readonly secondary: ResolvedThreadSwipeButton | null;
} {
  if (defaults.primary === "unsnooze" || hasDefaultThreadSwipes(preferences)) return defaults;
  function resolve(id: ThreadSwipeActionId): ResolvedThreadSwipeButton | null {
    if (id === "settle") return defaults.primary;
    if (id === "snooze") return defaults.secondary;
    if (!canOperate) return null;
    if (id === "pin") {
      return pinningSupported ? (thread.pinnedAt == null ? "pin" : "unpin") : null;
    }
    if (id === "mark-unread" && !canMarkThreadUnread(thread)) {
      return null;
    }
    return id;
  }
  // A missing primary leaves the second button tap-only.
  return {
    primary: resolve(preferences.full),
    secondary: resolve(preferences.secondary),
  };
}

export type CustomThreadSwipeAction = "pin" | "unpin" | "copy-thread" | "mark-unread";

export interface CustomThreadSwipeDescriptor {
  readonly icon: "pin" | "pin.slash" | "text.bubble" | "envelope.badge";
  readonly label: string | Msg;
  readonly accessibleName: string | Msg;
}

const CUSTOM_SWIPE_DESCRIPTORS: Record<CustomThreadSwipeAction, CustomThreadSwipeDescriptor> = {
  pin: {
    icon: "pin",
    label: msg({ context: "verb, thread action" })`Pin`,
    accessibleName: msg({ context: "verb, thread action" })`Pin`,
  },
  unpin: {
    icon: "pin.slash",
    label: msg({ context: "verb, thread action" })`Unpin`,
    accessibleName: msg({ context: "verb, thread action" })`Unpin`,
  },
  "copy-thread": {
    icon: "text.bubble",
    label: msg("Copy"),
    accessibleName: msg("Copy thread"),
  },
  "mark-unread": {
    icon: "envelope.badge",
    label: msg({ context: "short swipe button to mark a thread unread" })`Unread`,
    accessibleName: msg("Mark unread"),
  },
};

export function describeCustomThreadSwipeAction(
  id: ResolvedThreadSwipeButton,
): CustomThreadSwipeDescriptor | null {
  return id === "pin" || id === "unpin" || id === "copy-thread" || id === "mark-unread"
    ? CUSTOM_SWIPE_DESCRIPTORS[id]
    : null;
}

/**
 * Default full-swipe VoiceOver phrasing applies only when the row's primary
 * full-swipe slot is actually active and matches the default action.
 */
export function usesDefaultThreadSwipeHint(
  buttons: {
    readonly primary: ResolvedThreadSwipeButton | null;
    readonly secondary: ResolvedThreadSwipeButton | null;
  },
  defaultPrimary: DefaultThreadSwipePrimary,
): boolean {
  return (
    buttons.primary !== null &&
    buttons.primary === defaultPrimary &&
    (buttons.secondary === null || buttons.secondary === "snooze")
  );
}
