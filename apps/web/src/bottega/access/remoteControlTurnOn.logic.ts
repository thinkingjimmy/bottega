/**
 * [INPUT]: What a "turn remote control on" control knows before it sends anything (the computer's own state, the account's plan as the relay last answered it, whether the account reads full), and a paused computer's answer to a turn-on.
 * [OUTPUT]: nextTurnOnStep (refuse for the ended plan, offer the switch from another computer, or turn on) and resumeAnswerAsLink (what a paused computer's answer means for the control).
 * [POS]: Pure decisions of the one turn-on flow (useRemoteControlTurnOn.ts). "paused" is an answer for the control to show, not an error.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { EnvironmentRemoteControlTurnOnResult } from "@t3tools/contracts";

/**
 * How a turn-on ended. "account-full": the relay refused the link for the account's limit.
 * "paused": the account's plan still refuses the computer, so it stays paused.
 */
export type RemoteControlTurnOnLink = "linked" | "account-full" | "paused" | "failed";

/**
 * The first step of a turn-on. A paused computer is on for the account already, so its own
 * request for the tunnel is the turn-on, whatever the plan and the account's count read
 * here. Any other computer is refused by an ended plan before it is offered a switch: an
 * account without a plan has no place to switch to.
 */
export function nextTurnOnStep(input: {
  /** The computer says that the account's plan paused it. */
  readonly paused: boolean;
  /** The relay's answer of now says that the account's plan has ended. */
  readonly planEnded: boolean;
  /** The account's listing says that every place is taken. */
  readonly accountReadsFull: boolean;
}): "refuse-for-plan" | "offer-switch" | "turn-on" {
  if (input.paused) return "turn-on";
  if (input.planEnded) return "refuse-for-plan";
  return input.accountReadsFull ? "offer-switch" : "turn-on";
}

/**
 * What a paused computer answered to a turn-on. Null: it gave no answer. Only "on" and
 * "paused" come from a paused computer; any other answer means that its state moved under
 * the request, and the control reads it again.
 */
export function resumeAnswerAsLink(
  answer: EnvironmentRemoteControlTurnOnResult | null,
): RemoteControlTurnOnLink {
  if (answer?.status === "on") return "linked";
  return answer?.status === "paused" ? "paused" : "failed";
}
