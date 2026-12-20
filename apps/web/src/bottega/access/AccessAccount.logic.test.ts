/**
 * [INPUT]: Linked account IDs, viewer profiles, and computer slot usage.
 * [OUTPUT]: Checks displayed account identity, when a computer can retry joining, when a turn-on asks to switch instead, and how a pending switch is read.
 * [POS]: Unit tests for Sharing & access account presentation.
 * [PROTOCOL]: Update this header when making changes.
 */

import { expect, it } from "vite-plus/test";
import {
  isSharingAccountFull,
  linkedAccountLabel,
  remoteControlSwitchProgress,
  sharingAccountReadsFull,
} from "./AccessAccount.logic";

it("only displays a profile that belongs to the host's linked account", () => {
  const owner = { id: "owner", label: "Owner" };
  const visitor = { id: "visitor", label: "Visitor" };
  expect(linkedAccountLabel("owner", { ...owner, label: "New name" }, owner)).toBe("New name");
  expect(linkedAccountLabel("owner", visitor, owner)).toBe("Owner");
  expect(linkedAccountLabel("owner", null, visitor)).toBe("owner");
  expect(linkedAccountLabel(null, owner, owner)).toBeNull();
});

it("keeps the join refusal until usage confirms a free slot", () => {
  expect(isSharingAccountFull(2, { used: 2, limit: 2 })).toBe(true);
  expect(isSharingAccountFull(2, { used: null, limit: 2 })).toBe(true);
  expect(isSharingAccountFull(2, { used: 1, limit: null })).toBe(true);
  expect(isSharingAccountFull(2, { used: 1, limit: 2 })).toBe(false);
  expect(isSharingAccountFull(null, { used: 2, limit: 2 })).toBe(false);
});

it("reads the account as full from a refusal or from the listing, whichever says so", () => {
  // No refusal yet, but the listing shows every place taken: the turn-on would be refused.
  expect(sharingAccountReadsFull(null, { used: 1, limit: 1 })).toBe(true);
  expect(sharingAccountReadsFull(null, { used: 3, limit: 2 })).toBe(true);
  expect(sharingAccountReadsFull(null, { used: 0, limit: 1 })).toBe(false);
  // An unknown listing says nothing; only a recorded refusal does.
  expect(sharingAccountReadsFull(null, { used: null, limit: 1 })).toBe(false);
  expect(sharingAccountReadsFull(null, { used: 1, limit: null })).toBe(false);
  expect(sharingAccountReadsFull(1, { used: null, limit: null })).toBe(true);
  // A place was freed after the refusal.
  expect(sharingAccountReadsFull(1, { used: 0, limit: 1 })).toBe(false);
});

it("reads a pending switch from this computer's tunnel and the relay's listing", () => {
  const linked = {
    linked: true,
    cloudUserId: "account-1",
    relayUrl: null,
    relayIssuer: null,
    publishAgentActivity: false,
  };
  const withTunnel = { ...linked, managedTunnelActive: true };
  const withoutTunnel = { ...linked, managedTunnelActive: false };
  // The computer has its tunnel and waits for the relay to list it as on.
  expect(remoteControlSwitchProgress({ linkState: withTunnel, listedTunnelActive: false })).toBe(
    "waiting",
  );
  expect(remoteControlSwitchProgress({ linkState: withTunnel, listedTunnelActive: true })).toBe(
    "switched",
  );
  // The computer turned its tunnel off again: the relay refused the confirmation. A listing
  // that still shows it as on is older than that.
  expect(remoteControlSwitchProgress({ linkState: withoutTunnel, listedTunnelActive: false })).toBe(
    "failed",
  );
  expect(remoteControlSwitchProgress({ linkState: withoutTunnel, listedTunnelActive: true })).toBe(
    "failed",
  );
  expect(remoteControlSwitchProgress({ linkState: null, listedTunnelActive: true })).toBe(
    "waiting",
  );
});
