/**
 * [INPUT]: The main Electron window, desktop session and Bottega navigation events.
 * [OUTPUT]: Temporary setup bounds outside Wayland and a check for frame ownership.
 * [POS]: DesktopWindow binds the controller before loading the renderer.
 * [PROTOCOL]: Update this header when making changes.
 */

import { screen, type BrowserWindow, type Rectangle } from "electron";
import { isWaylandSession } from "../snapShot/snapShot.ts";

// Matches the cap in the web onboarding scene.
const ONBOARDING_SIZE = { width: 1200, height: 760 };

export function bindOnboardingWindow(
  window: BrowserWindow,
  options: {
    readonly platform: NodeJS.Platform;
    readonly env: NodeJS.ProcessEnv;
    readonly isApplicationUrl: (url: string) => boolean;
    readonly willRestoreMaximized: () => boolean;
  },
): () => boolean {
  // A fixed Wayland surface can overflow its tile or leave wallpaper inside it.
  // Let the compositor size the window and the welcome scene bound its content.
  if (isWaylandSession(options.platform, options.env)) return () => false;

  const { isApplicationUrl, willRestoreMaximized } = options;
  let workspace: { bounds: Rectangle; maximized: boolean; fullscreen: boolean } | undefined;
  let onWelcome = false;
  let leavingFullscreen = false;

  const applyFrame = () => {
    if (workspace === undefined || leavingFullscreen || window.isDestroyed()) return;

    if (onWelcome) {
      const { workArea } = screen.getDisplayMatching(window.getBounds());
      const width = Math.min(ONBOARDING_SIZE.width, workArea.width);
      const height = Math.min(ONBOARDING_SIZE.height, workArea.height);
      if (window.isMaximized()) window.unmaximize();
      window.setBounds({
        x: workArea.x + Math.floor((workArea.width - width) / 2),
        y: workArea.y + Math.floor((workArea.height - height) / 2),
        width,
        height,
      });
      window.setResizable(false);
      window.setMaximizable(false);
      window.setFullScreenable(false);
      return;
    }

    window.setResizable(true);
    window.setMaximizable(true);
    window.setFullScreenable(true);
    window.setBounds(workspace.bounds);
    if (workspace.maximized) window.maximize();
    if (workspace.fullscreen) window.setFullScreen(true);
    workspace = undefined;
  };

  const syncRoute = (url: string) => {
    // The router can encode the separator before the project step in desktop URLs.
    const next = isApplicationUrl(url) && /^#\/welcome\/?(?:[?#]|%23|$)/u.test(new URL(url).hash);
    if (next === onWelcome) return;
    onWelcome = next;

    if (onWelcome && workspace === undefined) {
      workspace = {
        bounds: window.getNormalBounds(),
        maximized: window.isMaximized() || willRestoreMaximized(),
        fullscreen: window.isFullScreen(),
      };
      if (workspace.fullscreen) {
        // On macOS the window cannot change bounds until the fullscreen animation finishes.
        leavingFullscreen = true;
        window.setFullScreen(false);
      }
    }

    applyFrame();
  };

  window.on("leave-full-screen", () => {
    if (!leavingFullscreen) return;
    leavingFullscreen = false;
    applyFrame();
  });
  window.webContents.on("did-navigate-in-page", (_event, url, isMainFrame) => {
    if (isMainFrame) syncRoute(url);
  });
  window.webContents.on("did-finish-load", () => syncRoute(window.webContents.getURL()));

  return () => workspace !== undefined;
}
