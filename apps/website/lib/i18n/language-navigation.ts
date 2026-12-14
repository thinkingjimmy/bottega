"use client";

/**
 * [INPUT]: Uses React mouse-event semantics, one logical path, the locale path helper, and an optional in-place locale callback
 * [OUTPUT]: Exports languageLinkClick for query/hash-preserving explicit locale navigation or in-place locale switching
 * [POS]: Navigation behavior for the language menu.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { MouseEvent } from "react";
import { localizedPath, type Locale } from "./locale";

// Standard clicks preserve query and hash (or switch in place when a callback is provided).
// The browser handles modified and middle clicks.
export function languageLinkClick(
  logicalPath: string,
  locale: Locale,
  onSelectLocale?: (locale: Locale) => void,
) {
  return (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
      return;
    }
    event.preventDefault();
    if (onSelectLocale) {
      onSelectLocale(locale);
      return;
    }
    location.assign(`${localizedPath(locale, logicalPath)}${location.search}${location.hash}`);
  };
}
