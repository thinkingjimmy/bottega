/**
 * [INPUT]: A computer's link target and remote control reading, the account's usage, the caller's ordinary turn-on, and the app-wide pending switch.
 * [OUTPUT]: useRemoteControlTurnOn: the one flow behind every "turn remote control on" control. A full account gets the offer to switch from another computer; any other account links as it always did.
 * [POS]: Bottega Connect remote control: shared by the account of Settings and by the turn-on of "Use Bottega in another app", so both entry points treat a full account the same way.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId } from "@t3tools/contracts";
import { useState } from "react";

import type { CloudLinkTarget } from "~/cloud/linkEnvironment";
import { sharingAccountReadsFull } from "./AccessAccount.logic";
import {
  pendingRemoteControlSwitchAtom,
  startRemoteControlSwitch,
} from "./remoteControlSwitchStore";

/** The user asked to turn remote control on and the account is full. `limit` is null when unknown. */
export interface RemoteControlSwitchOffer {
  readonly environmentId: EnvironmentId;
  readonly limit: number | null;
}

export function useRemoteControlTurnOn(input: {
  readonly environmentId: EnvironmentId | null;
  readonly target: CloudLinkTarget | null;
  /** Remote control is on for this computer already. */
  readonly active: boolean;
  /** The limit that the relay last refused a link with, or null. */
  readonly tunnelLimit: number | null;
  readonly usage: { readonly used: number | null; readonly limit: number | null };
  /** The ordinary turn-on. "account-full": the relay refused the link for the account's limit. */
  readonly link: () => Promise<"linked" | "account-full" | "failed">;
}) {
  const { environmentId, target, active, tunnelLimit, usage } = input;
  const [offered, setOffered] = useState(false);
  const pending = useAtomValue(pendingRemoteControlSwitchAtom);
  const switching = environmentId !== null && pending?.target.environmentId === environmentId;

  // A link that the relay refuses because the account is full is not a failure: the user is
  // offered to switch remote control to this computer instead.
  const linkOrOffer = async () => {
    const result = await input.link();
    if (result === "account-full") setOffered(true);
    return result === "linked";
  };

  const offer: RemoteControlSwitchOffer | null =
    offered && environmentId !== null && !active && !switching
      ? { environmentId, limit: tunnelLimit ?? usage.limit }
      : null;

  return {
    /** A switch to this computer waits for its outcome, in this screen or any other. */
    switching,
    offer,
    dismissOffer: () => setOffered(false),
    /** True when a link was made, so the computer is turning on. */
    turnOn: async (): Promise<boolean> => {
      if (active || switching) return false;
      // The link would be refused: the user is asked first, and nothing is sent until then.
      if (sharingAccountReadsFull(tunnelLimit, usage)) {
        setOffered(true);
        return false;
      }
      return linkOrOffer();
    },
    /** True when the switch waits for its outcome, or the account had room and the link was made. */
    switchHere: async (replacedEnvironmentId: EnvironmentId): Promise<boolean> => {
      setOffered(false);
      if (target === null || active) return false;
      const outcome = await startRemoteControlSwitch({ target, replacedEnvironmentId });
      // A place was freed meanwhile, so nothing has to be replaced.
      return outcome === "not-full" ? linkOrOffer() : outcome === "started";
    },
  };
}
