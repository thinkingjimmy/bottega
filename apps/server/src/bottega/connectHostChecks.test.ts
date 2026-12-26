/**
 * [INPUT]: An in-memory host ledger, controlled clocks and a relay with delayed responses.
 * [OUTPUT]: Regression checks for revocation order, failure reports, acknowledgements and deadlines.
 * [POS]: Tests real persistence with no user credentials or external service.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ConnectRevocationSnapshot } from "@t3tools/contracts/bottega";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Cause from "effect/Cause";
import * as ConfigProvider from "effect/ConfigProvider";
import * as DateTime from "effect/DateTime";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";
import * as Sqlite from "../persistence/Sqlite.ts";
import { makeConnectAccessStore } from "./connectAccessStore.ts";
import { trackCheckTime } from "./connectCheckTime.ts";
import { makeConnectHostChecks, type HostCheckLink } from "./connectHostChecks.ts";

const environmentId = EnvironmentId.make("host");
const start = Date.parse("2026-02-01T09:00:00Z");
const minute = 60_000;
const account = "account";
const sample = (ms = 0) => ({ wall: start + ms, monotonic: ms });
const saved = {
  account,
  binding: "link",
  version: 1,
  checkedAt: DateTime.formatIso(DateTime.makeUnsafe(start)),
  environment: environmentId,
  observedAt: start,
  latestWall: start,
  elapsed: 0,
};
const record = { version: 2, proofKeyThumbprint: "phone", signInId: "login" };
const snapshot = (ms: number, version = 1, unchanged = false): ConnectRevocationSnapshot => ({
  environmentId,
  userId: account,
  checkedAt: DateTime.formatIso(DateTime.makeUnsafe(start + ms)),
  complete: true,
  version,
  unchanged,
  count: version === 2 ? 1 : 0,
  records: version === 2 ? [record] : [],
});

it("counts sleep, keeps the original deadline on restart and never refunds elapsed time", () => {
  const track = trackCheckTime(saved, sample());
  const beforeSleep = track(sample(10 * minute));
  expect(track(sample(30 * minute)).remaining).toBe(90 * minute);
  expect(track(sample(130 * minute)).remaining).toBe(0);
  const afterRestart = trackCheckTime(beforeSleep.evidence, sample(40 * minute));
  expect(afterRestart(sample(50 * minute)).deadline).toBe(start + 120 * minute);
  expect(trackCheckTime(beforeSleep.evidence, sample())(sample()).remaining).toBe(0);
  expect(
    trackCheckTime(saved, sample())({ wall: start + 30 * minute, monotonic: 10 * minute })
      .remaining,
  ).toBe(0);
  const linux = trackCheckTime(saved, { ...sample(), boot: 0 });
  expect(
    linux({ wall: start + 30 * minute, monotonic: 10 * minute, boot: 30 * minute }).remaining,
  ).toBe(90 * minute);
  expect(
    linux({ wall: start + 31 * minute, monotonic: 11 * minute, boot: 32 * minute }).remaining,
  ).toBe(0);
  expect(linux({ ...sample(33 * minute), boot: 33 * minute }).remaining).toBe(0);
});

const ledger = Sqlite.layerMemory.pipe(
  Layer.provide(NodeServices.layer),
  Layer.provideMerge(
    ConfigProvider.layer(ConfigProvider.fromUnknown({ BOTTEGA_CONNECT_HOST_CHECKS: true })),
  ),
);
const baseLink: HostCheckLink = {
  account,
  binding: "link",
  check: () => Effect.succeed(snapshot(0)),
  apply: () => Effect.void,
  acknowledge: () => Effect.succeed(true),
  onCurrentLink: (body) => body,
};

it.effect("keeps pending revocations when an enrolled host restarts with rollout paused", () =>
  Effect.gen(function* () {
    const withoutEnrollment = makeConnectAccessStore.pipe(
      Effect.provide(ConfigProvider.layer(ConfigProvider.fromUnknown({}))),
    );
    expect((yield* withoutEnrollment).enabled).toBe(false);
    const store = yield* makeConnectAccessStore;
    yield* store.save(saved);
    yield* store.requireVersion(account, 3);
    const reopened = yield* withoutEnrollment;
    expect(reopened.enabled).toBe(true);
    yield* reopened.save({ ...saved, version: 2 });
    expect(yield* reopened.load).toMatchObject({ version: 1, pending: 3 });
    const checks = yield* makeConnectHostChecks(reopened, environmentId, () => sample(1_000));
    yield* checks.start(
      Effect.succeed({ ...baseLink, check: () => Effect.fail(new Cause.TimeoutError()) }),
    );
    expect(yield* checks.awaitWindow).toBeUndefined();
  }).pipe(Effect.provide(ledger)),
);

it.effect(
  "coalesces checks, catches a newer notice and only acknowledges a durable application",
  () =>
    Effect.gen(function* () {
      const store = yield* makeConnectAccessStore;
      const checks = yield* makeConnectHostChecks(store, environmentId, () => sample(500));
      const started = yield* Deferred.make<void>();
      const release = yield* Deferred.make<void>();
      const order: string[] = [];
      let reads = 0;
      const link: HostCheckLink = {
        ...baseLink,
        check: () =>
          Effect.gen(function* () {
            if (++reads > 1) return snapshot(500, 2);
            yield* Deferred.succeed(started, undefined);
            yield* Deferred.await(release);
            return snapshot(0);
          }),
        apply: () =>
          Effect.gen(function* () {
            expect(yield* checks.window).toBeUndefined();
            order.push("apply");
            yield* store.deny(account, record);
            yield* store.applied(account, record, 2);
          }),
        acknowledge: (version) =>
          Effect.gen(function* () {
            expect(yield* store.deniedVersion(account, "phone", "login")).toBe(version);
            expect(yield* store.load).toMatchObject({ version, pending: null });
            order.push("ack");
            return true;
          }),
      };
      yield* checks.start(Effect.succeed(link));
      yield* Deferred.await(started);
      const waiter = yield* Effect.forkChild(checks.request("network"), { startImmediately: true });
      yield* checks.trigger({ account, version: 2 });
      yield* Deferred.succeed(release, undefined);
      expect(yield* Fiber.join(waiter)).toBe(true);
      expect(reads).toBe(2);
      expect(order).toEqual(["apply", "ack"]);
      expect((yield* checks.window)?.evidence.version).toBe(2);
    }).pipe(Effect.provide(ledger)),
);

it.effect(
  "reports a failed application outside the link lock and confirms it only after retry",
  () =>
    Effect.gen(function* () {
      const store = yield* makeConnectAccessStore;
      const checks = yield* makeConnectHostChecks(store, environmentId, () => sample(2_000));
      let fail = true;
      const receipts: Array<{ version: number; applied: boolean }> = [];
      let locked = false;
      yield* checks.start(
        Effect.succeed({
          ...baseLink,
          onCurrentLink: (body) =>
            Effect.acquireUseRelease(
              Effect.sync(() => {
                locked = true;
              }),
              () => body,
              () =>
                Effect.sync(() => {
                  locked = false;
                }),
            ),
          check: () => Effect.succeed(snapshot(2_000, 2)),
          apply: () => (fail ? Effect.fail(new Cause.TimeoutError()) : Effect.void),
          acknowledge: (version, applied) =>
            Effect.sync(() => {
              expect(locked).toBe(false);
              receipts.push({ version, applied });
              return applied;
            }),
        }),
      );
      expect(yield* checks.awaitWindow).toBeUndefined();
      expect(receipts).toEqual([{ version: 2, applied: false }]);
      expect((yield* store.load)?.pending).toBe(2);
      fail = false;
      expect(yield* checks.request("poll")).toBe(true);
      expect(receipts).toEqual([
        { version: 2, applied: false },
        { version: 2, applied: true },
      ]);
    }).pipe(Effect.provide(ledger)),
);

it.effect("waits for resume, replays an unchanged confirmation and ignores partial checks", () =>
  Effect.gen(function* () {
    const store = yield* makeConnectAccessStore;
    let time = 0;
    const checks = yield* makeConnectHostChecks(store, environmentId, () => sample(time));
    const release = yield* Deferred.make<void>();
    let partial = false;
    yield* checks.start(
      Effect.succeed({
        ...baseLink,
        check: (version: number | null) =>
          Effect.gen(function* () {
            if (version === 1) yield* Deferred.await(release);
            return { ...snapshot(time, 1, version === 1), count: partial ? 1 : 0 };
          }),
      }),
    );
    expect((yield* checks.awaitWindow)?.evidence.checkedAt).toBe(saved.checkedAt);
    time = 30 * minute;
    expect(yield* checks.window).toBeUndefined();
    const waiter = yield* Effect.forkChild(checks.awaitWindow, { startImmediately: true });
    expect(waiter.pollUnsafe()).toBeUndefined();
    yield* Deferred.succeed(release, undefined);
    const checkedAt = snapshot(time).checkedAt;
    expect((yield* Fiber.join(waiter))?.evidence.checkedAt).toBe(checkedAt);
    expect(Array.from(yield* checks.notifications.pipe(Stream.take(1), Stream.runCollect))).toEqual(
      [{ checkedAt }],
    );
    partial = true;
    time += 500;
    expect(yield* checks.request("poll")).toBe(false);
    expect((yield* store.load)?.checkedAt).toBe(checkedAt);
    yield* TestClock.adjust("1 second");
  }).pipe(Effect.provide(ledger)),
);

it.effect(
  "restores only the same link's remaining time during an outage, including sleep and a rollback",
  () =>
    Effect.gen(function* () {
      const store = yield* makeConnectAccessStore;
      yield* store.save(saved);
      let attempts = 0;
      const unavailable = {
        ...baseLink,
        check: () => {
          attempts++;
          return Effect.fail(new Cause.TimeoutError());
        },
      };
      let ms = 10 * minute;
      const first = yield* makeConnectHostChecks(store, environmentId, () => sample(ms));
      yield* first.start(Effect.succeed(unavailable));
      expect((yield* first.awaitWindow)?.remaining).toBe(110 * minute);
      ms = 30 * minute;
      expect((yield* first.awaitWindow)?.remaining).toBe(90 * minute);
      expect(attempts).toBe(2);
      expect((yield* store.load)?.checkedAt).toBe(saved.checkedAt);
      const rotated = yield* makeConnectHostChecks(store, environmentId, () => sample(ms));
      yield* rotated.start(Effect.succeed({ ...unavailable, binding: "new" }));
      expect(yield* rotated.awaitWindow).toBeUndefined();
      ms = 29 * minute;
      const earlier = yield* makeConnectHostChecks(store, environmentId, () => sample(ms));
      yield* earlier.start(Effect.succeed(unavailable));
      expect(yield* earlier.awaitWindow).toBeUndefined();
      ms = 130 * minute;
      expect(yield* first.awaitWindow).toBeUndefined();
    }).pipe(Effect.provide(ledger)),
);

it.effect("polls once per quarter hour, independent of devices, notices and billing", () =>
  Effect.gen(function* () {
    const store = yield* makeConnectAccessStore;
    let reads = 0;
    const checks = yield* makeConnectHostChecks(store, environmentId).pipe(
      Effect.provideService(HostProcess.Platform, "darwin"),
    );
    yield* checks.start(
      Effect.succeed({
        ...baseLink,
        check: (version: number | null) =>
          Effect.gen(function* () {
            reads++;
            return {
              ...snapshot(0, 1, version === 1),
              checkedAt: DateTime.formatIso(yield* DateTime.now),
            };
          }),
      }),
    );
    yield* checks.awaitWindow;
    expect(reads).toBe(1);
    yield* TestClock.adjust("7 minutes");
    yield* checks.request("network");
    expect(reads).toBe(2);
    yield* TestClock.adjust("6 minutes");
    expect(reads).toBe(2);
    yield* TestClock.adjust("2 minutes");
    expect(reads).toBe(3);
    yield* TestClock.adjust("15 minutes");
    expect(reads).toBe(4);
  }).pipe(Effect.provide(ledger)),
);

it.effect(
  "pauses on desktop suspend and checks even a short resume before admitting the first operation",
  () =>
    Effect.gen(function* () {
      const store = yield* makeConnectAccessStore;
      const checks = yield* makeConnectHostChecks(store, environmentId, () => sample(1_000));
      const resume = yield* Deferred.make<void>();
      yield* checks.start(
        Effect.succeed({
          ...baseLink,
          check: (version: number | null) =>
            version === null
              ? Effect.succeed(snapshot(0))
              : Deferred.await(resume).pipe(Effect.as(snapshot(1_000, 1, true))),
        }),
      );
      expect((yield* checks.awaitWindow)?.evidence.checkedAt).toBe(saved.checkedAt);
      yield* checks.power(true);
      expect(yield* checks.window).toBeUndefined();
      const waiting = yield* Effect.forkChild(checks.awaitWindow, { startImmediately: true });
      yield* checks.power(false);
      expect(waiting.pollUnsafe()).toBeUndefined();
      yield* Deferred.succeed(resume, undefined);
      expect((yield* Fiber.join(waiting))?.evidence.checkedAt).toBe(snapshot(1_000).checkedAt);
    }).pipe(Effect.provide(ledger)),
);

it.effect("applies a newly received revocation even if the relay clock did not advance", () =>
  Effect.gen(function* () {
    const store = yield* makeConnectAccessStore;
    const checks = yield* makeConnectHostChecks(store, environmentId, () => sample(1_000));
    let received = false;
    let applied = false;
    yield* checks.start(
      Effect.succeed({
        ...baseLink,
        check: () => Effect.succeed(snapshot(0, received ? 2 : 1)),
        apply: () =>
          Effect.sync(() => {
            applied = true;
          }),
      }),
    );
    expect((yield* checks.awaitWindow)?.evidence.version).toBe(1);
    received = true;
    expect(yield* checks.request("poll")).toBe(false);
    expect(applied).toBe(true);
    expect(yield* checks.window).toBeUndefined();
    expect(yield* store.load).toMatchObject({ pending: 2, version: 1, checkedAt: saved.checkedAt });
  }).pipe(Effect.provide(ledger)),
);

it.effect("applies later denials even when a previous peer still owes a receipt", () =>
  Effect.gen(function* () {
    const store = yield* makeConnectAccessStore;
    const checks = yield* makeConnectHostChecks(store, environmentId, () => sample(2_000));
    const applied: number[] = [];
    const receipts: [number, boolean][] = [];
    yield* checks.start(
      Effect.succeed({
        ...baseLink,
        check: () =>
          Effect.succeed({
            ...snapshot(2_000, 2),
            count: 2,
            records: [{ ...record, version: 1, signInId: "other" }, record],
          }),
        apply: (entry) =>
          Effect.gen(function* () {
            applied.push(entry.version);
            if (entry.version === 1) return yield* new Cause.TimeoutError();
          }),
        acknowledge: (version, ok) =>
          Effect.sync(() => {
            receipts.push([version, ok]);
            return ok;
          }),
      }),
    );
    expect(yield* checks.awaitWindow).toBeUndefined();
    expect(applied).toEqual([1, 2]);
    expect(receipts).toEqual([
      [1, false],
      [2, true],
    ]);
    expect((yield* store.load)?.pending).toBe(2);
  }).pipe(Effect.provide(ledger)),
);

it.effect("continues the same retry loop when the host cannot list network interfaces", () =>
  Effect.gen(function* () {
    const store = yield* makeConnectAccessStore;
    const checks = yield* makeConnectHostChecks(store, environmentId).pipe(
      Effect.provideService(HostProcess.Platform, "darwin"),
      Effect.provideService(HostProcess.NetworkInterfaces, () => {
        throw new Error("Interface unavailable");
      }),
    );
    let reads = 0;
    yield* checks.start(
      Effect.succeed({
        ...baseLink,
        check: () => {
          reads++;
          return Effect.fail(new Cause.TimeoutError());
        },
      }),
    );
    expect(yield* checks.awaitWindow).toBeUndefined();
    yield* TestClock.adjust("5 seconds");
    expect(reads).toBe(2);
    yield* TestClock.adjust("9 seconds");
    expect(reads).toBe(2);
    yield* TestClock.adjust("1 second");
    expect(reads).toBe(3);
  }).pipe(Effect.provide(ledger)),
);
