/**
 * [INPUT]: The native platform and the shared composer control size and padding.
 * [OUTPUT]: Thread composer padding and the space the feed reserves before layout.
 * [POS]: Sizes the chat input for both drafts and existing threads.
 * [PROTOCOL]: Update this header when making changes.
 */

import { Platform } from "react-native";
import {
  COMPOSER_BOTTOM_GUTTER,
  COMPOSER_CONTROL_ROW_HEIGHT,
  useComposerChrome,
} from "../../../components/ComposerSurface";

export const THREAD_COMPOSER_GUTTER = COMPOSER_BOTTOM_GUTTER;

export function useThreadComposerChrome() {
  const chrome = useComposerChrome();
  const regularHeight = Platform.OS === "ios" ? 54 : 48;
  const surfaceHeight = chrome.usesLargeControls
    ? COMPOSER_CONTROL_ROW_HEIGHT + 2 * chrome.paddingVertical
    : regularHeight;
  return {
    ...chrome,
    // Android's floating toolbar can need more room than the first layout estimate.
    paddingVertical: Math.max(
      chrome.paddingVertical,
      (surfaceHeight - COMPOSER_CONTROL_ROW_HEIGHT) / 2,
    ),
    estimatedHeight: surfaceHeight + 2 * THREAD_COMPOSER_GUTTER,
  };
}
