/**
 * [INPUT]: Shared Connect auto-connection, pair direction, display name, and copy rules.
 * [OUTPUT]: Unit tests for Connect rules shared across web, desktop, and mobile.
 * [POS]: Regression tests for @t3tools/shared/bottega/connect.
 * [PROTOCOL]: Update this header when making changes.
 */

import { EnvironmentId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  addRememberedId,
  availableDirectionsForRole,
  findForbiddenConnectTerms,
  isConnectPeerBlocked,
  isDirectionDisabled,
  removeDisconnectedDevice,
  removeRememberedId,
  resolveConnectAccountIdentity,
  resolveConnectDirection,
  selectAutoConnectRelayEnvironments,
  shouldDefaultToListView,
  splitHostDisplayName,
  upsertDisconnectedDevice,
} from "./connect.ts";

const env = (id: string) => EnvironmentId.make(id);

describe("selectAutoConnectRelayEnvironments", () => {
  const discovered = [
    { environmentId: env("self"), label: "MacBook Pro", online: true, compatible: true },
    { environmentId: env("mini"), label: "Mac mini", online: true, compatible: true },
    { environmentId: env("imac"), label: "Office iMac", online: true, compatible: true },
    { environmentId: env("offline"), label: "dev-box", online: false, compatible: true },
    { environmentId: env("old"), label: "Old Box", online: true, compatible: false },
  ];

  it("auto-connects all online compatible computers except local host", () => {
    const selected = selectAutoConnectRelayEnvironments({
      discovered,
      localEnvironmentId: env("self"),
      registeredEnvironmentIds: new Set(),
      disconnectedEnvironmentIds: new Set(),
    });
    expect(selected.map((entry) => entry.environmentId)).toEqual([env("mini"), env("imac")]);
  });

  it("keeps remembered disconnects and already-registered disabled entries disconnected", () => {
    const selected = selectAutoConnectRelayEnvironments({
      discovered,
      localEnvironmentId: env("self"),
      registeredEnvironmentIds: new Set([env("mini")]),
      disconnectedEnvironmentIds: new Set([env("imac")]),
    });
    expect(selected).toEqual([]);
  });

  it("connects all compatible online computers on mobile when localEnvironmentId is null", () => {
    const selected = selectAutoConnectRelayEnvironments({
      discovered,
      localEnvironmentId: null,
      registeredEnvironmentIds: new Set(),
      disconnectedEnvironmentIds: new Set(),
    });
    expect(selected.map((entry) => entry.environmentId)).toEqual([
      env("self"),
      env("mini"),
      env("imac"),
    ]);
  });
});

describe("pair direction rules", () => {
  it("returns 4 options for computers, 2 for phones/tablets, and 2 for headless servers", () => {
    expect(availableDirectionsForRole("computer")).toEqual([
      "both",
      "outgoing",
      "incoming",
      "disconnected",
    ]);
    expect(availableDirectionsForRole("phone")).toEqual(["incoming", "disconnected"]);
    expect(availableDirectionsForRole("tablet")).toEqual(["incoming", "disconnected"]);
    expect(availableDirectionsForRole("server")).toEqual(["outgoing", "disconnected"]);
    expect(availableDirectionsForRole("host")).toEqual([]);
  });

  it("disables incoming options when host is controller-only", () => {
    expect(isDirectionDisabled("both", true)).toBe(true);
    expect(isDirectionDisabled("incoming", true)).toBe(true);
    expect(isDirectionDisabled("outgoing", true)).toBe(false);
    expect(isDirectionDisabled("disconnected", true)).toBe(false);
    expect(isDirectionDisabled("both", false)).toBe(false);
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
    expect(findForbiddenConnectTerms("Sign in to Bottega Connect relay")).toEqual([
      "bottega connect",
      "relay",
    ]);
  });

  it("prefers profile name or username over email and exposes OAuth avatars", () => {
    expect(
      resolveConnectAccountIdentity({
        fullName: "  Jimmy Wong  ",
        username: "thinkingjimmy",
        primaryEmailAddress: { emailAddress: "hellojimmywong@gmail.com" },
        hasImage: true,
        imageUrl: " https://img.clerk.com/jimmy.png ",
      }),
    ).toEqual({
      name: "Jimmy Wong",
      email: "hellojimmywong@gmail.com",
      displayName: "Jimmy Wong",
      initial: "J",
      avatarUrl: "https://img.clerk.com/jimmy.png",
    });

    expect(
      resolveConnectAccountIdentity({
        fullName: "   ",
        firstName: "Jimmy",
        lastName: "Wong",
        primaryEmailAddress: { emailAddress: "hellojimmywong@gmail.com" },
        hasImage: false,
        imageUrl: "https://img.clerk.com/default.png",
      }),
    ).toEqual({
      name: "Jimmy Wong",
      email: "hellojimmywong@gmail.com",
      displayName: "Jimmy Wong",
      initial: "J",
      avatarUrl: null,
    });

    expect(
      resolveConnectAccountIdentity({
        username: "thinkingjimmy",
        primaryEmailAddress: { emailAddress: "hellojimmywong@gmail.com" },
        hasImage: false,
        imageUrl: "https://img.clerk.com/default.png",
      }),
    ).toEqual({
      name: "thinkingjimmy",
      email: "hellojimmywong@gmail.com",
      displayName: "thinkingjimmy",
      initial: "T",
      avatarUrl: null,
    });

    expect(
      resolveConnectAccountIdentity({
        primaryEmailAddress: { emailAddress: "hellojimmywong@gmail.com" },
        hasImage: false,
      }),
    ).toEqual({
      name: null,
      email: "hellojimmywong@gmail.com",
      displayName: "hellojimmywong@gmail.com",
      initial: "H",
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
