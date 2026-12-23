/**
 * [INPUT]: Enabled state, menu open state/setter, trigger ref, keybindings, and shortcut context callback.
 * [OUTPUT]: Shared `rightPanel.new` keyboard and desktop menu action subscription with popup blocking guards.
 * [POS]: Shared by RightPanelTabs and MultiColumnAddMenu so Cmd+T and forwarded desktop browser menu commands open the active Add surface menu.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ResolvedKeybindingsConfig } from "@t3tools/contracts/keybindings";
import { useEffect, useEffectEvent, type RefObject } from "react";

import { resolveShortcutCommand, type ShortcutMatchContext } from "~/keybindings";
import { useOwnerWindow } from "~/lib/ownerWindow";

// Closed keepMounted popups must stop blocking shortcuts once their exit transition ends.
export const LAUNCHER_SHORTCUT_BLOCKING_LAYERS = [
  "dialog-popup",
  "media-dialog-popup",
  "alert-dialog-popup",
  "command-dialog-popup",
  "menu-popup",
  "select-popup",
  "popover-popup",
  "combobox-popup",
  "autocomplete-popup",
]
  .map((slot) => `[data-slot="${slot}"]:is([data-open],[data-ending-style])`)
  .concat('[data-context-menu="true"]')
  .join(",");

export function useRightPanelNewShortcut(input: {
  readonly enabled: boolean;
  readonly menuOpen: boolean;
  readonly setMenuOpen: (open: boolean) => void;
  readonly triggerRef: RefObject<HTMLElement | null>;
  readonly keybindings: ResolvedKeybindingsConfig | undefined;
  readonly getShortcutContext: (() => ShortcutMatchContext) | undefined;
  readonly forceRightPanelOpenContext?: boolean;
}) {
  const {
    enabled,
    menuOpen,
    setMenuOpen,
    triggerRef,
    keybindings,
    getShortcutContext,
    forceRightPanelOpenContext = true,
  } = input;
  const view = useOwnerWindow();

  const isMenuBlocked = () =>
    !menuOpen && view.document.querySelector(LAUNCHER_SHORTCUT_BLOCKING_LAYERS) !== null;

  const onNewSurfaceKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented || event.isComposing || !keybindings || !getShortcutContext) return;
    if (
      resolveShortcutCommand(event, keybindings, {
        matchCommand: (candidate) => candidate === "rightPanel.new",
        readContext: () => ({
          ...getShortcutContext(),
          ...(forceRightPanelOpenContext ? { rightPanelOpen: true } : {}),
        }),
      }) !== "rightPanel.new"
    ) {
      return;
    }
    if (isMenuBlocked()) return;
    event.preventDefault();
    event.stopPropagation();
    if (!event.repeat && !menuOpen) {
      triggerRef.current?.focus();
      setMenuOpen(true);
    }
  });

  // Forwarded from a focused browser page. Focusing the trigger here would let ChatView's
  // window-focus handler see a plain button and refocus the composer, closing the menu.
  const onMenuAction = useEffectEvent((action: string) => {
    if (action === "rightPanel.new" && !isMenuBlocked()) setMenuOpen(true);
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes document keydown and desktop menu actions for the rightPanel.new shortcut while enabled
  useEffect(() => {
    if (!enabled) return;
    view.document.addEventListener("keydown", onNewSurfaceKeyDown, true);
    // The browser page that forwards the action is in the main window.
    const unsubscribe =
      view === window ? window.desktopBridge?.onMenuAction(onMenuAction) : undefined;
    return () => {
      view.document.removeEventListener("keydown", onNewSurfaceKeyDown, true);
      unsubscribe?.();
    };
  }, [enabled, view]);
}
