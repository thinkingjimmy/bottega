/**
 * [INPUT]: The desktop update bridge and localized UI messages.
 * [OUTPUT]: A one-time notice when an explicit check fails or cannot start.
 * [POS]: Shared by the update button and Settings. Background checks do not call this.
 * [PROTOCOL]: Update this header when making changes.
 */
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import type { DesktopBridge } from "@t3tools/contracts/ipc";
import { msg } from "gt-react";

import { getDesktopUpdateButtonTooltip } from "~/components/desktopUpdate.logic";
import { stackedThreadToast, toastManager } from "~/components/ui/toast";
import type { MessageResolver } from "~/i18n/messages";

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
