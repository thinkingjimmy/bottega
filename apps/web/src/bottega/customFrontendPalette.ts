/**
 * [INPUT]: Desktop bridge custom frontend methods, customDesktopFrontendEnabled Labs setting, and palette icons/messages.
 * [OUTPUT]: Command palette item for configuring or restoring a custom desktop frontend under Bottega's Labs gate.
 * [POS]: Web/desktop Bottega policy mirroring apps/desktop/src/bottega/customFrontendMenu.ts for the command palette.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { DesktopBridge } from "@t3tools/contracts/ipc";
import { mSource, msg } from "gt-react";
import type { ReactNode } from "react";

import type {
  CommandPaletteActionItem,
  CommandPaletteSubmenuItem,
} from "~/components/CommandPalette.logic";
import type { MessageResolver } from "~/i18n/messages";

// Cache per bridge object so sync IPC runs once per window while fresh test stubs stay isolated.
const runningCustomFrontendByBridge = new WeakMap<DesktopBridge, boolean>();

function isRunningCustomFrontendBridge(desktopBridge: DesktopBridge): boolean {
  const cached = runningCustomFrontendByBridge.get(desktopBridge);
  if (cached !== undefined) return cached;
  const running = desktopBridge.isCustomFrontend?.() === true;
  runningCustomFrontendByBridge.set(desktopBridge, running);
  return running;
}

export interface CustomFrontendPaletteItemInput {
  readonly desktopBridge: DesktopBridge | undefined;
  readonly labsEnabled: boolean;
  readonly appWindowIcon: ReactNode;
  readonly appWindowAddonIcon: ReactNode;
  readonly restoreIcon: ReactNode;
  readonly resolve?: MessageResolver;
}

/**
 * Mirrors apps/desktop/src/bottega/customFrontendMenu.ts:
 * - Labs on: exposes the Custom frontend submenu with Configure… and Restore bundled frontend.
 * - Labs off while running a custom frontend: exposes only the Restore bundled frontend recovery action.
 * - Labs off on the bundled frontend: hides custom frontend commands completely.
 */
export function buildCustomFrontendPaletteItem(
  input: CustomFrontendPaletteItemInput,
): CommandPaletteActionItem | CommandPaletteSubmenuItem | null {
  const { desktopBridge, labsEnabled } = input;
  const restoreBundledFrontend = desktopBridge?.restoreBundledFrontend;
  const chooseCustomFrontend = desktopBridge?.chooseCustomFrontend;
  if (!desktopBridge || !restoreBundledFrontend || (labsEnabled && !chooseCustomFrontend)) {
    return null;
  }

  const runningCustomFrontend = isRunningCustomFrontendBridge(desktopBridge);
  if (!labsEnabled && !runningCustomFrontend) return null;

  const resolve = input.resolve ?? mSource;
  const customFrontendLabel = resolve(msg("Custom frontend"));
  const restoreItem: CommandPaletteActionItem = {
    kind: "action",
    value: "action:restore-bundled-frontend",
    searchTerms: labsEnabled
      ? ["restore", "bundled", "default", "reset"]
      : [customFrontendLabel, "custom frontend", "restore", "bundled", "default", "reset"],
    title: resolve(msg("Restore bundled frontend")),
    ...(labsEnabled ? { disabled: !runningCustomFrontend } : {}),
    icon: input.restoreIcon,
    run: () => restoreBundledFrontend(),
  };

  if (!labsEnabled) return restoreItem;
  if (!chooseCustomFrontend) return null;

  return {
    kind: "submenu",
    value: "action:custom-frontend",
    searchTerms: ["custom frontend", "development server", "build folder", "fork", "bundled"],
    title: customFrontendLabel,
    icon: input.appWindowIcon,
    addonIcon: input.appWindowAddonIcon,
    groups: [
      {
        value: "custom-frontend",
        label: customFrontendLabel,
        items: [
          {
            kind: "action",
            value: "action:use-custom-frontend",
            searchTerms: ["configure", "use", "choose", "development server", "build folder"],
            title: resolve(msg("Configure…")),
            icon: input.appWindowIcon,
            run: () => chooseCustomFrontend(),
          },
          restoreItem,
        ],
      },
    ],
  };
}
