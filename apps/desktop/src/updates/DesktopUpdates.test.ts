import { assert, describe, it } from "@effect/vitest";
import { DESKTOP_UPDATE_RESTART_MARKER_FILE } from "@t3tools/contracts/desktopBootstrap";
import { DesktopUpdateStateSchema } from "@t3tools/contracts/ipc";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Logger from "effect/Logger";
import * as Option from "effect/Option";
import * as References from "effect/References";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";

import * as ElectronUpdater from "../electron/ElectronUpdater.ts";
import * as DesktopBackendPool from "../backend/DesktopBackendPool.ts";
import * as DesktopAppSettings from "../settings/DesktopAppSettings.ts";
import * as DesktopEnvironment from "../app/DesktopEnvironment.ts";
// bottega: Check whether manual extracted-AppImage update notices are hidden.
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import * as DesktopState from "../app/DesktopState.ts";
import * as DesktopUpdatePolicy from "./DesktopUpdatePolicy.ts";
import * as DesktopUpdates from "./DesktopUpdates.ts";
import { flushCallbacks, makeHarness } from "./updatesTestHarness.ts";

const encodeUpdateState = Schema.encodeEffect(DesktopUpdateStateSchema);

// Subscribes before emitting, so the state the emit publishes is the one awaited, not a scheduler yield.
const nextPublishedState = (emit: () => void) =>
  Effect.gen(function* () {
    const updates = yield* DesktopUpdates.DesktopUpdates;
    const { changes } = yield* updates.subscribe;
    const published = yield* Stream.runHead(changes).pipe(Effect.forkChild);
    emit();
    yield* Fiber.join(published);
    return yield* updates.getState;
  });

