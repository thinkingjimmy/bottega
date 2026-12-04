/**
 * [INPUT]: Electron contextBridge/ipcRenderer, @clerk/electron/preload passkeys helper, and the desktop auth return IPC channel.
 * [OUTPUT]: exposeBottegaClerkBridge — wraps @clerk/electron's OAuth redirect URL with the branded website return page while keeping Clerk's native token cache, passkeys, and deep-link listener intact.
 * [POS]: Preload bridge extension replacing direct exposeClerkBridge in apps/desktop/src/preload.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

import { setupPasskeysPreload } from "@clerk/electron/preload";
import { contextBridge, ipcRenderer } from "electron";

import * as IpcChannels from "../ipc/channels.ts";

// Matches @clerk/electron's internal IPC channel names (v0.1.x).
const CLERK_TOKEN_CACHE_CHANNELS = {
  getToken: "clerk:token-cache:get",
  saveToken: "clerk:token-cache:save",
  clearToken: "clerk:token-cache:clear",
} as const;

const CLERK_OAUTH_TRANSPORT_CHANNELS = {
  getRedirectUrl: "clerk:oauth-transport:get-redirect-url",
  open: "clerk:oauth-transport:open",
} as const;

export function exposeBottegaClerkBridge(options?: { readonly passkeys?: boolean }): void {
  const bridge = {
    tokenCache: {
      getToken: (key: string) => ipcRenderer.invoke(CLERK_TOKEN_CACHE_CHANNELS.getToken, key),
      saveToken: (key: string, value: string) =>
        ipcRenderer.invoke(CLERK_TOKEN_CACHE_CHANNELS.saveToken, key, value),
      clearToken: (key: string) => ipcRenderer.invoke(CLERK_TOKEN_CACHE_CHANNELS.clearToken, key),
    },
    oauthTransport: {
      getRedirectUrl: async (): Promise<string> => {
        const nativeRedirectUrl = (await ipcRenderer.invoke(
          CLERK_OAUTH_TRANSPORT_CHANNELS.getRedirectUrl,
        )) as string;
        try {
          const preferredLocale =
            typeof document !== "undefined" ? document.documentElement.lang || null : null;
          const resolved = (await ipcRenderer.invoke(
            IpcChannels.RESOLVE_DESKTOP_AUTH_RETURN_URL_CHANNEL,
            { nativeRedirectUrl, preferredLocale },
          )) as unknown;
          return typeof resolved === "string" && resolved.length > 0 ? resolved : nativeRedirectUrl;
        } catch {
          return nativeRedirectUrl;
        }
      },
      open: (url: string) => ipcRenderer.invoke(CLERK_OAUTH_TRANSPORT_CHANNELS.open, url),
    },
  };

  if (process.contextIsolated) {
    contextBridge.exposeInMainWorld("__clerk_internal_electron", bridge);
  } else {
    (window as Window & { __clerk_internal_electron?: typeof bridge }).__clerk_internal_electron =
      bridge;
  }

  if (options?.passkeys) {
    setupPasskeysPreload();
  }
}
