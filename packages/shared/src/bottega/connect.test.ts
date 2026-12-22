/**
 * [INPUT]: Shared Connect pair direction, display name, and copy rules.
 * [OUTPUT]: Unit tests for Connect rules shared across web, desktop, and mobile.
 * [POS]: Regression tests for @t3tools/shared/bottega/connect.
 * [PROTOCOL]: Update this header when making changes.
 */

import { describe, expect, it } from "vite-plus/test";

import {
  addRememberedId,
  adoptSignedOutConnectRules,
  adoptSignedOutSignInId,
  availableDirectionsForRole,
  clearSignedOutConnectPeer,
  findForbiddenConnectTerms,
  findSupersededSignedOutRule,
  genericConnectDeviceName,
  isConnectPeerBlocked,
  isConnectPeerDisconnected,
  isDirectionDisabled,
  isGenericClientLabel,
  removeDisconnectedDevice,
  removeRememberedId,
  resolveConnectAccountIdentity,
  resolveConnectDirection,
  resolveConnectPeerAccess,
  shouldDefaultToListView,
  splitHostDisplayName,
  upsertDisconnectedDevice,
} from "./connect.ts";

describe("pair direction rules", () => {
  it("offers no direction options between computers, and the phone-style pair elsewhere", () => {
    expect(availableDirectionsForRole("computer")).toEqual([]);
    expect(availableDirectionsForRole("computer", "on")).toEqual([]);
    expect(availableDirectionsForRole("computer", "off")).toEqual(["incoming", "disconnected"]);
    expect(availableDirectionsForRole("phone")).toEqual(["incoming", "disconnected"]);
    expect(availableDirectionsForRole("tablet")).toEqual(["incoming", "disconnected"]);
    expect(availableDirectionsForRole("server")).toEqual([]);
    expect(availableDirectionsForRole("host")).toEqual([]);
  });

  it("disables incoming options when host is controller-only", () => {
    expect(isDirectionDisabled("both", true)).toBe(true);
    expect(isDirectionDisabled("incoming", true)).toBe(true);
    expect(isDirectionDisabled("outgoing", true)).toBe(false);
    expect(isDirectionDisabled("disconnected", true)).toBe(false);
    expect(isDirectionDisabled("both", false)).toBe(false);
  });

  it("disables outgoing options when this computer has no outgoing route to the device", () => {
    expect(isDirectionDisabled("both", false, { outgoingAvailable: false })).toBe(true);
    expect(isDirectionDisabled("outgoing", false, { outgoingAvailable: false })).toBe(true);
    expect(isDirectionDisabled("incoming", false, { outgoingAvailable: false })).toBe(false);
    expect(isDirectionDisabled("disconnected", false, { outgoingAvailable: false })).toBe(false);
    expect(isDirectionDisabled("both", false, { outgoingAvailable: true })).toBe(false);
    expect(isDirectionDisabled("outgoing", false, { outgoingAvailable: true })).toBe(false);
    expect(isDirectionDisabled("both", true, { outgoingAvailable: false })).toBe(true);
    expect(isDirectionDisabled("outgoing", true, { outgoingAvailable: false })).toBe(true);
    expect(isDirectionDisabled("incoming", true, { outgoingAvailable: false })).toBe(true);
    expect(isDirectionDisabled("disconnected", true, { outgoingAvailable: false })).toBe(false);
  });

  it("resolves effective direction across roles and controller-only mode", () => {
    expect(
      resolveConnectDirection({
        role: "computer",
        outgoingEnabled: true,
        incomingAllowed: true,
        hostControllerOnly: false,
      }),
    ).toBe("both");
    expect(
      resolveConnectDirection({
        role: "computer",
        outgoingEnabled: true,
        incomingAllowed: true,
        hostControllerOnly: true,
      }),
    ).toBe("outgoing");
    expect(
      resolveConnectDirection({
        role: "phone",
        outgoingEnabled: false,
        incomingAllowed: true,
        hostControllerOnly: true,
      }),
    ).toBe("disconnected");
    expect(
      resolveConnectDirection({
        role: "server",
        outgoingEnabled: true,
        incomingAllowed: false,
        hostControllerOnly: true,
      }),
    ).toBe("outgoing");
  });
});

