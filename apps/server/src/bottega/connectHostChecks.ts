/**
 * [INPUT]: The host's Connect ledger, a linked account and the relay check and receipt operations.
 * [OUTPUT]: Serialized checks, per-login application results, bounded access and renewal hints.
 * [POS]: Shared by CloudLink and SessionStore. Only complete local enforcement advances the clock.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as NodeOS from "node:os";
import * as HostProcess from "@t3tools/shared/HostProcess";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import {
  ConnectRevocationSnapshot,
  type ConnectRevocationRecord,
} from "@t3tools/contracts/bottega";
import * as Clock from "effect/Clock";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as PubSub from "effect/PubSub";
import * as Schema from "effect/Schema";
import type * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";
import type { ConnectAccessStore } from "./connectAccessStore.ts";
import { trackCheckTime, type CheckTime } from "./connectCheckTime.ts";

export class ConnectCheckPending extends Schema.TaggedError<ConnectCheckPending>()(
  "ConnectCheckPending",
  {},
) {
  override get message() {
    return "Waiting for a complete Connect access check.";
  }
}

export interface HostCheckLink {
  readonly account: string;
  readonly binding: string;
  readonly check: (version: number | null) => Effect.Effect<ConnectRevocationSnapshot, Error>;
  readonly apply: (
    record: ConnectRevocationRecord,
  ) => Effect.Effect<void | { readonly peerPending?: true }, Error>;
  readonly acknowledge: (version: number, applied: boolean) => Effect.Effect<boolean, Error>;
  /** Validate the original link under the same lock as relinking, after the network wait. */
  readonly onCurrentLink: <A, E>(body: Effect.Effect<A, E>) => Effect.Effect<A, E | Error>;
}

const PERIOD = 15 * 60_000;
const RESUME_GAP = 4_000;
const validSnapshot = Schema.is(ConnectRevocationSnapshot);
type Trigger =
  | "start"
  | "resume"
  | "link"
  | "network"
  | "poll"
  | { readonly account: string; readonly version: number };

