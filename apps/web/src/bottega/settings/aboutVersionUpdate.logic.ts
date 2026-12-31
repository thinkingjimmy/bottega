/**
 * [INPUT]: Desktop updater state, resolved action, track-mismatch flag, disabled reason, and localized message resolver.
 * [OUTPUT]: Settings App Version row action button label, tooltip, and status description.
 * [POS]: Pure presentation logic separating status text from the manual update action button in Settings → About.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { DesktopUpdateState } from "@t3tools/contracts/ipc";
import { mSource, msg } from "gt-react";

import {
  getDesktopUpdateButtonTooltip,
  type DesktopUpdateButtonAction,
} from "~/components/desktopUpdate.logic";
import type { MessageResolver } from "~/i18n/messages";

export interface AboutVersionUpdatePresentationInput {
  readonly updateState: DesktopUpdateState | null;
  readonly action: DesktopUpdateButtonAction;
  readonly appOffTrack: boolean;
  readonly disabledReason: string | null;
  readonly resolve?: MessageResolver;
}

export interface AboutVersionUpdatePresentation {
  readonly buttonLabel: string;
  readonly buttonTooltip: string | null;
  readonly statusDescription: string;
}

export function resolveAboutVersionUpdatePresentation({
  updateState,
  action,
  appOffTrack,
  disabledReason,
  resolve = mSource,
}: AboutVersionUpdatePresentationInput): AboutVersionUpdatePresentation {
  const buttonLabel =
    action === "download"
      ? resolve(msg("Download"))
      : action === "install"
        ? resolve(msg("Install"))
        : updateState?.status === "checking"
          ? resolve(msg("Checking…"))
          : updateState?.status === "downloading"
            ? resolve(msg("Downloading…"))
            : resolve(msg("Check for Updates"));

  const isOnTrackUpToDate =
    updateState !== null &&
    updateState.enabled &&
    updateState.status === "up-to-date" &&
    !appOffTrack;

  const statusDescription =
    action === "download" || action === "install"
      ? resolve(msg("Update available."))
      : (disabledReason ??
        (isOnTrackUpToDate
          ? resolve(msg("Up to date"))
          : resolve(msg("Current version of the application."))));

  const suppressPassiveTooltip =
    action === "none" &&
    (disabledReason !== null ||
      updateState?.status === "idle" ||
      updateState?.status === "checking" ||
      isOnTrackUpToDate);

  const buttonTooltip =
    updateState === null || suppressPassiveTooltip
      ? null
      : getDesktopUpdateButtonTooltip(updateState, resolve);

  return {
    buttonLabel,
    buttonTooltip,
    statusDescription,
  };
}
