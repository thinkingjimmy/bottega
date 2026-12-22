/**
 * [INPUT]: A computer's link target, link state and remote control reading, the account's usage and its plan as the relay last answered it, the caller's ordinary turn-on, and the app-wide pending switch.
 * [OUTPUT]: useRemoteControlTurnOn: the one flow behind every "turn remote control on" control. A full account gets the offer to switch from another computer; a computer that the account's plan paused asks for its tunnel itself; an ended plan is an answer the control shows (`refusedByPlan`), not an error; any other account links as it always did.
 * [POS]: Bottega Connect remote control: shared by the account of Settings and by the turn-on of "Use Bottega in another app", so both entry points treat a full account and an ended plan the same way.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useAtomValue } from "@effect/atom-react";
import { isConnectPlanPaused } from "@t3tools/client-runtime/bottega/connect-plan";
import type { EnvironmentCloudLinkStateResult, EnvironmentId } from "@t3tools/contracts";
import { use, useState } from "react";

import { ConnectPlanStoreContext } from "~/bottega/connect/useConnectPlan";
import type { CloudLinkTarget } from "~/cloud/linkEnvironment";
import { sharingAccountReadsFull } from "./AccessAccount.logic";
import { resumePausedRemoteControl } from "./pausedRemoteControl";
import { isRemoteControlPaused } from "./remoteControlState";
import {
  pendingRemoteControlSwitchAtom,
  startRemoteControlSwitch,
} from "./remoteControlSwitchStore";
import { nextTurnOnStep, type RemoteControlTurnOnLink } from "./remoteControlTurnOn.logic";

/** The user asked to turn remote control on and the account is full. `limit` is null when unknown. */
export interface RemoteControlSwitchOffer {
  readonly environmentId: EnvironmentId;
  readonly limit: number | null;
}

export function useRemoteControlTurnOn(input: {
  readonly environmentId: EnvironmentId | null;
  readonly target: CloudLinkTarget | null;
  /** The computer's link state as its own server reports it; it says when the plan paused it. */
  readonly linkState: EnvironmentCloudLinkStateResult | null;
  /** Remote control is on for this computer already. */
  readonly active: boolean;
  /** The limit that the relay last refused a link with, or null. */
  readonly tunnelLimit: number | null;
  readonly usage: { readonly used: number | null; readonly limit: number | null };
  /** The ordinary turn-on. "account-full": the relay refused the link for the account's limit. */
  readonly link: () => Promise<"linked" | "account-full" | "failed">;
  /** The turn-on of a paused computer, for a caller that shows its progress. */
  readonly resume?: (target: CloudLinkTarget) => Promise<RemoteControlTurnOnLink>;
}) {
  const { environmentId, target, active, tunnelLimit, usage } = input;
  const paused = isRemoteControlPaused(input.linkState);
  const planStore = use(ConnectPlanStoreContext);
  const [offered, setOffered] = useState(false);
  const [refusedByPlan, setRefusedByPlan] = useState(false);
  const pending = useAtomValue(pendingRemoteControlSwitchAtom);
  const switching = environmentId !== null && pending?.target.environmentId === environmentId;

  // A link that the relay refuses because the account is full is not a failure: the user is
  // offered to switch remote control to this computer instead. Nor is a plan that still
  // refuses the computer: the control says so where the user asked.
  const settle = (result: RemoteControlTurnOnLink) => {
    if (result === "account-full") setOffered(true);
    if (result === "paused") setRefusedByPlan(true);
    return result === "linked";
  };

  /** The relay's last answer says that the account's plan has ended. */
  const planReadsEnded = () => {
    const shown = planStore.getState().plan;
    return shown?.billing === "on" && isConnectPlanPaused(shown);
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
    /** The last turn-on ended with "the account's plan has ended". */
    refusedByPlan: refusedByPlan && !active && !switching,
    clearRefusal: () => setRefusedByPlan(false),
    /** True when a link was made, so the computer is turning on. */
    turnOn: async (): Promise<boolean> => {
      if (active || switching) return false;
      setRefusedByPlan(false);
      const step = nextTurnOnStep({
        paused,
        // The relay is asked again only when its last answer said "ended": a plan that was
        // bought a moment ago must not refuse the turn-on, and a relay that does not bill is
        // not asked at all.
        planEnded:
          !paused &&
          planReadsEnded() &&
          isConnectPlanPaused(await planStore.refresh({ force: true })),
        accountReadsFull: sharingAccountReadsFull(tunnelLimit, usage),
      });
      if (step === "refuse-for-plan") return settle("paused");
      // The link would be refused: the user is asked first, and nothing is sent until then.
      if (step === "offer-switch") return settle("account-full");
      // A paused computer makes no link: it asks for its tunnel itself.
      if (paused && target !== null) {
        return settle(await (input.resume ?? resumePausedRemoteControl)(target));
      }
      return settle(await input.link());
    },
    /** True when the switch waits for its outcome, or the account had room and the link was made. */
    switchHere: async (replacedEnvironmentId: EnvironmentId): Promise<boolean> => {
      setOffered(false);
      setRefusedByPlan(false);
      if (target === null || active) return false;
      const outcome = await startRemoteControlSwitch({ target, replacedEnvironmentId });
      // A place was freed meanwhile, so nothing has to be replaced.
      return outcome === "not-full" ? settle(await input.link()) : outcome === "started";
    },
  };
}
