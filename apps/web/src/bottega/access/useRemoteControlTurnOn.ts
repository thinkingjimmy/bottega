/**
 * [INPUT]: A computer's link target, link state and remote control reading, the account's usage, its plan as the relay last answered it, the sign-in of now, the caller's ordinary turn-on, and the app-wide pending switch.
 * [OUTPUT]: useRemoteControlTurnOn: the one flow behind every "turn remote control on" control. A full account gets the offer to switch from another computer; a computer that the account's plan paused asks for its tunnel itself; an ended plan is an answer the control shows (`refusedByPlan`), not an error; any other account links as it always did. A turn-on and its refusal belong to the sign-in that started it: neither reaches the next account. The refusal stays until a plan read newer than it says the plan is not ended.
 * [POS]: Bottega Connect remote control: shared by the account of Settings and by the turn-on of "Use Bottega in another app", so both entry points treat a full account and an ended plan the same way.
 * [PROTOCOL]: Update this header when making changes.
 */
import { RegistryContext, useAtomValue } from "@effect/atom-react";
import { isConnectPlanPaused } from "@t3tools/client-runtime/bottega/connect-plan";
import { managedRelaySessionAtom } from "@t3tools/client-runtime/relay";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { EnvironmentCloudLinkStateResult } from "@t3tools/contracts/environmentHttp";
import { use, useState, useSyncExternalStore } from "react";

import { ConnectPlanStoreContext } from "~/bottega/connect/useConnectPlan";
import { clearUpgradeTurnOnIntent } from "~/bottega/connect/upgradeTurnOn.logic";
import type { CloudLinkTarget } from "~/cloud/linkEnvironment";
import { planAnswerReadsFullForTurnOn, sharingAccountReadsFull } from "./AccessAccount.logic";
import { resumePausedRemoteControl } from "./pausedRemoteControl";
import { hostKnowsPlans, isRemoteControlPaused } from "./remoteControlState";
import {
  pendingRemoteControlSwitchAtom,
  startRemoteControlSwitch,
} from "./remoteControlSwitchStore";
import {
  planAnswerReadsEnded,
  refusalShown,
  type RemoteControlTurnOnLink,
  type RemoteControlTurnOnOutcome,
  runRemoteControlTurnOn,
  turnOnOutcomeOf,
} from "./remoteControlTurnOn.logic";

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
  /** The computer holds its tunnel. A paused computer is not on, whatever config it still holds. */
  readonly active: boolean;
  /** The limit that the relay last refused a link with, or null. */
  readonly tunnelLimit: number | null;
  readonly usage: { readonly used: number | null; readonly limit: number | null };
  /** The ordinary turn-on, as linkRemoteControlOn answers it. */
  readonly link: () => Promise<RemoteControlTurnOnLink>;
  /** The turn-on of a paused computer, for a caller that shows its progress. */
  readonly resume?: (target: CloudLinkTarget) => Promise<RemoteControlTurnOnLink>;
}) {
  const { environmentId, target, tunnelLimit, usage } = input;
  const paused = isRemoteControlPaused(input.linkState);
  const active = input.active && !paused;
  const planStore = use(ConnectPlanStoreContext);
  const registry = use(RegistryContext);
  // A new object for each sign-in, also of the same account.
  const session = useAtomValue(managedRelaySessionAtom);
  const [offered, setOffered] = useState(false);
  // The sign-in whose turn-on the account's plan refused, with the plan the store had then.
  const [refusal, setRefusal] = useState<{
    readonly session: unknown;
    readonly plan: ReturnType<typeof planStore.getState>["plan"];
  } | null>(null);
  const planNow = useSyncExternalStore(
    planStore.subscribe,
    () => planStore.getState().plan,
    () => planStore.getState().plan,
  );
  const pending = useAtomValue(pendingRemoteControlSwitchAtom);
  const switching = environmentId !== null && pending?.target.environmentId === environmentId;

  // A link that the relay refuses because the account is full is not a failure: the user is
  // offered to switch remote control to this computer instead. Nor is a plan that refuses
  // the computer: the control says so where the user asked. An automatic turn-on (the
  // upgrade's) changes no state for either: no offer, no refusal line, the switch stays off.
  const settle = (outcome: RemoteControlTurnOnOutcome, startedIn: unknown, automatic = false) => {
    if (automatic) return outcome === "turning-on";
    if (outcome === "offer-switch") setOffered(true);
    if (outcome === "refused-by-plan") {
      // Captured before the refresh: the refusal is newer than this answer, so a cached
      // "active" or "trial" must not hide it, and only a newer read that is not ended clears it.
      setRefusal({ session: startedIn, plan: planStore.getState().plan });
      // The plans are offered beside the refusal, also where no screen has read the plan yet.
      void planStore.refresh({ force: true });
    }
    return outcome === "turning-on";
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
    /** The last turn-on of this sign-in ended with "the account's plan has ended". */
    refusedByPlan: refusalShown({ refusal, session, plan: planNow }) && !active && !switching,
    clearRefusal: () => setRefusal(null),
    /** True when a link was made, so the computer is turning on. `automatic` is the upgrade's own turn-on: the relay decides the capacity, and a refusal opens nothing. */
    turnOn: async (options?: { readonly automatic?: boolean }): Promise<boolean> => {
      if (active || switching) return false;
      const automatic = options?.automatic === true;
      // At the click: the user turning this computer on ends an upgrade's intent with it.
      clearUpgradeTurnOnIntent();
      setRefusal(null);
      const startedIn = registry.get(managedRelaySessionAtom);
      const outcome = await runRemoteControlTurnOn({
        session: () => registry.get(managedRelaySessionAtom),
        paused,
        hostKnowsPlans: hostKnowsPlans(input.linkState),
        planReadsEnded: () => planAnswerReadsEnded(planStore.getState().plan),
        planEndedNow: async () => isConnectPlanPaused(await planStore.refresh({ force: true })),
        // The plan's last answer saves the refused request too: a full plan that this client
        // already knows opens the offer at once. The automatic one never reads capacity from
        // cached numbers: the relay decides.
        accountReadsFull: automatic
          ? false
          : sharingAccountReadsFull(tunnelLimit, usage) ||
            planAnswerReadsFullForTurnOn(
              planStore.getState().plan,
              environmentId,
              Date.now(),
              usage,
            ),
        resume: () =>
          target === null
            ? Promise.resolve("failed")
            : (input.resume ?? resumePausedRemoteControl)(target),
        link: input.link,
      });
      return settle(outcome, startedIn, automatic);
    },
    /** True when the switch waits for its outcome, or the account had room and the link was made. */
    switchHere: async (replacedEnvironmentId: EnvironmentId): Promise<boolean> => {
      // At the click: a switch turns this computer on, so it ends an upgrade's intent too.
      clearUpgradeTurnOnIntent();
      setOffered(false);
      setRefusal(null);
      if (target === null || active) return false;
      const startedIn = registry.get(managedRelaySessionAtom);
      const outcome = await startRemoteControlSwitch({ target, replacedEnvironmentId });
      if (outcome !== "not-full") return outcome === "started";
      // A place was freed meanwhile, so nothing has to be replaced. A sign-in that changed
      // meanwhile sends nothing: the link would belong to an account that did not ask for it.
      if (registry.get(managedRelaySessionAtom) !== startedIn) return false;
      const link = await input.link();
      const sameSignIn = registry.get(managedRelaySessionAtom) === startedIn;
      return settle(sameSignIn ? turnOnOutcomeOf(link) : "abandoned", startedIn);
    },
  };
}
