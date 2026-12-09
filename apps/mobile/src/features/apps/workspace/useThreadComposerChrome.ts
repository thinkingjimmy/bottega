/**
 * [INPUT]: The shared composer control size and padding.
 * [OUTPUT]: Thread composer padding and the space the feed reserves before layout.
 * [POS]: Sizes the chat input for both drafts and existing threads.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  COMPOSER_BOTTOM_GUTTER,
  COMPOSER_CONTROL_ROW_HEIGHT,
  useComposerChrome,
} from "../../../components/ComposerSurface";

export const THREAD_COMPOSER_GUTTER = COMPOSER_BOTTOM_GUTTER;

const REGULAR_COMPOSER_HEIGHT = 54;

export function useThreadComposerChrome() {
  const chrome = useComposerChrome();
  // Android's floating toolbar can need more room than the first layout estimate.
  const paddingVertical = Math.max(
    chrome.paddingVertical,
    (REGULAR_COMPOSER_HEIGHT - COMPOSER_CONTROL_ROW_HEIGHT) / 2,
  );
  const surfaceHeight = COMPOSER_CONTROL_ROW_HEIGHT + 2 * paddingVertical;
  return {
    ...chrome,
    paddingVertical,
    estimatedHeight: surfaceHeight + 2 * THREAD_COMPOSER_GUTTER,
  };
}