describe("display and view rules", () => {
  it("keeps host suffix intact and avoids duplicating it", () => {
    expect(splitHostDisplayName("Very Long MacBook Pro Name", "（本电脑）")).toEqual({
      name: "Very Long MacBook Pro Name",
      suffix: "（本电脑）",
    });
    expect(splitHostDisplayName("MacBook Pro（本电脑）", "（本电脑）")).toEqual({
      name: "MacBook Pro",
      suffix: "（本电脑）",
    });
  });

  it("defaults to list view when more than 6 devices exist", () => {
    expect(shouldDefaultToListView(6)).toBe(false);
    expect(shouldDefaultToListView(7)).toBe(true);
  });

  it("adds, removes, and upserts remembered disconnect entries cleanly", () => {
    expect(addRememberedId(["a"], "b")).toEqual(["a", "b"]);
    expect(addRememberedId(["a"], "a")).toEqual(["a"]);
    expect(removeRememberedId(["a", "b"], "a")).toEqual(["b"]);

    const list = upsertDisconnectedDevice([], {
      key: "jkt-1",
      label: "iPhone",
      deviceType: "mobile",
    });
    expect(list).toHaveLength(1);
    expect(removeDisconnectedDevice(list, { key: "jkt-1" })).toEqual([]);
  });

  it("matches blocked incoming Connect peers by either proof key thumbprint or environment ID", () => {
    expect(isConnectPeerBlocked([], { proofKeyThumbprint: "jkt-1", environmentId: "env-1" })).toBe(
      false,
    );
    expect(
      isConnectPeerBlocked(["jkt-1"], { proofKeyThumbprint: "jkt-1", environmentId: "env-2" }),
    ).toBe(true);
    expect(
      isConnectPeerBlocked(["env-2"], { proofKeyThumbprint: "jkt-1", environmentId: "env-2" }),
    ).toBe(true);
    expect(
      isConnectPeerBlocked(["env-other"], { proofKeyThumbprint: "jkt-1", environmentId: "env-2" }),
    ).toBe(false);
  });

  it("flags PRD §8.6 forbidden terms outside parentheses", () => {
    expect(findForbiddenConnectTerms("在任何设备上使用这台电脑")).toEqual([]);
    expect(findForbiddenConnectTerms("同时使用 Linux 环境（WSL）")).toEqual([]);
    expect(findForbiddenConnectTerms("让其他 AI 应用使用 Bottega (MCP)")).toEqual([]);
    expect(findForbiddenConnectTerms("Add environment over Wi-Fi")).toEqual([
      "environment",
      "wi-fi",
    ]);
    // The product's name is allowed: the plan line names what the user buys.
    expect(findForbiddenConnectTerms("Sign in to Bottega Connect relay")).toEqual(["relay"]);
    expect(findForbiddenConnectTerms("Bottega Connect · Basic · valid until 2027-12-23")).toEqual(
      [],
    );
  });

  it("prefers profile name or username over email and exposes OAuth avatars", () => {
    expect(
      resolveConnectAccountIdentity({
        fullName: "  Alex Rivera  ",
        username: "alexrivera",
        primaryEmailAddress: { emailAddress: "alex@example.com" },
        hasImage: true,
        imageUrl: " https://img.clerk.com/alex.png ",
      }),
    ).toEqual({
      name: "Alex Rivera",
      email: "alex@example.com",
      displayName: "Alex Rivera",
      initial: "A",
      avatarUrl: "https://img.clerk.com/alex.png",
    });

    expect(
      resolveConnectAccountIdentity({
        fullName: "   ",
        firstName: "Alex",
        lastName: "Rivera",
        primaryEmailAddress: { emailAddress: "alex@example.com" },
        hasImage: false,
        imageUrl: "https://img.clerk.com/default.png",
      }),
    ).toEqual({
      name: "Alex Rivera",
      email: "alex@example.com",
      displayName: "Alex Rivera",
      initial: "A",
      avatarUrl: null,
    });

    expect(
      resolveConnectAccountIdentity({
        username: "alexrivera",
        primaryEmailAddress: { emailAddress: "alex@example.com" },
        hasImage: false,
        imageUrl: "https://img.clerk.com/default.png",
      }),
    ).toEqual({
      name: "alexrivera",
      email: "alex@example.com",
      displayName: "alexrivera",
      initial: "A",
      avatarUrl: null,
    });

    expect(
      resolveConnectAccountIdentity({
        primaryEmailAddress: { emailAddress: "alex@example.com" },
        hasImage: false,
      }),
    ).toEqual({
      name: null,
      email: "alex@example.com",
      displayName: "alex@example.com",
      initial: "A",
      avatarUrl: null,
    });

    expect(
      resolveConnectAccountIdentity({
        fullName: "王小明",
        hasImage: false,
      }),
    ).toEqual({
      name: "王小明",
      email: null,
      displayName: "王小明",
      initial: "王",
      avatarUrl: null,
    });

    expect(resolveConnectAccountIdentity(null)).toEqual({
      name: null,
      email: null,
      displayName: null,
      initial: "B",
      avatarUrl: null,
    });
  });
});