describe("DesktopUpdates", () => {
  it.effect("updates Linux .deb installs and leaves other non-AppImage installs off", () =>
    Effect.gen(function* () {
      const linuxState = (packageType: string | undefined) =>
        Effect.scoped(
          Effect.gen(function* () {
            const updates = yield* DesktopUpdates.DesktopUpdates;
            const desktopState = yield* DesktopState.DesktopState;
            yield* updates.configure;
            return {
              state: yield* updates.getState,
              canInstallUpdates: yield* Ref.get(desktopState.canInstallUpdates),
            };
          }),
        ).pipe(Effect.provide(makeHarness({ platform: "linux", packageType }).layer));

      const deb = yield* linuxState("deb\n");
      assert.equal(deb.state.status, "idle");
      assert.isTrue(deb.canInstallUpdates);

      const unmarked = yield* linuxState(undefined);
      assert.equal(unmarked.state.status, "disabled");
      assert.isFalse(unmarked.canInstallUpdates);
    }),
  );

  it.effect("checks an extracted AppImage without allowing a local or remote install", () => {
    const harness = makeHarness({
      platform: "linux",
      extractedAppImage: true,
      beforeSetUpdateChannel: Effect.void,
    });
    return Effect.scoped(
      Effect.gen(function* () {
        const updates = yield* DesktopUpdates.DesktopUpdates;
        yield* updates.configure;
        const desktop = yield* DesktopState.DesktopState;
        assert.isFalse(yield* Ref.get(desktop.canInstallUpdates));
        // bottega: Keep extracted-AppImage manual update checks disabled while the feature is hidden.
        if (isHidden("desktop-manual-update-notice")) {
          const check = yield* updates.check("menu");
          assert.isFalse(check.checked);
          assert.equal(check.state.status, "disabled");
          return;
        }
        assert.isTrue((yield* updates.check("menu")).checked);
        const offer = yield* nextPublishedState(() =>
          harness.emit("update-available", { version: "1.2.4" }),
        );
        assert.equal(offer.status, "manual");
        assert.equal(offer.availableVersion, "1.2.4");
        assert.isFalse(offer.enabled);
        assert.isFalse((yield* updates.download).accepted);
        assert.isFalse((yield* updates.install).accepted);
        assert.equal(harness.downloadCount(), 0);
        assert.equal(harness.quitAndInstalls(), 0);
        const withdrawn = yield* nextPublishedState(() => harness.emit("update-not-available", {}));
        assert.equal(withdrawn.status, "up-to-date");
        assert.isNull(withdrawn.availableVersion);

        // A manual install only saves the track. There is no guarded reinstall or release floor.
        yield* updates.setChannel("nightly");
        const nightly = yield* nextPublishedState(() =>
          harness.emit("update-available", { version: "1.2.4-nightly.20261213.1" }),
        );
        assert.equal(nightly.status, "manual");
        assert.equal(nightly.channel, "nightly");
        assert.isFalse(harness.checkAllowedDowngrade.at(-1));
        const none = yield* nextPublishedState(() => harness.emit("update-not-available", {}));
        assert.equal(none.status, "up-to-date");
      }),
    ).pipe(Effect.provide(harness.layer));
  });

  it.effect("re-checks an offered update without announcing it again", () => {
    const harness = makeHarness();

    return Effect.scoped(
      Effect.gen(function* () {
        const updates = yield* DesktopUpdates.DesktopUpdates;
        yield* updates.configure;

        harness.emit("update-available", {
          version: "1.2.4",
          releaseNotes: "## What's changed\n- fix: queued update",
        });
        yield* flushCallbacks;
        const offeredStates = harness.sentStates.length;

        yield* updates.check("poll");
        harness.emit("update-available", { version: "1.2.4" });
        yield* flushCallbacks;
        assert.equal(harness.sentStates.length, offeredStates);

        harness.emit("update-downloaded", { version: "1.2.4" });
        yield* flushCallbacks;
        const downloadedStates = harness.sentStates.length;

        const result = yield* updates.check("poll");
        assert.isTrue(result.checked);

        harness.emit("update-available", { version: "1.2.4" });
        yield* flushCallbacks;
        assert.equal(harness.sentStates.length, downloadedStates);

        const unchangedState = yield* updates.getState;
        assert.equal(unchangedState.status, "downloaded");
        assert.equal(unchangedState.downloadedVersion, "1.2.4");
        assert.deepEqual(unchangedState.releaseNotes, [
          { version: "1.2.4", items: ["fix: queued update"], totalItems: 1 },
        ]);
        assert.equal(unchangedState.omittedReleaseCount, 0);

        const nextResult = yield* updates.check("poll");
        assert.isTrue(nextResult.checked);

        harness.emit("update-available", { version: "1.2.5" });
        yield* flushCallbacks;

        const state = yield* updates.getState;
        assert.equal(state.status, "available");
        assert.equal(state.availableVersion, "1.2.5");
        assert.isNull(state.downloadedVersion);
      }),
    ).pipe(Effect.provide(Layer.merge(TestClock.layer(), harness.layer)));
  });

  it.effect("preserves a queued installer when the feed has no update", () => {
    const harness = makeHarness();

    return Effect.scoped(
      Effect.gen(function* () {
        const updates = yield* DesktopUpdates.DesktopUpdates;
        yield* updates.configure;

        harness.emit("update-available", {
          version: "1.2.4",
          releaseNotes: "## What's changed\n- fix: queued update",
        });
        yield* flushCallbacks;
        harness.emit("update-downloaded", { version: "1.2.4" });
        yield* flushCallbacks;

        yield* updates.check("poll");
        harness.emit("update-not-available");
        yield* flushCallbacks;

        const state = yield* updates.getState;
        assert.equal(state.status, "downloaded");
        assert.equal(state.availableVersion, "1.2.4");
        assert.equal(state.downloadedVersion, "1.2.4");
        assert.deepEqual(state.releaseNotes, [
          { version: "1.2.4", items: ["fix: queued update"], totalItems: 1 },
        ]);
        assert.equal(state.omittedReleaseCount, 0);
        assert.equal(state.downloadPercent, 100);
      }),
    ).pipe(Effect.provide(Layer.merge(TestClock.layer(), harness.layer)));
  });

  it.effect("downloads on startup and refreshes in the background without installing", () => {
    let version = "1.2.4";
    const harness = makeHarness({
      checkForUpdates: Effect.sync(() => harness.emit("update-available", { version })),
      downloadUpdate: Effect.sync(() => harness.emit("update-downloaded", { version })),
    });

    return Effect.scoped(
      Effect.gen(function* () {
        const updates = yield* DesktopUpdates.DesktopUpdates;
        yield* updates.configure;

        yield* TestClock.adjust("15 seconds");
        assert.equal(harness.checkCount(), 1);
        assert.equal((yield* updates.getState).downloadedVersion, "1.2.4");

        yield* TestClock.adjust("59 minutes");
        assert.equal(harness.checkCount(), 1);

        yield* TestClock.adjust("1 minute");
        assert.equal(harness.checkCount(), 2);
        assert.equal(harness.downloadCount(), 1);

        version = "1.2.5";
        harness.emit("resume");
        yield* TestClock.adjust("15 seconds");
        assert.equal(harness.checkCount(), 3);
        assert.equal(harness.downloadCount(), 2);
        assert.equal((yield* updates.getState).downloadedVersion, version);
        assert.deepEqual(harness.installSteps, []);

        version = "1.2.6";
        assert.isTrue((yield* updates.install).accepted);
        assert.equal(harness.checkCount(), 3);
        assert.equal(harness.downloadCount(), 2);
        assert.equal(harness.quitAndInstalls(), 1);
      }),
    ).pipe(Effect.provide(Layer.merge(TestClock.layer(), harness.layer)));
  });

  it.effect(
    "offers but does not download in the background on a machine that is not always on",
    () => {
      const harness = makeHarness({
        alwaysOn: false,
        checkForUpdates: Effect.sync(() => harness.emit("update-available", { version: "1.2.4" })),
        downloadUpdate: Effect.sync(() => harness.emit("update-downloaded", { version: "1.2.4" })),
      });

      return Effect.scoped(
        Effect.gen(function* () {
          const updates = yield* DesktopUpdates.DesktopUpdates;
          yield* updates.configure;

          yield* TestClock.adjust("15 seconds");
          harness.emit("resume");
          yield* TestClock.adjust("1 hour");
          assert.equal(harness.checkCount(), 3);
          assert.equal(harness.downloadCount(), 0);
          assert.equal((yield* updates.getState).availableVersion, "1.2.4");

          assert.isTrue((yield* updates.download).completed);
          assert.equal(harness.downloadCount(), 1);
          assert.equal((yield* updates.getState).downloadedVersion, "1.2.4");
        }),
      ).pipe(Effect.provide(Layer.merge(TestClock.layer(), harness.layer)));
    },
  );

  it.effect("offers but does not download in the background on a metered network", () => {
    const harness = makeHarness({
      metered: true,
      checkForUpdates: Effect.sync(() => harness.emit("update-available", { version: "1.2.4" })),
      downloadUpdate: Effect.sync(() => harness.emit("update-downloaded", { version: "1.2.4" })),
    });

    return Effect.scoped(
      Effect.gen(function* () {
        const updates = yield* DesktopUpdates.DesktopUpdates;
        yield* updates.configure;

        yield* TestClock.adjust("15 seconds");
        harness.emit("resume");
        yield* TestClock.adjust("1 hour");
        assert.equal(harness.checkCount(), 3);
        assert.equal(harness.downloadCount(), 0);
        assert.equal((yield* updates.getState).availableVersion, "1.2.4");

        assert.isTrue((yield* updates.download).completed);
        assert.equal(harness.downloadCount(), 1);
        assert.equal((yield* updates.getState).downloadedVersion, "1.2.4");
      }),
    ).pipe(Effect.provide(Layer.merge(TestClock.layer(), harness.layer)));
  });
  it.effect("limits retries for alternating failed offers across restarts", () => {
    let version = "1.2.4";
    const harness = makeHarness({
      platform: "win32",
      checkForUpdates: Effect.sync(() => harness.emit("update-available", { version })),
      downloadUpdate: Effect.fail(
        new ElectronUpdater.ElectronUpdaterDownloadUpdateError({
          channel: "latest",
          cause: new Error("Invalid signature"),
        }),
      ),
    });
    const wake = (offer: string) =>
      Effect.gen(function* () {
        version = offer;
        harness.emit("resume");
        yield* TestClock.adjust("15 seconds");
      });
    const startup = Effect.gen(function* () {
      const updates = yield* DesktopUpdates.DesktopUpdates;
      yield* updates.configure;
      yield* TestClock.adjust("15 seconds");
      assert.equal((yield* updates.getState).status, "available");
      return updates;
    });
    return Effect.gen(function* () {
      yield* Effect.scoped(
        Effect.gen(function* () {
          yield* startup;
          yield* wake("1.2.4");
          yield* wake("1.2.5");
          yield* wake("1.2.4");
          assert.equal(harness.checkCount(), 4);
          assert.equal(harness.downloadCount(), 2);
        }),
      ).pipe(Effect.provide(harness.layer));

      // Rebuild the service with the same files, as on a relaunch.
      yield* Effect.scoped(
        Effect.gen(function* () {
          const updates = yield* startup;
          assert.equal(harness.downloadCount(), 2);
          yield* TestClock.adjust("23 hours");
          assert.equal(harness.downloadCount(), 2);
          yield* TestClock.adjust("1 hour");
          assert.equal(harness.downloadCount(), 3);
          yield* TestClock.adjust("25 hours");
          assert.equal(harness.downloadCount(), 3);
          assert.isTrue((yield* updates.getState).canRetry);
          assert.isFalse((yield* updates.download).completed);
          assert.equal(harness.downloadCount(), 4);
          yield* wake("1.2.6");
          assert.equal(harness.downloadCount(), 5);
        }),
      ).pipe(Effect.provide(harness.layer));
    }).pipe(Effect.provide(TestClock.layer()));
  });

  it.effect("retries an interrupted transfer after a day without installing", () => {
    const version = "1.2.4";
    const harness = makeHarness({
      platform: "win32",
      checkForUpdates: Effect.sync(() => harness.emit("update-available", { version })),
      downloadUpdate: Effect.suspend(() =>
        harness.downloadCount() === 1
          ? Effect.never
          : Effect.sync(() => harness.emit("update-downloaded", { version })),
      ),
    });
    const startup = Effect.gen(function* () {
      const updates = yield* DesktopUpdates.DesktopUpdates;
      yield* updates.configure;
      yield* TestClock.adjust("15 seconds");
      return updates;
    });
    return Effect.gen(function* () {
      yield* Effect.scoped(startup).pipe(Effect.provide(harness.layer));
      assert.equal(harness.downloadCount(), 1);
      yield* Effect.scoped(
        Effect.gen(function* () {
          const updates = yield* startup;
          assert.equal(harness.downloadCount(), 1);
          yield* TestClock.adjust("24 hours");
          assert.equal(harness.downloadCount(), 2);
          assert.equal((yield* updates.getState).downloadedVersion, version);
          assert.equal(harness.quitAndInstalls(), 0);
        }),
      ).pipe(Effect.provide(harness.layer));
    }).pipe(Effect.provide(TestClock.layer()));
  });

  // bottega: A failed background check should not alert the user before its retry.
  it.effect("reports a background check failure only if the retry also fails", () => {
    const cause = new Error("net::ERR_CONNECTION_CLOSED");
    let online = false;
    const harness = makeHarness({
      checkForUpdates: Effect.suspend(() => {
        if (online) return Effect.sync(() => harness.emit("update-not-available"));
        harness.emit("error", cause);
        return Effect.fail(
          new ElectronUpdater.ElectronUpdaterCheckForUpdatesError({ channel: "latest", cause }),
        );
      }),
    });

    return Effect.scoped(
      Effect.gen(function* () {
        const updates = yield* DesktopUpdates.DesktopUpdates;
        yield* updates.configure;
        const initial = yield* updates.getState;
        yield* TestClock.adjust("15 seconds");
        assert.equal(harness.checkCount(), 1);
        assert.deepEqual(yield* updates.getState, initial);

        online = true;
        yield* TestClock.adjust("2 minutes");
        const current = yield* updates.getState;
        assert.equal(current.status, "up-to-date");
        assert.isFalse(harness.sentStates.some((state) => state.status === "error"));

        online = false;
        harness.emit("resume");
        yield* TestClock.adjust("15 seconds");
        assert.deepEqual(yield* updates.getState, current);
        yield* TestClock.adjust("2 minutes");
        const failed = yield* updates.getState;
        assert.equal(failed.status, "error");
        assert.equal(failed.errorContext, "check");
        assert.equal(harness.checkCount(), 4);
      }),
    ).pipe(Effect.provide(Layer.merge(TestClock.layer(), harness.layer)));
  });

  // bottega: A quiet poll leaves the manual check button enabled.
  it.effect("honors a manual check while the background request is still running", () => {
    const release = Deferred.makeUnsafe<void>();
    const failure = new ElectronUpdater.ElectronUpdaterCheckForUpdatesError({
      channel: "latest",
      cause: new Error("net::ERR_CONNECTION_CLOSED"),
    });
    const harness = makeHarness({
      checkForUpdates: Deferred.await(release).pipe(Effect.andThen(Effect.fail(failure))),
    });

    return Effect.scoped(
      Effect.gen(function* () {
        const updates = yield* DesktopUpdates.DesktopUpdates;
        yield* updates.configure;
        yield* TestClock.adjust("15 seconds");
        assert.isTrue(yield* updates.isActionActive);
        const manual = yield* updates.check("web-ui").pipe(Effect.forkScoped);
        yield* flushCallbacks;
        assert.equal((yield* updates.getState).status, "checking");
        yield* Deferred.succeed(release, undefined);
        const result = yield* Fiber.join(manual);
        assert.isTrue(result.checked);
        assert.equal(result.state.errorContext, "check");
        assert.equal(harness.checkCount(), 1);
      }),
    ).pipe(Effect.provide(Layer.merge(TestClock.layer(), harness.layer)));
  });

  it.effect("keeps an offered update and retries once when a poll fails", () => {
    let online = true;
    const harness = makeHarness({
      checkForUpdates: Effect.suspend(() =>
        online
          ? Effect.void
          : Effect.fail(
              new ElectronUpdater.ElectronUpdaterCheckForUpdatesError({
                channel: null,
                cause: new Error("net::ERR_INTERNET_DISCONNECTED"),
              }),
            ),
      ),
    });

    return Effect.scoped(
      Effect.gen(function* () {
        const updates = yield* DesktopUpdates.DesktopUpdates;
        yield* updates.configure;
        harness.emit("update-available", {
          version: "1.2.4",
          releaseNotes: "## What's changed\n- fix: queued update",
        });
        yield* flushCallbacks;

        online = false;
        yield* TestClock.adjust("15 seconds");
        assert.equal(harness.checkCount(), 1);
        const state = yield* updates.getState;
        assert.equal(state.status, "available");
        assert.equal(state.availableVersion, "1.2.4");
        assert.isNull(state.message);
        assert.lengthOf(state.releaseNotes, 1);

        online = true;
        yield* TestClock.adjust("2 minutes");
        assert.equal(harness.checkCount(), 2);
        assert.equal(harness.downloadCount(), 1);
        yield* TestClock.adjust("2 minutes");
        assert.equal(harness.checkCount(), 2);
      }),
    ).pipe(Effect.provide(Layer.merge(TestClock.layer(), harness.layer)));
  });

  it.effect.each([
    { action: "download", offer: "update-available", found: "1.2.5", accepted: true },
    { action: "install", offer: "update-downloaded", found: "1.2.5", accepted: false },
  ] as const)(
    "a $action waiting out a refresh check acts on what it found ($found)",
    ({ action, offer, found, accepted }) =>
      Effect.gen(function* () {
        const checkStarted = yield* Deferred.make<void>();
        const releaseCheck = yield* Deferred.make<void>();
        const harness = makeHarness({
          checkForUpdates: Deferred.succeed(checkStarted, undefined).pipe(
            Effect.andThen(Deferred.await(releaseCheck)),
            // electron-updater emits the check's outcome before its promise resolves.
            Effect.andThen(
              Effect.sync(() => {
                if (found !== null) harness.emit("update-available", { version: found });
              }),
            ),
          ),
        });

        yield* Effect.scoped(
          Effect.gen(function* () {
            const updates = yield* DesktopUpdates.DesktopUpdates;
            yield* updates.configure;
            harness.emit(offer, { version: "1.2.4" });
            yield* flushCallbacks;

            const checkFiber = yield* updates.check("poll").pipe(Effect.forkScoped);
            yield* Deferred.await(checkStarted);
            const actionFiber = yield* updates[action].pipe(Effect.forkScoped);
            yield* flushCallbacks;

            yield* Deferred.succeed(releaseCheck, undefined);
            assert.isTrue((yield* Fiber.join(checkFiber)).checked);
            assert.equal((yield* Fiber.join(actionFiber)).accepted, accepted);
            const state = yield* updates.getState;
            assert.equal(state.availableVersion, found ?? "1.2.4");
            if (action === "download") assert.equal(state.status, "downloading");
          }),
        ).pipe(Effect.provide(Layer.merge(TestClock.layer(), harness.layer)));
      }),
  );

  it.effect("preserves a queued installer after a background updater error", () => {
    const harness = makeHarness({
      checkForUpdates: Effect.sync(() => harness.emit("update-not-available")),
    });

    return Effect.scoped(
      Effect.gen(function* () {
        const updates = yield* DesktopUpdates.DesktopUpdates;
        yield* updates.configure;
        harness.emit("update-downloaded", { version: "1.2.4" });
        yield* flushCallbacks;

        harness.emit("error", new Error("background updater failure"));
        yield* flushCallbacks;

        const state = yield* updates.getState;
        assert.equal(state.status, "error");
        assert.equal(state.downloadedVersion, "1.2.4");
        assert.isNull(state.errorContext);

        const result = yield* updates.install;
        assert.isTrue(result.accepted);
        assert.isNull(result.state.message);
      }),
    ).pipe(Effect.provide(Layer.merge(TestClock.layer(), harness.layer)));
  });

  it.effect("logs the redacted cause of a rejected update check", () => {
    const cause = Object.assign(
      new Error("request failed for https://user:secret@example.com/update?token=secret"),
      { code: "ERR_UPDATER_LATEST_VERSION_NOT_FOUND" },
    );
    const updaterError = new ElectronUpdater.ElectronUpdaterCheckForUpdatesError({
      channel: null,
      cause,
    });
    const harness = makeHarness({ checkForUpdates: Effect.fail(updaterError) });
    const loggedAnnotations: Array<Record<string, unknown>> = [];
    const logger = Logger.make(({ fiber }) => {
      const annotations = fiber.getRef(References.CurrentLogAnnotations);
      if (annotations.errorTag === "ElectronUpdaterCheckForUpdatesError") {
        loggedAnnotations.push(annotations);
      }
    });

    return Effect.scoped(
      Effect.gen(function* () {
        const updates = yield* DesktopUpdates.DesktopUpdates;
        yield* updates.configure;

        yield* updates.check("manual");

        const state = yield* updates.getState;
        const loggedAnnotation = loggedAnnotations.at(-1);
        assert.isDefined(loggedAnnotation);
        assert.equal(loggedAnnotation.errorTag, "ElectronUpdaterCheckForUpdatesError");
        assert.isNull(loggedAnnotation.channel);
        assert.equal(
          loggedAnnotation.cause,
          "Error [ERR_UPDATER_LATEST_VERSION_NOT_FOUND]: request failed for [redacted URL]",
        );
        assert.notProperty(loggedAnnotation, "error");
        assert.notInclude(Object.values(loggedAnnotation).map(String).join(" "), "secret");
        assert.equal(
          state.message,
          "Electron updater failed to check for updates on channel default.",
        );
        assert.notInclude(state.message ?? "", "secret");
      }),
    ).pipe(
      Effect.provide(
        Layer.mergeAll(
          TestClock.layer(),
          harness.layer,
          Logger.layer([logger], { mergeWithExisting: false }),
        ),
      ),
    );
  });

  it.effect("downloads the newest release published since the last check", () => {
    // electron-updater downloads the release its last checkForUpdates found.
    let published = "1.2.4";
    let lastChecked: string | undefined;
    const harness = makeHarness({
      checkForUpdates: Effect.sync(() => {
        lastChecked = published;
        harness.emit("update-available", { version: published });
      }),
      downloadUpdate: Effect.sync(() => {
        harness.emit("update-downloaded", { version: lastChecked });
      }),
    });

    return Effect.scoped(
      Effect.gen(function* () {
        const updates = yield* DesktopUpdates.DesktopUpdates;
        yield* updates.configure;
        yield* updates.check("poll");
        yield* flushCallbacks;
        assert.equal((yield* updates.getState).availableVersion, "1.2.4");

        published = "1.2.5";
        const result = yield* updates.download;
        yield* flushCallbacks;
        assert.isTrue(result.completed);
        assert.equal((yield* updates.getState).downloadedVersion, "1.2.5");
        const checks = harness.checkCount();
        yield* TestClock.adjust("5 seconds");
        assert.isTrue((yield* updates.install).accepted);
        assert.equal(harness.checkCount(), checks);
      }),
    ).pipe(Effect.provide(Layer.merge(TestClock.layer(), harness.layer)));
  });

  it.effect("installs the retained download when a stale feed offers an older release", () => {
    let published: string | null = "1.2.5";
    let installedVersion: string | null | undefined;
    const harness = makeHarness({
      checkForUpdates: Effect.sync(() => harness.emit("update-available", { version: published })),
      downloadUpdate: Effect.sync(() => harness.emit("update-downloaded", { version: "1.2.5" })),
      quitAndInstall: Effect.sync(() => {
        installedVersion = harness.sentStates.at(-1)?.downloadedVersion;
      }),
    });

    return Effect.scoped(
      Effect.gen(function* () {
        const updates = yield* DesktopUpdates.DesktopUpdates;
        yield* updates.configure;
        yield* updates.check("poll");
        yield* updates.download;
        yield* flushCallbacks;

        published = "1.2.4";
        yield* TestClock.adjust("2 minutes");
        const checks = harness.checkCount();
        const result = yield* updates.installPrepared("1.2.5");
        assert.isTrue(result.accepted);
        assert.equal(harness.downloadCount(), 1);
        assert.equal(harness.checkCount(), checks);
        assert.equal(installedVersion, "1.2.5");
      }),
    ).pipe(Effect.provide(Layer.merge(TestClock.layer(), harness.layer)));
  });

  it.effect("requires fresh confirmation when cache recovery downloads another release", () => {
    const harness = makeHarness({
      checkForUpdates: Effect.sync(() => harness.emit("update-available", { version: "1.2.5" })),
      downloadUpdate: Effect.sync(() => harness.emit("update-downloaded", { version: "1.2.5" })),
    });
    return Effect.scoped(
      Effect.gen(function* () {
        const updates = yield* DesktopUpdates.DesktopUpdates;
        yield* updates.configure;
        yield* nextPublishedState(() =>
          harness.emit("update-downloaded", { version: "1.2.4", downloadedFile: "/cache/update" }),
        );
        harness.deletedFiles.add("/cache/update");
        const result = yield* updates.installPrepared("1.2.4");
        assert.equal(result.state.downloadedVersion, "1.2.5");
        assert.isFalse(result.accepted);
        assert.equal(harness.quitAndInstalls(), 0);
        assert.isTrue((yield* updates.installPrepared("1.2.5")).accepted);
      }),
    ).pipe(Effect.provide(Layer.merge(TestClock.layer(), harness.layer)));
  });

  // bottega: Installing a retained download first looks for a newer release.
  it.effect("defers a stale download's install to the newer release that replaced it", () => {
    const harness = makeHarness({
      checkForUpdates: Effect.sync(() => harness.emit("update-available", { version: "1.2.5" })),
      downloadUpdate: Effect.sync(() => harness.emit("update-downloaded", { version: "1.2.5" })),
    });
    return Effect.scoped(
      Effect.gen(function* () {
        const updates = yield* DesktopUpdates.DesktopUpdates;
        yield* updates.configure;
        harness.emit("update-downloaded", { version: "1.2.4", downloadedFile: "/cache/update" });
        yield* flushCallbacks;

        const downloaded = yield* Stream.runHead(
          Stream.filter(
            (yield* updates.subscribe).changes,
            (state) => state.downloadedVersion === "1.2.5",
          ),
        ).pipe(Effect.forkChild);
        const result = yield* updates.installLocal("1.2.4");
        assert.isFalse(result.accepted);
        assert.isFalse(result.completed);
        assert.equal(result.state.availableVersion, "1.2.5");
        assert.equal(harness.quitAndInstalls(), 0);

        // The newer release downloads in the background; nothing installs by itself.
        yield* Fiber.join(downloaded);
        assert.equal((yield* updates.getState).downloadedVersion, "1.2.5");
        assert.equal(harness.quitAndInstalls(), 0);

        // The user confirms again, and the download the check just made installs without re-checking.
        const install = yield* updates.installLocal("1.2.5");
        assert.isTrue(install.accepted);
        assert.equal(harness.quitAndInstalls(), 1);
      }),
    ).pipe(Effect.provide(Layer.merge(TestClock.layer(), harness.layer)));
  });

  it.effect("downloads nothing when the feed's second answer is the old release again", () => {
    // The install's look finds 1.2.5, but the download's own look at the feed finds 1.2.4
    // again: a mirror can lag. Nothing older than the release just found is downloaded.
    let answers = 0;
    const harness = makeHarness({
      checkForUpdates: Effect.sync(() => {
        answers += 1;
        harness.emit("update-available", { version: answers === 1 ? "1.2.5" : "1.2.4" });
      }),
      downloadUpdate: Effect.sync(() => harness.emit("update-downloaded", { version: "1.2.4" })),
    });
    return Effect.scoped(
      Effect.gen(function* () {
        const updates = yield* DesktopUpdates.DesktopUpdates;
        yield* updates.configure;
        harness.emit("update-downloaded", { version: "1.2.4", downloadedFile: "/cache/update" });
        yield* flushCallbacks;

        const failed = yield* Stream.runHead(
          Stream.filter(
            (yield* updates.subscribe).changes,
            (state) => state.errorContext === "download",
          ),
        ).pipe(Effect.forkChild);
        const result = yield* updates.installLocal("1.2.4");
        assert.isFalse(result.accepted);
        // The download of the newer release fails for the lagging feed: nothing is downloaded.
        yield* Fiber.join(failed);
        assert.equal(harness.downloadCount(), 0);
        assert.equal(harness.quitAndInstalls(), 0);
        assert.notEqual((yield* updates.getState).downloadedVersion, "1.2.5");
      }),
    ).pipe(Effect.provide(Layer.merge(TestClock.layer(), harness.layer)));
  });

  it.effect(
    "a check that is running when the user installs ends with the newer release downloaded",
    () =>
      Effect.gen(function* () {
        const run = Effect.fnUntraced(function* (gateOpensBeforeTheWait: boolean) {
          const gate = yield* Deferred.make<void>();
          const bothStarted = yield* Deferred.make<void>();
          const harness = makeHarness({
            checkForUpdates: Effect.gen(function* () {
              if (harness.checkCount() === 2) yield* Deferred.succeed(bothStarted, undefined);
              yield* Deferred.await(gate);
              harness.emit("update-available", { version: "1.2.5" });
            }),
            downloadUpdate: Effect.sync(() =>
              harness.emit("update-downloaded", { version: "1.2.5" }),
            ),
          });
          yield* Effect.scoped(
            Effect.gen(function* () {
              const updates = yield* DesktopUpdates.DesktopUpdates;
              yield* updates.configure;
              harness.emit("update-downloaded", {
                version: "1.2.4",
                downloadedFile: "/cache/update",
              });
              yield* flushCallbacks;

              // A manual check is still on its way when the user installs: the install's look
              // shares it, and both see the release that replaced the download.
              const manual = yield* updates.check("web-ui").pipe(Effect.forkChild);
              yield* flushCallbacks;
              const install = yield* updates.installLocal("1.2.4").pipe(Effect.forkChild);
              yield* Deferred.await(bothStarted);
              const downloaded = yield* Stream.runHead(
                Stream.filter(
                  (yield* updates.subscribe).changes,
                  (state) => state.downloadedVersion === "1.2.5",
                ),
              ).pipe(Effect.forkChild);
              if (gateOpensBeforeTheWait) {
                yield* Deferred.succeed(gate, undefined);
              } else {
                // The check answers past the install's ten seconds: the install of the old
                // download is refused beside the newer offer, and the newer release downloads.
                yield* TestClock.adjust("10 seconds");
                yield* Deferred.succeed(gate, undefined);
              }
              const result = yield* Fiber.join(install);
              assert.isFalse(result.accepted);
              assert.equal(harness.quitAndInstalls(), 0);
              yield* Fiber.join(manual);

              yield* Fiber.join(downloaded);
              assert.equal((yield* updates.getState).downloadedVersion, "1.2.5");
              assert.equal(harness.quitAndInstalls(), 0);
            }),
          ).pipe(Effect.provide(Layer.merge(TestClock.layer(), harness.layer)));
        });
        yield* run(true);
        yield* run(false);
      }),
  );

  it.effect("installs the retained download when the re-check fails", () => {
    const cause = new Error("net::ERR_INTERNET_DISCONNECTED");
    const harness = makeHarness({
      checkForUpdates: Effect.fail(
        new ElectronUpdater.ElectronUpdaterCheckForUpdatesError({ channel: "latest", cause }),
      ),
    });
    return Effect.scoped(
      Effect.gen(function* () {
        const updates = yield* DesktopUpdates.DesktopUpdates;
        yield* updates.configure;
        harness.emit("update-downloaded", { version: "1.2.4", downloadedFile: "/cache/update" });
        yield* flushCallbacks;

        const result = yield* updates.installLocal("1.2.4");
        assert.isTrue(result.accepted);
        assert.equal(harness.quitAndInstalls(), 1);
      }),
    ).pipe(Effect.provide(Layer.merge(TestClock.layer(), harness.layer)));
  });

  it.effect("installs the retained download when the re-check never answers", () =>
    Effect.gen(function* () {
      const run = Effect.fnUntraced(function* (inErrorState: boolean, withOpenRefresh = false) {
        const harness = makeHarness({
          checkForUpdates: Effect.never,
          // The look outlives the install's wait and its error event arrives late, while the
          // install prepares: it is the look's error, not the install's, and the install completes.
          prepareInstall: Effect.sync(() =>
            harness.emit("error", new Error("net::ERR_INTERNET_DISCONNECTED")),
          ),
        });
        yield* Effect.scoped(
          Effect.gen(function* () {
            const updates = yield* DesktopUpdates.DesktopUpdates;
            yield* updates.configure;
            harness.emit("update-downloaded", {
              version: "1.2.4",
              downloadedFile: "/cache/update",
            });
            yield* flushCallbacks;
            if (inErrorState) {
              // A download retained in the error state — a failed install before it — stays
              // installable while the look runs: the look publishes no state of its own.
              harness.emit("error", new Error("net::ERR_INTERNET_DISCONNECTED"));
              yield* flushCallbacks;
              assert.equal((yield* updates.getState).status, "error");
            }
            if (withOpenRefresh) {
              // An unanswered open-time quiet refresh shares the non-reserving look so installing
              // still completes at the 10-second bound instead of waiting on an updater reservation.
              yield* updates.check("web-ui", { quiet: true }).pipe(Effect.forkChild);
              yield* flushCallbacks;
            }

            const install = yield* updates.installLocal("1.2.4").pipe(Effect.forkChild);
            yield* flushCallbacks;
            // Ten seconds without an answer is offline enough: the download installs as today.
            yield* TestClock.adjust("10 seconds");
            const result = yield* Fiber.join(install);
            assert.isTrue(result.accepted);
            assert.equal(harness.quitAndInstalls(), 1);
            if (withOpenRefresh) assert.equal(harness.checkCount(), 1);
          }),
        ).pipe(Effect.provide(Layer.merge(TestClock.layer(), harness.layer)));
      });
      yield* run(false);
      yield* run(true);
      yield* run(false, true);
    }),
  );

  it.effect("a check a minute ago does not skip the look of an install", () => {
    const harness = makeHarness({
      checkForUpdates: Effect.sync(() => harness.emit("update-not-available", {})),
    });
    return Effect.scoped(
      Effect.gen(function* () {
        const updates = yield* DesktopUpdates.DesktopUpdates;
        yield* updates.configure;
        const check = yield* updates.check("web-ui");
        assert.isTrue(check.checked);
        harness.emit("update-downloaded", { version: "1.2.4", downloadedFile: "/cache/update" });
        yield* flushCallbacks;
        yield* TestClock.adjust("1 minute");
        const checksBefore = harness.checkCount();

        // The feed offers nothing newer, so the download installs — but the install looked.
        const result = yield* updates.installLocal("1.2.4");
        assert.isTrue(result.accepted);
        assert.equal(harness.checkCount(), checksBefore + 1);
        assert.equal(harness.quitAndInstalls(), 1);
      }),
    ).pipe(Effect.provide(Layer.merge(TestClock.layer(), harness.layer)));
  });

  it.effect("an install whose archive is gone waits out a running check and downloads again", () =>
    Effect.gen(function* () {
      const checkStarted = yield* Deferred.make<void>();
      const releaseCheck = yield* Deferred.make<void>();
      const harness = makeHarness({
        checkForUpdates: Deferred.succeed(checkStarted, undefined).pipe(
          Effect.andThen(Deferred.await(releaseCheck)),
          Effect.andThen(Effect.sync(() => harness.emit("update-available", { version: "1.2.4" }))),
        ),
        downloadUpdate: Effect.sync(() => harness.emit("update-downloaded", { version: "1.2.4" })),
      });

      yield* Effect.scoped(
        Effect.gen(function* () {
          const updates = yield* DesktopUpdates.DesktopUpdates;
          yield* updates.configure;
          yield* nextPublishedState(() =>
            harness.emit("update-downloaded", {
              version: "1.2.4",
              downloadedFile: "/cache/update",
            }),
          );
          harness.deletedFiles.add("/cache/update");

          const check = yield* updates.check("poll").pipe(Effect.forkScoped);
          yield* Deferred.await(checkStarted);
          const install = yield* updates.install.pipe(Effect.forkScoped);
          yield* flushCallbacks;
          yield* Deferred.succeed(releaseCheck, undefined);
          yield* Fiber.join(check);

          assert.isTrue((yield* Fiber.join(install)).accepted);
          assert.equal(harness.downloadCount(), 1);
          assert.equal(harness.quitAndInstalls(), 1);
        }),
      ).pipe(Effect.provide(Layer.merge(TestClock.layer(), harness.layer)));
    }),
  );

  it.effect("restores download state and permits retry after interruption", () =>
    Effect.gen(function* () {
      const actionStarted = yield* Deferred.make<void>();
      let disableDifferentialCalls = 0;
      const harness = makeHarness({
        setDisableDifferentialDownload: Effect.suspend(() => {
          disableDifferentialCalls += 1;
          if (disableDifferentialCalls === 1) {
            return Effect.void;
          }
          if (disableDifferentialCalls === 2) {
            return Deferred.succeed(actionStarted, undefined).pipe(Effect.andThen(Effect.never));
          }
          return Effect.void;
        }),
      });

      yield* Effect.scoped(
        Effect.gen(function* () {
          const updates = yield* DesktopUpdates.DesktopUpdates;
          yield* updates.configure;
          harness.emit("update-available", { version: "1.2.4" });
          yield* flushCallbacks;

          const downloadFiber = yield* updates.download.pipe(Effect.forkScoped);
          yield* Deferred.await(actionStarted);
          yield* Fiber.interrupt(downloadFiber);

          const interruptedState = yield* updates.getState;
          assert.equal(interruptedState.status, "available");
          assert.isNull(interruptedState.message);

          harness.emit("download-progress", { percent: 45 });
          yield* flushCallbacks;
          assert.deepEqual(yield* updates.getState, interruptedState);

          const retry = yield* updates.download;
          assert.isTrue(retry.accepted);
          assert.isTrue(retry.completed);
        }),
      ).pipe(Effect.provide(Layer.merge(TestClock.layer(), harness.layer)));
    }),
  );

  it.effect("marks the backend stop for an install as an update restart", () => {
    let markersAtStop: ReadonlyArray<string> = [];
    let inProgressAtStop: string | undefined;
    const harness = makeHarness({
      stopBackend: Effect.sync(() => {
        markersAtStop = [...harness.updateRestartMarkers];
        inProgressAtStop = harness.updateInProgressMarker();
      }),
    });

    return Effect.scoped(
      Effect.gen(function* () {
        yield* TestClock.setTime(1_000);
        const environment = yield* DesktopEnvironment.DesktopEnvironment;
        const updates = yield* DesktopUpdates.DesktopUpdates;
        yield* updates.configure;
        harness.emit("update-downloaded", { version: "1.2.4" });
        yield* flushCallbacks;

        assert.isTrue((yield* updates.install).accepted);
        assert.deepEqual(markersAtStop, [
          environment.path.join(environment.baseDir, "runtime", DESKTOP_UPDATE_RESTART_MARKER_FILE),
        ]);
        // SSH launchers wait on this until the replacement backend publishes its runtime.
        assert.deepEqual(JSON.parse(inProgressAtStop ?? "null"), {
          startedAt: 1_000,
          expiresAt: 61_000,
        });
        assert.isDefined(harness.updateInProgressMarker());
      }),
    ).pipe(Effect.provide(Layer.merge(TestClock.layer(), harness.layer)));
  });

  it.effect("flags an install that did not apply and keeps the flag through checks", () => {
    const harness = makeHarness({
      installRecord: JSON.stringify({ fromVersion: "1.2.3", targetVersion: "1.2.4" }),
    });

    return Effect.scoped(
      Effect.gen(function* () {
        const updates = yield* DesktopUpdates.DesktopUpdates;
        yield* updates.configure;
        assert.equal((yield* updates.getState).notAppliedVersion, "1.2.4");
        assert.isDefined(harness.previousInstallRecord());

        harness.emit("update-available", { version: "1.2.4" });
        yield* flushCallbacks;
        const state = yield* updates.getState;
        assert.equal(state.status, "available");
        assert.equal(state.notAppliedVersion, "1.2.4");
        yield* TestClock.adjust("15 seconds");
        assert.equal(harness.downloadCount(), 0);
      }),
    ).pipe(Effect.provide(Layer.merge(TestClock.layer(), harness.layer)));
  });

  // regression: #52086 a launch while the Windows installer was still running flagged a failure
  it.effect("waits for a recent install to finish before flagging it as not applied", () => {
    const harness = makeHarness({
      checkForUpdates: Effect.sync(() => harness.emit("update-available", { version: "1.2.4" })),
      installRecord: JSON.stringify({
        fromVersion: "1.2.3",
        targetVersion: "1.2.4",
        startedAt: 1_000,
      }),
    });

    return Effect.scoped(
      Effect.gen(function* () {
        yield* TestClock.setTime(31_000);
        const updates = yield* DesktopUpdates.DesktopUpdates;
        yield* updates.configure;
        assert.isUndefined((yield* updates.getState).notAppliedVersion);
        assert.isDefined(harness.previousInstallRecord());

        yield* TestClock.adjust("5 minutes");
        assert.equal((yield* updates.getState).notAppliedVersion, "1.2.4");
        assert.equal(harness.downloadCount(), 0);
      }),
    ).pipe(Effect.provide(Layer.merge(TestClock.layer(), harness.layer)));
  });

  // regression: #19291 an install that did apply was still flagged as not applied
  it.effect("does not flag an install that applied", () => {
    const harness = makeHarness({
      installRecord: JSON.stringify({ fromVersion: "1.2.2", targetVersion: "1.2.3" }),
    });

    return Effect.scoped(
      Effect.gen(function* () {
        const updates = yield* DesktopUpdates.DesktopUpdates;
        yield* updates.configure;
        assert.isUndefined((yield* updates.getState).notAppliedVersion);
        assert.isUndefined(harness.previousInstallRecord());
      }),
    ).pipe(Effect.provide(Layer.merge(TestClock.layer(), harness.layer)));
  });

  it.effect.each(["staged", "failed", "error event"] as const)(
    "overlaps native preparation with backend stop and waits before committing or recovering (%s)",
    (outcome) =>
      Effect.gen(function* () {
        const stopping = yield* Deferred.make<void>();
        const stopped = yield* Deferred.make<void>();
        const staged = yield* Deferred.make<void>();
        const harness = makeHarness({
          stopBackend: Deferred.succeed(stopping, undefined).pipe(
            Effect.andThen(Deferred.await(stopped)),
          ),
          prepareInstall: Effect.gen(function* () {
            yield* Deferred.await(stopping);
            const cause = new Error("Squirrel rejected the archive");
            if (outcome === "failed") harness.emit("error", cause);
            yield* Deferred.succeed(staged, undefined);
            if (outcome === "failed") {
              return yield* new ElectronUpdater.ElectronUpdaterQuitAndInstallError({
                channel: "latest",
                isSilent: true,
                isForceRunAfter: true,
                cause,
              });
            }
          }),
        });
        yield* Effect.scoped(
          Effect.gen(function* () {
            const updates = yield* DesktopUpdates.DesktopUpdates;
            yield* updates.configure;
            yield* nextPublishedState(() =>
              harness.emit("update-downloaded", { version: "1.2.4" }),
            );
            const installing = yield* updates.install.pipe(Effect.forkChild);
            yield* Deferred.await(staged);
            if (outcome === "error event") harness.emit("error", new Error("Installer failed"));
            assert.notInclude(harness.installSteps, "startBackend");
            assert.equal(harness.quitAndInstalls(), 0);
            yield* Deferred.succeed(stopped, undefined);
            yield* Fiber.join(installing);
            if (outcome !== "staged") {
              assert.deepEqual(harness.installSteps, ["closeSshTunnels", "startBackend"]);
              assert.equal((yield* updates.getState).errorContext, "install");
              assert.isUndefined(harness.updateInProgressMarker());
            } else {
              assert.equal(harness.quitAndInstalls(), 1);
            }
          }),
        ).pipe(Effect.provide(Layer.merge(TestClock.layer(), harness.layer)));
      }),
  );

  // regression: #20103 Squirrel.Mac renamed the app on a channel switch and could not relaunch it
  it.effect("keeps the installed macOS app name when installing an update", () => {
    const harness = makeHarness();
    // bottega: DesktopEnvironment uses Bottega's appUserModelId for ShipIt cache paths.
    const statePath = `/tmp/t3-desktop-updates-home-${process.pid}/Library/Caches/app.getbottega.desktop.ShipIt/ShipItState.plist`;
    const staged = {
      targetBundleURL: "file:///Applications/Bottega%20Code%20(Nightly).app/",
      launchAfterInstallation: false,
    };
    harness.files.set(statePath, JSON.stringify({ ...staged, useUpdateBundleName: true }));

    return Effect.scoped(
      Effect.gen(function* () {
        const updates = yield* DesktopUpdates.DesktopUpdates;
        yield* updates.configure;
        harness.emit("update-downloaded", { version: "1.2.4" });
        yield* flushCallbacks;
        yield* updates.install;
        assert.equal(harness.quitAndInstalls(), 1);
        assert.deepEqual(JSON.parse(harness.files.get(statePath) ?? ""), {
          ...staged,
          useUpdateBundleName: false,
        });
      }),
    ).pipe(Effect.provide(Layer.merge(TestClock.layer(), harness.layer)));
  });

  it.effect("keeps windows and restarts backends when quitAndInstall fails", () => {
    const harness = makeHarness({
      quitAndInstall: Effect.fail(
        new ElectronUpdater.ElectronUpdaterQuitAndInstallError({
          channel: "latest",
          isSilent: true,
          isForceRunAfter: true,
          cause: new Error("installer refused"),
        }),
      ),
    });

    return Effect.scoped(
      Effect.gen(function* () {
        const desktopState = yield* DesktopState.DesktopState;
        const updates = yield* DesktopUpdates.DesktopUpdates;
        yield* updates.configure;
        harness.emit("update-downloaded", { version: "1.2.4" });
        yield* flushCallbacks;

        const result = yield* updates.install;
        assert.isTrue(result.accepted);
        assert.equal(
          result.state.message,
          "Electron updater failed to quit and install the update on channel latest (silent: true, force run after: true). Error: installer refused",
        );
        assert.isFalse(yield* Ref.get(desktopState.quitting));
        assert.deepEqual(harness.installSteps, [
          "closeSshTunnels",
          "quitAndInstall",
          "startBackend",
        ]);
        assert.equal(harness.updateRestartMarkers.size, 0);
        assert.isUndefined(harness.updateInProgressMarker());
        assert.equal(harness.installRecords.size, 0);
      }),
    ).pipe(Effect.provide(Layer.merge(TestClock.layer(), harness.layer)));
  });

  it.effect("restores only desired-running instances after an installer error event", () => {
    const starts: string[] = [];
    const stops: string[] = [];
    const makeInstance = (id: DesktopBackendPool.BackendInstanceId, initiallyRunning: boolean) => {
      let desiredRunning = initiallyRunning;
      return {
        id,
        label: Effect.succeed(id),
        currentConfig: Effect.succeedNone,
        start: Effect.sync(() => {
          starts.push(id);
          desiredRunning = true;
        }),
        stop: () =>
          Effect.sync(() => {
            stops.push(id);
            desiredRunning = false;
          }),
        snapshot: Effect.sync(() => ({
          desiredRunning,
          ready: false,
          activePid: Option.none(),
          restartAttempt: 0,
          restartScheduled: false,
        })),
        waitForReady: () => Effect.succeed(true),
      } satisfies DesktopBackendPool.DesktopBackendInstance;
    };
    const primary = makeInstance(DesktopBackendPool.PRIMARY_INSTANCE_ID, false);
    const wsl = makeInstance(DesktopBackendPool.BackendInstanceId("wsl:default"), true);
    const harness = makeHarness({
      backendInstances: [primary, wsl],
      checkForUpdates: Effect.never,
    });

    return Effect.scoped(
      Effect.gen(function* () {
        const updates = yield* DesktopUpdates.DesktopUpdates;
        yield* updates.configure;
        harness.emit("update-downloaded", { version: "1.2.4" });
        yield* flushCallbacks;

        // The install is the local user's, and its look for a newer release never answers:
        // it is still pending when the installer's own error event arrives. That error is the
        // install's, so the recovery runs as always.
        const install = yield* updates.installLocal("1.2.4").pipe(Effect.forkChild);
        yield* flushCallbacks;
        yield* TestClock.adjust("10 seconds");
        yield* Fiber.join(install);
        assert.sameMembers(stops, [primary.id, wsl.id]);
        assert.isFalse((yield* wsl.snapshot).desiredRunning);
        const { changes } = yield* updates.subscribe;
        const recovered = yield* Stream.runHead(changes).pipe(Effect.forkChild);
        yield* flushCallbacks;
        harness.emit("error", new Error("native installer refused"));
        const failed = Option.getOrThrow(yield* Fiber.join(recovered));
        assert.equal(failed.errorContext, "install");
        assert.equal(
          failed.message,
          "Desktop updater install operation reported an error. Error: native installer refused",
        );

        assert.deepEqual(starts, [wsl.id]);
        assert.isFalse((yield* primary.snapshot).desiredRunning);
        assert.isTrue((yield* wsl.snapshot).desiredRunning);
      }),
    ).pipe(Effect.provide(Layer.merge(TestClock.layer(), harness.layer)));
  });

  it.effect("persists channel changes through the settings service", () => {
    const harness = makeHarness();

    return Effect.scoped(
      Effect.gen(function* () {
        const settings = yield* DesktopAppSettings.DesktopAppSettings;
        const updates = yield* DesktopUpdates.DesktopUpdates;
        yield* updates.configure;

        const state = yield* updates.setChannel("nightly");
        const persistedSettings = yield* settings.get;

        assert.equal(state.channel, "nightly");
        assert.equal(persistedSettings.updateChannel, "nightly");
        assert.equal(persistedSettings.updateChannelConfiguredByUser, true);
      }),
    ).pipe(Effect.provide(Layer.merge(TestClock.layer(), harness.layer)));
  });

  it.effect("waits out an in-flight quiet refresh before switching update channels", () =>
    Effect.gen(function* () {
      const gates: Array<{
        readonly started: Deferred.Deferred<void>;
        readonly release: Deferred.Deferred<void>;
        readonly onRelease: () => void;
      }> = [];
      const harness = makeHarness({
        beforeSetUpdateChannel: Effect.void,
        checkForUpdates: Effect.suspend(() => {
          const next = gates.shift();
          return next
            ? Deferred.succeed(next.started, undefined).pipe(
                Effect.andThen(Deferred.await(next.release)),
                Effect.andThen(Effect.sync(next.onRelease)),
              )
            : Effect.void;
        }),
      });

      yield* Effect.scoped(
        Effect.gen(function* () {
          const updates = yield* DesktopUpdates.DesktopUpdates;
          yield* updates.configure;
          harness.emit("update-available", { version: "1.2.4" });
          yield* flushCallbacks;

          const quietGate = {
            started: yield* Deferred.make<void>(),
            release: yield* Deferred.make<void>(),
            onRelease: () => harness.emit("update-available", { version: "1.2.4" }),
          };
          const channelGate = {
            started: yield* Deferred.make<void>(),
            release: yield* Deferred.make<void>(),
            onRelease: () =>
              harness.emit("update-available", { version: "1.2.4-nightly.20261027.1" }),
          };
          gates.push(quietGate, channelGate);

          const refresh = yield* updates.check("web-ui", { quiet: true }).pipe(Effect.forkChild);
          yield* Deferred.await(quietGate.started);
          const switching = yield* updates
            .setChannel("nightly", { minimumVersion: "1.2.4-nightly.20261027.1" })
            .pipe(Effect.forkChild);
          yield* flushCallbacks;

          // The channel stays unchanged until the old-track quiet refresh finishes.
          assert.equal(harness.checkCount(), 1);
          assert.equal((yield* updates.getState).channel, "latest");

          yield* Deferred.succeed(quietGate.release, undefined);
          yield* Fiber.join(refresh);
          yield* TestClock.adjust("1 second");
          yield* Deferred.await(channelGate.started);

          assert.equal(harness.checkCount(), 2);
          assert.equal((yield* updates.getState).channel, "nightly");
          // Quiet refreshes arriving while the channel switch runs are skipped.
          assert.isFalse((yield* updates.check("web-ui", { quiet: true })).checked);
          assert.equal(harness.checkCount(), 2);

          yield* Deferred.succeed(channelGate.release, undefined);
          const switched = yield* Fiber.join(switching);
          assert.equal(switched.channel, "nightly");
          assert.equal(switched.status, "available");
          assert.equal(switched.availableVersion, "1.2.4-nightly.20261027.1");
        }),
      ).pipe(Effect.provide(Layer.merge(TestClock.layer(), harness.layer)));

      // An unanswered quiet refresh refuses a channel switch after the retry window without
      // mutating the track, while still keeping local installs bounded to 10 seconds.
      let hangChecks = false;
      const hungHarness = makeHarness({
        beforeSetUpdateChannel: Effect.void,
        checkForUpdates: Effect.suspend(() => (hangChecks ? Effect.never : Effect.void)),
      });
      yield* Effect.scoped(
        Effect.gen(function* () {
          const updates = yield* DesktopUpdates.DesktopUpdates;
          yield* updates.configure;
          // Let the startup poll finish before arming the hung quiet refresh so the 30-second
          // channel-switch wait does not overlap the 15-second startup poller.
          yield* TestClock.adjust("15 seconds");
          hangChecks = true;
          hungHarness.emit("update-downloaded", {
            version: "1.2.4",
            downloadedFile: "/cache/update",
          });
          yield* flushCallbacks;

          const checksBefore = hungHarness.checkCount();
          yield* updates.check("web-ui", { quiet: true }).pipe(Effect.forkChild);
          yield* flushCallbacks;

          const switching = yield* updates
            .setChannel("nightly")
            .pipe(Effect.flip, Effect.forkChild);
          yield* flushCallbacks;
          yield* TestClock.adjust("30 seconds");
          const error = yield* Fiber.join(switching);
          assert.equal(error._tag, "DesktopUpdateActionInProgressError");
          if (error._tag === "DesktopUpdateActionInProgressError") {
            assert.equal(error.action, "check");
          }
          assert.equal((yield* updates.getState).channel, "latest");
          assert.equal(hungHarness.checkCount(), checksBefore + 1);

          const install = yield* updates.installLocal("1.2.4").pipe(Effect.forkChild);
          yield* flushCallbacks;
          yield* TestClock.adjust("10 seconds");
          const installed = yield* Fiber.join(install);
          assert.isTrue(installed.accepted);
          assert.equal(hungHarness.quitAndInstalls(), 1);
          assert.equal(hungHarness.checkCount(), checksBefore + 1);
        }),
      ).pipe(Effect.provide(Layer.merge(TestClock.layer(), hungHarness.layer)));
    }),
  );

  it.effect("offers older releases only to checks that leave the running build's track", () => {
    const harness = makeHarness({ beforeSetUpdateChannel: Effect.void });

    return Effect.scoped(
      Effect.gen(function* () {
        const updates = yield* DesktopUpdates.DesktopUpdates;
        yield* updates.configure;
        const before = harness.checkAllowedDowngrade.length;
        yield* updates.setChannel("nightly");
        yield* updates.setChannel("latest");
        yield* updates.check("remote-update", { allowDowngrade: true });

        // Back on its own Stable track the build never needs an older release.
        assert.deepEqual(harness.checkAllowedDowngrade.slice(before), [true, false, true]);
        assert.isFalse(harness.allowDowngrade());
      }),
    ).pipe(Effect.provide(Layer.merge(TestClock.layer(), harness.layer)));
  });

  it.effect.each([true, false])(
    "the install's look offers older releases only off the build's track (cross-track: %s)",
    (crossTrack) =>
      Effect.gen(function* () {
        const run = Effect.fnUntraced(function* (
          mode: "install-only" | "with-open-refresh" | "with-manual-overlap",
        ) {
          const gates: Array<{
            readonly started: Deferred.Deferred<void>;
            readonly release: Deferred.Deferred<void>;
          }> = [];
          const harness = makeHarness({
            beforeSetUpdateChannel: Effect.void,
            ...(crossTrack ? { appVersion: "1.2.4-nightly.20261027.1" } : {}),
            checkForUpdates: Effect.suspend(() => {
              const next = gates.shift();
              return next
                ? Deferred.succeed(next.started, undefined).pipe(
                    Effect.andThen(Deferred.await(next.release)),
                  )
                : Effect.void;
            }),
          });

          yield* Effect.scoped(
            Effect.gen(function* () {
              const updates = yield* DesktopUpdates.DesktopUpdates;
              yield* updates.configure;
              // A Nightly build guarded onto Stable keeps a Stable download; a Stable build keeps
              // its own. An open-time quiet refresh shares the install's look on both tracks and
              // leaves allowDowngrade restored even when a reserved check overlaps it.
              if (crossTrack) {
                yield* updates.setChannel("latest", { minimumVersion: "1.2.3" });
              }
              harness.emit("update-downloaded", {
                version: "1.2.4",
                downloadedFile: "/cache/update",
              });
              yield* flushCallbacks;
              assert.equal((yield* updates.getState).downloadedVersion, "1.2.4");

              const before = harness.checkAllowedDowngrade.length;
              if (mode === "with-open-refresh") {
                const started = yield* Deferred.make<void>();
                const release = yield* Deferred.make<void>();
                gates.push({ started, release });
                const refresh = yield* updates
                  .check("web-ui", { quiet: true })
                  .pipe(Effect.forkChild);
                yield* Deferred.await(started);
                const install = yield* updates.installLocal("1.2.4").pipe(Effect.forkChild);
                yield* flushCallbacks;
                assert.equal(harness.allowDowngrade(), crossTrack);
                yield* Deferred.succeed(release, undefined);
                yield* Fiber.join(refresh);
                yield* Fiber.join(install);
                assert.deepEqual(harness.checkAllowedDowngrade.slice(before), [crossTrack]);
              } else if (mode === "with-manual-overlap") {
                const quietGate = {
                  started: yield* Deferred.make<void>(),
                  release: yield* Deferred.make<void>(),
                };
                const manualGate = {
                  started: yield* Deferred.make<void>(),
                  release: yield* Deferred.make<void>(),
                };
                gates.push(quietGate, manualGate);
                const refresh = yield* updates
                  .check("web-ui", { quiet: true })
                  .pipe(Effect.forkChild);
                yield* Deferred.await(quietGate.started);
                const manual = yield* updates.check("web-ui").pipe(Effect.forkChild);
                yield* Deferred.await(manualGate.started);
                yield* Deferred.succeed(quietGate.release, undefined);
                yield* Fiber.join(refresh);
                assert.isTrue(harness.allowDowngrade());
                yield* Deferred.succeed(manualGate.release, undefined);
                yield* Fiber.join(manual);
                assert.deepEqual(harness.checkAllowedDowngrade.slice(before), [true, true]);
              } else {
                const install = yield* updates.installLocal("1.2.4").pipe(Effect.forkChild);
                yield* flushCallbacks;
                yield* TestClock.adjust("10 seconds");
                yield* Fiber.join(install);
                assert.deepEqual(harness.checkAllowedDowngrade.slice(before), [crossTrack]);
              }
              assert.isFalse(harness.allowDowngrade());
            }),
          ).pipe(Effect.provide(Layer.merge(TestClock.layer(), harness.layer)));
        });

        yield* run("install-only");
        yield* run("with-open-refresh");
        if (crossTrack) yield* run("with-manual-overlap");
      }),
  );

  it.effect("offers nothing below a track switch's checked release", () => {
    const harness = makeHarness({
      appVersion: "1.2.4-nightly.20261027.1",
      beforeSetUpdateChannel: Effect.void,
    });

    return Effect.scoped(
      Effect.gen(function* () {
        const updates = yield* DesktopUpdates.DesktopUpdates;
        yield* updates.configure;
        yield* updates.setChannel("latest", { minimumVersion: "1.2.3" });

        harness.emit("update-available", { version: "1.2.2" });
        yield* flushCallbacks;
        assert.isNull((yield* updates.getState).availableVersion);
        harness.emit("update-downloaded", { version: "1.2.2" });
        yield* flushCallbacks;
        assert.isNull((yield* updates.getState).downloadedVersion);

        harness.emit("update-available", { version: "1.2.3" });
        yield* flushCallbacks;
        assert.equal((yield* updates.getState).availableVersion, "1.2.3");
      }),
    ).pipe(Effect.provide(Layer.merge(TestClock.layer(), harness.layer)));
  });

  it.effect("keeps a track switch's older release offered through later polls", () => {
    const harness = makeHarness({
      appVersion: "1.2.4-nightly.20261027.1",
      alwaysOn: false,
      beforeSetUpdateChannel: Effect.void,
      // The updater offers an older release only while downgrades are allowed.
      checkForUpdates: Effect.sync(() => {
        if (harness.allowDowngrade()) harness.emit("update-available", { version: "1.2.3" });
        else harness.emit("update-not-available");
      }),
    });

    return Effect.scoped(
      Effect.gen(function* () {
        const updates = yield* DesktopUpdates.DesktopUpdates;
        yield* updates.configure;
        yield* TestClock.adjust("15 seconds");
        yield* updates.setChannel("latest", { minimumVersion: "1.2.3" });
        yield* flushCallbacks;
        assert.equal((yield* updates.getState).availableVersion, "1.2.3");

        const checks = harness.checkCount();
        yield* TestClock.adjust("1 hour");
        assert.equal(harness.checkCount(), checks + 1);
        const state = yield* updates.getState;
        assert.equal(state.status, "available");
        assert.equal(state.availableVersion, "1.2.3");
      }),
    ).pipe(Effect.provide(Layer.merge(TestClock.layer(), harness.layer)));
  });

  it.effect("keeps a saved Nightly track across a restart without crossing on its own", () => {
    // A Stable build whose switch to Nightly was refused before the app quit; its floor is gone.
    const harness = makeHarness({ savedChannel: "nightly" });

    return Effect.scoped(
      Effect.gen(function* () {
        const updates = yield* DesktopUpdates.DesktopUpdates;
        yield* updates.configure;
        yield* updates.check("startup");
        const state = yield* nextPublishedState(() =>
          harness.emit("update-available", { version: "1.2.4-nightly.20261027.1" }),
        );
        assert.equal(state.channel, "nightly");
        assert.isNull(state.availableVersion);
        assert.equal(state.status, "error");
        assert.equal(state.errorContext, "check");
        assert.isTrue(state.canRetry);
        assert.deepEqual(state.trackMismatch, { buildChannel: "latest" });
        assert.deepEqual(harness.checkAllowedDowngrade, [false]);
      }),
    ).pipe(Effect.provide(Layer.merge(TestClock.layer(), harness.layer)));
  });
});

