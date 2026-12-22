/**
 * [INPUT]: runRemoteControlTurnOff with ports the test answers: the account's token, the relay's turn-off, and this computer's sync and withdrawal.
 * [OUTPUT]: Checks the one turn-off: the relay first and this computer's sync after it; a failure of either as before; and a computer that its plan paused is turned off also without a token, after a relay failure, and when its sync still says "paused" or gives no answer.
 * [POS]: Unit tests for remoteControlTurnOff.ts.
 * [PROTOCOL]: Update this header when making changes.
 */
import { expect, it } from "vite-plus/test";

import type { RemoteControlState } from "./remoteControlState";
import { runRemoteControlTurnOff } from "./remoteControlTurnOff";

/** One turn-off of this computer. `log` has every request in the order it was sent. */
function turnOff(scenario: {
  readonly paused: boolean;
  readonly token?: string | null;
  readonly relay?: "ok" | "fails";
  /** What the computer says after its sync; null when it gave no answer. */
  readonly synced?: RemoteControlState | null;
  readonly withdraws?: boolean;
  readonly otherComputer?: boolean;
}) {
  const log: Array<string> = [];
  const result = runRemoteControlTurnOff({
    relayToken: async () => (scenario.token === undefined ? "token" : scenario.token),
    turnOffAtRelay: async () => {
      log.push("relay");
      return scenario.relay === "fails" ? { ok: false, reason: "No network." } : { ok: true };
    },
    thisComputer:
      scenario.otherComputer === true
        ? null
        : {
            paused: scenario.paused,
            sync: async () => {
              log.push("sync");
              return scenario.synced === undefined ? "off" : scenario.synced;
            },
            withdrawPaused: async () => {
              log.push("withdraw");
              return scenario.withdraws ?? true;
            },
          },
  });
  return result.then((outcome) => ({ ...outcome, log }));
}

it("turns a computer off at the relay, and this computer then reads its state at once", async () => {
  expect(await turnOff({ paused: false })).toEqual({
    result: { ok: true },
    relayAnswered: true,
    log: ["relay", "sync"],
  });
  // Another computer hears the relay by itself.
  expect(await turnOff({ paused: false, otherComputer: true })).toEqual({
    result: { ok: true },
    relayAnswered: true,
    log: ["relay"],
  });
});

it("says what is known when the relay or the computer does not answer", async () => {
  // Without a token the relay was not asked.
  expect(await turnOff({ paused: false, token: null })).toEqual({
    result: { ok: false, reason: null, relayTurnedOff: false },
    relayAnswered: false,
    log: [],
  });
  // The relay may have taken remote control before its answer was lost.
  expect(await turnOff({ paused: false, relay: "fails" })).toEqual({
    result: { ok: false, reason: "No network." },
    relayAnswered: false,
    log: ["relay"],
  });
  // The relay is off and the computer did not converge: it may still serve its network.
  expect(await turnOff({ paused: false, synced: null })).toEqual({
    result: { ok: false, reason: null, relayTurnedOff: true },
    relayAnswered: true,
    log: ["relay", "sync"],
  });
});

it("turns a paused computer off on the computer itself when the relay cannot be told or is not heard", async () => {
  // The sign-in gives no token.
  expect(await turnOff({ paused: true, token: null })).toEqual({
    result: { ok: true },
    relayAnswered: false,
    log: ["withdraw"],
  });
  // The relay does not answer.
  expect(await turnOff({ paused: true, relay: "fails" })).toEqual({
    result: { ok: true },
    relayAnswered: false,
    log: ["relay", "withdraw"],
  });
  // The relay took it, and the computer still reads "paused" or gave no answer.
  expect(await turnOff({ paused: true, synced: "paused" })).toEqual({
    result: { ok: true },
    relayAnswered: true,
    log: ["relay", "sync", "withdraw"],
  });
  expect(await turnOff({ paused: true, synced: null })).toEqual({
    result: { ok: true },
    relayAnswered: true,
    log: ["relay", "sync", "withdraw"],
  });
  // The computer heard the relay: nothing is left to withdraw.
  expect((await turnOff({ paused: true, synced: "off" })).log).toEqual(["relay", "sync"]);
});

it("does not say that a paused computer is off when the computer did not withdraw the choice", async () => {
  expect((await turnOff({ paused: true, token: null, withdraws: false })).result).toEqual({
    ok: false,
    reason: null,
    relayTurnedOff: false,
  });
  expect((await turnOff({ paused: true, relay: "fails", withdraws: false })).result).toEqual({
    ok: false,
    reason: "No network.",
  });
  expect((await turnOff({ paused: true, synced: "paused", withdraws: false })).result).toEqual({
    ok: false,
    reason: null,
    relayTurnedOff: true,
  });
});
