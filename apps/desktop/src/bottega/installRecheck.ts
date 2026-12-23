/**
 * [INPUT]: The retained update download and a fresh check through the ordinary update checks.
 * [OUTPUT]: `makeInstallRecheck`: the local user's install, which looks for a newer release before it installs a download made before one, and `checkPending` — true while that look runs, so an updater "error" event of it is not read as the install's.
 * [POS]: A machine can hold a download of a build that a newer release already replaces (a pulled, broken one). Installing it must not skip the check.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { DesktopUpdateState } from "@t3tools/contracts/ipc";
import { desktopUpdateChannelOf } from "@t3tools/shared/cliRelease";
import { compareSemverVersions } from "@t3tools/shared/semver";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Ref from "effect/Ref";
import type * as Scope from "effect/Scope";

const RECHECK_TIMEOUT = Duration.seconds(10);

interface RecheckInstallResult {
  readonly accepted: boolean;
  readonly completed: boolean;
  readonly state: DesktopUpdateState;
}

export function makeInstallRecheck(input: {
  readonly updateStateRef: Ref.Ref<DesktopUpdateState>;
  readonly scope: Scope.Scope;
  /** The quiet look of makeUpdateChecks: it joins a running request and publishes nothing. */
  readonly look: (allowDowngrade: boolean) => Effect.Effect<boolean, never, never>;
  readonly installRetained: (
    expectedVersion?: string,
  ) => Effect.Effect<RecheckInstallResult, never, never>;
  readonly downloadAvailable: (minimumVersion: string) => Effect.Effect<unknown, never, never>;
}) {
  // True while the look runs. Plain state: the updater's "error" listener is synchronous.
  let pending = false;

  const installLocal = Effect.fn("desktop.updates.installLocal")(function* (
    expectedVersion?: string,
  ) {
    const retained = yield* Ref.get(input.updateStateRef);
    const retainedVersion = retained.downloadedVersion;
    // The recheck protects an install of the retained download. Without one — or when the
    // user confirms another version — there is nothing it protects.
    if (
      retainedVersion === null ||
      (expectedVersion !== undefined && expectedVersion !== retainedVersion)
    ) {
      return yield* input.installRetained(expectedVersion);
    }

    // "held" joins a poll or a manual check that runs, without needing the reservation — ten
    // seconds at most. Never interrupted: Electron's request cannot be cancelled, so a look
    // that outlives the wait finishes on its own. The downgrade rule is the explicit
    // download's: a build of another track may be offered one.
    const look = input
      .look(retained.channel !== desktopUpdateChannelOf(retained.currentVersion))
      .pipe(
        Effect.ensuring(
          Effect.sync(() => {
            pending = false;
          }),
        ),
      );
    pending = true;
    const check = yield* Effect.forkIn(look, input.scope);
    yield* Fiber.join(check).pipe(
      Effect.timeoutOrElse({ duration: RECHECK_TIMEOUT, orElse: () => Effect.void }),
      Effect.catchCause(() => Effect.void),
    );

    // The state alone decides: being offline never blocks an install, and neither does a
    // check that failed, never answered, or found nothing newer.
    const newerOffered = (state: DesktopUpdateState) =>
      state.status === "available" &&
      state.availableVersion !== null &&
      compareSemverVersions(state.availableVersion, retainedVersion) > 0
        ? state.availableVersion
        : null;
    const newerVersion = newerOffered(yield* Ref.get(input.updateStateRef));
    if (newerVersion === null) {
      const refused = yield* input.installRetained(expectedVersion);
      if (refused.accepted) return refused;
      // The look can have answered after the wait, while the install was refused: a newer
      // release the state offers now downloads exactly as in the first case.
      const offeredNow = newerOffered(yield* Ref.get(input.updateStateRef));
      if (offeredNow === null) return refused;
      yield* Effect.forkIn(input.downloadAvailable(offeredNow), input.scope);
      return { ...refused, state: yield* Ref.get(input.updateStateRef) };
    }

    // The newer release downloads now, but nothing installs by itself: the user confirms again
    // when the download is done, as for any update. Its second look at the feed must not fetch
    // an older version than the one just found.
    yield* Effect.forkIn(input.downloadAvailable(newerVersion), input.scope);
    return {
      accepted: false,
      completed: false,
      state: yield* Ref.get(input.updateStateRef),
    };
  });

  return { installLocal, checkPending: () => pending };
}
