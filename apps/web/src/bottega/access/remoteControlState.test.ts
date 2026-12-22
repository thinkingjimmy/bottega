/**
 * [INPUT]: A computer's link state as servers of different ages report it, and what the account's switch asked for.
 * [OUTPUT]: Checks the client's one source of "on / off / paused" for this computer: the computer's own state where it reports one, the tunnel on an older server, "paused" also over a tunnel config that a stopped server left, and the operation the user asked for over all of them for the switch. And that devices never reach a paused computer: not over a leftover tunnel config, and not while an operation is in progress.
 * [POS]: Unit tests for remoteControlState.ts.
 * [PROTOCOL]: Update this header when making changes.
 */
import { describe, expect, it } from "vite-plus/test";

import {
  hostKnowsPlans,
  hostRemoteControlState,
  isRemoteControlPaused,
  isRemoteControlReachable,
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
    [{ ...settled, hostPaused: false, tunnelOn: true }, "on", true],
    [{ ...settled, hostPaused: false, tunnelOn: false }, "off", false],
    // Paused is not off: the user did not turn it off.
    [{ ...settled, hostPaused: true, tunnelOn: false }, "paused", false],
    [{ ...settled, hostPaused: true, tunnelOn: true }, "paused", false],
    // The operation the user asked for wins for the switch until the computer has caught up.
    [{ hostPaused: false, tunnelOn: false, pending: "on", switching: false }, "on", true],
    [{ hostPaused: false, tunnelOn: true, pending: "off", switching: false }, "off", false],
    [{ hostPaused: true, tunnelOn: false, pending: "off", switching: false }, "off", false],
    // No operation in progress makes a paused computer reachable: it refuses every device.
    [{ hostPaused: true, tunnelOn: false, pending: "on", switching: false }, "on", false],
    [{ hostPaused: true, tunnelOn: true, pending: null, switching: true }, "on", false],
  ] as const)("%j shows %s, reachable %s", (input, state, reachable) => {
    expect(resolveRemoteControlReading(input)).toEqual({ state, reachable });
  });
});

describe("isRemoteControlReachable", () => {
  const linked = {
    linked: true,
    cloudUserId: "account-1",
    relayUrl: null,
    relayIssuer: null,
    publishAgentActivity: false,
  };

  it.each([
    [{ managedTunnelActive: true, remoteControl: "on" }, undefined, true],
    [{ managedTunnelActive: true }, "cloudflare_tunnel", true],
    // A server that stopped half-way through a pause still holds the tunnel's config.
    [{ managedTunnelActive: true, remoteControl: "paused" }, "cloudflare_tunnel", false],
    [{ managedTunnelActive: false, remoteControl: "paused" }, undefined, false],
    // The checks the tunnel always had stay: the relay's listing and a rejected link.
    [{ managedTunnelActive: true, remoteControl: "on" }, "manual", false],
    [{ managedTunnelActive: true, linkRevoked: true }, undefined, false],
    [{ managedTunnelActive: false, remoteControl: "off" }, undefined, false],
  ] as const)("%j listed as %s is reachable: %s", (state, providerKind, reachable) => {
    expect(isRemoteControlReachable({ ...linked, ...state }, providerKind)).toBe(reachable);
  });
});

it("takes a server for one that knows plans only when it reports its remote control state", () => {
  expect(hostKnowsPlans({ linked: true, managedTunnelActive: false, remoteControl: "off" })).toBe(
    true,
  );
  expect(hostKnowsPlans({ linked: true, managedTunnelActive: true })).toBe(false);
  expect(hostKnowsPlans(null)).toBe(false);
});
