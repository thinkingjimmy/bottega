/**
 * [INPUT]: The paused reading, the computer, and the gate's last outcome.
 * [OUTPUT]: Checks when the always-mounted piece tells this computer's server to check its plan and when it reads the link state again: the ask comes when the pause arrives and each time the window comes back while it lasts, the refresh on every window return, and neither without a computer nor for a re-render of the same reading.
 * [POS]: Unit tests for pausedHostPlanCheck.logic.ts.
 * [PROTOCOL]: Update this header when making changes.
 */
import { expect, it } from "vite-plus/test";

import { resolvePausedHostCheck } from "./pausedHostPlanCheck.logic";

type Input = Parameters<typeof resolvePausedHostCheck>[0];

const decide = (input: Partial<Input>) =>
  resolvePausedHostCheck({
    event: "reading",
    paused: true,
    hasPrimaryComputer: true,
    before: null,
    ...input,
  });

it.each<[string, Partial<Input>, ReturnType<typeof decide>]>([
  ["the app opens on a paused computer", {}, { ask: true, refresh: false }],
  ["the reading first says paused", { before: false }, { ask: true, refresh: false }],
  ["a re-render of the same reading", { before: true }, { ask: false, refresh: false }],
  [
    "the window comes back while paused",
    { event: "return", before: true },
    { ask: true, refresh: true },
  ],
  [
    "the last reading said on, the window comes back: refresh, no ask",
    { event: "return", paused: false, before: false },
    { ask: false, refresh: true },
  ],
  ["without a computer of the app", { hasPrimaryComputer: false }, { ask: false, refresh: false }],
  [
    "a window return without a computer",
    { event: "return", hasPrimaryComputer: false },
    { ask: false, refresh: false },
  ],
  ["a computer that is not paused", { paused: false }, { ask: false, refresh: false }],
])("%s", (_, input, expected) => {
  expect(decide(input)).toEqual(expected);
});
