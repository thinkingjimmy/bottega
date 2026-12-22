/**
 * [INPUT]: runRemoteControlTurnOff with ports the test answers: the account's token, the relay's turn-off and what it says it committed, and this computer's sync and withdrawal.
 * [OUTPUT]: Checks the result of the one turn-off as its two facts, in one table: `relayTurnedOff` only when the relay said that it committed the change, `hostOff` only when the computer's own state reads "off", and `ok` from `hostOff` for this computer and from `relayTurnedOff` for another one. A computer that its plan paused withdraws its choice itself where the relay cannot be told or is not heard, which is no confirmation of the relay.
 * [POS]: Unit tests for remoteControlTurnOff.ts.
 * [PROTOCOL]: Update this header when making changes.
 */
import { expect, it } from "vite-plus/test";

import type { RemoteControlState } from "./remoteControlState";
import { runRemoteControlTurnOff } from "./remoteControlTurnOff";

interface Scenario {
  readonly paused?: boolean;
  /** The sign-in gives no token for the relay. */
  readonly noToken?: boolean;
  /** What the relay does: it commits the change, answers that it changed nothing, or gives no answer. */
  readonly relay?: "commits" | "changes nothing" | "no answer";
  /** What the computer says after its sync; null when it gave no answer. */
  readonly synced?: RemoteControlState | null;
  /** The computer does not withdraw the choice when asked. */
  readonly withdrawFails?: boolean;
  readonly otherComputer?: boolean;
}

/** One turn-off. `sent` has every request in the order it was sent. */
async function turnOff(scenario: Scenario) {
  const sent: Array<string> = [];
  const result = await runRemoteControlTurnOff({
    relayToken: async () => (scenario.noToken === true ? null : "token"),
    turnOffAtRelay: async () => {
      sent.push("relay");
      return scenario.relay === "no answer"
        ? { answered: false, reason: "No network." }
        : { answered: true, committed: scenario.relay !== "changes nothing" };
    },
    thisComputer:
      scenario.otherComputer === true
        ? null
        : {
            paused: scenario.paused === true,
            sync: async () => {
              sent.push("sync");
              return scenario.synced === undefined ? "off" : scenario.synced;
            },
            withdrawPaused: async () => {
              sent.push("withdraw");
              return scenario.withdrawFails !== true;
            },
          },
  });
  return { result, sent: sent.join(" → ") };
}

const off = { ok: true, relayTurnedOff: true, hostOff: true };

it.each<[string, Scenario, object, string]>([
  // This computer: the relay first, then the computer reads its state at once.
  ["the relay commits and the computer reads off", {}, off, "relay → sync"],
  [
    "the relay commits and the computer still reads on",
    { synced: "on" },
    { ok: false, reason: null, relayTurnedOff: true, hostOff: false },
    "relay → sync",
  ],
  [
    "the relay commits and the computer gives no answer",
    { synced: null },
    { ok: false, reason: null, relayTurnedOff: true },
    "relay → sync",
  ],
  // The relay answered, and said that it committed nothing: that is not a turn-off of the relay.
  [
    "the relay changes nothing and the computer reads off",
    { relay: "changes nothing" },
    { ok: true, relayTurnedOff: false, hostOff: true },
    "relay → sync",
  ],
  [
    "the relay changes nothing and the computer still reads on",
    { relay: "changes nothing", synced: "on" },
    { ok: false, reason: null, relayTurnedOff: false, hostOff: false },
    "relay → sync",
  ],
  // The relay was not asked, or its answer was lost: nobody asks the computer.
  ["no token", { noToken: true }, { ok: false, reason: null, relayTurnedOff: false }, ""],
  ["no answer of the relay", { relay: "no answer" }, { ok: false, reason: "No network." }, "relay"],

  // A paused computer withdraws its choice itself: off for the user, not confirmed by the relay.
  [
    "paused, no token",
    { paused: true, noToken: true },
    { ok: true, relayTurnedOff: false, hostOff: true },
    "withdraw",
  ],
  [
    "paused, no answer of the relay",
    { paused: true, relay: "no answer" },
    { ok: true, hostOff: true },
    "relay → withdraw",
  ],
  [
    "paused, and still paused after its sync",
    { paused: true, synced: "paused" },
    off,
    "relay → sync → withdraw",
  ],
  [
    "paused, and no answer to its sync",
    { paused: true, synced: null },
    off,
    "relay → sync → withdraw",
  ],
  ["paused, and off after its sync", { paused: true }, off, "relay → sync"],
  [
    "paused, and on after its sync: the plan came back meanwhile",
    { paused: true, synced: "on" },
    { ok: false, reason: null, relayTurnedOff: true, hostOff: false },
    "relay → sync",
  ],
  // The computer did not withdraw the choice: it is not off, whatever the relay did.
  [
    "paused, no token, the withdrawal fails",
    { paused: true, noToken: true, withdrawFails: true },
    { ok: false, reason: null, relayTurnedOff: false, hostOff: false },
    "withdraw",
  ],
  [
    "paused, no answer of the relay, the withdrawal fails",
    { paused: true, relay: "no answer", withdrawFails: true },
    { ok: false, reason: "No network.", hostOff: false },
    "relay → withdraw",
  ],
  [
    "paused after its sync, the withdrawal fails",
    { paused: true, synced: "paused", withdrawFails: true },
    { ok: false, reason: null, relayTurnedOff: true, hostOff: false },
    "relay → sync → withdraw",
  ],

  // Another computer hears the relay by itself: the relay's word is the turn-off.
  ["another computer", { otherComputer: true }, { ok: true, relayTurnedOff: true }, "relay"],
  [
    "another computer, the relay changes nothing",
    { otherComputer: true, relay: "changes nothing" },
    { ok: false, reason: null, relayTurnedOff: false },
    "relay",
  ],
  [
    "another computer, no token",
    { otherComputer: true, noToken: true },
    { ok: false, reason: null, relayTurnedOff: false },
    "",
  ],
])("%s", async (_, scenario, result, sent) => {
  expect(await turnOff(scenario)).toEqual({ result, sent });
});
