/**
 * [INPUT]: Native windows created for a verified App route and Electron IPC metadata.
 * [OUTPUT]: Route-bound IPC permissions and the selected remote App environment.
 * [POS]: DesktopWindow registers the popup. DesktopIpc checks the exact window, frame, route, and channel.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { BrowserWindow } from "electron";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import * as Schema from "effect/Schema";
import type { DesktopIpcInvokeEvent } from "../ipc/DesktopIpc.ts";
import {
  APP_FRAME_GUARD_REGISTER_CHANNEL,
  APP_FRAME_GUARD_UNREGISTER_CHANNEL,
  GET_APP_BRANDING_CHANNEL,
  GET_APP_WINDOW_CONNECTION_CATALOG_CHANNEL,
  GET_CLIENT_SETTINGS_CHANNEL,
  GET_HOST_ENVIRONMENT_ID_CHANNEL,
  GET_LOCAL_ENVIRONMENT_BEARER_TOKEN_CHANNEL,
  GET_LOCAL_ENVIRONMENT_BOOTSTRAPS_CHANNEL,
  GET_LOCAL_ENVIRONMENT_ENABLED_CHANNEL,
  GET_PREFERRED_SYSTEM_LANGUAGES_CHANNEL,
  GET_PRIMARY_PASTE_ENABLED_CHANNEL,
  GET_SYSTEM_LOCALE_CHANNEL,
  OPEN_EXTERNAL_CHANNEL,
  PREPARE_APP_WINDOW_SSH_CHANNEL,
} from "../ipc/channels.ts";

const bootstrapChannels = new Set<string>([
  APP_FRAME_GUARD_REGISTER_CHANNEL,
  APP_FRAME_GUARD_UNREGISTER_CHANNEL,
  GET_APP_BRANDING_CHANNEL,
  GET_CLIENT_SETTINGS_CHANNEL,
  GET_HOST_ENVIRONMENT_ID_CHANNEL,
  GET_LOCAL_ENVIRONMENT_ENABLED_CHANNEL,
  GET_PREFERRED_SYSTEM_LANGUAGES_CHANNEL,
  GET_PRIMARY_PASTE_ENABLED_CHANNEL,
  GET_SYSTEM_LOCALE_CHANNEL,
]);
const isEnvironmentId = Schema.is(EnvironmentId);

const appWindows = new WeakMap<
  object,
  {
    isCurrent: (frame: unknown) => boolean;
    environmentId: EnvironmentId | undefined;
  }
>();

export function registerAppWindow(
  window: BrowserWindow,
  launchUrl: string,
  isAppRoute: (url: string) => boolean,
) {
  const launch = new URL(launchUrl);
  const requested = launch.searchParams.get("environmentId");
  const environmentId = isEnvironmentId(requested) ? requested : undefined;
  const canNavigate = (url: string) => {
    if (!isAppRoute(url)) return false;
    const next = new URL(url);
    return (
      next.pathname === launch.pathname && next.searchParams.get("environmentId") === requested
    );
  };
  const contents = window.webContents;
  appWindows.set(contents, {
    isCurrent: (frame) =>
      !contents.isDestroyed() &&
      contents.mainFrame === frame &&
      canNavigate(contents.mainFrame.url),
    environmentId,
  });
  return canNavigate;
}

export function appWindowEnvironmentId(event: DesktopIpcInvokeEvent | undefined) {
  if (!event) return;
  const window = appWindows.get(event.sender);
  if (window?.isCurrent(event.senderFrame)) return window.environmentId;
}

export function mayBootstrapAppWindow(
  event: DesktopIpcInvokeEvent,
  channel: string,
  raw?: unknown,
): boolean {
  const window = appWindows.get(event.sender);
  if (!window?.isCurrent(event.senderFrame)) return false;
  if (channel === OPEN_EXTERNAL_CHANNEL) {
    // The main workspace can also launch editors. App windows may open web pages only.
    const url = typeof raw === "string" ? URL.parse(raw) : null;
    return (
      !!url &&
      (url.protocol === "https:" || url.protocol === "http:") &&
      !url.username &&
      !url.password
    );
  }
  if (bootstrapChannels.has(channel)) return true;
  return window.environmentId === undefined
    ? channel === GET_LOCAL_ENVIRONMENT_BEARER_TOKEN_CHANNEL ||
        channel === GET_LOCAL_ENVIRONMENT_BOOTSTRAPS_CHANNEL
    : channel === GET_APP_WINDOW_CONNECTION_CATALOG_CHANNEL ||
        channel === PREPARE_APP_WINDOW_SSH_CHANNEL;
}