describe("describeUpdateErrorCause", () => {
  it("removes URLs, credentials, response bodies, and headers from summaries", () => {
    const messages = [
      "Cannot download https://user:url-secret@example.com/update?token=query-secret, status 403",
      "Request failed: Bearer bearer-secret",
      "Request failed: Basic basic-secret",
      "Request failed: Authorization: Bearer header-secret",
      "Request failed: Cookie=session-secret",
      "Request failed: api_key=\"key-secret\" password='password-secret' access_token=token-secret",
      '404 Not Found\n{"body":"body-secret"}\nHeaders: cookie=header-secret',
      "Request failed\rHeaders: cookie=header-secret",
    ];

    for (const message of messages) {
      const summary = DesktopUpdates.describeUpdateErrorCause(new Error(message));
      assert.include(summary, "Error:");
      assert.notInclude(summary, "secret");
      assert.notInclude(summary, "https://");
      assert.notInclude(summary, "Headers:");
    }
    assert.equal(
      DesktopUpdates.describeUpdateErrorCause("404 Not Found\nbody-secret"),
      "404 Not Found",
    );
  });
});

describe("DesktopUpdates under a managed policy", () => {
  const message = "Example Corp manages Bottega updates.";
  const managed = (
    policy: Partial<DesktopUpdatePolicy.UpdatePolicy>,
  ): DesktopUpdatePolicy.UpdatePolicy => ({
    ...DesktopUpdatePolicy.unmanagedUpdatePolicy,
    message,
    ...policy,
  });

  it.effect("never checks when updates are off", () => {
    const harness = makeHarness({ policy: managed({ mode: "off" }) });

    return Effect.scoped(
      Effect.gen(function* () {
        const updates = yield* DesktopUpdates.DesktopUpdates;
        yield* updates.configure;
        yield* TestClock.adjust("10 minutes");

        const state = yield* updates.getState;
        assert.equal(state.status, "disabled");
        assert.equal(state.message, message);
        assert.isFalse((yield* updates.check("menu")).checked);
        assert.deepEqual(yield* updates.disabledReason, Option.some(message));
        assert.equal(harness.checkCount(), 0);
        assert.equal(harness.listenerCount(), 0);
      }),
    ).pipe(Effect.provide(Layer.merge(TestClock.layer(), harness.layer)));
  });

  it.effect("updates from the administrator's feed", () => {
    const harness = makeHarness({
      // Any user can set the mock flag; it must not redirect a managed feed.
      env: { T3CODE_DESKTOP_MOCK_UPDATES: "true" },
      policy: managed({ feedUrl: "https://updates.example.com/t3code" }),
    });

    return Effect.scoped(
      Effect.gen(function* () {
        const updates = yield* DesktopUpdates.DesktopUpdates;
        yield* updates.configure;
        assert.equal((yield* updates.getState).status, "idle");
        assert.deepEqual(harness.feedUrls(), [
          { provider: "generic", url: "https://updates.example.com/t3code" },
        ]);
      }),
    ).pipe(Effect.provide(Layer.merge(TestClock.layer(), harness.layer)));
  });

  it.effect("refuses the nightly channel without nightly", () => {
    const harness = makeHarness({ policy: managed({ allowNightly: false }) });

    return Effect.scoped(
      Effect.gen(function* () {
        const updates = yield* DesktopUpdates.DesktopUpdates;
        yield* updates.configure;
        const error = yield* updates.setChannel("nightly").pipe(Effect.flip);
        assert.equal(error._tag, "DesktopUpdateChannelManagedError");
        assert.equal((yield* updates.getState).channel, "latest");
      }),
    ).pipe(Effect.provide(Layer.merge(TestClock.layer(), harness.layer)));
  });

  it.effect("holds a nightly install until its user switches to stable", () => {
    const harness = makeHarness({
      appVersion: "1.2.3-nightly.20261028.1",
      // A managed app ignores the mock feed, so give it a real one.
      policy: managed({ allowNightly: false, feedUrl: "https://updates.example.com/t3code" }),
    });

    return Effect.scoped(
      Effect.gen(function* () {
        const updates = yield* DesktopUpdates.DesktopUpdates;
        yield* updates.configure;
        yield* TestClock.adjust("10 minutes");

        const held = yield* updates.getState;
        assert.equal(held.channel, "nightly");
        assert.equal(held.status, "disabled");
        assert.include(held.message ?? "", message);
        assert.isTrue(held.channelBlockedByPolicy);
        assert.isTrue((yield* encodeUpdateState(held)).channelBlockedByPolicy);
        assert.isFalse((yield* updates.check("menu")).checked);
        assert.equal(harness.checkCount(), 0);

        const stable = yield* updates.setChannel("latest");
        assert.equal(stable.channel, "latest");
        assert.isTrue(stable.enabled);
        assert.isUndefined(stable.channelBlockedByPolicy);
        assert.equal(harness.checkCount(), 1);
      }),
    ).pipe(Effect.provide(Layer.merge(TestClock.layer(), harness.layer)));
  });
});
