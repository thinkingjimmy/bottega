/**
 * [INPUT]: Draft screen dimensions, navigation bar overlap, keyboard lift, measured composer height, and optional inline fallback height.
 * [OUTPUT]: Exact bottom inset worklet for the draft hero viewport and whether enough room remains to show the hero without clipping.
 * [POS]: Isolates mobile new-thread draft hero sizing outside inherited ThreadDetailScreen and NewTaskDraftScreen.
 * [PROTOCOL]: Update this header when making changes.
 */

export const MIN_DRAFT_HERO_AVAILABLE_HEIGHT = 200;

export interface DraftHeroBottomInsetInput {
  readonly keyboardLift: number;
  readonly controlBottomInset: number;
  readonly composerHeight: number;
}

export function resolveDraftHeroBottomInset(input: DraftHeroBottomInsetInput): number {
  "worklet";
  return Math.max(0, input.keyboardLift + input.controlBottomInset + input.composerHeight);
}

export interface DraftHeroViewportInput {
  readonly screenAreaHeight: number;
  readonly navigationHeaderHeight: number;
  readonly keyboardHeight: number;
  readonly keyboardStickyEnabled: boolean;
  readonly composerKeyboardOffset: number;
  readonly controlBottomInset: number;
  readonly composerHeight: number;
  /** Height of conditional inline fallback controls mounted only while the hero is hidden. */
  readonly inlineFallbackHeight?: number;
}

export interface DraftHeroViewportLayout {
  /** Exact distance from the screen's bottom edge to the top of the composer dock. */
  readonly bottomInset: number;
  /** Remaining vertical space between the navigation bar and the top of the composer dock. */
  readonly availableHeight: number;
  /** True when the hero heading and environment picker fit comfortably above the composer without clipping. */
  readonly showsHero: boolean;
}

export function resolveDraftHeroViewport(input: DraftHeroViewportInput): DraftHeroViewportLayout {
  const effectiveKeyboardLift =
    input.keyboardStickyEnabled && input.keyboardHeight > 0
      ? Math.max(0, input.keyboardHeight - input.composerKeyboardOffset)
      : 0;
  const bottomInset = resolveDraftHeroBottomInset({
    keyboardLift: effectiveKeyboardLift,
    controlBottomInset: input.controlBottomInset,
    composerHeight: input.composerHeight,
  });
  const availableHeight = Math.max(
    0,
    input.screenAreaHeight - input.navigationHeaderHeight - bottomInset,
  );
  // Exclude the conditional inline fallback controls from the visibility check so collapsing
  // the hero cannot trap itself hidden once the composer shrinks back to a size where it fits.
  const baseComposerHeight = Math.max(
    0,
    input.composerHeight - Math.max(0, input.inlineFallbackHeight ?? 0),
  );
  const heroAvailableHeight = Math.max(
    0,
    input.screenAreaHeight -
      input.navigationHeaderHeight -
      resolveDraftHeroBottomInset({
        keyboardLift: effectiveKeyboardLift,
        controlBottomInset: input.controlBottomInset,
        composerHeight: baseComposerHeight,
      }),
  );
  return {
    bottomInset,
    availableHeight,
    showsHero: heroAvailableHeight >= MIN_DRAFT_HERO_AVAILABLE_HEIGHT,
  };
}
