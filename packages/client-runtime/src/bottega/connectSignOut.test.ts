/**
 * [INPUT]: Synthetic Clerk FAPI clients, host candidates, and host/relay sign-out callbacks.
 * [OUTPUT]: Unit tests for uncached Clerk session revocation, same-account host filtering, and cross-host sign-out orchestration.
 * [POS]: Regression tests for connectSignOut.ts across web, desktop, and mobile.
 * [PROTOCOL]: Update this header when making changes.
 */

import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { connectSignInId } from "@t3tools/shared/bottega/connectSignIn";
import { describe, expect, it, vi } from "vite-plus/test";

import {
  revokeClerkSignInSession,
  selectSameAccountConnectHosts,
  signOutConnectDeviceAcrossHosts,
  type ClerkFapiClientLike,
} from "./connectSignOut.ts";

describe("revokeClerkSignInSession", () => {
  it("queries live active sessions each call without caching, skips current session, and distinguishes already_ended from failure", async () => {
    const activeSessionsByCall = [
      [{ id: "sess_current" }, { id: "sess_phone_1" }],
      [{ id: "sess_current" }, { id: "sess_phone_2" }],
      [{ id: "sess_current" }],
    ];
    let getCount = 0;
    const revokedPaths: string[] = [];
    const fapiClient: ClerkFapiClientLike = {
      request: vi.fn(async ({ method, path }) => {
        if (method === "GET" && path === "/me/sessions/active") {
          const payload = activeSessionsByCall[getCount++] ?? [];
          return { ok: true, status: 200, payload };
        }
        revokedPaths.push(path);
        return { ok: true, status: 200, payload: {} };
      }),
    };
    const clerk = {
      session: { id: "sess_current" },
      getFapiClient: () => fapiClient,
    };

    // First sign-out revokes sess_phone_1.
    expect(
      await revokeClerkSignInSession({
        clerk,
        signedIn: true,
        targetSignInId: connectSignInId("sess_phone_1"),
      }),
    ).toBe("revoked");
    // Device signs in again later -> next sign-out fetches live sessions and revokes sess_phone_2.
    expect(
      await revokeClerkSignInSession({
        clerk,
        signedIn: true,
        targetSignInId: connectSignInId("sess_phone_2"),
      }),
    ).toBe("revoked");
    // Already ended session returns already_ended (not failed).
    expect(
      await revokeClerkSignInSession({
        clerk,
        signedIn: true,
        targetSignInId: connectSignInId("sess_phone_2"),
      }),
    ).toBe("already_ended");
    expect(revokedPaths).toEqual([
      "/me/sessions/sess_phone_1/revoke",
      "/me/sessions/sess_phone_2/revoke",
    ]);

    // Never revokes current session.
    expect(
      await revokeClerkSignInSession({
        clerk,
        signedIn: true,
        targetSignInId: connectSignInId("sess_current"),
      }),
    ).toBe("already_ended");

    // Also works through @clerk/react / @clerk/electron / @clerk/expo's IsomorphicClerk wrapper,
    // which exposes the loaded Clerk instance on `.clerkjs` rather than top-level `getFapiClient()`.
    const wrapperRequests: Array<{ method: string; path: string }> = [];
    const isomorphicWrapper = {
      session: { id: "sess_current" },
      clerkjs: {
        getFapiClient: () => ({
          request: vi.fn(async ({ method, path }) => {
            wrapperRequests.push({ method, path });
            if (method === "GET") {
              return { ok: true, status: 200, payload: [{ id: "sess_phone_3" }] };
            }
            return { ok: true, status: 200, payload: {} };
          }),
        }),
      },
    };
    expect(
      await revokeClerkSignInSession({
        clerk: isomorphicWrapper,
        signedIn: true,
        targetSignInId: connectSignInId("sess_phone_3"),
      }),
    ).toBe("revoked");
    expect(wrapperRequests).toEqual([
      { method: "GET", path: "/me/sessions/active" },
      { method: "POST", path: "/me/sessions/sess_phone_3/revoke" },
    ]);

    // HTTP failure on lookup or revoke reports failed.
    const failingClerk = {
      session: { id: "sess_current" },
      getFapiClient: () => ({
        request: vi.fn(async () => ({ ok: false, status: 503, payload: null })),
      }),
    };
    expect(
      await revokeClerkSignInSession({
        clerk: failingClerk,
        signedIn: true,
        targetSignInId: connectSignInId("sess_phone_1"),
      }),
    ).toBe("failed");
  });
});