describe("isGenericClientLabel", () => {
  it("treats missing, blank, and app-name labels as generic", () => {
    expect(isGenericClientLabel(undefined)).toBe(true);
    expect(isGenericClientLabel(null)).toBe(true);
    expect(isGenericClientLabel("")).toBe(true);
    expect(isGenericClientLabel("   ")).toBe(true);
    expect(isGenericClientLabel("Bottega Mobile")).toBe(true);
    expect(isGenericClientLabel("  bottega mobile ")).toBe(true);
    expect(isGenericClientLabel("T3 Code Mobile")).toBe(true);
    expect(isGenericClientLabel("t3 code mobile")).toBe(true);
  });

  it("keeps real device names", () => {
    expect(isGenericClientLabel("Pixel 9")).toBe(false);
    expect(isGenericClientLabel("iPhone 16 Pro")).toBe(false);
    expect(isGenericClientLabel("Bottega Desktop")).toBe(false);
  });
});

describe("genericConnectDeviceName", () => {
  it("names iOS and iPadOS devices after the product line", () => {
    expect(genericConnectDeviceName("phone", "iOS")).toBe("iphone");
    expect(genericConnectDeviceName("phone", "ipados")).toBe("iphone");
    expect(genericConnectDeviceName("tablet", "iPadOS")).toBe("ipad");
    expect(genericConnectDeviceName("tablet", " ios ")).toBe("ipad");
  });

  it("names Android devices generically per role", () => {
    expect(genericConnectDeviceName("phone", "Android")).toBe("android-phone");
    expect(genericConnectDeviceName("tablet", "android")).toBe("android-tablet");
  });

  it("falls back to the bare role when the OS is missing or unknown", () => {
    expect(genericConnectDeviceName("phone", undefined)).toBe("phone");
    expect(genericConnectDeviceName("phone", null)).toBe("phone");
    expect(genericConnectDeviceName("tablet", "")).toBe("tablet");
    expect(genericConnectDeviceName("phone", "windows")).toBe("phone");
  });
});

