/**
 * [INPUT]: Main-process observe config IPC messages on the isolated guest preload.
 * [OUTPUT]: Dormant-by-default IPC wiring for the App Browser sanitized card snapshot observer.
 * [POS]: Loaded inside preview-pick-preload.ts alongside PickPreload; inactive on normal preview tabs.
 * [PROTOCOL]: Update this header when making changes.
 */

import { createGuestNavigation, GUEST_NAVIGATION } from "./GuestNavigation.ts";
import { ipcRenderer } from "electron";
import {
  APP_BROWSER_CACHE_THUMBNAIL_CHANNEL,
  APP_BROWSER_OBSERVE_CONFIG_CHANNEL,
  APP_BROWSER_OBSERVE_EVENT_CHANNEL,
} from "../../preview/GuestProtocol.ts";
import {
  createAppBrowserPreloadController,
  type AppBrowserPreloadObserveConfig,
} from "./AppBrowserObserver.ts";

export type { AppBrowserPreloadObserveConfig } from "./AppBrowserObserver.ts";

if (typeof window !== "undefined" && typeof document !== "undefined" && ipcRenderer?.on) {
  const navigation = createGuestNavigation(document, (event) =>
    ipcRenderer.send(APP_BROWSER_OBSERVE_EVENT_CHANNEL, event),
  );
  ipcRenderer.on(GUEST_NAVIGATION, (_event, config) => navigation.configure(config));
  const controller = createAppBrowserPreloadController({
    win: window,
    doc: document,
    cacheThumbnail: (generation, bytes) =>
      ipcRenderer.invoke(APP_BROWSER_CACHE_THUMBNAIL_CHANNEL, { generation, bytes }),
    sendEvent: (event) => {
      ipcRenderer.send(APP_BROWSER_OBSERVE_EVENT_CHANNEL, event);
    },
  });
  ipcRenderer.on(APP_BROWSER_OBSERVE_CONFIG_CHANNEL, (_event, rawConfig: unknown) => {
    if (typeof rawConfig !== "object" || rawConfig === null) {
      controller.stop();
      return;
    }
    const candidate = rawConfig as Partial<AppBrowserPreloadObserveConfig>;
    controller.applyConfig({
      active: candidate.active === true,
      generation: typeof candidate.generation === "number" ? candidate.generation : 0,
      origin: typeof candidate.origin === "string" ? candidate.origin : undefined,
      observe: candidate.observe,
    });
  });
}
