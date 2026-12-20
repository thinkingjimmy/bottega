/**
 * [INPUT]: This computer's remote control reading, the Connect device list, the account id, and the record of hints this client already showed.
 * [OUTPUT]: The state of the guide's first step, whether a computer can be opened from here, the one-time hint that is due, and the stored record of shown hints.
 * [POS]: Pure onboarding model of the Connect page: the three-step guide and its two one-time hints.
 * [PROTOCOL]: Update this header when making changes.
 */

import { availableScratchWorkspaceRoot } from "@t3tools/client-runtime/operations/projects";
import * as Schema from "effect/Schema";

import { type ConnectDeviceItem, isConnectPeerActive } from "./connectDevices.logic";

/**
 * "ready": remote control is on, so the step is done and the phone steps are next.
 * "turning-on": the user asked for it and the confirmation is pending.
 * "off": turning it on is the thing to do; the phone steps wait.
 */
export type ConnectGuideFirstStep = "ready" | "turning-on" | "off";

export function resolveConnectGuideFirstStep(input: {
  readonly remoteControlOn: boolean;
  readonly remoteControlPending: "on" | "off" | null;
  readonly controllerOnly: boolean;
}): ConnectGuideFirstStep {
  // A controller-only computer cannot be used from another device, whatever its link says.
  if (input.controllerOnly) return "off";
  if (input.remoteControlPending === "on") return "turning-on";
  return input.remoteControlOn ? "ready" : "off";
}

/**
 * True when this client can start work on the computer right now: it holds a live, compatible
 * connection to it, and the computer offers a place to start without a project.
 */
export function canOpenConnectComputer(
  device: Pick<ConnectDeviceItem, "role" | "environmentId" | "compatible" | "environment">,
): boolean {
  return (
    (device.role === "computer" || device.role === "server") &&
    device.environmentId !== null &&
    device.compatible &&
    availableScratchWorkspaceRoot(
      device.environment?.connection.phase,
      device.environment?.serverConfig,
    ) !== null
  );
}

// A sign-out clears environments, so the record lives in its own key, by account.
export const CONNECT_ONBOARDING_HINTS_STORAGE_KEY = "bottega:connect-onboarding-hints:v1";

export const ConnectOnboardingHintsSchema = Schema.Struct({
  deviceConnectedAccounts: Schema.Array(Schema.String),
  secondComputerAccounts: Schema.Array(Schema.String),
});

export type ConnectOnboardingHintsState = typeof ConnectOnboardingHintsSchema.Type;

export const EMPTY_CONNECT_ONBOARDING_HINTS_STATE: ConnectOnboardingHintsState = {
  deviceConnectedAccounts: [],
  secondComputerAccounts: [],
};

export type ConnectOnboardingHint =
  | {
      readonly kind: "device-connected";
      readonly deviceId: string;
      readonly deviceName: string;
      readonly deviceRole: "phone" | "tablet";
    }
  | {
      readonly kind: "second-computer";
      readonly computerId: string;
      readonly computerName: string;
    };

/**
 * The hint that is due for this account on this client, or null.
 * - Remote control on: the first phone or tablet that is connected.
 * - Remote control off: the first other computer with remote control on that can be opened from
 *   here. This is the second computer of an account: it needs no guide, only the way in.
 */
export function resolveConnectOnboardingHint(input: {
  readonly accountId: string | null;
  readonly remoteControlOn: boolean;
  readonly peers: ReadonlyArray<ConnectDeviceItem>;
  readonly shown: ConnectOnboardingHintsState;
}): ConnectOnboardingHint | null {
  const { accountId } = input;
  if (accountId === null) return null;

  if (input.remoteControlOn) {
    if (input.shown.deviceConnectedAccounts.includes(accountId)) return null;
    for (const peer of input.peers) {
      if ((peer.role === "phone" || peer.role === "tablet") && isConnectPeerActive(peer)) {
        return {
          kind: "device-connected",
          deviceId: peer.id,
          deviceName: peer.name,
          deviceRole: peer.role,
        };
      }
    }
    return null;
  }

  if (input.shown.secondComputerAccounts.includes(accountId)) return null;
  const computer = input.peers.find(
    (peer) => peer.remoteControl === "on" && canOpenConnectComputer(peer),
  );
  return computer
    ? { kind: "second-computer", computerId: computer.id, computerName: computer.name }
    : null;
}

export function markConnectOnboardingHintShown(
  state: ConnectOnboardingHintsState,
  accountId: string,
  kind: ConnectOnboardingHint["kind"],
): ConnectOnboardingHintsState {
  const field = kind === "device-connected" ? "deviceConnectedAccounts" : "secondComputerAccounts";
  return state[field].includes(accountId)
    ? state
    : { ...state, [field]: [...state[field], accountId] };
}
