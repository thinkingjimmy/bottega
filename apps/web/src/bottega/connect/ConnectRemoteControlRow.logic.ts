/**
 * [INPUT]: What the Remote control row knows: the state it shows, whose computer it is, whether this computer's own server reported that state, what this client may do, the denial it has, an operation in progress, a turn-on that the ended plan refused, and the account's plan.
 * [OUTPUT]: resolveRemoteControlRow: which sentence the row says (denied, paused, full, refused) and which controls it has (the locked switch, "Turn off", "View plans").
 * [POS]: Pure model of ConnectRemoteControlRow.tsx. For this computer the row follows the computer's own state; the plan decides only for a computer that reports none, and for another computer.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { RemoteControlState } from "~/bottega/access/remoteControlState";

export interface RemoteControlRowInput {
  readonly state: RemoteControlState;
  readonly otherComputer: boolean;
  readonly hostControllerOnly: boolean;
  /** This computer's server reported the state itself, so the plan adds nothing to it. */
  readonly stateFromHost: boolean;
  readonly busy: boolean;
  /** Why this client cannot turn the computer on here, or null. */
  readonly unavailableReason: string | null;
  /** This client may turn a paused computer off. */
  readonly canWithdraw: boolean;
  /** The last turn-on of this computer was refused because the account's plan has ended. */
  readonly refusedByPlan: boolean;
  /**
   * The plan as this client last read it. "billing-off": the relay does not bill, so no
   * plan can be bought or ended. "unknown": none read while billing may be on. "full": the
   * plan is alive but other computers take every place, so the relay refuses this one.
   */
  readonly plan: "ended" | "not-ended" | "unknown" | "billing-off" | "full";
  /** A payment of the account waits for its confirmation. */
  readonly paymentWaits: boolean;
}

export interface RemoteControlRow {
  /** The row says the denial in place of anything else. */
  readonly denied: boolean;
  /** The row says the paused sentence. */
  readonly paused: boolean;
  /** The sentence is "It comes back by itself in a moment.", not the one that buys a plan. */
  readonly pausedSoon: boolean;
  /** The sentence is "The computers of your plan are all in use.": it does not come back. */
  readonly pausedFull: boolean;
  /** The switch shows the user's choice, "on", and cannot move. */
  readonly locked: boolean;
  /** "Turn off" withdraws the choice of a paused computer. */
  readonly withdraw: boolean;
  /** The row says that remote control is still paused. */
  readonly refused: boolean;
  readonly viewPlans: boolean;
}

export function resolveRemoteControlRow(input: RemoteControlRowInput): RemoteControlRow {
  const thisComputer = !input.otherComputer;
  // A computer that says "on" is on. Only one that reports no state of its own, or another
  // computer, is read from the plan: an ended plan pauses a computer that is on.
  const pausedByPlan =
    input.state === "on" && input.plan === "ended" && (input.otherComputer || !input.stateFromHost);
  const locked = input.state === "paused" && thisComputer && !input.hostControllerOnly;
  // Turning a paused computer off needs less than turning it on, so the row of a client that
  // may only do the first still says "paused" and offers it.
  const withdrawable = locked && input.canWithdraw;
  const denied = input.unavailableReason !== null && !withdrawable;
  // The refusal's life is decided where it is kept (useRemoteControlTurnOn.ts): here it is
  // said while the computer is off and nothing else is in the way.
  const refused =
    input.refusedByPlan && input.state === "off" && thisComputer && !input.busy && !denied;
  // The buy sentence belongs to a plan that can have ended. Where none can — billing is
  // off, or the plan reads not ended — the pause is the relay's or a stale one, and the
  // computer comes back by itself.
  const pausedSoon =
    input.state === "paused" && (input.plan === "not-ended" || input.plan === "billing-off");
  return {
    denied,
    paused: input.state === "paused" || pausedByPlan,
    pausedSoon,
    // A full plan does not come back by itself: the relay refuses the computer with
    // plan_full and turns it off at its next pass.
    pausedFull: input.state === "paused" && input.plan === "full",
    locked,
    withdraw: withdrawable && !input.busy,
    refused,
    // Nothing more is bought while a payment waits.
    viewPlans: refused && !input.paymentWaits,
  };
}
