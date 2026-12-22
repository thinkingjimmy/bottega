/**
 * [INPUT]: A computer's link state as servers of different ages report it, and what the account's switch asked for.
 * [OUTPUT]: Checks the client's one source of "on / off / paused" for this computer: the computer's own state where it reports one, the tunnel on an older server, "paused" also over a tunnel config that a stopped server left, and the operation the user asked for over all of them.
 * [POS]: Unit tests for remoteControlState.ts.
 * [PROTOCOL]: Update this header when making changes.
 */
import { describe, expect, it } from "vite-plus/test";

import {
  hostRemoteControlState,
  isRemoteControlPaused,
  resolveRemoteControlReading,
} from "./remoteControlState";

describe("hostRemoteControlState", () => {
  it.each([
    // A server that knows plans says it itself.
    [{ linked: true, managedTunnelActive: true, remoteControl: "on" }, "on"],
    [{ linked: true, managedTunnelActive: false, remoteControl: "off" }, "off"],
    [{ linked: true, managedTunnelActive: false, remoteControl: "paused" }, "paused"],
    // A server that stopped half-way through a pause still holds the tunnel's config.
    [{ linked: true, managedTunnelActive: true, remoteControl: "paused" }, "paused"],
    // An older server reports no state: the tunnel decides, and "linked" before that flag existed.
    [{ linked: true, managedTunnelActive: true }, "on"],
    [{ linked: true, managedTunnelActive: false }, "off"],
    [{ linked: true }, "on"],
    [{ linked: false }, "off"],
    // A link that the relay rejected does not come back by itself.
    [{ linked: true, linkRevoked: true, managedTunnelActive: true }, "off"],
    [{ linked: true, linkRevoked: true, remoteControl: "paused" }, "off"],
  ] as const)("%j is %s", (linkState, state) => {
    expect(hostRemoteControlState(linkState)).toBe(state);
    expect(isRemoteControlPaused(linkState)).toBe(state === "paused");
  });

  it("is not paused while the link state is not read", () => {
    expect(isRemoteControlPaused(null)).toBe(false);
  });
});

describe("resolveRemoteControlReading", () => {
  const settled = { pending: null, switching: false } as const;

  it.each([
    [{ ...settled, hostPaused: false, tunnelOn: true }, "on"],
    [{ ...settled, hostPaused: false, tunnelOn: false }, "off"],
    // Paused is not off: the user did not turn it off.
    [{ ...settled, hostPaused: true, tunnelOn: false }, "paused"],
    [{ ...settled, hostPaused: true, tunnelOn: true }, "paused"],
    // The operation the user asked for wins until the computer has caught up.
    [{ hostPaused: true, tunnelOn: false, pending: "off", switching: false }, "off"],
    [{ hostPaused: true, tunnelOn: false, pending: "on", switching: false }, "on"],
    [{ hostPaused: false, tunnelOn: false, pending: null, switching: true }, "on"],
    [{ hostPaused: false, tunnelOn: true, pending: "off", switching: false }, "off"],
  ] as const)("%j reads %s", (input, reading) => {
    expect(resolveRemoteControlReading(input)).toBe(reading);
  });
});