describe("selectSameAccountConnectHosts", () => {
  it("selects only connected writable same-account Connect hosts and excludes target, direct-only, and SSH-only hosts", () => {
    const targetId = EnvironmentId.make("env-target");
    const primaryId = EnvironmentId.make("env-primary");
    const miniId = EnvironmentId.make("env-mini");
    const directOnlyId = EnvironmentId.make("env-direct");
    const offlineId = EnvironmentId.make("env-offline");
    const readOnlyId = EnvironmentId.make("env-readonly");

    const selected = selectSameAccountConnectHosts({
      targetEnvironmentId: targetId,
      candidates: [
        {
          environmentId: targetId,
          label: "Target",
          isConnected: true,
          isSameAccountConnect: true,
          canWriteAccessAndSettings: true,
          host: "target",
        },
        {
          environmentId: primaryId,
          label: "Primary",
          isConnected: true,
          isSameAccountConnect: true,
          canWriteAccessAndSettings: true,
          host: "primary",
        },
        {
          environmentId: miniId,
          label: "Mac mini",
          isConnected: true,
          isSameAccountConnect: true,
          canWriteAccessAndSettings: true,
          host: "mini",
        },
        {
          environmentId: directOnlyId,
          label: "SSH Box",
          isConnected: true,
          isSameAccountConnect: false,
          canWriteAccessAndSettings: true,
          host: "direct",
        },
        {
          environmentId: offlineId,
          label: "Offline",
          isConnected: false,
          isSameAccountConnect: true,
          canWriteAccessAndSettings: true,
          host: "offline",
        },
        {
          environmentId: readOnlyId,
          label: "ReadOnly",
          isConnected: true,
          isSameAccountConnect: true,
          canWriteAccessAndSettings: false,
          host: "readonly",
        },
      ],
    });

    expect(selected.map((entry) => entry.host)).toEqual(["primary", "mini"]);
  });
});

