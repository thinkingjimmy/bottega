/**
 * [INPUT]: This computer's host and remote control readings, the Connect device list, the computers that can be opened, the account id, and the record of hints this client already showed.
 * [OUTPUT]: Whether this computer is the viewer's to share, the state of the guide's first step (ready, turning on, off, or paused by the account's plan), whether a computer can be opened from here, the one-time hint that is due and whether it still applies, and the stored record of shown hints.
 * [POS]: Pure onboarding model of the Connect page: the three-step guide and its two one-time hints.
 * [PROTOCOL]: Update this header when making changes.
 */

import { availableScratchWorkspaceRoot } from "@t3tools/client-runtime/operations/projects";
import type { EnvironmentId } from "@t3tools/contracts";
import * as Schema from "effect/Schema";

import {
  canConnectOutgoing,
  type ConnectDeviceItem,
  isConnectPeerActive,
  showsRemoteControlOff,
} from "./connectDevices.logic";

/**
 * True when this app runs on a computer that the signed-in account can share. Hosted web has no
 * computer, and a computer linked to another account is not the viewer's. The guide and the
 * hints are about this computer, so they need it.
 */
export function isViewerComputer(input: {
  readonly hostEnvironmentId: EnvironmentId | null;
  readonly signedIn: boolean;
  readonly hostAccountId: string | null;
  readonly viewerMatchesHost: boolean;
}): boolean {
  return (
    input.hostEnvironmentId !== null &&
    input.signedIn &&
    (input.hostAccountId === null || input.viewerMatchesHost)
  );
}

/**
 * "ready": remote control is on, so the step is done and the phone steps are next.
 * "turning-on": the user asked for it and the confirmation is pending.
 * "off", "paused": the phone steps wait. Off is the user's to turn on; paused waits for a plan.
 */
export type ConnectGuideFirstStep = "ready" | "turning-on" | "off" | "paused";

export function resolveConnectGuideFirstStep(input: {
  readonly remoteControlOn: boolean;
  readonly remoteControlPaused?: boolean | undefined;
  readonly remoteControlPending: "on" | "off" | "switch" | null;
}): ConnectGuideFirstStep {
  // A switch from another computer also ends with this computer on.
  if (input.remoteControlPending === "on" || input.remoteControlPending === "switch")
    return "turning-on";
  if (input.remoteControlOn) return "ready";
  return input.remoteControlPaused === true ? "paused" : "off";
}

/**
 * True when this client can start work on the computer right now: it may operate it, it has a
 * usable route of its own to it and a live, compatible connection, and the computer offers a
 * place to start without a project. A computer that reads as remote-control-off is out even
 * while its old connection has not dropped yet.
 */
export function canOpenConnectComputer(
  device: ConnectDeviceItem,
  access: {
    readonly hasAccountSession: boolean;
    /** This client's session on that computer may start threads there. */
    readonly canOperate: boolean;
  },
): boolean {
  return (
    access.canOperate &&
    device.compatible &&
    !showsRemoteControlOff(device) &&
    canConnectOutgoing(device, { hasAccountSession: access.hasAccountSession }) &&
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

export interface ConnectOnboardingHint {
  /**
   * "device-connected": the first phone or tablet uses this computer.
   * "second-computer": this computer can use another computer of the account.
   */
  readonly kind: "device-connected" | "second-computer";
  /** The device the hint is about; the hint reads its name from the device as it is now. */
  readonly deviceId: string;
}

/** True while the device is what the hint says: a connected phone or tablet, or a computer with remote control on that can be opened. */
export function connectOnboardingHintApplies(
  kind: ConnectOnboardingHint["kind"],
  peer: ConnectDeviceItem,
  openableComputerIds: ReadonlySet<string>,
): boolean {
  return kind === "device-connected"
    ? (peer.role === "phone" || peer.role === "tablet") && isConnectPeerActive(peer)
    : peer.remoteControl === "on" && openableComputerIds.has(peer.id);
}

/**
 * The hint that is due for this account on this client: with remote control on, the first
 * connected phone or tablet; with it off, the first computer that can be opened from here.
 * A hint is recorded once it is due, so nothing is due while the reading is not settled.
 */
export function resolveConnectOnboardingHint(input: {
  readonly accountId: string;
  /** Null while a remote control operation is pending or this computer's link state has not loaded. */
  readonly remoteControl: "on" | "off" | null;
  readonly peers: ReadonlyArray<ConnectDeviceItem>;
  readonly openableComputerIds: ReadonlySet<string>;
  readonly shown: ConnectOnboardingHintsState;
}): ConnectOnboardingHint | null {
  if (input.remoteControl === null) return null;
  const kind = input.remoteControl === "on" ? "device-connected" : "second-computer";
  const shownAccounts =
    kind === "device-connected"
      ? input.shown.deviceConnectedAccounts
      : input.shown.secondComputerAccounts;
  if (shownAccounts.includes(input.accountId)) return null;
  const device = input.peers.find((peer) =>
    connectOnboardingHintApplies(kind, peer, input.openableComputerIds),
  );
  return device ? { kind, deviceId: device.id } : null;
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