describe("resolveConnectPeerAccess", () => {
  const rules = {
    blockedConnectPeers: [] as ReadonlyArray<string>,
    disconnectedConnectDevices: [] as ReadonlyArray<{ readonly key: string }>,
    signedOutConnectDevices: [] as ReadonlyArray<{
      readonly key: string;
      readonly signInId?: string | undefined;
    }>,
  };

  it("allows a peer under empty rules", () => {
    expect(resolveConnectPeerAccess(rules, { proofKeyThumbprint: "jkt-1" })).toBe("allowed");
  });

  it("refuses a blocked key with a disconnected card even with a new sign-in id", () => {
    const blocked = {
      ...rules,
      blockedConnectPeers: ["jkt-1"],
      disconnectedConnectDevices: [{ key: "jkt-1" }],
    };
    expect(resolveConnectPeerAccess(blocked, { proofKeyThumbprint: "jkt-1" })).toBe("disconnected");
    expect(
      resolveConnectPeerAccess(blocked, { proofKeyThumbprint: "jkt-1", signInId: "new" }),
    ).toBe("disconnected");
    expect(isConnectPeerDisconnected(blocked, { proofKeyThumbprint: "jkt-1" })).toBe(true);
  });

  it("refuses a peer whose environmentId is blocked without any card", () => {
    const blocked = { ...rules, blockedConnectPeers: ["env-1"] };
    expect(
      resolveConnectPeerAccess(blocked, {
        proofKeyThumbprint: "jkt-1",
        environmentId: "env-1",
      }),
    ).toBe("disconnected");
  });

  it("refuses a signed-out device presenting the same or no sign-in id and allows a new one", () => {
    const signedOut = {
      ...rules,
      signedOutConnectDevices: [{ key: "jkt-1", signInId: "a" }],
    };
    expect(
      resolveConnectPeerAccess(signedOut, { proofKeyThumbprint: "jkt-1", signInId: "a" }),
    ).toBe("signed-out");
    expect(resolveConnectPeerAccess(signedOut, { proofKeyThumbprint: "jkt-1" })).toBe("signed-out");
    expect(
      resolveConnectPeerAccess(signedOut, { proofKeyThumbprint: "jkt-1", signInId: "b" }),
    ).toBe("allowed");
  });

  it("refuses an id-less signed-out entry whatever the device presents", () => {
    const signedOut = { ...rules, signedOutConnectDevices: [{ key: "jkt-1" }] };
    expect(resolveConnectPeerAccess(signedOut, { proofKeyThumbprint: "jkt-1" })).toBe("signed-out");
    expect(
      resolveConnectPeerAccess(signedOut, { proofKeyThumbprint: "jkt-1", signInId: "b" }),
    ).toBe("signed-out");
  });

  it("treats a legacy blocked key without a card as an id-less sign-out", () => {
    const legacy = { ...rules, blockedConnectPeers: ["jkt-1"] };
    expect(resolveConnectPeerAccess(legacy, { proofKeyThumbprint: "jkt-1" })).toBe("signed-out");
    expect(resolveConnectPeerAccess(legacy, { proofKeyThumbprint: "jkt-1", signInId: "b" })).toBe(
      "signed-out",
    );
  });

  it("lets a remembered disconnect win over a signed-out entry", () => {
    const both = {
      ...rules,
      blockedConnectPeers: ["jkt-1"],
      disconnectedConnectDevices: [{ key: "jkt-1" }],
      signedOutConnectDevices: [{ key: "jkt-1", signInId: "a" }],
    };
    expect(resolveConnectPeerAccess(both, { proofKeyThumbprint: "jkt-1", signInId: "b" })).toBe(
      "disconnected",
    );
  });
});

