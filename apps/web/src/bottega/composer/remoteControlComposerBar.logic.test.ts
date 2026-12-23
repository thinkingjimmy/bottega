/**
 * [INPUT]: Rows of availability, connection and lift-clock inputs.
 * [OUTPUT]: Table tests of resolveRemoteControlComposerBar and nextComposerLiftClock.
 * [POS]: Pins the composer-bar decisions of remoteControlComposerBar.logic.ts.
 * [PROTOCOL]: Update this header when making changes.
 */
import { describe, expect, it } from "vite-plus/test";

import {
  CONNECTING_COMPOSER_BAR_GRACE_MS,
  remoteControlRecoveryRelistingActive,
  nextComposerLiftClock,
  resolveRemoteControlComposerBar,
  type ComposerLiftClock,
} from "./remoteControlComposerBar.logic";

const NOW = 1_000_000;

describe("resolveRemoteControlComposerBar", () => {
  const rows: ReadonlyArray<
    [
      string,
      Parameters<typeof resolveRemoteControlComposerBar>[0],
      ReturnType<typeof resolveRemoteControlComposerBar>,
    ]
  > = [
    [
      "remote control off shows the off bar",
      { availability: "remoteControlOff", connected: false, offLiftedAt: null, now: NOW },
      "off",
    ],
    [
      "off wins even within the grace of an earlier lift",
      { availability: "remoteControlOff", connected: false, offLiftedAt: NOW - 5_000, now: NOW },
      "off",
    ],
    [
      "paused shows the paused bar",
      { availability: "remoteControlPaused", connected: false, offLiftedAt: null, now: NOW },
      "paused",
    ],
    [
      "lifted within the grace and not connected reads connecting",
      { availability: "connecting", connected: false, offLiftedAt: NOW - 10_000, now: NOW },
      "connecting",
    ],
    [
      "connected ends every bar",
      { availability: undefined, connected: true, offLiftedAt: NOW - 10_000, now: NOW },
      null,
    ],
    [
      "after the grace the ordinary banner takes over",
      {
        availability: "connecting",
        connected: false,
        offLiftedAt: NOW - CONNECTING_COMPOSER_BAR_GRACE_MS,
        now: NOW,
      },
      null,
    ],
    [
      "a computer that was never off shows no connecting bar",
      { availability: "connecting", connected: false, offLiftedAt: null, now: NOW },
      null,
    ],
    [
      "an ordinary offline computer shows no bar",
      { availability: "offline", connected: false, offLiftedAt: null, now: NOW },
      null,
    ],
  ];
  it.each(rows)("%s", (_name, input, expected) => {
    expect(resolveRemoteControlComposerBar(input)).toEqual(expected);
  });
});

