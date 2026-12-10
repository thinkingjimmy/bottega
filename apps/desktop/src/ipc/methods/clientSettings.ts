import { ClientSettingsSchema } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import { applyLanguage } from "../../i18n/messages.ts";
// bottega: Rebuild the native View menu when the custom desktop frontend Labs toggle changes.
import {
  readPreviousCustomFrontendLabsEnabled,
  shouldRefreshCustomFrontendMenu,
} from "../../bottega/customFrontendMenu.ts";
import * as DesktopClientSettings from "../../settings/DesktopClientSettings.ts";
import * as DesktopSnapShot from "../../snapShot/DesktopSnapShot.ts";
import * as DesktopApplicationMenu from "../../window/DesktopApplicationMenu.ts";
import * as IpcChannels from "../channels.ts";
import * as DesktopIpc from "../DesktopIpc.ts";

export const getClientSettings = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.GET_CLIENT_SETTINGS_CHANNEL,
  payload: Schema.Void,
  result: Schema.NullOr(ClientSettingsSchema),
  handler: Effect.fn("desktop.ipc.clientSettings.get")(function* () {
    const clientSettings = yield* DesktopClientSettings.DesktopClientSettings;
    return Option.getOrNull(yield* clientSettings.get);
  }),
});

export const setClientSettings = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.SET_CLIENT_SETTINGS_CHANNEL,
  payload: ClientSettingsSchema,
  result: Schema.Void,
  handler: Effect.fn("desktop.ipc.clientSettings.set")(function* (settings) {
    const clientSettings = yield* DesktopClientSettings.DesktopClientSettings;
    const snapShot = yield* DesktopSnapShot.DesktopSnapShot;
    // bottega: Capture prior toggle state so View menu rebuilds only when custom desktop frontend changes.
    const previousCustomFrontendEnabled =
      yield* readPreviousCustomFrontendLabsEnabled(clientSettings);
    yield* clientSettings.set(settings);
    yield* snapShot.configure(settings);
    yield* applyLanguage(settings.language);
    // bottega: Immediately refresh the View menu when the custom desktop frontend Labs toggle changes.
    if (shouldRefreshCustomFrontendMenu(previousCustomFrontendEnabled, settings)) {
      const menu = yield* Effect.serviceOption(DesktopApplicationMenu.DesktopApplicationMenu);
      if (Option.isSome(menu)) {
        yield* menu.value.configure;
      }
    }
  }),
});
