/**
 * [INPUT]: Desktop client settings service, incoming client settings, and optional application menu service.
 * [OUTPUT]: Wrapper that refreshes the native View menu when customDesktopFrontendEnabled changes.
 * [POS]: Main-process Bottega hook connecting desktop client-settings IPC writes to DesktopApplicationMenu.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ClientSettings } from "@t3tools/contracts/settings";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

import * as DesktopClientSettings from "../settings/DesktopClientSettings.ts";
import * as DesktopApplicationMenu from "../window/DesktopApplicationMenu.ts";
import {
  readPreviousCustomFrontendLabsEnabled,
  shouldRefreshCustomFrontendMenu,
} from "./customFrontendMenu.ts";

export const withCustomFrontendMenuRefresh = Effect.fn(
  "desktop.bottega.withCustomFrontendMenuRefresh",
)(function* <A, E, R>(settings: ClientSettings, persistAndApply: Effect.Effect<A, E, R>) {
  const clientSettings = yield* DesktopClientSettings.DesktopClientSettings;
  const previousEnabled = yield* readPreviousCustomFrontendLabsEnabled(clientSettings);
  const result = yield* persistAndApply;
  if (shouldRefreshCustomFrontendMenu(previousEnabled, settings)) {
    const menu = yield* Effect.serviceOption(DesktopApplicationMenu.DesktopApplicationMenu);
    if (Option.isSome(menu)) {
      yield* menu.value.configure;
    }
  }
  return result;
});
