/**
 * [INPUT]: The retained update download, the last check's outcome, and a fresh check through the ordinary update checks.
 * [OUTPUT]: `makeInstallRecheck`: the local user's install, which looks for a newer release before it installs a download made before one.
 * [POS]: A machine can hold a download of a build that a newer release already replaces (a pulled, broken one). Installing it must not skip the check.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { DesktopUpdateState } from "@t3tools/contracts";
import { compareSemverVersions } from "@t3tools/shared/semver";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Ref from "effect/Ref";
import type * as Scope from "effect/Scope";

// A check this fresh already knows whether a newer release exists; asking again only stalls the install.
const RECHECK_FRESH_MS = 5 * 60_000;
const RECHECK_TIMEOUT = Duration.seconds(10);

interface RecheckInstallResult {
  readonly accepted: boolean;
  readonly completed: boolean;
  readonly state: DesktopUpdateState;
}

// The recheck serves an install of the retained download. Without one there is nothing it protects.
function needsInstallRecheck(input: {
  readonly retainedVersion: string | null;
  readonly lastCheckFailed: boolean;
  readonly checkedAt: string | null;
  readonly now: number;
}): boolean {
  if (input.retainedVersion === null) return false;
  // checkedAt moves on a failed check too, so it is a successful check only when the last one did not fail.
  if (input.lastCheckFailed || input.checkedAt === null) return true;
  return input.now - Date.parse(input.checkedAt) >= RECHECK_FRESH_MS;
}

// Being offline never blocks an install: only a check that answered and found a newer release defers it.
function installRecheckOutcome(input: {
  readonly timedOut: boolean;
  readonly checkFailed: boolean;
  readonly availableVersion: string | null;
  readonly retainedVersion: string;
}): "install-retained" | "defer-to-newer" {
  if (input.timedOut || input.checkFailed || input.availableVersion === null) {
    return "install-retained";
  }
  return compareSemverVersions(input.availableVersion, input.retainedVersion) > 0
    ? "defer-to-newer"
    : "install-retained";
}

export function makeInstallRecheck(input: {
  readonly updateStateRef: Ref.Ref<DesktopUpdateState>;
  readonly lastCheckFailedRef: Ref.Ref<boolean>;
  readonly scope: Scope.Scope;
  readonly checkForUpdates: (
    reason: string,
    reservation: "acquire" | "held",
    allowDowngrade: boolean,
  ) => Effect.Effect<boolean, never, never>;
  readonly installRetained: (
    expectedVersion?: string,
  ) => Effect.Effect<RecheckInstallResult, never, never>;
  readonly downloadAvailable: Effect.Effect<unknown, never, never>;
}) {
  return Effect.fn("desktop.updates.installLocal")(function* (expectedVersion?: string) {
    const retained = yield* Ref.get(input.updateStateRef);
    const retainedVersion = retained.downloadedVersion;
    const protectsExpected =
      retainedVersion !== null &&
      (expectedVersion === undefined || expectedVersion === retainedVersion);
    const now = yield* DateTime.now.pipe(Effect.map(DateTime.toEpochMillis));
    if (
      !protectsExpected ||
      !needsInstallRecheck({
        retainedVersion,
        lastCheckFailed: yield* Ref.get(input.lastCheckFailedRef),
        checkedAt: retained.checkedAt,
        now,
      })
    ) {
      return yield* input.installRetained(expectedVersion);
    }

    // Join a poll that is already running rather than starting a second check, for ten seconds
    // at most: a slow network must not stall the install.
    const check = yield* Effect.forkIn(
      input.checkForUpdates("install", "acquire", false),
      input.scope,
    );
    const awaited = yield* Fiber.join(check).pipe(
      Effect.timeoutOrElse({
        duration: RECHECK_TIMEOUT,
        orElse: () => Effect.succeed("timeout" as const),
      }),
      Effect.catchCause(() => Effect.succeed("timeout" as const)),
    );
    if (awaited === "timeout") {
      // The install must not wait for the check a second time in its own admission. Interrupting
      // is safe both ways: a check of our own is cancelled and releases its reservation, and one
      // joined from a poll is only detached, because the poll runs in its own fiber.
      yield* Fiber.interrupt(check);
    }

    const state = yield* Ref.get(input.updateStateRef);
    // A check that never ran (false) has no fresher answer than the one that made the download.
    const outcome = installRecheckOutcome({
      timedOut: awaited !== true,
      checkFailed: yield* Ref.get(input.lastCheckFailedRef),
      availableVersion: state.availableVersion,
      retainedVersion: retainedVersion ?? "",
    });
    if (outcome === "install-retained") {
      return yield* input.installRetained(expectedVersion);
    }

    // The newer release downloads now, but nothing installs by itself: the user confirms again
    // when the download is done, as for any update.
    yield* Effect.forkIn(input.downloadAvailable, input.scope);
    return {
      accepted: false,
      completed: false,
      state: yield* Ref.get(input.updateStateRef),
    };
  });
}
