/**
 * [INPUT]: Independent access snapshots, delayed receipts and a simulated host command.
 * [OUTPUT]: Cross-client login notification, fallback and stale action coverage.
 * [POS]: Shared desktop, web and mobile behavior independent of presentation.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { AuthConnectDevice } from "@t3tools/contracts/auth";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ConnectNoticeRequest, ConnectNoticeResult } from "@t3tools/contracts/bottega";
import * as DateTime from "effect/DateTime";
import { describe, expect, it, vi } from "vite-plus/test";

import { createDeviceNotices } from "./connectDeviceNotices.ts";

const device = (
  eventId: string,
  occurredAt = 500,
  key = "phone",
  signInId = "login",
): AuthConnectDevice => ({
  proofKeyThumbprint: key,
  verificationCode: "ABCD-EFGH",
  approvedAt: DateTime.makeUnsafe(occurredAt),
  client: { label: "Same phone", deviceType: "mobile", signInId },
  notice: { eventId, occurredAt, verified: true, approved: false, reauthorized: false },
});
const host = (devices: AuthConnectDevice[], id = "one") => ({
  environmentId: EnvironmentId.make(id),
  label: id,
  devices,
  ownKey: "self",
});
const reply = (eventId: string, status: ConnectNoticeResult["status"]): ConnectNoticeResult => ({
  eventId,
  status,
  canConfirm: status === "unread",
});
const inspect = async ({ eventId, action }: ConnectNoticeRequest) =>
  reply(eventId, action === "inspect" ? "unread" : "read");

describe("device notices", () => {
  it("restores the warning when a previously lightweight arrival can no longer be verified", async () => {
    const store = createDeviceNotices();
    const target = host([device("old")]);
    await store.observe(target, async () => reply("old", "recognized"));
    store.hide(store.getSnapshot().pending[0]!);
    await store.observe(target, async () => reply("old", "recognized"));
    expect(store.getSnapshot().pending).toHaveLength(0);
    await store.observe(target, async () => reply("old", "unavailable"));
    expect(store.getSnapshot().pending[0]?.light).toBe(false);
  });
  it("immediately removes obsolete actions while the replacement login is being checked", async () => {
    const store = createDeviceNotices();
    const sync = vi.fn(inspect);
    await store.observe(host([device("old")]), sync);
    const old = store.getSnapshot().history[0]!;
    const wait = Promise.withResolvers<ConnectNoticeResult>();
    const refresh = store.observe(host([device("new")]), () => wait.promise);
    expect(await store.confirm(old)).toBe(false);
    expect(sync.mock.calls.some(([request]) => request.action === "confirm")).toBe(false);
    wait.resolve(reply("new", "unread"));
    await refresh;
  });
  it("reads only the rendered event, never a late, simultaneous or replacement login", async () => {
    const store = createDeviceNotices();
    const sync = vi.fn(inspect);
    const a = device("a");
    await store.observe(host([a, device("own", 1, "self")]), sync);
    const first = store.getSnapshot().pending[0]!;
    expect(first.entries).toHaveLength(1);
    await store.observe(host([a, device("b", 500, "other"), device("c", 100, "third")]), sync);
    await store.read(first);
    expect(sync).toHaveBeenCalledWith({ eventId: "a", action: "read" });
    expect(
      store
        .getSnapshot()
        .pending.map((group) => group.entries[0]?.eventId)
        .sort(),
    ).toEqual(["b", "c"]);
    store.remove(EnvironmentId.make("one"));
    await store.observe(host([{ ...a, client: { ...a.client!, ipAddress: "192.0.2.1" } }]), sync);
    expect(store.getSnapshot().pending).toHaveLength(0);
    await store.observe(host([device("d", 500, "phone", "next")]), sync);
    expect(store.getSnapshot().pending[0]?.entries[0]?.eventId).toBe("d");
    expect(await store.confirm(first.entries[0]!)).toBe(false);
    expect(sync.mock.calls.some(([request]) => request.action === "confirm")).toBe(false);
  });

  it("merges only recognized arrivals, retaining the actual times and per-computer records", async () => {
    const store = createDeviceNotices();
    const recognized = async (request: ConnectNoticeRequest) =>
      reply(request.eventId, "recognized");
    await store.observe(host([device("a")]), recognized);
    await store.observe(host([device("b", 240)], "two"), recognized);
    const group = store.getSnapshot().pending[0]!;
    expect(group.light).toBe(true);
    expect(group.entries.map((entry) => entry.occurredAt)).toEqual([500, 240]);
    await store.observe(host([device("c", 300, "different")], "three"), recognized);
    await store.observe(host([device("d", 300, "phone", "new")], "four"), recognized);
    expect(store.getSnapshot().pending).toHaveLength(3);
    store.hide(group);
    expect(store.getSnapshot().pending).toHaveLength(2);
    expect(store.getSnapshot().history).toHaveLength(4);
  });

  it("does not merge unknowns or reauthorizations, and skips only the explicitly approved event", async () => {
    const store = createDeviceNotices();
    const a = device("a");
    const sync = vi.fn(async (request: ConnectNoticeRequest) =>
      reply(request.eventId, "recognized"),
    );
    await store.observe(host([{ ...a, notice: { ...a.notice!, approved: true } }]), sync);
    expect(store.getSnapshot().history).toHaveLength(0);
    await store.observe(host([{ ...a, notice: { ...a.notice!, verified: false } }]), sync);
    expect(sync).not.toHaveBeenCalled();
    const b = device("b");
    await store.observe(
      host([{ ...b, notice: { ...b.notice!, reauthorized: true } }], "two"),
      sync,
    );
    expect(store.getSnapshot().pending.map((group) => group.light)).toEqual([false, false]);
    expect(
      await store.confirm(store.getSnapshot().history.find((item) => item.eventId === "a")!),
    ).toBe(false);
  });

  it("leaves warnings on errors, rollback, stale receipts and failed confirmations", async () => {
    const store = createDeviceNotices();
    const a = device("a");
    const offline = vi.fn(async () => {
      throw new Error("offline");
    });
    await store.observe(host([a]), offline);
    await store.observe(host([device("b")], "two"), async () => reply("a", "read"));
    expect(store.getSnapshot().pending.map((group) => group.light)).toEqual([false, false]);
    const disabled = createDeviceNotices(false);
    const sync = vi.fn(inspect);
    await disabled.observe(host([a]), sync);
    expect(sync).not.toHaveBeenCalled();
    expect(disabled.getSnapshot().pending[0]?.light).toBe(false);
    await store.observe(host([a]), async (request) =>
      request.action === "confirm" ? null : inspect(request),
    );
    const current = store.getSnapshot().history.find((item) => item.eventId === "a")!;
    expect(await store.confirm(current)).toBe(false);
    expect(store.getSnapshot().pending).toHaveLength(2);
  });

  it("shares a pending confirmation and never shows it for a new login", async () => {
    const store = createDeviceNotices();
    const pending = Promise.withResolvers<ConnectNoticeResult>();
    let confirmations = 0;
    await store.observe(host([device("a")]), async (request) => {
      if (request.action !== "confirm") return inspect(request);
      confirmations++;
      return pending.promise;
    });
    const entry = store.getSnapshot().history[0]!;
    const first = store.confirm(entry);
    const second = store.confirm(entry);
    pending.resolve(reply("a", "read"));
    expect(await Promise.all([first, second])).toEqual([true, true]);
    expect(confirmations).toBe(1);
    expect(store.getSnapshot().history[0]).toMatchObject({ confirmed: true, canConfirm: false });
    const restarted = createDeviceNotices();
    await restarted.observe(host([device("a")]), async () => ({
      ...reply("a", "read"),
      confirmed: true,
    }));
    expect(restarted.getSnapshot().history[0]?.confirmed).toBe(true);
    await store.observe(host([device("b", 600, "phone", "new")]), inspect);
    expect(store.getSnapshot().history[0]).toMatchObject({ confirmed: false, canConfirm: true });
  });

  it("accepts an exact read from another manager and ignores an old response after revocation", async () => {
    const store = createDeviceNotices();
    const wait = Promise.withResolvers<ConnectNoticeResult>();
    const delayed = store.observe(host([device("a")]), () => wait.promise);
    await store.observe(host([device("b")]), inspect);
    wait.resolve(reply("a", "read"));
    await delayed;
    expect(store.getSnapshot().pending[0]?.entries[0]?.eventId).toBe("b");
    await store.observe(host([device("b")]), async () => reply("b", "read"));
    expect(store.getSnapshot().pending).toHaveLength(0);
    expect(store.getSnapshot().history).toHaveLength(1);
  });
});
