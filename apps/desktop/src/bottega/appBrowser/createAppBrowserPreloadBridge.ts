/**
 * [INPUT]: Electron ipcRenderer and IPC channel constants.
 * [OUTPUT]: DesktopBridge['appBrowser'] implementation for isolated App Browser View sessions, sanitized observation events, and centralized frame network guard registration.
 * [POS]: Extracted from inherited apps/desktop/src/preload.ts so the inherited file holds only a single annotated call.
 * [PROTOCOL]: Update this header when making changes.
 */

import type {
  DesktopAppBrowserExternalLinkEvent,
  DesktopAppBrowserNavState,
  DesktopAppBrowserSignInClosedEvent,
  DesktopBridge,
} from "@t3tools/contracts/ipc";
import type { IpcRenderer, IpcRendererEvent } from "electron";
import * as IpcChannels from "../../ipc/channels.ts";

export function createAppBrowserPreloadBridge(
  ipcRenderer: IpcRenderer,
): NonNullable<DesktopBridge["appBrowser"]> {
  return {
    registerRestrictedFrame: (input) =>
      ipcRenderer.invoke(IpcChannels.APP_FRAME_GUARD_REGISTER_CHANNEL, input),
    unregisterRestrictedFrame: (registrationId) =>
      ipcRenderer.invoke(IpcChannels.APP_FRAME_GUARD_UNREGISTER_CHANNEL, { registrationId }),
    getConfig: (input) => ipcRenderer.invoke(IpcChannels.APP_BROWSER_GET_CONFIG_CHANNEL, input),
    readThumbnail: (input) =>
      ipcRenderer.invoke(IpcChannels.APP_BROWSER_READ_THUMBNAIL_CHANNEL, input),
    createSession: (input) =>
      ipcRenderer.invoke(IpcChannels.APP_BROWSER_CREATE_SESSION_CHANNEL, input),
    registerWebview: (input) =>
      ipcRenderer.invoke(IpcChannels.APP_BROWSER_REGISTER_WEBVIEW_CHANNEL, input),
    setObserveState: (input) =>
      ipcRenderer.invoke(IpcChannels.APP_BROWSER_SET_OBSERVE_STATE_CHANNEL, input),
    navigate: (input) => ipcRenderer.invoke(IpcChannels.APP_BROWSER_NAVIGATE_CHANNEL, input),
    goBack: (input) => ipcRenderer.invoke(IpcChannels.APP_BROWSER_GO_BACK_CHANNEL, input),
    goForward: (input) => ipcRenderer.invoke(IpcChannels.APP_BROWSER_GO_FORWARD_CHANNEL, input),
    reload: (input) => ipcRenderer.invoke(IpcChannels.APP_BROWSER_RELOAD_CHANNEL, input),
    closeDetail: (sessionId) =>
      ipcRenderer.invoke(IpcChannels.APP_BROWSER_CLOSE_DETAIL_CHANNEL, { sessionId }),
    closeSession: (sessionId) =>
      ipcRenderer.invoke(IpcChannels.APP_BROWSER_CLOSE_SESSION_CHANNEL, { sessionId }),
    openSignInWindow: (input) =>
      ipcRenderer.invoke(IpcChannels.APP_BROWSER_OPEN_SIGN_IN_WINDOW_CHANNEL, input),
    onObserveEvent: (listener) => {
      const wrappedListener = (_event: IpcRendererEvent, payload: unknown) => {
        if (typeof payload !== "object" || payload === null) return;
        listener(payload as Parameters<typeof listener>[0]);
      };
      ipcRenderer.on(IpcChannels.DESKTOP_APP_BROWSER_OBSERVE_EVENT_CHANNEL, wrappedListener);
      return () =>
        ipcRenderer.removeListener(
          IpcChannels.DESKTOP_APP_BROWSER_OBSERVE_EVENT_CHANNEL,
          wrappedListener,
        );
    },
    onNavStateChange: (listener) => {
      const wrappedListener = (_event: IpcRendererEvent, state: unknown) => {
        if (typeof state !== "object" || state === null) return;
        listener(state as DesktopAppBrowserNavState);
      };
      ipcRenderer.on(IpcChannels.DESKTOP_APP_BROWSER_NAV_STATE_CHANNEL, wrappedListener);
      return () =>
        ipcRenderer.removeListener(
          IpcChannels.DESKTOP_APP_BROWSER_NAV_STATE_CHANNEL,
          wrappedListener,
        );
    },
    onExternalLink: (listener) => {
      const wrappedListener = (_event: IpcRendererEvent, linkEvent: unknown) => {
        if (typeof linkEvent !== "object" || linkEvent === null) return;
        listener(linkEvent as DesktopAppBrowserExternalLinkEvent);
      };
      ipcRenderer.on(IpcChannels.DESKTOP_APP_BROWSER_EXTERNAL_LINK_CHANNEL, wrappedListener);
      return () =>
        ipcRenderer.removeListener(
          IpcChannels.DESKTOP_APP_BROWSER_EXTERNAL_LINK_CHANNEL,
          wrappedListener,
        );
    },
    onSignInClosed: (listener) => {
      const wrappedListener = (_event: IpcRendererEvent, closedEvent: unknown) => {
        if (typeof closedEvent !== "object" || closedEvent === null) return;
        listener(closedEvent as DesktopAppBrowserSignInClosedEvent);
      };
      ipcRenderer.on(IpcChannels.DESKTOP_APP_BROWSER_SIGN_IN_CLOSED_CHANNEL, wrappedListener);
      return () =>
        ipcRenderer.removeListener(
          IpcChannels.DESKTOP_APP_BROWSER_SIGN_IN_CLOSED_CHANNEL,
          wrappedListener,
        );
    },
  };
}
