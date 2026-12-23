/**
 * [INPUT]: The paused reading, the sign-in, the computer, the window kind, the moment, and the gate's last outcome.
 * [OUTPUT]: Checks when the always-mounted piece tells this computer's server to check its plan: when the pause arrives and each time the window comes back while it lasts, and never without a sign-in, without a computer, in an app window, or for a re-render of the same reading.
 * [POS]: Unit tests for pausedHostPlanCheck.logic.ts.
 * [PROTOCOL]: Update this header when making changes.
 */
import { expect, it } from "vite-plus/test";

import { resolvePausedHostCheck } from "./pausedHostPlanCheck.logic";

const decide = (input: Partial<Parameters<typeof resolvePausedHostCheck>[0]>) =>
  resolvePausedHostCheck({
    event: "reading",
    paused: true,
    signedIn: true,
    hasPrimaryComputer: true,
    appWindow: false,
    before: null,
    ...input,
  });

const ask = (input: Parameters<typeof decide>[0]) => decide(input).ask;

it.each<[string, Parameters<typeof ask>[0], boolean]>([
  ["the app opens on a paused computer", {}, true],
  ["the reading first says paused", { before: false }, true],
  ["a re-render of the same reading", { before: true }, false],
  ["the window comes back while paused", { event: "return", before: true }, true],
  ["the window comes back while not paused", { event: "return", paused: false }, false],
  ["without a sign-in", { signedIn: false }, false],
  ["without a computer of the app", { hasPrimaryComputer: false }, false],
  ["in an app window", { appWindow: true }, false],
  ["a computer that is not paused", { paused: false }, false],
])("%s", (_, input, expected) => {
  expect(ask(input)).toBe(expected);
});

it.each<[string, Parameters<typeof decide>[0], boolean]>([
  ["a window return reads the state again", { event: "return" }, true],
  ["a reading never reads the state again", {}, false],
  ["no return refresh without a sign-in", { event: "return", signedIn: false }, false],
  ["no return refresh without a computer", { event: "return", hasPrimaryComputer: false }, false],
  ["no return refresh in an app window", { event: "return", appWindow: true }, false],
])("%s", (_, input, expected) => {
  expect(decide(input).refresh).toBe(expected);
});

it("the last reading said on, the window returns: refresh, no ask; the new reading says paused: ask once", () => {
  const onReturn = decide({ event: "return", paused: false, before: false });
  expect(onReturn).toEqual({ ask: false, refresh: true });
  // The refreshed reading newly says paused: the reading path asks once.
  expect(decide({ event: "reading", paused: true, before: false })).toEqual({
    ask: true,
    refresh: false,
  });
  expect(decide({ event: "reading", paused: true, before: true }).ask).toBe(false);
});
