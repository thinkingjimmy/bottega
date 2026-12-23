/**
 * [INPUT]: The Remote control row's inputs for this computer and for another one, on a server that reports its state and on an older one, with each permission.
 * [OUTPUT]: Checks that this computer's row follows the computer's own state (an "on" computer is not called paused by the plan; the plan decides only for an older server and for another computer), that a client which may only turn a paused computer off still gets the paused sentence and "Turn off", and when the refused turn-on and "View plans" show.
 * [POS]: Unit tests for ConnectRemoteControlRow.logic.ts.
 * [PROTOCOL]: Update this header when making changes.
 */
import { expect, it } from "vite-plus/test";

import {
  type RemoteControlRowInput,
  resolveRemoteControlRow,
} from "./ConnectRemoteControlRow.logic";

const row = (input: Partial<RemoteControlRowInput>) =>
  resolveRemoteControlRow({
    state: "on",
    otherComputer: false,
    hostControllerOnly: false,
    stateFromHost: true,
    busy: false,
    unavailableReason: null,
    canWithdraw: true,
    refusedByPlan: false,
    plan: "ended",
    paymentWaits: false,
    ...input,
  });
const ordinary = {
  denied: false,
  paused: false,
  pausedSoon: false,
  pausedFull: false,
  locked: false,
  withdraw: false,
  refused: false,
  viewPlans: false,
};
const DENIAL = "Open Bottega on that computer to allow connecting to it.";

it.each<[string, Partial<RemoteControlRowInput>, Partial<typeof ordinary>]>([
  // The computer is the truth for its own row.
  ["a computer that says on, under an ended plan", { state: "on" }, {}],
  [
    "a computer that says paused",
    { state: "paused" },
    { paused: true, locked: true, withdraw: true },
  ],
  // A paused computer whose plan cannot have ended comes back by itself.
  [
    "a computer that says paused, under a plan that has not ended",
    { state: "paused", plan: "not-ended" },
    { paused: true, pausedSoon: true, locked: true, withdraw: true },
  ],
  [
    "a computer that says paused, where the relay does not bill",
    { state: "paused", plan: "billing-off" },
    { paused: true, pausedSoon: true, locked: true, withdraw: true },
  ],
  [
    "a computer that says paused, under a plan whose places other computers take",
    { state: "paused", plan: "full" },
    { paused: true, pausedFull: true, locked: true, withdraw: true },
  ],
  [
    "a computer that says paused, before the plan was read",
    { state: "paused", plan: "unknown" },
    { paused: true, locked: true, withdraw: true },
  ],
  // The plan decides only where the computer reports no state, and for another computer.
  ["an older server that is on, under an ended plan", { stateFromHost: false }, { paused: true }],
  ["another computer that is on, under an ended plan", { otherComputer: true }, { paused: true }],
  ["an older server that is on, under a plan", { stateFromHost: false, plan: "not-ended" }, {}],

  // Turning a paused computer off needs less than turning it on.
  [
    "paused, and this client may not turn it on here",
    { state: "paused", unavailableReason: DENIAL },
    { paused: true, locked: true, withdraw: true },
  ],
  [
    "paused, and this client may do neither",
    { state: "paused", unavailableReason: DENIAL, canWithdraw: false },
    { denied: true, paused: true, locked: true },
  ],
  ["on, and this client may not turn it on here", { unavailableReason: DENIAL }, { denied: true }],
  ["paused, while it turns off", { state: "paused", busy: true }, { paused: true, locked: true }],

  // A turn-on that the ended plan refused.
  [
    "off after a refused turn-on",
    { state: "off", refusedByPlan: true },
    { refused: true, viewPlans: true },
  ],
  [
    "off after a refused turn-on, while a payment waits",
    { state: "off", refusedByPlan: true, paymentWaits: true },
    { refused: true },
  ],
  [
    "off while a turn-on runs after a refusal",
    { state: "off", refusedByPlan: true, busy: true },
    {},
  ],
])("%s", (_, input, expected) => {
  expect(row(input)).toEqual({ ...ordinary, ...expected });
});
