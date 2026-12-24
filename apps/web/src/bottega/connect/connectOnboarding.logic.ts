/**
 * [INPUT]: This computer's host and remote control readings, and the Connect device list.
 * [OUTPUT]: Whether this computer is the viewer's to share, and the state of the guide's first step (ready, turning on, off, or paused by the account's plan).
 * [POS]: Pure onboarding model of the Connect page's three-step guide.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";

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