describe("adoptSignedOutSignInId", () => {
  const base = {
    blockedConnectPeers: [] as ReadonlyArray<string>,
    disconnectedConnectDevices: [] as ReadonlyArray<{ readonly key: string }>,
    signedOutConnectDevices: [] as ReadonlyArray<{
      readonly key: string;
      readonly signInId?: string | undefined;
    }>,
  };

  it("adopts the first presented sign-in id into an id-less recorded entry", () => {
    const rules = { ...base, signedOutConnectDevices: [{ key: "jkt-1" }] };
    const next = adoptSignedOutSignInId(rules, { proofKeyThumbprint: "jkt-1", signInId: "a" });
    expect(next).toEqual([{ key: "jkt-1", signInId: "a" }]);
    // After adopting "a": peer "a" stays refused, only a different id is let in.
    const adopted = { ...rules, signedOutConnectDevices: next ?? [] };
    expect(resolveConnectPeerAccess(adopted, { proofKeyThumbprint: "jkt-1", signInId: "a" })).toBe(
      "signed-out",
    );
    expect(resolveConnectPeerAccess(adopted, { proofKeyThumbprint: "jkt-1", signInId: "b" })).toBe(
      "allowed",
    );
  });

  it("adds an entry for a legacy blocked key without a card", () => {
    const legacy = { ...base, blockedConnectPeers: ["jkt-1"] };
    expect(adoptSignedOutSignInId(legacy, { proofKeyThumbprint: "jkt-1", signInId: "a" })).toEqual([
      { key: "jkt-1", signInId: "a" },
    ]);
  });

  it("returns null when nothing changes", () => {
    const withId = { ...base, signedOutConnectDevices: [{ key: "jkt-1", signInId: "a" }] };
    expect(
      adoptSignedOutSignInId(withId, { proofKeyThumbprint: "jkt-1", signInId: "b" }),
    ).toBeNull();
    const idless = { ...base, signedOutConnectDevices: [{ key: "jkt-1" }] };
    expect(adoptSignedOutSignInId(idless, { proofKeyThumbprint: "jkt-1" })).toBeNull();
    const disconnected = {
      ...base,
      blockedConnectPeers: ["jkt-1"],
      disconnectedConnectDevices: [{ key: "jkt-1" }],
    };
    expect(
      adoptSignedOutSignInId(disconnected, { proofKeyThumbprint: "jkt-1", signInId: "a" }),
    ).toBeNull();
  });

  it("migrates legacy blocked keys out of blockedConnectPeers on adoption and clears once re-signed in", () => {
    const legacy = { ...base, blockedConnectPeers: ["jkt-1", "jkt-keep"] };
    const migrated = adoptSignedOutConnectRules(legacy, {
      proofKeyThumbprint: "jkt-1",
      signInId: "a",
    });
    expect(migrated).toEqual({
      blockedConnectPeers: ["jkt-keep"],
      signedOutConnectDevices: [{ key: "jkt-1", signInId: "a" }],
    });
    const afterAdopt = { ...base, ...migrated! };
    // Still refused for the same sign-in id, so nothing clears yet.
    expect(
      clearSignedOutConnectPeer(afterAdopt, { proofKeyThumbprint: "jkt-1", signInId: "a" }),
    ).toBeNull();
    // Allowed for a new sign-in id -> obsolete sign-out record is cleared when it still matches.
    const superseded = findSupersededSignedOutRule(afterAdopt, {
      proofKeyThumbprint: "jkt-1",
      signInId: "b",
    });
    expect(superseded).toEqual({ key: "jkt-1", signInId: "a" });
    expect(
      clearSignedOutConnectPeer(
        afterAdopt,
        { proofKeyThumbprint: "jkt-1", signInId: "b" },
        superseded!,
      ),
    ).toEqual({
      blockedConnectPeers: ["jkt-keep"],
      signedOutConnectDevices: [],
    });
    // If another sign-out replaced the rule with a newer sign-in id before cleanup runs,
    // the older exchange must leave the replacement intact.
    const replacedByNewerSignOut = {
      ...base,
      signedOutConnectDevices: [{ key: "jkt-1", signInId: "c" }],
    };
    expect(
      clearSignedOutConnectPeer(
        replacedByNewerSignOut,
        { proofKeyThumbprint: "jkt-1", signInId: "b" },
        superseded!,
      ),
    ).toBeNull();
    // A disconnected peer is never cleared even with a fresh sign-in id.
    const disconnected = {
      ...base,
      blockedConnectPeers: ["jkt-1"],
      disconnectedConnectDevices: [{ key: "jkt-1" }],
      signedOutConnectDevices: [{ key: "jkt-1", signInId: "a" }],
    };
    expect(
      clearSignedOutConnectPeer(disconnected, { proofKeyThumbprint: "jkt-1", signInId: "b" }),
    ).toBeNull();
  });
});
