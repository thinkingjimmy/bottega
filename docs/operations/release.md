# Release

> For the maintainer. This runbook replaces upstream's release workflow, which this repository does not have.

A release is a tag `vX.Y.Z` on a commit of `main`. The tag triggers `build-desktop.yml`, which builds macOS ARM64 (signed and notarized), Windows x64 (unsigned) and Linux x64, and then publishes one GitHub Release with the installers, `latest-mac.yml`, `latest.yml`, `latest-linux.yml` and the blockmaps. The version comes from the tag. The installed desktop app reads the release through electron-updater and updates itself.

## Before the release

Open an issue with the title `Release freeze vX.Y.Z` first. While it is open, the upstream sync lands nothing on `main` ([UPSTREAM.md](../../UPSTREAM.md#release-freeze)). Close it after the tag.

Run the main-flow scenarios, the manual scripts, and smoke-test what automation cannot reach, in a packaged app where noted. Each scenario runs alone with `pnpm --dir scripts exec e2e run scenarios/<name>.e2e.ts` or all together with `vp run scenarios`.

Main-flow scenarios:

- `pnpm --dir scripts exec e2e run scenarios/app-publish-and-open.e2e.ts` — an agent publishes an App and the user opens it beside a chat; a row written through the App survives a reload.
- `pnpm --dir scripts exec e2e run scenarios/base-record-and-view.e2e.ts` — the Base main flow: record and view.
- `pnpm --dir scripts exec e2e run scenarios/artifact-create-and-reopen.e2e.ts` — an artifact is created and reopened; everything except the streamed picture.

Manual scripts (never part of CI):

- `pnpm run test:acp` — real ACP agents answer in their threads; needs the agent binaries logged in.
- [The iOS release check](#native-mobile-check) runs M7 against a native build. It pairs with an isolated server, opens the project's Apps and checks a write on the desktop and in the project database.

Check by hand, grouped by product.

Apps:

- In a packaged app with a second paired device or host: an App beside a remote chat loads and writes through that same environment.
- With two paired computers: the controlling machine edits a remote Base cell and the write lands in the host's project database; a remote App insert reaches the host within seconds; unsigned App and SDK routes on the remote host answer 401.
- Sharing & access on two real hosts: the first-connection guide walks a real pairing end to end; disconnecting the last device returns the page to setup; a linked host shows its account state in a signed-out browser.
- With two Bottega processes against the same project folder: both publish the same App at once and the versions come out consecutive, with no lost or corrupted snapshot.
- The App check tool end to end: an agent authors an App, the check opens it in its own browser, drives its entry action, and returns findings (failed actions, navigation attempts, schema mismatches) with inspectable images.
- Reload an App document on a hash route: the App reconnects to the host and keeps working. Let a resource grant expire, then reload: the host retries once and the App loads.
- A successful SDK call sends no error report to the server; a failing one appears in the App's error history once, not per repetition.

Base:

- No packaged-app-only checks are known yet; the scenario covers the main flow.

Open Artifact:

- An opened artifact paints its content in the surface (streamed preview); the scenario harness gets no stream frame, so check this by opening an artifact in the packaged app or a real dev server.
- A PDF dropped into a project renders in the document view with its pages and text.
- Design artifacts end to end (needs the daemon and a browser): create a design, save a PNG export, take and release control of the preview through the panel menu.
- With two paired clients or a tunnel: a read-only client views the same design; an owner comment goes through the preview tunnel; feedback from two clients reaches the agent once each, in order.
- Daemon lifecycle (two processes): the daemon stops with the Bottega server; after a hard stop the lock is released and a design opens again; feedback queued while the daemon was down retries in order after its restart.
- Ask Agent on a native tab: a note sent with a selected shape reaches the agent once, with the shape.

Chat and composer:

- In a real client: a sketch drawn in the composer survives a save and a reload of the draft with its editable source, and discarding changes keeps the last saved sketch. The permission slider previews each mode while dragged and applies the stop where it is released; a release outside the track cancels.
- Background work with real processes and ports: the first Stop reports its failure in the thread without killing the process when the terminal lookup fails; the retry resolves the command's process and closes only its listening ports; a second client watching the same thread clears the command without interrupting the thread. Three concurrent background commands share the composer with independent notices. Stopping earlier background commands preserves a foreground question waiting on the agent.
- Browser control (streamed preview — the scenario harness gets no stream frame): the streamed Browser halo follows the agent's preview; the corner button opens the same preview in the right panel; Take control hands the page to the user and Release returns it to the agent; stopping an agent blocked at a page dialog interrupts the action and hands the page back.

Appearance:

- In the Appearance picker with real network: a recommended font downloads on demand and renders its preview; a failed download can be retried; offline, a previously downloaded font is restored from the cache and still renders.

Desktop:

- In the packaged desktop app, secrets are stored in the OS keychain and survive a restart; a missing keychain entry is reported, not crashed on.

Packaged CLI install (macOS archive or npm tarball):

- Install Bottega from the release archive into a home that already has a same-version T3 installation and launch agent: the install lands in the default Bottega home alongside T3, `service status` reports Bottega not installed with only the T3 service present, the T3 launch agent stays intact, and the CLI refuses an update without a configured release source. With the npm tarball: the generated `bottega` command installs and runs offline.

## Managed tunnel cleanup rollout

Before each release, check the Cloudflare tunnel inventory. For a production tunnel
named `t3coderelay-managedendpoint-prod-<16 lowercase hex digits>` that has been Down for more than eight days,
confirm that the relay has no allocation for it and recheck its status before deleting
it. Check tunnels outside production against their owning stages. Keep
`RELAY_TUNNEL_CLEANUP_MODE=enabled` in personal stage environments and destroy the
stage when testing ends. Compare the tunnel zone's `prod-` DNS record count with
the number of linked computers, including offline computers.

The five-minute sweep releases registered tunnels after five minutes Down or one
hour Inactive. Production gives hosts that never registered recovery seven days.
To pause either policy, set its workflow value to `"off"`
(`RELAY_TUNNEL_CLEANUP_MODE` or `RELAY_LEGACY_TUNNEL_CLEANUP_MODE`). Run **Bottega
Relay** on `main`, review the plan, then run it with **apply**. The workflow checks
that the deployed `/health` returns HTTP 200 and reports `ok: true`.

The tunnel zone was moved to `bottegarelay.com` on 2026-12-07 by changing the serving
Worker and its DNS grant directly, outside Alchemy. The next full-stack plan still
shows the tunnel zone replacement and the adoption of the API zone; this is expected.

## Steps

A candidate builds once and is published as it is; nothing is built twice.

1. Fetch `origin/main` and freeze its full commit ID as `SHA`. Set `VERSION` to the requested version without the `v`. [Prepare the local build cache](#local-build-cache) before starting the jobs. When Android device delivery is requested, [start the APK submission](#android-device-build) immediately in a separate terminal. Keep the terminal until it reports its build ID.
2. Without waiting for the APK upload, run `build-desktop.yml` on the same `main` commit with `version` set to `X.Y.Z` and `sign_macos` on. Start the [native check](#native-mobile-check), other checks and website preparation in parallel. Neither device discovery nor the cloud build holds up the desktop checks. The macOS and Linux legs check the candidate as an upgrade: they start the newest published release on a seeded home, then start the candidate on the home it leaves (on macOS only for a signed candidate, because an unsigned one cannot read the signed release's keychain entry). A candidate that cannot start there fails its leg, and nothing is published. Windows has no such check in the workflow; test the upgrade on it by hand before the promotion, as [Testing an update](#testing-an-update) says.
3. When the run ends green, run `build-desktop.yml` again with `promote_run_id` set to the candidate's run id. With `promote_dry_run` on it verifies the candidate and reports only. With `promote_dry_run` off it verifies the candidate again, creates the tag `vX.Y.Z` at the candidate's commit, and publishes the GitHub Release from the candidate's artifacts. It refuses a candidate whose macOS build was not signed. The tag the workflow makes does not start a second build: GitHub never starts workflows for refs the workflow token creates.
4. If a platform fails, no release is published. Fix the cause and start a new candidate. A tag is never moved.
5. Both publication paths [start TestFlight](#automatic-testflight) for a stable release. Track it separately while verifying the installers and the live website. Finish any requested device installs and [clean the local cache](#local-build-cache) on the build Mac. Apple review can continue after cleanup.

### Mobile versions and store builds

Use the desktop version `X.Y.Z` for all mobile packages in that release, including iPhone, iPad, TestFlight, APK and AAB. Start device builds with the frozen desktop commit and `VERSION`. For a later mobile build, use the published desktop tag and its exact commit. A newer `main` needs its own desktop release. Every stable desktop release includes TestFlight. Android delivery and direct device installs remain optional.

Keep iOS `CFBundleVersion` and Android `versionCode` independent. Before switching between local and EAS builds, check the last number used for that app on that platform, including installed builds and pending uploads. Advance a lagging counter before the next build. Never lower it. A rebuild of the same source keeps `X.Y.Z` and takes a new build number.

For additional builds, run **Bottega Mobile Build** on `main` only when requested. Select `android` for the AAB when TestFlight already covers iOS. This manual workflow and the local `eas:ios:prod`, `eas:android:prod` and `eas:prod` scripts use `bottega-store-release.ts --build`. It reads the latest public desktop tag with `gh`, sets `T3CODE_MOBILE_VERSION` in a temporary EAS production profile and verifies each returned build. TestFlight inherits production. These commands stop before store submission.

For a local inspection, set `STAGE` to a new absolute path under the release scratch space. This command checks the local tag and commit. It does not check publication or start a build.

```bash
node scripts/bottega-store-release.ts --version "$VERSION" --commit "$SHA" --out "$STAGE"
```

Start signed store builds with the workflow or the production commands above. They fetch the tag from the official repository and verify its commit against GitHub before sending the source to EAS.

The temporary store and device APK profiles select [Connect session tokens](connect-setup.md#session-tokens-and-legacy-jwt-templates). EAS can still have a named template for older builds. Check that the packaged `EXConstants.bundle/app.config` has the desktop version and `extra.clerk.jwtTemplate` set to `@session`. Check the relay URL and publishable key against the production configuration without logging them.

### Automatic TestFlight

After GitHub publishes `vX.Y.Z`, the desktop workflow dispatches **Bottega TestFlight** on `main` with the published version and full commit. A promotion creates its tag with the workflow token, so the explicit dispatch covers that path too. Candidates, dry runs, prereleases and failed publications skip delivery. Check the separate run while the website deploys.

1. The job checks the public release, tag and commit, then builds or recovers one EAS `testflight` IPA for that exact source. It saves the EAS build ID in the run's `testflight-source` artifact. The runner checks production Connect settings, the distribution signature and profiles, and the version and build number of the app and both extensions.
2. The Apple step checks the existing **Personal Testing** and **External Testing** groups. It uploads once, waits for valid processing and compares Apple's original file checksum with the verified IPA. It supplies missing English and Simplified Chinese test notes and enables automatic notification before external review.
3. Record the build number, external review state and `autoNotifyEnabled: true`. A queued review is a successful handoff. [Apple notifies external testers after approval](https://developer.apple.com/help/app-store-connect/test-a-beta-version/invite-external-testers/). Preserve the existing group's link, limits and membership. Keep reviewer credentials in App Store Connect. App Store publication and Google Play submission require separate instructions.

Keep the desktop release live if TestFlight fails. Never send a second notification manually.

- If dispatch failed, confirm no TestFlight run exists before starting `gh workflow run testflight.yml --ref main -f version="$VERSION" -f commit="$SHA"`.
- For a failed run, fix the reported error and use `gh run rerun "$TESTFLIGHT_RUN_ID" --failed`. Only the original run can restore its saved EAS build ID. If an EAS job exists without a receipt or the records conflict, stop and reconcile the build with Expo before continuing.

The workflow uses the repository `EXPO_TOKEN` and the [existing signing environment](../../.github/workflows/README.md#macos-signing). Its App Store Connect key must also have access to Bottega iOS builds and TestFlight review. On a Mac with a verified release directory, omit `--submit` from `node scripts/bottega-testflight.ts --version "$VERSION" --commit "$SHA" --dir "$DIR"` for read-only inspection.

### Android device build

Run this only for an authorized device APK. It uploads the frozen source to the existing Expo project and allocates a remote build number. Omit `--submit` for a local source and profile check without an upload.

```bash
node scripts/bottega-android-release.ts --version "$VERSION" --commit "$SHA" --submit
```

Use the signed-in EAS CLI. The temporary `device-apk` profile inherits production credentials and builds an internal APK. The store workflow still produces an AAB. Follow the exact ID in `android/eas-submission.json` under the release artifacts. If the connection drops, rerun the same command from the same checkout. It looks up the job before any submission. If the local reservation or EAS job is missing, or the build configuration changed, compare the saved source and build ID with Expo before continuing. Keep the reservation and do not submit from another machine. Check the completed APK's application ID, version, build number and signing certificate against the expected release and installed app.

### Native mobile check

On the Mac with Xcode, CocoaPods, Playwright Chromium and an installed iPhone simulator runtime, run this once from the checkout root.

```bash
node scripts/bottega-ios-acceptance.ts --version "$VERSION" --commit "$SHA"
```

The command checks out the frozen commit in a disposable copy and creates a fresh iPhone simulator. To select a specific installed iOS runtime, pass its identifier with `--runtime`. The test uses English controls and the software keyboard. Its report and timings go in a new `acceptance/ios-*` directory under the release artifacts. A failure leaves the evidence intact. Fix its cause before running again. The script removes only the simulator it created.

The simulator's development client can be reused across isolated homes. The default cache lives in `bottega-work/cache/ios-m7`. Set `BOTTEGA_IOS_SIMULATOR_CACHE_DIR` to a dedicated absolute path on the same Mac to override it. Use the physical path without symlinks. The client must match the native inputs and toolchain and pass a fresh bundle integrity check. Every run loads the current JavaScript, pairs anew and exercises the full journey, including the two-second sync limit. Do not reuse simulator state, previous test results or device signatures.

The tag-push path stays as the fallback: `git tag vX.Y.Z <commit> && git push origin vX.Y.Z` builds and publishes in one run, exactly as before.

## After the release

Update `apps/website/lib/release.json` (version, tag, assets) and the website changelog. Until the first release of this repository is published, the website's download button keeps the old snapshot.

### Local build cache

At the freeze, before local jobs start, run the following command on the build Mac. Add `--devices` when the release includes any device installs.

```bash
node scripts/bottega-release-cache.ts prepare --version "$VERSION" --commit "$SHA"
```

Use the returned paths for every local job. They belong to this version and commit under `bottega-work/runs/releases`.

- Put temporary source copies, dependencies, CLI test homes, unpacked products, downloaded verification files and signing intermediates in `scratch`. Give each job its own subdirectory. Keep the disposable homes that the Android and M7 commands manage themselves.
- For an iOS device build, use `-derivedDataPath "$scratch/DerivedData"` and `MODULE_CACHE_DIR="$compiler/ModuleCache.noindex"` with Xcode. Seed the module cache from the read-only `previousCompiler` only when the toolchain, SDK, architecture and build inputs match. Keep signing, provisioning and packaging fresh. M7 automatically reuses the simulator client when its native inputs, tools and integrity checks match.
- Keep installers, reports, logs and any inputs needed for the next release under `bottega-work/artifacts/release-vX.Y.Z`. Keep credentials and pairing state outside the build area. Never use a scratch directory as a permanent reference.

Finish on the same Mac with the same simulator cache setting. Fetch the published tag, verify GitHub and the live site, finish the requested device updates, stop the jobs and save their evidence. Under the release artifacts, `public-verification/asset-integrity.json` records `tag`, `commit`, `latest: true` and `verifiedAt`. The matching `website-live.json` records `tag`, `desktopCommit` and `verifiedAt`.

For device updates, write `version`, `commit`, `deviceReceipts` and `allDevicesVerifiedAt` in `ledger.json` only after all requested versions and launches verify. List one relative JSON file per requested device in `deviceReceipts`. Use `ios/<name>.json` with `sourceCommit`, `installed.version` and `launch: "verified running"`, or `android/<name>.json` with `commit`, `version`, `running: true` and `launch: "ok"`.

```bash
node scripts/bottega-release-cache.ts finish --version "$VERSION" --commit "$SHA"
```

The final step checks the tag even after the website merge advances `main`. It checks the M7 client against the digest recorded at acceptance and removes scratch data. It keeps the latest verified simulator client and the latest populated compiler cache by release version. A release that skips the device build keeps the last usable modules. A cache in use by another release stays until that release finishes. Missing evidence, an active simulator check or a damaged client stops cleanup. Preserve the evidence, resolve the cause and retry `finish` without publishing again. Use `finish --dry-run` to inspect the targets. The normal worktree sweep leaves release builds alone.

## Testing an update

The candidate build already checks the upgrade from the last release on macOS and Linux. On Windows it does not, so test that upgrade by hand while the candidate waits for its promotion: install the last release on Windows, let it write its data, close it, then install the candidate's NSIS artifact over it and open it. The app must start on what the release left behind. Do this before the promotion, not after it: a candidate that fails here is fixed and rebuilt, never published.

When the updater itself changed, also test its own path after the release: install version N, publish N+1, open the app. It finds the update, downloads it, and restarts into N+1. On macOS only a signed build can update.

## Not part of it yet

- No nightly channel.
- No CLI archive and no npm package: `bottega update` needs a release mirror (`BOTTEGA_RELEASE_BASE_URL`).
- The [manual mobile workflow](#mobile-versions-and-store-builds) builds only. The internal APK and the iOS simulator check run separately from automatic TestFlight delivery.
- The relay goes through `relay.yml`.