describe("signOutConnectDeviceAcrossHosts", () => {
  it("resolves missing identity from peer hosts, mirrors it to remaining hosts, revokes Clerk, and reports incomplete hosts", async () => {
    const primaryId = EnvironmentId.make("env-primary");
    const miniId = EnvironmentId.make("env-mini");
    const targetId = EnvironmentId.make("env-target");
    const calls: Array<{ host: string; payload: unknown }> = [];
    const revokedSignIns: string[] = [];

    const summary = await signOutConnectDeviceAcrossHosts({
      target: { environmentId: targetId },
      hosts: [
        { environmentId: primaryId, label: "MacBook Pro", host: "primary" },
        { environmentId: miniId, label: "Mac mini", host: "mini" },
      ],
      signOutOnHost: async (host, payload) => {
        calls.push({ host, payload });
        if (host === "mini") {
          return {
            ok: true,
            result: {
              revoked: true,
              resolvedProofKeyThumbprint: "jkt-target",
              resolvedSignInId: "signin-target",
            },
          };
        }
        return { ok: true, result: { revoked: false } };
      },
      revokeClerkSignIn: async (signInId) => {
        revokedSignIns.push(signInId);
        return "revoked";
      },
      deregisterRelay: async () => true,
      removeLocalEnvironment: async () => {},
    });

    expect(summary).toEqual({
      ok: true,
      clerkStatus: "revoked",
      identityUnresolved: false,
      relayFailed: false,
      failedHosts: [],
      outdatedHosts: [],
      resolvedProofKeyThumbprint: "jkt-target",
      resolvedSignInId: "signin-target",
    });
    expect(revokedSignIns).toEqual(["signin-target"]);
    // Pass 1 hit both hosts; pass 2 mirrored discovered proof key + signInId back to primary only.
    expect(calls).toEqual([
      { host: "primary", payload: { environmentId: targetId } },
      { host: "mini", payload: { environmentId: targetId } },
      {
        host: "primary",
        payload: {
          environmentId: targetId,
          proofKeyThumbprint: "jkt-target",
          signInId: "signin-target",
        },
      },
    ]);

    // Reports incomplete hosts and failed Clerk revocations and keeps the device available
    // (skipping relay deregistration and local removal) so the user can retry.
    const deregisterOnFailure = vi.fn(async () => true);
    const removeOnFailure = vi.fn(async () => {});
    const partial = await signOutConnectDeviceAcrossHosts({
      target: { proofKeyThumbprint: "jkt-phone", signInId: "signin-phone" },
      hosts: [
        { environmentId: primaryId, label: "MacBook Pro", host: "primary" },
        { environmentId: miniId, label: "Mac mini", host: "mini" },
      ],
      signOutOnHost: async (host) => ({ ok: host === "primary" }),
      revokeClerkSignIn: async () => "failed",
      deregisterRelay: deregisterOnFailure,
      removeLocalEnvironment: removeOnFailure,
    });
    expect(partial).toEqual({
      ok: false,
      clerkStatus: "failed",
      identityUnresolved: false,
      relayFailed: false,
      failedHosts: ["Mac mini"],
      outdatedHosts: [],
      resolvedProofKeyThumbprint: "jkt-phone",
      resolvedSignInId: "signin-phone",
    });
    expect(deregisterOnFailure).not.toHaveBeenCalled();
    expect(removeOnFailure).not.toHaveBeenCalled();
  });

  it("reports outdated hosts and unresolved identities without removing the device from Connect", async () => {
    const primaryId = EnvironmentId.make("env-primary");
    const oldHostId = EnvironmentId.make("env-old");
    const targetId = EnvironmentId.make("env-unknown-computer");

    // Older host returning updateRequired keeps the device visible for retry and lists outdatedHosts.
    const deregisterOutdated = vi.fn(async () => true);
    const removeOutdated = vi.fn(async () => {});
    const outdatedSummary = await signOutConnectDeviceAcrossHosts({
      target: { proofKeyThumbprint: "jkt-phone", signInId: "signin-phone" },
      hosts: [
        { environmentId: primaryId, label: "MacBook Pro", host: "primary" },
        { environmentId: oldHostId, label: "Old Mac", host: "old" },
      ],
      signOutOnHost: async (host) =>
        host === "old" ? { ok: false, updateRequired: true } : { ok: true },
      revokeClerkSignIn: async () => "revoked",
      deregisterRelay: deregisterOutdated,
      removeLocalEnvironment: removeOutdated,
    });
    expect(outdatedSummary).toEqual({
      ok: false,
      clerkStatus: "revoked",
      identityUnresolved: false,
      relayFailed: false,
      failedHosts: [],
      outdatedHosts: ["Old Mac"],
      resolvedProofKeyThumbprint: "jkt-phone",
      resolvedSignInId: "signin-phone",
    });
    expect(deregisterOutdated).not.toHaveBeenCalled();
    expect(removeOutdated).not.toHaveBeenCalled();

    // Environment-ID-only sign-out when no eligible peer knows the target's identity reports
    // identityUnresolved and skips Clerk, relay deregistration, and local removal.
    const revokeClerk = vi.fn(async () => "revoked" as const);
    const deregisterUnresolved = vi.fn(async () => true);
    const removeUnresolved = vi.fn(async () => {});
    const unresolvedSummary = await signOutConnectDeviceAcrossHosts({
      target: { environmentId: targetId },
      hosts: [{ environmentId: primaryId, label: "MacBook Pro", host: "primary" }],
      signOutOnHost: async () => ({ ok: true, result: { revoked: false } }),
      revokeClerkSignIn: revokeClerk,
      deregisterRelay: deregisterUnresolved,
      removeLocalEnvironment: removeUnresolved,
    });
    expect(unresolvedSummary).toEqual({
      ok: false,
      clerkStatus: "skipped",
      identityUnresolved: true,
      relayFailed: false,
      failedHosts: [],
      outdatedHosts: [],
      resolvedProofKeyThumbprint: null,
      resolvedSignInId: null,
    });
    expect(revokeClerk).not.toHaveBeenCalled();
    expect(deregisterUnresolved).not.toHaveBeenCalled();
    expect(removeUnresolved).not.toHaveBeenCalled();
  });
});
