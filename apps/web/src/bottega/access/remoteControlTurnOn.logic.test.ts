/**
 * [INPUT]: What a turn-on control knows before it sends anything, and a paused computer's answers to a turn-on.
 * [OUTPUT]: Checks the first step of a turn-on (a paused computer asks for its tunnel whatever else reads; an ended plan refuses before a switch is offered) and that a paused computer's "paused" is an answer, not a failure.
 * [POS]: Unit tests for remoteControlTurnOn.logic.ts.
 * [PROTOCOL]: Update this header when making changes.
 */
import { expect, it } from "vite-plus/test";

import { nextTurnOnStep, resumeAnswerAsLink } from "./remoteControlTurnOn.logic";

it.each([
  [{ paused: false, planEnded: false, accountReadsFull: false }, "turn-on"],
  [{ paused: false, planEnded: false, accountReadsFull: true }, "offer-switch"],
  // An account without a plan has no place to switch to.
  [{ paused: false, planEnded: true, accountReadsFull: true }, "refuse-for-plan"],
  [{ paused: false, planEnded: true, accountReadsFull: false }, "refuse-for-plan"],
  // A paused computer is on for the account already: it counts in a full account, and its
  // plan may be back before this client has read it.
  [{ paused: true, planEnded: true, accountReadsFull: true }, "turn-on"],
] as const)("%j starts with %s", (input, step) => {
  expect(nextTurnOnStep(input)).toBe(step);
});

it.each([
  [{ status: "on" }, "linked"],
  // The plan still refuses the computer: the control says so, and nothing failed.
  [{ status: "paused" }, "paused"],
  // The computer's state moved under the request, or it gave no answer.
  [{ status: "tunnel_limit", limit: 1 }, "failed"],
  [{ status: "connector_not_started" }, "failed"],
  [null, "failed"],
] as const)("a paused computer's answer %j ends the turn-on as %s", (answer, link) => {
  expect(resumeAnswerAsLink(answer)).toBe(link);
});
