/**
 * [INPUT]: Desktop client settings, saved custom frontend preference, and active custom frontend state.
 * [OUTPUT]: View menu items and refresh predicates gating Use Custom Frontend behind the desktop Labs toggle while keeping recovery reachable.
 * [POS]: Main-process Bottega policy for desktop custom frontend menu exposure.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ClientSettings } from "@t3tools/contracts/settings";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import type * as Electron from "electron";
import { msg } from "gt-i18n";

import { m } from "../i18n/messages.ts";
import type * as DesktopClientSettings from "../settings/DesktopClientSettings.ts";

export interface CustomFrontendMenuInput {
  readonly labsEnabled: boolean;
  readonly source: string | null | undefined;
  readonly active: boolean;
  readonly isDevelopment: boolean;
  readonly onChoose: () => void;
  readonly onRestore: () => void;
}

export const readCustomFrontendLabsEnabled = Effect.fn(
  "desktop.bottega.readCustomFrontendLabsEnabled",
)(function* (
  clientSettings: Option.Option<DesktopClientSettings.DesktopClientSettings["Service"]>,
): Effect.fn.Return<boolean> {
  if (Option.isNone(clientSettings)) return false;
  const saved = yield* clientSettings.value.get.pipe(Effect.orElseSucceed(() => Option.none()));
  return Option.isSome(saved) && saved.value.customDesktopFrontendEnabled;
});

export const readPreviousCustomFrontendLabsEnabled = Effect.fn(
  "desktop.bottega.readPreviousCustomFrontendLabsEnabled",
)(function* (
  clientSettings: DesktopClientSettings.DesktopClientSettings["Service"],
): Effect.fn.Return<Option.Option<boolean>> {
  return yield* clientSettings.get.pipe(
    Effect.map((saved) =>
      Option.some(Option.isSome(saved) && saved.value.customDesktopFrontendEnabled),
    ),
    Effect.orElseSucceed(() => Option.none<boolean>()),
  );
});

export function shouldRefreshCustomFrontendMenu(
  previousEnabled: Option.Option<boolean>,
  next: ClientSettings,
): boolean {
  return (
    Option.isNone(previousEnabled) || previousEnabled.value !== next.customDesktopFrontendEnabled
  );
}

/**
 * Builds the View menu entries for custom frontends.
 * Keeps recovery visible whenever a custom frontend is active or saved, even after Labs is turned off.
 */
export function buildCustomFrontendMenuItems(
  input: CustomFrontendMenuInput,
): Electron.MenuItemConstructorOptions[] {
  const items: Electron.MenuItemConstructorOptions[] = [];
  if (input.labsEnabled) {
    items.push({
      label: m(msg("Use Custom Frontend…")),
      click: input.onChoose,
    });
  }
  if (input.source || input.active) {
    if (input.source) {
      items.push({ label: input.source.replaceAll("&", "&&"), enabled: false });
      if (!input.active) {
        items.push({ label: m(msg("Saved frontend unavailable")), enabled: false });
      }
    }
    items.push({
      label: input.isDevelopment
        ? m(msg("Restore Default Frontend"))
        : m(msg("Restore Bundled Frontend")),
      click: input.onRestore,
    });
  }
  return items;
}
