/**
 * [INPUT]: The stored upgrade intent, the plan store, this computer's cloud link controller, and the sign-in of now.
 * [OUTPUT]: ConnectUpgradeTurnOn: nothing visible. When an upgrade to Pro that was started on this computer makes the account read Pro, this computer turns remote control on by itself, once, through the same turn-on flow as the switch — also with Settings closed and after a restart of the app. A refused turn-on ends like a click that failed: the switch stays off, and no dialog opens by itself.
 * [POS]: Bottega Connect billing: the always-mounted consumer of the upgrade intent, mounted in routes/__root.tsx beside PausedHostPlanCheck. upgradeTurnOn.logic.ts holds the pure rule and the storage.
 * [PROTOCOL]: Update this header when making changes.
 */
import { useAtomValue } from "@effect/atom-react";
import type { ConnectPlan } from "@t3tools/client-runtime/bottega/connect-plan";
import type { EnvironmentId } from "@t3tools/contracts";
import { managedRelaySessionAtom } from "@t3tools/client-runtime/relay";
import { use, useEffect, useRef, useSyncExternalStore } from "react";

import { useRemoteControlTurnOn } from "~/bottega/access/useRemoteControlTurnOn";
import { linkRemoteControlOn } from "~/bottega/access/remoteControlTurnOn.logic";
import { isRemoteControlPaused } from "~/bottega/access/remoteControlState";
import { useCloudLinkController } from "~/cloud/useCloudLinkController";
import { isLocalEnvironmentDisabled } from "~/localEnvironment";
import { usePrimaryEnvironmentId } from "~/state/environments";
import {
  readUpgradeTurnOnIntent,
  resolveUpgradeTurnOn,
  writeUpgradeTurnOnIntent,
} from "./upgradeTurnOn.logic";
import { ConnectPlanStoreContext } from "./useConnectPlan";

export function ConnectUpgradeTurnOn() {
  const session = useAtomValue(managedRelaySessionAtom);
  // The cloud link controller reads the sign-in through Clerk, which a client without
  // accounts does not have. It is mounted only for a signed-in relay session — which only
  // a client with accounts can have — and an intent without a session can never fire.
  if (session === null) return null;
  return <ConnectUpgradeTurnOnActive accountId={session.accountId} />;
}

function ConnectUpgradeTurnOnActive({ accountId }: { readonly accountId: string }) {
  const environmentId = usePrimaryEnvironmentId();
  const cloud = useCloudLinkController(environmentId);
  const planStore = use(ConnectPlanStoreContext);
  const plan = useSyncExternalStore(
    planStore.subscribe,
    () => {
      const read = planStore.getState().plan;
      return read?.billing === "on" ? read : null;
    },
    () => {
      const read = planStore.getState().plan;
      return read?.billing === "on" ? read : null;
    },
  );
  const paused = isRemoteControlPaused(cloud.linkState.data);
  const remoteControl = useRemoteControlTurnOn({
    environmentId,
    target: cloud.linkState.target,
    linkState: cloud.linkState.data,
    active: cloud.managedTunnelActive && !paused,
    tunnelLimit: cloud.tunnelLimit,
    // The upgrade's turn-on needs no reading of the account's usage: a wrong guess either way
    // ends in the relay's own answer, like a click on the switch.
    usage: { used: null, limit: null },
    link: () =>
      linkRemoteControlOn(cloud.reconcileCloudState, cloud.publishAgentActivity, {
        awaitRelayListing: false,
      }),
  });
  useConnectUpgradeTurnOnWatch({
    accountId,
    thisEnvironmentId: environmentId,
    plan,
    computerOn: cloud.managedTunnelActive && !paused,
    controllerOnly: isLocalEnvironmentDisabled(),
    turnOn: remoteControl.turnOn,
  });
  return null;
}

/**
 * The watch, with everything it reads as input: acts on the stored intent once the account
 * reads Pro. Exported for the browser test; the component above is the only caller in the app.
 */
export function useConnectUpgradeTurnOnWatch(input: {
  readonly accountId: string | null;
  readonly thisEnvironmentId: EnvironmentId | null;
  readonly plan: ConnectPlan | null;
  readonly computerOn: boolean;
  readonly controllerOnly: boolean;
  readonly turnOn: () => Promise<boolean>;
}): void {
  // One turn-on per intent, also while the effect re-runs for the answer it caused.
  const firedFor = useRef<unknown>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Acts on the stored intent once the account reads Pro: a purchase that can complete while no screen is open.
  useEffect(() => {
    const intent = readUpgradeTurnOnIntent();
    const decision = resolveUpgradeTurnOn({
      intent,
      accountId: input.accountId,
      thisEnvironmentId: input.thisEnvironmentId,
      plan: input.plan,
      now: Date.now(),
      computerOn: input.computerOn,
      controllerOnly: input.controllerOnly,
    });
    if (decision === "drop") {
      writeUpgradeTurnOnIntent(null);
      return;
    }
    if (decision === "turn-on" && firedFor.current !== intent?.at) {
      firedFor.current = intent?.at ?? null;
      // Used once, whatever the outcome: a refusal reads like a click that did not turn on.
      writeUpgradeTurnOnIntent(null);
      void input.turnOn();
    }
  });
}
