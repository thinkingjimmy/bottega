/**
 * [INPUT]: The desktop update bridge, current desktop update state, and localized UI messages.
 * [OUTPUT]: Explicit check feedback, silent open-time refresh helpers, post-confirm version revalidation, and an About mount hook for offered updates.
 * [POS]: Shared by the sidebar update controls and Settings → About so stale desktop offers refresh quietly without blocking installs.
 * [PROTOCOL]: Update this header when making changes.
 */
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import type { DesktopBridge, DesktopUpdateState } from "@t3tools/contracts/ipc";
import { msg } from "gt-react";
import { useEffect, useRef } from "react";

import { canCheckForUpdate, getDesktopUpdateButtonTooltip } from "~/components/desktopUpdate.logic";
import { stackedThreadToast, toastManager } from "~/components/ui/toast";
import type { MessageResolver } from "~/i18n/messages";
import { hasActionableDesktopError } from "./sidebarUpdateSurface";

type DesktopCheckBridge = Partial<Pick<DesktopBridge, "checkForUpdate">>;

/**
 * Whether opening a software-update dialog should quietly re-check the desktop feed.
 * Refreshes both empty states (idle/up-to-date/failed-check) and already-offered or downloaded
 * releases so a newer build replaces a stale offer without waiting for the hourly poll, while
 * leaving actionable download/install/background errors intact.
 */
export function shouldRefreshDesktopUpdateOnOpen(state: DesktopUpdateState | null): boolean {
  return (
    state !== null && state.enabled && canCheckForUpdate(state) && !hasActionableDesktopError(state)
  );
}

/**
 * Whether a passive surface whose Check button is replaced by Download/Install (Settings → About)
 * should quietly re-check once on entry without making unsolicited requests when up to date.
 */
export function shouldRefreshOfferedDesktopUpdate(state: DesktopUpdateState | null): boolean {
  return (
    shouldRefreshDesktopUpdateOnOpen(state) &&
    (state?.status === "available" || state?.status === "downloaded")
  );
}

export function refreshDesktopUpdateOnOpen(
  bridge: DesktopCheckBridge | undefined,
  state: DesktopUpdateState | null,
): void {
  if (typeof bridge?.checkForUpdate !== "function" || !shouldRefreshDesktopUpdateOnOpen(state)) {
    return;
  }
  void bridge.checkForUpdate({ quiet: true }).catch(() => undefined);
}

/**
 * Quietly refreshes a stale offered or downloaded desktop update once when Settings → About opens.
 * Waits for the first non-null update state, then settles so later background polls never re-trigger it.
 */
export function useRefreshOfferedDesktopUpdate(
  state: DesktopUpdateState | null,
  blocked = false,
): void {
  const settledRef = useRef(false);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Quietly ask the desktop updater for a newer release once on entry when a stale offer replaces the Check for Updates button.
  useEffect(() => {
    if (settledRef.current || state === null) return;
    settledRef.current = true;
    if (blocked || !shouldRefreshOfferedDesktopUpdate(state)) return;
    refreshDesktopUpdateOnOpen(
      typeof window === "undefined" ? undefined : window.desktopBridge,
      state,
    );
  }, [blocked, state]);
}

/**
 * Confirms the downloaded release is still the one the user confirmed before starting an install,
 * so a background refresh that replaced it while a confirmation dialog was open returns to Download
 * cleanly instead of emitting a stale-install refusal toast.
 */
export async function isDownloadedVersionCurrent(
  bridge: Partial<Pick<DesktopBridge, "getUpdateState">>,
  version: string,
): Promise<boolean> {
  if (typeof bridge.getUpdateState !== "function") return true;
  try {
    return (await bridge.getUpdateState()).downloadedVersion === version;
  } catch {
    return true;
  }
}

export async function checkForDesktopUpdate(
  bridge: Pick<DesktopBridge, "checkForUpdate">,
  resolve: MessageResolver,
): Promise<void> {
  let description: string | undefined;
  try {
    const { checked, state } = await bridge.checkForUpdate();
    // "checked" means the request ran, even when the feed was unreachable.
    if (state.errorContext === "check") {
      if (state.trackMismatch) description = getDesktopUpdateButtonTooltip(state, resolve);
    } else if (!checked) {
      description =
        state.message ?? resolve(msg("Automatic updates are not available in this build."));
    } else {
      return;
    }
  } catch (error) {
    description = thrownErrorMessage(error, resolve) ?? resolve(msg("Update check failed."));
  }
  toastManager.add(
    stackedThreadToast({
      type: "error",
      title: resolve(msg("Could not check for updates")),
      description,
    }),
  );
}
