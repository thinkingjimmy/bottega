/**
 * [INPUT]: A computer's link state as its own server reports it (`remoteControl` on a server that knows plans, `managedTunnelActive` on an older one), and what the account's switch asked for.
 * [OUTPUT]: hostRemoteControlState (on, off or paused, as the computer holds it), isRemoteControlPaused, resolveRemoteControlReading: the one reading of this computer's remote control that its screens show, and remoteControlStateOf, which names that reading for a screen.
 * [POS]: Bottega Connect remote control: the client's one source for "on / off / paused" of this computer. The computer is the truth about "paused"; the account's plan only says why.
 * [PROTOCOL]: Update this header when making changes.
 */
import type {
  EnvironmentCloudLinkStateResult,
  EnvironmentRemoteControlState,
} from "@t3tools/contracts";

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
 * This computer's remote control as its screens read it. The operation the user asked for
 * wins over a state that has not caught up. Then the computer's "paused" wins over its
 * tunnel: a server that stopped half-way through a pause still holds the tunnel's config.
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
}): RemoteControlState {
  if (input.switching || input.pending === "on") return "on";
  if (input.pending === "off") return "off";
  if (input.hostPaused) return "paused";
  return input.tunnelOn ? "on" : "off";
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
