/**
 * [INPUT]: Pointer and keyboard events from context menu triggers.
 * [OUTPUT]: The menu source, popup position, and handler for keyboard shortcuts.
 * [POS]: Shared input handling for context menus in the web and desktop clients.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ContextMenuSource } from "@t3tools/contracts/ipc";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";

// Menus opened by openContextMenuOnKeyDown; a script-made event cannot reliably keep button -1.
const keyboardContextMenus = new WeakSet<Event>();

// Chromium uses no button for keyboard context menus and zero clicks for keyboard activation.
export function contextMenuSourceOf(
  event: Pick<MouseEvent, "type" | "button" | "detail"> & { readonly nativeEvent?: Event },
): ContextMenuSource {
  if (event.nativeEvent !== undefined && keyboardContextMenus.has(event.nativeEvent)) {
    return "keyboard";
  }
  return (event.type === "click" ? event.detail === 0 : event.button === -1) ? "keyboard" : "mouse";
}

export function contextMenuPositionOf(
  event: Pick<MouseEvent, "type" | "clientX" | "clientY"> & { currentTarget: Element },
): { x: number; y: number } {
  if (event.type === "click") {
    const bounds = event.currentTarget.getBoundingClientRect();
    return { x: bounds.left, y: bounds.bottom + 4 };
  }
  return { x: event.clientX, y: event.clientY };
}

// bottega: macOS Chromium does not dispatch a context menu for Shift+F10.
export function openContextMenuOnKeyDown(event: ReactKeyboardEvent<HTMLElement>) {
  if (
    event.defaultPrevented ||
    event.target !== event.currentTarget ||
    event.nativeEvent.isComposing ||
    event.altKey ||
    event.ctrlKey ||
    event.metaKey ||
    !(event.shiftKey ? event.key === "F10" : event.key === "ContextMenu")
  ) {
    return;
  }
  event.preventDefault();
  event.stopPropagation();
  if (event.repeat) return;
  const bounds = event.currentTarget.getBoundingClientRect();
  const menu = new PointerEvent("contextmenu", {
    bubbles: true,
    cancelable: true,
    button: -1,
    clientX: bounds.left,
    clientY: bounds.bottom,
  });
  keyboardContextMenus.add(menu);
  event.currentTarget.dispatchEvent(menu);
}
