/**
 * [INPUT]: Window height, top bar inset, composer height, keyboard visibility/height, active trigger query, and the trigger menu view model.
 * [OUTPUT]: Adaptive presentation mode (`popover`, `sheet`, or `strip`), safe popover maxHeight, and filtered Quick Strip suggestion items.
 * [POS]: Decides how `@`, `/`, and `$` menus present across portrait phones, hardware keyboards, and cramped landscape screens without clipping.
 * [PROTOCOL]: Update this header when making changes.
 */

import type {
  ComposerTriggerMenuItemLike,
  ComposerTriggerMenuView,
} from "@t3tools/client-runtime/bottega/composer-trigger-menu";

/** Above this height a keyboard is a soft on-screen IME, not an iPadOS hardware-keyboard shortcut bar. */
export const COMPOSER_TRIGGER_SOFT_KEYBOARD_MIN_HEIGHT = 80;

/** Minimum vertical space between the top bar and composer needed for a comfortable inline popover. */
export const COMPOSER_TRIGGER_MIN_POPOVER_HEIGHT = 220;

/** Full height of the floating horizontal Quick Strip; fall back to the sheet when less space remains. */
export const COMPOSER_TRIGGER_STRIP_HEIGHT = 44;

/** Maximum height of the inline popover (PC parity when spacious or with a hardware keyboard). */
export const COMPOSER_TRIGGER_MAX_POPOVER_HEIGHT = 320;

/** Fallback floor when computing popover height without a soft keyboard on very short windows. */
const COMPOSER_TRIGGER_FALLBACK_MIN_HEIGHT = 120;

/** Gap above the composer (8pt), bottom dock padding (8pt), and breathing room below the top bar (12pt). */
const COMPOSER_TRIGGER_CHROME_MARGIN = 28;

const DEFAULT_MIN_COMPOSER_HEIGHT = 88;
const DEFAULT_MIN_TOP_BAR_INSET = 44;

/** Maximum direct chips rendered in the horizontal Quick Strip while filtering in cramped layouts. */
export const COMPOSER_TRIGGER_STRIP_MAX_DIRECT_ITEMS = 12;

export type ComposerTriggerPresentationMode = "popover" | "strip" | "sheet";

export interface ComposerTriggerPresentationInput {
  readonly windowHeight: number;
  readonly topBarInset: number;
  readonly composerHeight: number;
  readonly keyboardVisible: boolean;
  readonly keyboardHeight: number;
  /** Filter text after `@`, `/`, or `$`. Empty means bare trigger browsing. */
  readonly query: string;
}

export interface ComposerTriggerPresentation {
  /** Which presentation fits above the composer right now: inline popover, auto-opened native sheet, or search strip. */
  readonly presentation: ComposerTriggerPresentationMode;
  /** Remaining vertical space between the top bar and the top of the composer. */
  readonly availableHeight: number;
  /** Safe max height for the inline popover so it never clips under the top bar. */
  readonly maxPopoverHeight: number;
  /** True when an on-screen soft keyboard is open (as opposed to no keyboard or a hardware shortcut bar). */
  readonly isSoftKeyboardOpen: boolean;
}

export function resolveComposerTriggerPresentation(
  input: ComposerTriggerPresentationInput,
): ComposerTriggerPresentation {
  const isSoftKeyboardOpen =
    input.keyboardVisible && input.keyboardHeight > COMPOSER_TRIGGER_SOFT_KEYBOARD_MIN_HEIGHT;
  const effectiveKeyboardHeight = isSoftKeyboardOpen ? input.keyboardHeight : 0;
  const effectiveTopBar = Math.max(DEFAULT_MIN_TOP_BAR_INSET, input.topBarInset);
  const effectiveComposerHeight = Math.max(DEFAULT_MIN_COMPOSER_HEIGHT, input.composerHeight);

  const availableHeight = Math.max(
    0,
    Math.floor(
      input.windowHeight -
        effectiveKeyboardHeight -
        effectiveTopBar -
        effectiveComposerHeight -
        COMPOSER_TRIGGER_CHROME_MARGIN,
    ),
  );

  const isCramped = isSoftKeyboardOpen && availableHeight < COMPOSER_TRIGGER_MIN_POPOVER_HEIGHT;
  const hasQuery = input.query.trim().length > 0;
  const canFitStrip = availableHeight >= COMPOSER_TRIGGER_STRIP_HEIGHT;
  const presentation: ComposerTriggerPresentationMode = !isCramped
    ? "popover"
    : hasQuery && canFitStrip
      ? "strip"
      : "sheet";

  const maxPopoverHeight = Math.min(
    COMPOSER_TRIGGER_MAX_POPOVER_HEIGHT,
    Math.max(COMPOSER_TRIGGER_FALLBACK_MIN_HEIGHT, availableHeight),
  );

  return {
    presentation,
    availableHeight,
    maxPopoverHeight,
    isSoftKeyboardOpen,
  };
}

/** Flatten active query matches for the cramped 44pt Quick Strip (search across groups or locked `$` skills). */
export function buildComposerTriggerStripItems<Item extends ComposerTriggerMenuItemLike>(
  view: ComposerTriggerMenuView<Item>,
): ReadonlyArray<Item> {
  if (view.viewKind === "category") {
    return (view.activeCategory?.items ?? []).slice(0, COMPOSER_TRIGGER_STRIP_MAX_DIRECT_ITEMS);
  }
  if (view.viewKind === "search") {
    return view.searchGroups
      .flatMap((group) => group.items)
      .slice(0, COMPOSER_TRIGGER_STRIP_MAX_DIRECT_ITEMS);
  }
  return [];
}
