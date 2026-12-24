/**
 * [INPUT]: The in-memory intent of an upgrade to Pro, the session and plan of now, this client's computer, its remote control reading, and the time.
 * [OUTPUT]: The intent's shape and its one in-memory place, resolveUpgradeTurnOn (whether the computer turns remote control on by itself now, the intent keeps waiting, or it is dropped), and resolveUpgradeTurnOnEligibility (the one answer that drives both the upgrade's sentence and the intent).
 * [POS]: Pure rule of the upgrade turn-on: an upgrade to Pro that was started on this computer turns its remote control on when the account reads a paid Pro plan, once, inside the payment confirmation window. The intent lives in memory only: a restart of the app drops it, and the user turns the switch on then. AccessAccount.tsx consumes it where the turn-on already lives.
 * [PROTOCOL]: Update this header when making changes.
 */
import {
  type ConnectPlan,
  connectPlanStatusAt,
  PAYMENT_CONFIRMATION_WINDOW_MS,
} from "@t3tools/client-runtime/bottega/connect-plan";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";

/**
 * The intent of an upgrade: turn this computer's remote control on when the account reads a
 * paid Pro plan. `session` is the managed relay session object of the sign-in the upgrade
 * was started in: another object — also one of the same account — makes the intent void.
 */
export interface UpgradeTurnOnIntent {
  readonly session: unknown;
  readonly environmentId: EnvironmentId;
  /** The version of the plan the user saw when they started the upgrade. */
  readonly planVersion: number;
  readonly at: number;
}

// Memory only, deliberately: nothing survives a restart of the app, and no second window can
// read and spend the same intent. `generation` moves at every clearing, so a clearing that
// happens while the checkout is still opening also voids the write that finishes after it.
let intent: UpgradeTurnOnIntent | null = null;
let generation = 0;

export function readUpgradeTurnOnIntent(): UpgradeTurnOnIntent | null {
  return intent;
}

export function readUpgradeTurnOnGeneration(): number {
  return generation;
}

/** Writes the intent only when nothing cleared it since the click that opened the checkout. */
export function writeUpgradeTurnOnIntent(
  next: UpgradeTurnOnIntent,
  generationAtClick: number,
): void {
  if (generationAtClick !== generation) return;
  intent = next;
}

/** A turn-off, turn-on or switch the user starts on this computer ends the intent with the click. */
export function clearUpgradeTurnOnIntent(): void {
  intent = null;
  generation += 1;
}

/**
 * The one answer that drives both the upgrade's sentence and the intent: this client runs on
 * its own computer, its link state is loaded, the account may manage it, and its remote
 * control is off or paused. Hosted web, a controller-only computer, a computer already on
 * and a client that is still loading are not eligible: no sentence and no intent.
 */
export function resolveUpgradeTurnOnEligibility(input: {
  readonly thisEnvironmentId: EnvironmentId | null;
  readonly controllerOnly: boolean;
  readonly linkLoaded: boolean;
  readonly mayManage: boolean;
  /** Remote control reads "off" or "paused" here. */
  readonly computerOffOrPaused: boolean;
  /** The turn-on can be done here, without action on the computer itself. */
  readonly turnOnHere: boolean;
  /** The computer is linked to no account, or to the viewer's own. */
  readonly linkedToViewerOrNoAccount: boolean;
}): boolean {
  return (
    input.thisEnvironmentId !== null &&
    !input.controllerOnly &&
    input.linkLoaded &&
    input.mayManage &&
    input.computerOffOrPaused &&
    input.turnOnHere &&
    input.linkedToViewerOrNoAccount
  );
}

/**
 * "turn-on": the account reads paid Pro with a newer version, inside the payment window,
 * the link loaded, nothing pending, this computer off or paused. "drop": spent or
 * impossible. "wait": undecided — a loading client neither fires nor drops.
 */
export function resolveUpgradeTurnOn(input: {
  readonly intent: UpgradeTurnOnIntent | null;
  /** The managed relay session object of now. */
  readonly session: unknown;
  /** This client's own computer; null while it loads, and in a browser that is not on one. */
  readonly thisEnvironmentId: EnvironmentId | null;
  readonly plan: ConnectPlan | null;
  readonly now: number;
  /** Remote control is already on (or turning on) here. */
  readonly computerOn: boolean;
  /** The computer's link state is loaded. */
  readonly linkLoaded: boolean;
  /** A remote control operation or switch is in progress. */
  readonly operationPending: boolean;
  /** The account may manage this computer's remote control. */
  readonly mayManage: boolean;
  /** The turn-on can be done here, without action on the computer itself. */
  readonly turnOnHere: boolean;
  /** The computer is linked to no account, or to the viewer's own. */
  readonly linkedToViewerOrNoAccount: boolean;
}): "turn-on" | "wait" | "drop" {
  const { intent: stored } = input;
  if (stored === null) return "wait";
  if (input.session === null || input.session !== stored.session) return "drop";
  if (input.thisEnvironmentId === null) return "wait";
  if (input.thisEnvironmentId !== stored.environmentId) return "drop";
  if (input.now - stored.at >= PAYMENT_CONFIRMATION_WINDOW_MS) return "drop";
  // What can still arrive waits: the link state, the end of an operation, the permission.
  if (!input.linkLoaded || input.operationPending || !input.mayManage) return "wait";
  if (input.computerOn) return "drop";
  if (!input.turnOnHere || !input.linkedToViewerOrNoAccount) return "drop";
  if (
    input.plan !== null &&
    input.plan.version > stored.planVersion &&
    connectPlanStatusAt(input.plan, input.now) === "paid" &&
    input.plan.plan === "pro"
  ) {
    return "turn-on";
  }
  return "wait";
}
