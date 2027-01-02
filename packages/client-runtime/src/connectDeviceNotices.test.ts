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
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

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

  it("announces one login once, whatever computers it reaches, and confirms it on all of them", async () => {
    const store = createDeviceNotices();
    const calls: string[] = [];
    const on = (id: string) => async (request: ConnectNoticeRequest) => {
      if (request.action !== "inspect") calls.push(`${id} ${request.action}`);
      return inspect(request);
    };
    await store.observe(host([device("a")], "one"), on("one"));
    await store.observe(host([device("b", 240)], "two"), on("two"));
    await store.observe(host([device("c", 300, "phone", "next login")], "two"), on("two"));
    await store.observe(
      host([device("b", 240), device("c", 300, "phone", "next login")], "two"),
      on("two"),
    );
    expect(
      store.getSnapshot().pending.map((group) => group.entries.map((entry) => entry.occurredAt)),
    ).toEqual([[500, 240], [300]]);
    expect(await store.confirm(store.getSnapshot().pending[0]!.entries[0]!)).toBe(true);
    expect(calls.sort()).toEqual(["one confirm", "two confirm"]);
    expect(store.getSnapshot().pending.map((group) => group.entries[0]?.eventId)).toEqual(["c"]);
    // A computer that wakes later has the same login. It is not news.
    await store.observe(host([device("d", 900)], "three"), on("three"));
    expect(store.getSnapshot().pending).toHaveLength(1);
  });

  it("adds a computer that answers late to the open review, and needs one that can confirm", async () => {
    const store = createDeviceNotices();
    await store.observe(host([device("a")], "one"), async (request) =>
      request.action === "confirm" ? null : inspect(request),
    );
    await store.read(store.getSnapshot().pending[0]!, "review");
    await store.observe(host([device("b")], "two"), inspect);
    expect(store.getSnapshot().review.map((entry) => entry.canConfirm)).toEqual([true, true]);
    const late = Promise.withResolvers<ConnectNoticeResult>();
    const refresh = store.observe(host([device("b")], "two"), () => late.promise);
    expect(await store.confirm(store.getSnapshot().review[0]!)).toBe(true);
    late.resolve(reply("b", "unread"));
    await refresh;
    await store.observe(host([device("c")], "three"), inspect);
    expect(store.getSnapshot().review.map((entry) => entry.confirmed)).toEqual([true, true, true]);
  });

  it("keeps a renewed trust apart from its login, and skips only the explicitly approved event", async () => {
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
      inspect,
    );
    expect(store.getSnapshot().pending).toHaveLength(2);
    expect(await store.confirm(unverified)).toBe(false);
  });

  it("leaves warnings on errors, rollback, stale receipts and failed confirmations", async () => {
    const store = createDeviceNotices();
    const a = device("a");
    const offline = vi.fn(async () => {
      throw new Error("offline");
    });
    await store.observe(host([a]), offline);
    await store.observe(host([device("b", 400, "tablet")], "two"), async () => reply("a", "read"));
    expect(store.getSnapshot().pending).toHaveLength(2);
    const disabled = createDeviceNotices(false);
    const sync = vi.fn(inspect);
    await disabled.observe(host([a]), sync);
    expect(sync).not.toHaveBeenCalled();
    expect(disabled.getSnapshot().pending).toHaveLength(1);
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
    // A computer's first minutes are quiet, so each case starts after them unless it says otherwise.
    const settle = () => vi.advanceTimersByTime(11 * 60_000);
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["Date"] });
      return () => vi.useRealTimers();
    });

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
      settle();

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
      settle();
      const updated = start();
      const event = { ...known.notice!, eventId: "after-update", occurredAt: 9_000 };
      await updated.observe(host([{ ...known, notice: event }]), unavailable);
      expect(announced(updated)).toEqual([]);
    });

    it("keeps a warning that only another event, or an unnamed computer, answered", async () => {
      const store = makeClient()();
      for (const id of ["one", "two", "three"]) await store.observe(host([], id), unavailable);
      settle();
      await store.observe(host([device("a")], "one"), async () => ({
        ...reply("a", "read"),
        confirmed: true,
      }));
      await store.observe(host([device("b")], "two"), inspect);
      await store.observe(host([device("c")], "three"), async () => ({
        ...reply("c", "recognized"),
        confirmed: true,
      }));
      expect(store.getSnapshot().pending.map((group) => group.entries.length)).toEqual([2]);
      expect(store.getSnapshot().pending[0]!.entries.map((entry) => entry.confirmed)).toEqual([
        false,
        false,
      ]);
    });

    it("keeps the unread warnings and the history of the form without times", async () => {
      let saved: string | null = JSON.stringify({
        one: { [JSON.stringify(["mini", "login", 500, null])]: "seen" },
      });
      const store = createDeviceNotices();
      store.persist({ read: () => saved, write: (value) => (saved = value) });
      await store.observe(host([known, device("unread")]), unavailable);
      expect(announced(store)).toEqual(["unread"]);
    });

    it("does not report the account's devices on a new computer, and reports the new computer once", async () => {
      const office = [device("phone-office"), device("mini-office", 500, "mini")];
      const old = makeClient()();
      await old.observe(host(office, "office"), inspect);
      await old.observe(host([], "mini"), inspect);
      settle();
      // The new computer signs in. It reaches the others and they reach it, in any order.
      const laptop = (eventId: string) => device(eventId, 900, "laptop", "laptop login");
      const arrivals = [device("phone-laptop", 901), device("mini-laptop", 902, "mini")];
      const fresh = makeClient()();
      for (const store of [old, fresh]) {
        await store.observe(host([], "laptop"), inspect);
        await store.observe(host([arrivals[0]!], "laptop"), inspect);
        await store.observe(host(arrivals, "laptop"), inspect);
        await store.observe(host([laptop("laptop-office"), ...office], "office"), inspect);
        await store.observe(host([laptop("laptop-mini")], "mini"), inspect);
      }
      expect(old.getSnapshot().pending.map((group) => group.entries.length)).toEqual([2]);
      expect(announced(fresh)).toEqual([]);

      // A browser that was closed all day is an old device too: another computer had it before.
      settle();
      const browser = device("browser-laptop", 950, "browser");
      const late = makeClient()();
      await late.observe(host([device("browser-office", 400, "browser")], "office"), inspect);
      await late.observe(host([], "laptop"), inspect);
      settle();
      await late.observe(host([browser], "laptop"), inspect);
      expect(announced(late)).toEqual([]);
      settle();
      await late.observe(host([browser, device("stranger", 999, "stranger")], "laptop"), inspect);
      expect(announced(late)).toEqual(["stranger"]);
    });

    it("does not let a computer that joined later vouch for a login on an older one", async () => {
      const store = makeClient()();
      await store.observe(host([], "office"), unavailable);
      settle();
      await store.observe(host([device("x", 1, "stranger")], "joined later"), unavailable);
      await store.observe(host([device("y", 2, "stranger")], "office"), unavailable);
      expect(announced(store)).toEqual(["y"]);

      // Also not through a computer between them, which can hear from both.
      const chain = makeClient()();
      for (const id of ["oldest", "middle", "newest"]) {
        await chain.observe(host([], id), unavailable);
        vi.advanceTimersByTime(9 * 60_000);
      }
      await chain.observe(host([device("new", 1, "stranger")], "newest"), unavailable);
      await chain.observe(host([device("mid", 2, "stranger")], "middle"), unavailable);
      await chain.observe(host([device("old", 3, "stranger")], "oldest"), unavailable);
      expect(announced(chain)).toEqual(["old"]);
    });

    it("asks the relay about no login that is already settled", async () => {
      const store = makeClient()();
      await store.observe(host([known]), inspect);
      settle();
      const sync = vi.fn(inspect);
      await store.observe(host([known, device("new")]), sync);
      expect(sync.mock.calls.map(([request]) => request.eventId)).toEqual(["new"]);
      await store.read(store.getSnapshot().pending[0]!);
      sync.mockClear();
      await store.observe(host([known, device("new")]), sync);
      expect(sync).not.toHaveBeenCalled();
    });

    it("announces a login that was replaced and came back", async () => {
      const start = makeClient();
      await start().observe(host([known]), unavailable);
      settle();
      const back = { ...known.notice!, eventId: "back", reauthorized: true };
      const later = start();
      await later.observe(host([{ ...known, notice: back }]), unavailable);
      expect(announced(later)).toEqual(["back"]);
    });

    it("keeps a confirmed device away after a restart", async () => {
      const start = makeClient();
      const first = start();
      await first.observe(host([]), inspect);
      settle();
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
      settle();
      await first.observe(host([device("new")]), unavailable);
      await first.read(first.getSnapshot().pending[0]!);
      await second.observe(host([]), unavailable);
      await second.observe(host([device("new")]), unavailable);
      expect(announced(second)).toEqual([]);

      // A receipt that arrives in the other window must not weaken the user's own answer.
      const waiting = Promise.withResolvers<ConnectNoticeResult>();
      const arrival = device("next", 600, "tablet");
      const inspecting = second.observe(host([device("new"), arrival]), () => waiting.promise);
      await first.observe(host([device("new"), arrival]), unavailable);
      await first.read(first.getSnapshot().pending[0]!);
      waiting.resolve(reply("next", "read"));
      await inspecting;
      await first.observe(host([{ ...arrival, notice: arrival.notice! }], "later"), unavailable);
      const restarted = start();
      await restarted.observe(host([arrival], "later"), unavailable);
      expect(announced(restarted)).toEqual([]);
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