describe("nextComposerLiftClock", () => {
  const clock = (over: Partial<ComposerLiftClock>): ComposerLiftClock => ({
    environmentId: "env-a",
    availability: "remoteControlOff",
    offLiftedAt: null,
    ...over,
  });
  const next = (
    over: Partial<Parameters<typeof nextComposerLiftClock>[0]> & {
      readonly clock?: ComposerLiftClock;
    },
  ) =>
    nextComposerLiftClock({
      clock: clock({}),
      environmentId: "env-a",
      availability: "remoteControlOff",
      connected: false,
      now: NOW,
      ...over,
    });

  it("starts the clock when the availability leaves off or paused", () => {
    expect(next({ availability: "connecting" }).offLiftedAt).toBe(NOW);
  });

  it("stays null while the computer is off or paused", () => {
    expect(next({ availability: "remoteControlOff" }).offLiftedAt).toBeNull();
    expect(next({ availability: "remoteControlPaused" }).offLiftedAt).toBeNull();
  });

  it("keeps the first lift while the computer connects", () => {
    const lifted = clock({ availability: "connecting", offLiftedAt: NOW - 5_000 });
    expect(next({ clock: lifted, availability: "reconnecting" }).offLiftedAt).toBe(NOW - 5_000);
  });

  it("a connected computer clears the clock, so a later failure starts none", () => {
    const lifted = clock({ availability: "connecting", offLiftedAt: NOW - 5_000 });
    // An online computer has no entry in the availability map: the input is undefined.
    const cleared = next({ clock: lifted, availability: undefined, connected: true });
    expect(cleared.offLiftedAt).toBeNull();
    expect(cleared.availability).toBeUndefined();
    const afterFailure = next({ clock: cleared, availability: "reconnecting" });
    expect(afterFailure.offLiftedAt).toBeNull();
  });

  it("off to connected in one step, then offline an hour later: no bar", () => {
    const off = clock({});
    const cleared = next({ clock: off, availability: undefined, connected: true });
    expect(cleared.offLiftedAt).toBeNull();
    const offline = next({ clock: cleared, availability: "offline", now: NOW + 3_600_000 });
    expect(offline.offLiftedAt).toBeNull();
    expect(
      resolveRemoteControlComposerBar({
        availability: "offline",
        connected: false,
        offLiftedAt: offline.offLiftedAt,
        now: NOW + 3_600_000,
      }),
    ).toBeNull();
  });

  it("off to connecting to connected, then offline twenty seconds later: no bar", () => {
    const lifted = next({ availability: "connecting" });
    expect(lifted.offLiftedAt).toBe(NOW);
    const cleared = next({
      clock: lifted,
      availability: undefined,
      connected: true,
      now: NOW + 5_000,
    });
    expect(cleared.offLiftedAt).toBeNull();
    const offline = next({ clock: cleared, availability: "offline", now: NOW + 25_000 });
    expect(
      resolveRemoteControlComposerBar({
        availability: "offline",
        connected: false,
        offLiftedAt: offline.offLiftedAt,
        now: NOW + 25_000,
      }),
    ).toBeNull();
  });

  it("a switch to another environment starts a fresh clock, never a lift", () => {
    const lifted = clock({ availability: "connecting", offLiftedAt: NOW - 5_000 });
    const switched = next({ clock: lifted, environmentId: "env-b", availability: "connecting" });
    expect(switched.offLiftedAt).toBeNull();
    expect(switched.environmentId).toBe("env-b");
  });

  it("a listing that is still loading is neither a lift nor a return to off", () => {
    const lifted = clock({ availability: "connecting", offLiftedAt: NOW - 5_000 });
    expect(next({ clock: lifted, availability: undefined })).toBe(lifted);
    const off = clock({ availability: "remoteControlOff", offLiftedAt: null });
    expect(next({ clock: off, availability: undefined })).toBe(off);
  });

  it("a computer that never was off starts no clock", () => {
    const neverOff = clock({ availability: "offline", offLiftedAt: null });
    expect(next({ clock: neverOff, availability: "connecting" }).offLiftedAt).toBeNull();
    const loadingFirst = clock({ availability: undefined, offLiftedAt: null });
    expect(next({ clock: loadingFirst, availability: "connecting" }).offLiftedAt).toBeNull();
  });
});

describe("remoteControlRecoveryRelistingActive", () => {
  const rows: Array<
    [
      string,
      {
        displayed: boolean;
        retryableHostRefusal: boolean;
        bar: "off" | "paused" | "connecting" | null;
      },
      boolean,
    ]
  > = [
    [
      "the connecting bar watches: its first health check can still read offline, so the next listing must arrive",
      { displayed: true, retryableHostRefusal: false, bar: "connecting" },
      true,
    ],
    [
      "the off and paused bars watch",
      { displayed: true, retryableHostRefusal: false, bar: "off" },
      true,
    ],
    [
      "a blocked refusal of a relay-managed computer watches with no bar at all",
      { displayed: true, retryableHostRefusal: true, bar: null },
      true,
    ],
    [
      "nothing watches while the composer shows and the connection is ordinary",
      { displayed: true, retryableHostRefusal: false, bar: null },
      false,
    ],
    [
      "a bar that is not displayed asks nothing",
      { displayed: false, retryableHostRefusal: true, bar: "connecting" },
      false,
    ],
  ];
  it.each(rows)("%s", (_name, input, expected) => {
    expect(remoteControlRecoveryRelistingActive(input)).toBe(expected);
  });
});