export const makeConnectHostChecks = Effect.fnUntraced(function* (
  store: ConnectAccessStore,
  environmentId: EnvironmentId,
  sample?: () => CheckTime,
) {
  const clock = yield* Clock.Clock;
  const platform = yield* HostProcess.Platform;
  const interfaces = yield* HostProcess.NetworkInterfaces;
  // Node's Linux monotonic clock stops in suspend. System uptime also counts that time.
  const read =
    sample ??
    ((): CheckTime => ({
      wall: clock.currentTimeMillisUnsafe(),
      monotonic: Number(clock.monotonicTimeNanosUnsafe() / 1_000_000n),
      ...(platform === "linux" ? { boot: Math.floor(NodeOS.uptime() * 1_000) } : {}),
    }));
  const changes = yield* PubSub.sliding<void>(1);
  let wake = Deferred.makeUnsafe<void>();
  const waitForChange = Effect.suspend(() => Deferred.await(wake));
  const wakeSockets = () => {
    const previous = wake;
    wake = Deferred.makeUnsafe<void>();
    Deferred.doneUnsafe(previous, Effect.void);
  };
  let track: ReturnType<typeof trackCheckTime> | undefined;
  let canRestore = true;
  let last = read();
  let paused = true;
  let sleeping: Deferred.Deferred<void> | undefined;
  let active: Deferred.Deferred<boolean> | undefined;
  let scope: Scope.Scope | undefined;
  let resolve: Effect.Effect<HostCheckLink | null, Error> | undefined;
  let wanted: { account: string; version: number } | undefined;
  let generation = 0;
  let failures = 0;
  let next = Infinity;
  // Spread hosts over the first minute before the quarter hour, then keep the same phase.
  const phase =
    Array.from(environmentId).reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 0) % 60_000;
  const schedule = (ok: boolean) => {
    const now = read().monotonic;
    if (!ok) {
      failures = Math.min(failures + 1, 9);
      next = Math.min(
        next > now ? next : Infinity,
        now + Math.min(PERIOD, 5_000 * 2 ** (failures - 1)),
      );
    } else {
      failures = 0;
      if (next === Infinity || next <= now) next = now + PERIOD - (next === Infinity ? phase : 0);
    }
  };

  const checkpoint = Effect.suspend(() => {
    const current = track?.(read());
    return current
      ? store.checkpoint(current.evidence).pipe(
          Effect.catch(() =>
            Effect.sync(() => {
              paused = true;
              track = undefined;
            }),
          ),
          Effect.asVoid,
        )
      : Effect.void;
  });

  const round = Effect.gen(function* () {
    if (!resolve || sleeping) return false;
    const mine = generation;
    const link = yield* resolve;
    if (!link) {
      track = undefined;
      paused = true;
      return true;
    }
    const row = yield* store.load;
    if (!row) return false;
    const same =
      row.account === link.account &&
      row.environment === environmentId &&
      row.binding === link.binding;
    const previous = same && Number.isSafeInteger(row.version) ? row.version : null;
    const pending = row.account === link.account ? row.pending : null;
    if (pending !== null) {
      wanted = {
        account: link.account,
        version: Math.max(pending, wanted?.account === link.account ? wanted.version : 0),
      };
    }
    const at = read();
    if (!same) track = undefined;
    // Only the first startup can import old evidence. Losing a checkpoint in this
    // process cannot silently undo a clock anomaly or a link change.
    if (canRestore && same && previous !== null) track = trackCheckTime(row, at);
    canRestore = false;
    const required = wanted?.account === link.account ? wanted.version : undefined;
    const response = yield* link.check(previous).pipe(Effect.timeout("8 seconds"), Effect.option);
    if (mine !== generation) return false;
    if (response._tag === "None" || !validSnapshot(response.value)) {
      // A transport failure can only spend time on the same previously checked grant.
      yield* link.onCurrentLink(
        Effect.sync(() => {
          if (mine === generation) paused = !same || required !== undefined || wanted !== undefined;
        }),
      );
      yield* checkpoint;
      return false;
    }
    const snapshot = response.value;
    if (
      snapshot.userId !== link.account ||
      snapshot.environmentId !== environmentId ||
      snapshot.version < (previous ?? 0) ||
      snapshot.unchanged !== (previous === snapshot.version && snapshot.records.length === 0) ||
      (required !== undefined && snapshot.version < required)
    )
      return false;

    if (snapshot.records.length > 0) {
      paused = true;
      wanted = { account: link.account, version: snapshot.version };
    }
    const outstanding = new Set<number>();
    let localFailure = false;
    const complete = yield* link.onCurrentLink(
      Effect.gen(function* () {
        if (mine !== generation) return false;
        if (snapshot.records.length > 0) {
          yield* store.requireVersion(link.account, snapshot.version);
          for (const record of snapshot.records) {
            const result = yield* link.apply(record).pipe(Effect.result);
            if (result._tag === "Failure") {
              localFailure = true;
              outstanding.add(record.version);
            } else if (result.success?.peerPending) {
              // The host has already denied this login and retired its outgoing grant.
              // Other managers need access to finish the receiver's separate revocation.
              outstanding.add(record.version);
            }
          }
          if (localFailure) return false;
        }
        if (
          mine !== generation ||
          (wanted?.account === link.account && wanted.version > snapshot.version)
        )
          return false;
        // Clock resolution or rollback cannot postpone a denial, but a stale timestamp
        // must never refresh the window or the cursor.
        if (same && Date.parse(snapshot.checkedAt) <= Date.parse(row.checkedAt)) return false;
        const observed = trackCheckTime(
          {
            account: link.account,
            environment: environmentId,
            binding: link.binding,
            version: snapshot.version,
            checkedAt: snapshot.checkedAt,
            observedAt: at.wall,
            latestWall: at.wall,
            elapsed: 0,
          },
          at,
        );
        const checked = observed(read());
        if (checked.remaining <= 0) return false;
        if (!(yield* store.save(checked.evidence))) return false;
        if (
          mine !== generation ||
          (wanted?.account === link.account && wanted.version > snapshot.version)
        )
          return false;
        track = observed;
        wanted = undefined;
        paused = false;
        yield* PubSub.publish(changes, undefined);
        return true;
      }),
    );
    if (!complete && !localFailure) return false;
    // Report each outcome outside the lock. One pending peer cannot hold up other denials.
    let confirmed = complete && outstanding.size === 0;
    for (const record of snapshot.records) {
      if (mine !== generation) return false;
      const received = yield* link
        .acknowledge(record.version, !outstanding.has(record.version))
        .pipe(
          Effect.timeout("8 seconds"),
          Effect.orElseSucceed(() => false),
        );
      if (!received) confirmed = false;
    }
    return confirmed;
  });

  const run = Effect.gen(function* () {
    for (;;) {
      const before = generation;
      const ok = yield* round.pipe(Effect.orElseSucceed(() => false));
      if (generation !== before) continue;
      schedule(ok);
      return ok;
    }
  });

  const request = Effect.fnUntraced(function* (reason: Trigger) {
    if (!store.enabled) return false;
    if (active && (reason === "poll" || reason === "network" || reason === "start")) {
      return yield* Deferred.await(active);
    }
    const resumed = reason === "resume" ? sleeping : undefined;
    if (reason === "link" || reason === "resume") {
      generation++;
      if (reason === "link") {
        canRestore = false;
        track = undefined;
        wanted = undefined;
      }
      if (reason === "resume") {
        last = read();
        sleeping = undefined;
      }
    }
    let persist = Effect.void;
    if (typeof reason === "object") {
      const known = track?.(read()).evidence;
      const floor = Math.max(
        known?.account === reason.account ? known.version : -1,
        wanted?.account === reason.account ? wanted.version : -1,
      );
      if (reason.version > floor) {
        wanted = reason;
        generation++;
        persist = store.requireVersion(reason.account, reason.version).pipe(Effect.ignore);
      } else if (active) return yield* Deferred.await(active);
    }
    if (reason !== "poll") paused = true;
    // Reserve the shared flight before any storage or network operation can yield.
    const flight = active;
    if (flight || !scope || sleeping) {
      if (resumed) Deferred.doneUnsafe(resumed, Effect.void);
      yield* persist;
      return flight ? yield* Deferred.await(flight) : false;
    }
    const done = Deferred.makeUnsafe<boolean>();
    active = done;
    // A resumed waiter can run synchronously and must see this flight before leaving sleep.
    if (resumed) Deferred.doneUnsafe(resumed, Effect.void);
    yield* persist.pipe(
      Effect.andThen(run),
      Effect.onExit((exit) =>
        Effect.sync(() => {
          active = undefined;
          wakeSockets();
          Deferred.doneUnsafe(done, Effect.succeed(exit._tag === "Success" && exit.value));
        }),
      ),
      Effect.forkIn(scope, { startImmediately: true }),
    );
    return yield* Deferred.await(done);
  });
  const trigger = (reason: Trigger) =>
    Effect.suspend(() =>
      !store.enabled
        ? Effect.void
        : scope
          ? request(reason).pipe(Effect.forkIn(scope, { startImmediately: true }), Effect.asVoid)
          : request(reason).pipe(Effect.asVoid),
    );

  const power = Effect.fnUntraced(function* (suspended: boolean) {
    if (suspended && !sleeping) {
      sleeping = Deferred.makeUnsafe<void>();
      generation++;
      paused = true;
      yield* checkpoint;
    } else if (!suspended && sleeping) {
      yield* trigger("resume");
    }
  });

  // Check for a missed heartbeat at admission, before a resumed event loop can dispatch its first frame.
  const observe = Effect.gen(function* () {
    const now = read();
    const gap = Math.max(
      now.wall - last.wall,
      now.monotonic - last.monotonic,
      (now.boot ?? 0) - (last.boot ?? 0),
    );
    last = now;
    if (gap > RESUME_GAP) yield* trigger("resume");
    return now;
  });
  const window = Effect.gen(function* () {
    const now = yield* observe;
    const current = track?.(now);
    if (current && current.remaining <= 0 && !paused) {
      paused = true;
      wakeSockets();
      yield* checkpoint;
    }
    return !paused && current && current.remaining > 0 ? current : undefined;
  });
  const awaitWindow = Effect.gen(function* () {
    const value = yield* window;
    if (value) return value;
    if (sleeping) yield* Deferred.await(sleeping);
    if (active) yield* Deferred.await(active);
    return yield* window;
  });
  const start = Effect.fnUntraced(function* (getLink: Effect.Effect<HostCheckLink | null, Error>) {
    if (!store.enabled || scope) return;
    scope = yield* Effect.scope;
    resolve = getLink;
    last = read();
    yield* Effect.addFinalizer(() => {
      scope = undefined;
      paused = true;
      return checkpoint;
    });
    yield* trigger("start");
    // Tunnels also report reconnects. A linked host with its tunnel off can still regain a route.
    const routes = () => {
      try {
        return Object.values(interfaces())
          .flat()
          .flatMap((entry) => (entry && !entry.internal ? [entry.address] : []))
          .sort()
          .join(",");
      } catch {
        // Interface discovery is only a hint. An OS error must not stop the retry timer.
        return undefined;
      }
    };
    let network: string | undefined;
    let saved = last.monotonic;
    yield* Effect.forkScoped(
      Effect.gen(function* () {
        for (;;) {
          yield* Effect.sleep("1 second");
          yield* window;
          const now = last;
          if (failures > 0) {
            const current = routes();
            if (network !== undefined && current && current !== network && !active)
              yield* trigger("network");
            if (current !== undefined) network = current;
          } else network = undefined;
          if (now.monotonic >= next && !active) yield* trigger("poll");
          if (now.monotonic - saved >= 60_000) {
            saved = now.monotonic;
            yield* checkpoint;
          }
        }
      }),
    );
  });
  const notifications = Stream.unwrap(
    Effect.gen(function* () {
      const subscription = yield* PubSub.subscribe(changes);
      return Stream.concat(Stream.make(undefined), Stream.fromSubscription(subscription)).pipe(
        Stream.mapEffect(() => awaitWindow),
        Stream.filter((value) => value !== undefined),
        Stream.map(({ evidence }) => ({ checkedAt: evidence.checkedAt })),
      );
    }),
  );
  return {
    environmentId,
    power,
    waitForChange,
    enabled: store.enabled,
    start,
    request,
    trigger,
    window,
    awaitWindow,
    notifications,
  };
});
export type ConnectHostChecks = Effect.Success<ReturnType<typeof makeConnectHostChecks>>;
