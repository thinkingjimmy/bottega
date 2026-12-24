/**
 * [INPUT]: The result of the local user's install and the version it confirmed.
 * [OUTPUT]: getDesktopUpdateNewerInstallOffer: the newer release a refused install defers to, or null; showDesktopUpdateNewerInstallOfferToast: the info toast for it, true when shown.
 * [POS]: Bottega's update safety: an install that found a newer release is not an error. The download of the newer release can already be done — then the pill's own message of today stands.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { DesktopUpdateActionResult } from "@t3tools/contracts/ipc";
import { compareSemverVersions } from "@t3tools/shared/semver";
import { msg } from "gt-react";

import { stackedThreadToast, toastManager } from "~/components/ui/toast";
import type { MessageResolver } from "~/i18n/messages";

/**
 * An install can defer to a newer release it just found: the desktop then refuses the old
 * download and the state offers the newer one. That refusal is not an error — while the
 * newer one is not downloaded yet ("available" or "downloading"). A replacement that is
 * downloaded already keeps the message the pill has today.
 */
export function getDesktopUpdateNewerInstallOffer(
  result: DesktopUpdateActionResult,
  expectedVersion: string,
): string | null {
  if (result.accepted) return null;
  if (result.state.downloadedVersion !== null) return null;
  // A state with an error — the download of the newer release failed — keeps the error
  // message it has today.
  if (result.state.errorContext !== null) return null;
  const offered = result.state.availableVersion;
  if (offered === null) return null;
  return compareSemverVersions(offered, expectedVersion) > 0 ? offered : null;
}

/** Shows the info toast of a deferred install. True when the offer was there and the toast showed. */
export function showDesktopUpdateNewerInstallOfferToast(input: {
  readonly result: DesktopUpdateActionResult;
  readonly expectedVersion: string;
  readonly resolve: MessageResolver;
}): boolean {
  const offer = getDesktopUpdateNewerInstallOffer(input.result, input.expectedVersion);
  if (offer === null) return false;
  const m = input.resolve;
  toastManager.add(
    stackedThreadToast({
      type: "info",
      title: m(msg`Bottega ${{ version: offer }} is available`),
      description: m(msg("It downloads now. Install it when the download is done.")),
    }),
  );
  return true;
}
