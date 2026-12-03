"use client";

/**
 * [INPUT]: Uses React mouse-event semantics plus one logical path and the locale path helper
 * [OUTPUT]: Exports languageLinkClick for query/hash-preserving explicit locale navigation
 * [POS]: Navigation behavior for the header language menu.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { MouseEvent } from "react";
import { localizedPath, type Locale } from "./locale";

// Standard clicks preserve query and hash. The browser handles modified and middle clicks.
export function languageLinkClick(logicalPath: string, locale: Locale) {
  return (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
      return;
    }
    event.preventDefault();
    location.assign(`${localizedPath(locale, logicalPath)}${location.search}${location.hash}`);
  };
}
