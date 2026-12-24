/**
 * [INPUT]: A computer's link state as its own server reports it (`remoteControl` on a server that knows plans, `managedTunnelActive` on an older one), the relay's listing of the computer's endpoint, and what the account's switch asked for.
 * [OUTPUT]: The client's one source for a computer's remote control. hostRemoteControlState (on, off or paused, as the computer holds it), isRemoteControlPaused, hostKnowsPlans (the server reports its state, so it knows plans and their requests), isRemoteControlReachable (devices can use the computer now), resolveRemoteControlReading (what this computer's switch shows, and apart from it whether devices reach the computer), and remoteControlStateOf, which names the reading for a screen.
 * [POS]: Bottega Connect remote control. The computer is the truth about "paused"; the account's plan only says why. Progress of an operation is what the switch shows; it never makes a paused computer reachable.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { EnvironmentRemoteControlState } from "@t3tools/contracts/bottega";
import type { EnvironmentCloudLinkStateResult } from "@t3tools/contracts/environmentHttp";
import type { RelayManagedEndpointProviderKind } from "@t3tools/contracts/relay";

import { isManagedTunnelActive } from "~/cloud/t3ConnectState";

export type RemoteControlState = EnvironmentRemoteControlState;

type HostLinkState = Partial<
  Pick<
    EnvironmentCloudLinkStateResult,
    "linked" | "linkRevoked" | "managedTunnelActive" | "remoteControl"
  >
>;

/**
 * The computer's remote control as the computer holds it. An older server reports no state:
 * it is on while it holds a tunnel and off otherwise, and it is never paused. A link that
 * the relay rejected is off: it does not come back by itself.
 */
export function hostRemoteControlState(linkState: HostLinkState): RemoteControlState {
  if (linkState.linkRevoked === true) return "off";
  if (linkState.remoteControl !== undefined) return linkState.remoteControl;
  return (linkState.managedTunnelActive ?? linkState.linked) === true ? "on" : "off";
}

/** True when the computer says that the account's plan paused it. False while nothing is read. */
export function isRemoteControlPaused(linkState: HostLinkState | null): boolean {
  return linkState !== null && hostRemoteControlState(linkState) === "paused";
}

/**
 * True when the computer's server reports its remote control state. Such a server knows
 * plans: it takes the plan check, and it is the truth about "paused" for its own row. An
 * older server gets none of the plan's requests and keeps the behavior it always had.
 */
export function hostKnowsPlans(linkState: HostLinkState | null): boolean {
  return linkState !== null && linkState.remoteControl !== undefined;
}

/**
 * True when devices can use the computer now: it holds its tunnel, the relay's listing does
 * not contradict it, and it is not paused. A paused computer refuses every device, also
 * while it still holds a tunnel config that a stopped server left.
 */
export function isRemoteControlReachable(
  linkState: EnvironmentCloudLinkStateResult,
  relayProviderKind: RelayManagedEndpointProviderKind | undefined,
): boolean {
  return isManagedTunnelActive(linkState, relayProviderKind) && !isRemoteControlPaused(linkState);
}

/**
 * This computer's remote control, as two separate answers. `state` is what the switch shows:
 * the operation the user asked for wins over a state that has not caught up, then the
 * computer's "paused" wins over its tunnel. `reachable` is whether devices can use the
 * computer: never while the computer says "paused", whatever operation is in progress.
 */
export function resolveRemoteControlReading(input: {
  /** What the computer says; false while its link state is not read. */
  readonly hostPaused: boolean;
  /** The computer holds its tunnel, and the relay's listing does not contradict it. */
  readonly tunnelOn: boolean;
  /** The turn-on or turn-off that waits for its confirmation. */
  readonly pending: "on" | "off" | null;
  /** A switch from another computer to this one waits for its outcome. */
  readonly switching: boolean;
}): { readonly state: RemoteControlState; readonly reachable: boolean } {
  const state: RemoteControlState =
    input.switching || input.pending === "on"
      ? "on"
      : input.pending === "off"
        ? "off"
        : input.hostPaused
          ? "paused"
          : input.tunnelOn
            ? "on"
            : "off";
  return { state, reachable: state === "on" && !input.hostPaused };
}

/**
 * The state a screen shows from the account's reading. `remoteControlPaused` is absent in
 * an account that knows no plan.
 */
export function remoteControlStateOf(account: {
  readonly remoteControlOn: boolean;
  readonly remoteControlPaused?: boolean | undefined;
}): RemoteControlState {
  if (account.remoteControlOn) return "on";
  return account.remoteControlPaused === true ? "paused" : "off";
}
