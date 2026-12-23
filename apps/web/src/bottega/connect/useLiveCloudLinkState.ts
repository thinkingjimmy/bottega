/**
 * [INPUT]: The primary environment's link state atom.
 * [OUTPUT]: While mounted, this computer's link state is re-read every 5 seconds while the page is visible, and on window focus.
 * [POS]: Bottega Connect remote control: a computer turned off from another device learns it while the user looks at the page.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { useEffect, useEffectEvent } from "react";

import { useCloudLinkState } from "~/cloud/cloudLinkState";

const LINK_STATE_INTERVAL_MS = 5_000;

export function useLiveCloudLinkState(environmentId: EnvironmentId | null): void {
  const linkState = useCloudLinkState(environmentId);

  // The link state is a request to the local server, cheap enough to repeat. The relay listing
  // is not re-read here: refreshing it blanks the device list mid-read, and the application-focused
  // wakeup already relists without blanking.
  const refreshLinkState = useEffectEvent(() => {
    // A read already in flight is the freshest answer there is; starting another one is noise.
    if (linkState.isPending) return;
    linkState.refresh();
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- timer and focus listeners are external events, not state synchronization.
  useEffect(() => {
    if (environmentId === null) return;
    const interval = setInterval(() => {
      if (document.visibilityState === "visible") refreshLinkState();
    }, LINK_STATE_INTERVAL_MS);
    const onFocus = () => {
      refreshLinkState();
    };
    window.addEventListener("focus", onFocus);
    return () => {
      clearInterval(interval);
      window.removeEventListener("focus", onFocus);
    };
  }, [environmentId]);
}
