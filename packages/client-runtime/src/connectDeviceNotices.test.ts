/**
 * [INPUT]: Independent access snapshots, delayed receipts and a simulated host command.
 * [OUTPUT]: Cross-client notification, scoped review, fallback and stale action coverage.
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
    await store.read(store.getSnapshot().pending[0]!, "review");
    const old = store.getSnapshot().review[0]!;
    const wait = Promise.withResolvers<ConnectNoticeResult>();
    const refresh = store.observe(host([device("new")]), () => wait.promise);
    expect(store.getSnapshot().review).toEqual([]);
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
    await store.read(first, "review");
    expect(store.getSnapshot().review).toEqual(first.entries);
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
    expect(store.getSnapshot().review).toEqual([]);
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
    await store.read(group, "review");
    expect(store.getSnapshot().pending).toHaveLength(2);
    expect(store.getSnapshot().review).toEqual(group.entries);
    store.remove(EnvironmentId.make("one"));
    expect(store.getSnapshot().review).toEqual([group.entries[1]]);
    store.closeReview();
    expect(store.getSnapshot().review).toEqual([]);
    expect(store.getSnapshot().pending).toHaveLength(2);
  });

  it("does not merge unknowns or reauthorizations, and skips only the explicitly approved event", async () => {
    const store = createDeviceNotices();
    const a = device("a");
    const sync = vi.fn(async (request: ConnectNoticeRequest) =>
      reply(request.eventId, "recognized"),
    );
    await store.observe(host([{ ...a, notice: { ...a.notice!, approved: true } }]), sync);
    expect(store.getSnapshot().pending).toHaveLength(0);
    await store.observe(host([{ ...a, notice: { ...a.notice!, verified: false } }]), sync);
    expect(sync).not.toHaveBeenCalled();
    const unverified = store.getSnapshot().pending[0]!.entries[0]!;
    const b = device("b");
    await store.observe(
      host([{ ...b, notice: { ...b.notice!, reauthorized: true } }], "two"),
      sync,
    );
    expect(store.getSnapshot().pending.map((group) => group.light)).toEqual([false, false]);
    expect(await store.confirm(unverified)).toBe(false);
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
    const current = store
      .getSnapshot()
      .pending.flatMap((group) => group.entries)
      .find((item) => item.eventId === "a")!;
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
    await store.read(store.getSnapshot().pending[0]!, "review");
    const entry = store.getSnapshot().review[0]!;
    const first = store.confirm(entry);
    const second = store.confirm(entry);
    pending.resolve(reply("a", "read"));
    expect(await Promise.all([first, second])).toEqual([true, true]);
    expect(confirmations).toBe(1);
    expect(store.getSnapshot().review[0]).toMatchObject({ confirmed: true, canConfirm: false });
    const restarted = createDeviceNotices();
    await restarted.observe(host([device("a")]), inspect);
    await restarted.read(restarted.getSnapshot().pending[0]!, "review");
    await restarted.observe(host([device("a")]), async () => ({
      ...reply("a", "read"),
      confirmed: true,
    }));
    expect(restarted.getSnapshot().review[0]).toMatchObject({ confirmed: true, canConfirm: false });
    await store.observe(host([device("b", 600, "phone", "new")]), inspect);
    expect(store.getSnapshot().review).toEqual([]);
    expect(store.getSnapshot().pending[0]?.entries[0]).toMatchObject({
      confirmed: false,
      canConfirm: true,
    });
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
    expect(store.getSnapshot()).toEqual({ pending: [], review: [] });
  });

  describe("with this client's own memory", () => {
    // Older hosts, unverified logins and later managers have no receipt at the relay.
    const unavailable = async ({ eventId }: ConnectNoticeRequest) => reply(eventId, "unavailable");
    const makeClient = () => {
      let saved: string | null = null;
      return () => {
        const store = createDeviceNotices();
        store.persist({ read: () => saved, write: (value) => (saved = value) });
        return store;
      };
    };
    const announced = (store: ReturnType<typeof createDeviceNotices>) =>
      store.getSnapshot().pending.map((group) => group.entries[0]?.eventId);
    const known = device("known", 500, "mini");

    it("announces only what is new since the first look, until it is dismissed", async () => {
      const start = makeClient();
      const first = start();
      await first.observe(host([known]), unavailable);
      expect(announced(first)).toEqual([]);
      expect(first.getSnapshot().review).toEqual([]);

      // The clock of a computer can be equal or go back: only the login itself decides.
      const arrival = device("new", 400);
      await first.observe(host([known, arrival]), unavailable);
      expect(announced(first)).toEqual(["new"]);
      const unread = start();
      await unread.observe(host([known, arrival]), unavailable);
      expect(announced(unread)).toEqual(["new"]);
      await unread.read(unread.getSnapshot().pending[0]!);

      const restarted = start();
      await restarted.observe(host([known, arrival]), unavailable);
      expect(announced(restarted)).toEqual([]);
      await restarted.observe(host([known, device("again", 400, "phone", "next")]), unavailable);
      expect(announced(restarted)).toEqual(["again"]);
    });

    it("does not announce a known login when an update of its computer gives it an event", async () => {
      const start = makeClient();
      const { notice: _, ...before } = known;
      await start().observe(host([before]), unavailable);
      const updated = start();
      const event = { ...known.notice!, eventId: "after-update", occurredAt: 9_000 };
      await updated.observe(host([{ ...known, notice: event }]), unavailable);
      expect(announced(updated)).toEqual([]);
    });

    it("shows a recognized arrival once, and still warns when it is no longer recognized", async () => {
      const start = makeClient();
      const first = start();
      await first.observe(host([]), unavailable);
      const recognized = async () => reply("new", "recognized");
      await first.observe(host([device("new")]), recognized);
      first.hide(first.getSnapshot().pending[0]!);
      const restarted = start();
      await restarted.observe(host([device("new")]), recognized);
      expect(announced(restarted)).toEqual([]);
      await restarted.observe(host([device("new")]), unavailable);
      expect(announced(restarted)).toEqual(["new"]);
    });

    it("announces a login that was replaced and came back", async () => {
      const start = makeClient();
      await start().observe(host([known]), unavailable);
      const back = { ...known.notice!, eventId: "back", reauthorized: true };
      const later = start();
      await later.observe(host([{ ...known, notice: back }]), unavailable);
      expect(announced(later)).toEqual(["back"]);
    });

    it("keeps a confirmed device away after a restart", async () => {
      const start = makeClient();
      const first = start();
      await first.observe(host([]), inspect);
      await first.observe(host([device("new")]), inspect);
      expect(await first.confirm(first.getSnapshot().pending[0]!.entries[0]!)).toBe(true);
      const restarted = start();
      await restarted.observe(host([device("new")]), unavailable);
      expect(announced(restarted)).toEqual([]);
    });

    it("keeps what another window dismissed when its own snapshot is older", async () => {
      const start = makeClient();
      const [first, second] = [start(), start()];
      await first.observe(host([]), unavailable);
      await second.observe(host([]), unavailable);
      await first.observe(host([device("new")]), unavailable);
      await first.read(first.getSnapshot().pending[0]!);
      await second.observe(host([]), unavailable);
      await second.observe(host([device("new")]), unavailable);
      expect(announced(second)).toEqual([]);
    });

    it("forgets a login that its computer dropped while this client was closed", async () => {
      let saved: string | null = null;
      const start = () => {
        const store = createDeviceNotices();
        store.persist({ read: () => saved, write: (value) => (saved = value) });
        return store;
      };
      await start().observe(host([known]), unavailable);
      expect(saved).toContain("mini");
      await start().observe(host([]), unavailable);
      expect(saved).not.toContain("mini");
    });

    it("hides nothing that arrived while the storage was locked", async () => {
      let locked = true;
      let saved: string | null = null;
      const start = () => {
        const store = createDeviceNotices();
        store.persist({
          read: () => {
            if (locked) throw new Error("locked");
            return saved;
          },
          write: (value) => (saved = value),
        });
        return store;
      };
      const store = start();
      await store.observe(host([]), unavailable);
      await store.observe(host([known]), unavailable);
      locked = false;
      await store.observe(host([known]), unavailable);
      expect(announced(store)).toEqual(["known"]);
      const restarted = start();
      await restarted.observe(host([known]), unavailable);
      expect(announced(restarted)).toEqual(["known"]);
    });
  });
});
