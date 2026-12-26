/**
 * [INPUT]: Synthetic Clerk FAPI clients, host candidates, and host/relay sign-out callbacks.
 * [OUTPUT]: Unit tests for uncached Clerk session revocation, same-account host filtering, and cross-host sign-out orchestration.
 * [POS]: Regression tests for connectSignOut.ts across web, desktop, and mobile.
 * [PROTOCOL]: Update this header when making changes.
 */

import type {
  ConnectRevocationSubmission,
  ConnectRevocationProgress,
} from "@t3tools/contracts/bottega";
import * as DateTime from "effect/DateTime";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { connectSignInId } from "@t3tools/shared/bottega/connectSignIn";
import { describe, expect, it, vi } from "vite-plus/test";

import {
  revokeClerkSignInSession,
  selectSameAccountConnectHosts,
  makeConnectSignOutQueue,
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
  it("keeps offline and read-only computers in scope, excluding the target and independent routes", () => {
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

    expect(selected.map((entry) => entry.host)).toEqual(["primary", "mini", "offline", "readonly"]);
  });
});

describe("Connect sign-out delivery", () => {
  const mini = EnvironmentId.make("mini");
  const laptop = EnvironmentId.make("laptop");
  const target = { proofKeyThumbprint: "phone", signInId: "old" };
  const host = (environmentId: EnvironmentId) => ({
    environmentId,
    label: environmentId,
    isConnected: true,
    isSameAccountConnect: true,
    canWriteAccessAndSettings: true,
    host: environmentId,
    snapshot: { connectRevocationVersion: 1 as const, clientSessions: [], pairingLinks: [] },
  });
  const receipt = {
    userId: "owner",
    version: 1,
    complete: true as const,
    unverifiedHosts: [],
    pending: [],
    count: 0,
  };
  const make = () => {
    const data = new Map<string, string>();
    const storage = {
      read: (id: string) => data.get(id) ?? null,
      write: (id: string, value: string) => data.set(id, value),
    };
    const run = () => makeConnectSignOutQueue(storage);
    const session = {
      userId: "owner",
      submit: vi.fn(
        async (_request: ConnectRevocationSubmission): Promise<ConnectRevocationProgress> =>
          receipt,
      ),
      revoke: vi.fn(async () => "revoked" as const),
      remove: vi.fn(async () => {}),
    };
    const queue = run();
    queue.activate(session);
    return { data, session, queue, run };
  };

  it("does not claim success without a complete relay receipt, even after every reachable host succeeds", async () => {
    const { session, queue } = make();
    session.submit.mockRejectedValueOnce(new Error("offline"));
    const apply = vi.fn(async () => true);
    const result = await queue.start({ userId: "owner", target, hosts: [host(laptop)], apply });
    expect(result?.delivery).toBe("unsent");
    expect(apply).toHaveBeenCalledWith(laptop, target);
    expect(session.revoke).toHaveBeenCalledWith("old");
    expect(queue.pending()).toHaveLength(1);
  });

  it("retries only under the original account after restarting, and never repeats a confirmed step", async () => {
    const { session, queue, run, data } = make();
    session.submit.mockRejectedValueOnce(new Error("offline"));
    await queue.start({ userId: "owner", target, hosts: [] });
    expect([...data.values()].join("")).not.toContain("Bearer");
    const next = run();
    next.activate({ ...session, userId: "other" });
    await next.retry();
    expect(next.pending()).toEqual([]);
    expect(session.submit).toHaveBeenCalledTimes(1);
    next.activate(session);
    session.submit.mockResolvedValueOnce({
      ...receipt,
      count: 1,
      pending: [{ environmentId: mini, status: "pending" }],
    });
    await Promise.all([next.retry(), next.retry()]);
    expect(session.submit).toHaveBeenCalledTimes(2);
    expect(next.pending()[0]?.hosts).toEqual([{ environmentId: mini, status: "pending" }]);
    await next.retry();
    expect(next.pending()).toEqual([]);
    expect(session.revoke).toHaveBeenCalledTimes(1);
  });

  it("retains an ended local login until the account cleanup actually succeeds", async () => {
    const { session, queue } = make();
    await queue.start({ userId: session.userId, target, hosts: [], own: true });
    queue.ended(session.userId, target.signInId);
    expect(queue.pending()).toHaveLength(1);
    queue.cleaned(session.userId, false);
    expect(queue.pending()[0]?.cleanup).toBe("account-failed");
    await queue.retry();
    expect(queue.pending()).toHaveLength(1);
    queue.cleaned(session.userId, true);
    expect(queue.pending()).toEqual([]);
  });

  it("keeps failures, offline, read-only and older hosts separate, and never sends an unsafe request", async () => {
    const { session, queue } = make();
    const ids = [mini, laptop, EnvironmentId.make("old"), EnvironmentId.make("failure")];
    const hosts = ids.map(host);
    const apply = vi.fn(async () => false);
    session.submit.mockResolvedValueOnce({
      ...receipt,
      count: ids.length,
      pending: ids.map((environmentId) => ({ environmentId, status: "pending" })),
    });
    await queue.start({
      userId: "owner",
      target,
      apply,
      hosts: [
        { ...hosts[0]!, isConnected: false },
        { ...hosts[1]!, canWriteAccessAndSettings: false },
        { ...hosts[2]!, snapshot: { clientSessions: [], pairingLinks: [] } },
        hosts[3]!,
      ],
    });
    expect(queue.pending()[0]?.hosts.map((h) => h.status)).toEqual([
      "offline",
      "permission",
      "outdated",
      "failed",
    ]);
    expect(apply).toHaveBeenCalledTimes(1);
    expect(apply).toHaveBeenCalledWith(ids[3], target);
  });

  it("uses read-only evidence to resolve a single login and refuses to guess between two", async () => {
    const { session, queue } = make();
    const candidate = (signInId: string) => ({
      ...host(laptop),
      snapshot: {
        ...host(laptop).snapshot,
        connectDevices: [
          {
            proofKeyThumbprint: "phone",
            client: { environmentId: mini, signInId, deviceType: "desktop" as const },
            verificationCode: "1234",
            approvedAt: DateTime.makeUnsafe(0),
          },
        ],
      },
    });
    const first = candidate("old");
    const second = { ...candidate("new"), environmentId: EnvironmentId.make("third") };
    await queue.start({ userId: "owner", target: { environmentId: mini }, hosts: [first, second] });
    expect(session.submit).not.toHaveBeenCalled();
    expect(session.revoke).not.toHaveBeenCalled();
    expect(queue.pending()[0]?.delivery).toBe("unverified");
    await queue.retry({ userId: "owner", hosts: [first, second] });
    await queue.retry({ userId: "other", hosts: [first] });
    expect(session.submit).not.toHaveBeenCalled();
    await queue.retry({ userId: "owner", hosts: [first] });
    expect(session.submit).toHaveBeenCalledWith(
      expect.objectContaining({ target: { ...target, environmentId: mini } }),
    );
    expect(session.revoke).toHaveBeenCalledWith("old");
    expect(queue.pending()).toEqual([]);

    // An incoming phone has a key but no environment of its own.
    const phone = { userId: "owner", target: { proofKeyThumbprint: "phone" }, hosts: [] };
    const evidence = {
      ...first,
      environmentId: EnvironmentId.make("third"),
      snapshot: {
        ...first.snapshot,
        connectDevices: first.snapshot.connectDevices.map((device) => ({
          ...device,
          client: { deviceType: "mobile" as const, signInId: "mobile-login" },
        })),
      },
    };
    await queue.start(phone);
    await queue.retry({ userId: "owner", hosts: [first, evidence] });
    expect(queue.pending()).toHaveLength(1);
    await queue.retry({ userId: "owner", hosts: [evidence] });
    expect(session.revoke).toHaveBeenCalledWith("mobile-login");
    expect(queue.pending()).toEqual([]);
    await queue.start(phone);
    await queue.start({
      ...phone,
      target: { ...phone.target, signInId: "mobile-login" },
      hosts: [evidence],
    });
    expect(queue.pending()).toEqual([]);
  });

  it("retains an expected host that is missing from the relay inventory", async () => {
    const { session, queue } = make();
    session.submit.mockResolvedValueOnce({ ...receipt, unverifiedHosts: [mini] });
    const job = await queue.start({ userId: "owner", target, hosts: [host(mini)] });
    expect(session.submit).toHaveBeenCalledWith(expect.objectContaining({ expectedHosts: [mini] }));
    expect(job?.delivery).toBe("unverified");
    expect(job?.hosts.map((h) => h.environmentId)).toEqual([mini]);
  });

  it("preserves an incomplete relay removal or local cleanup without removing a replacement", async () => {
    const { session, queue } = make();
    session.submit
      .mockResolvedValueOnce({ ...receipt, linkStatus: "failed" })
      .mockResolvedValueOnce({ ...receipt, linkStatus: "removed" })
      .mockRejectedValueOnce(new Error("network unavailable"))
      .mockResolvedValueOnce({ ...receipt, linkStatus: "replaced" });
    const request = {
      userId: "owner",
      target: { ...target, environmentId: mini },
      hosts: [],
      removeLink: true,
    };
    await queue.start(request);
    expect(session.remove).not.toHaveBeenCalled();
    expect(queue.pending()[0]?.link).toBe("failed");
    session.remove.mockRejectedValueOnce(new Error("disk full"));
    await queue.retry();
    expect(queue.pending()[0]?.cleanup).toBe("failed");
    await queue.retry();
    expect(queue.pending()[0]?.cleanup).toBe("failed");
    await queue.retry();
    expect(session.remove).toHaveBeenCalledTimes(1);
    expect(queue.pending()).toEqual([]);
  });

  it("rejects an incomplete response, a wrong account and a result received after switching accounts", async () => {
    const { session, queue } = make();
    session.submit
      .mockResolvedValueOnce({ ...receipt, count: 1 })
      .mockResolvedValueOnce({ ...receipt, userId: "other" });
    await queue.start({ userId: "owner", target, hosts: [] });
    expect(queue.pending()[0]?.delivery).toBe("unverified");
    await queue.retry();
    expect(queue.pending()).toHaveLength(1);
    const inFlight = Promise.withResolvers<ConnectRevocationProgress>();
    session.submit.mockReturnValueOnce(inFlight.promise);
    const attempt = queue.retry();
    queue.activate({ ...session, userId: "other" });
    inFlight.resolve(receipt);
    await attempt;
    expect(queue.pending()).toEqual([]);
    queue.activate(session);
    expect(queue.pending()).toHaveLength(1);
  });
});
