---
name: bottega-release
description: Release a Bottega desktop version. It opens the freeze, builds one signed candidate, checks it, publishes that same build, updates the website with the changelog and its images, and reports. Use when asked to release, publish or ship a version, or 发版.
---

# Release

`docs/operations/release.md` is the runbook: what is checked and why. This skill is the order of one release and what runs at the same time. Read the runbook and `AGENTS.md` first.

## Mobile versions

Follow [Mobile versions and store builds](../../../docs/operations/release.md#mobile-versions-and-store-builds). Every device, TestFlight and store package uses the desktop version without the `v` and the same commit. Keep iOS and Android build numbers increasing independently, including local installs. For mobile delivery after publication, stage the matching published tag. Never stamp a newer checkout with an older release number. Verify the actual package before delivery. Every stable desktop publication automatically starts [external TestFlight delivery](../../../docs/operations/release.md#automatic-testflight) for that tag. Keep the existing public link and tester lists. For an additional Android store package select only `android` in the manual workflow. Google Play, App Store release, and direct device installs require their own request.

## Order

1. Open the freeze issue titled `Release freeze vX.Y.Z` ([UPSTREAM.md](../../../UPSTREAM.md#release-freeze)). Fetch `origin/main`. Keep the full frozen commit as `SHA` and the version without the prefix as `VERSION`. Every step uses this commit. On the build Mac run `node scripts/bottega-release-cache.ts prepare --version "$VERSION" --commit "$SHA"` before starting local jobs. Append `--devices` for any device delivery. Follow [Local build cache](../../../docs/operations/release.md#local-build-cache) for every job. Use `scratch` for disposable work, `compiler` for reusable compiler outputs, and the separate release artifacts for evidence and packages.
2. For an authorized Android device update, start `node scripts/bottega-android-release.ts --version "$VERSION" --commit "$SHA" --submit` immediately in a retained terminal. In parallel dispatch `gh workflow run build-desktop.yml --ref main -f version="$VERSION" -f sign_macos=true` and verify its commit. A desktop-only request skips the APK. Do not wait for phone discovery, upload or build completion before starting the remaining work.
3. Run the main-flow scenarios and manual scripts in the runbook. Start `node scripts/bottega-ios-acceptance.ts --version "$VERSION" --commit "$SHA"` alongside the other checks and website preparation. Use its fresh simulator and verified local cache. Keep the new M7 evidence and the two-second limit. Fix or report failures. Never loosen a check.
4. Prepare the website pull request and do not merge it yet: the changelog entry in each language (`apps/website/content/changelog.*.md`), `apps/website/lib/release.json`, and the images (see below).
5. Ask the owner once: which hand checks of the runbook to do on the candidate, and whether to publish. Give the download links of the candidate from its run.
6. Publish the candidate without a second build. First `gh workflow run build-desktop.yml --ref main -f promote_run_id=<run id> -f promote_dry_run=true`, which must pass. Then the same command with `promote_dry_run=false`. If the promotion cannot run, push the tag `vX.Y.Z` on the same commit; that builds again.
7. Verify what is public: the size and SHA-512 of each installer against its update manifest, and each `latest*.yml` address. Track the separate **Bottega TestFlight** run by version and frozen commit while the website deploys. If dispatch or delivery fails, retry only the failed TestFlight step following the runbook. Never repeat desktop publication or start another iOS build for the same run.
8. Merge the website pull request, wait for the deployment, and check the live pages in each language: three download links and the new entry.
9. Close the freeze issue. Run `node scripts/bottega-work.ts sweep`.
10. Finish the requested device installs and verify versions and launches. Stop the release jobs and archive the verification receipts and ledger described in the runbook. Fetch the published tag. Confirm TestFlight submission and `autoNotifyEnabled: true`. Report the review state separately. Apple handles approval and notifications after handoff. Do not wait for approval or send a manual notification.
11. After every successful release, including desktop-only releases, run `node scripts/bottega-release-cache.ts finish --version "$VERSION" --commit "$SHA"` on the build Mac. Keep the latest verified simulator client and the latest populated compiler cache. Preserve the previous device modules when this release produced none. Never clean an incomplete run or remove a cache by age. If cleanup fails, report it separately and retry only the cleanup after resolving the cause.

## The changelog and its images

- Write for a user, not for a developer: what they can do now, one sentence for each change. A fix that a user would not notice stays out.
- At most two images for a version, and only for a change that a reader cannot picture from the sentence. A change with motion gets a short loop, not a still.
- Take the images from the pull requests of this release: each UI change has before/after captures. Capture again only when none fits.
- Show the feature alone, not the whole window: light theme, English interface, the width and frame of the earlier entries. One image serves every language; only its alt text is translated.

## Report

In the owner's language, with the conclusion first: what is public and where; TestFlight version, build, review state, automatic notification and run link; what was checked, and what was skipped by the owner's decision; each check that needed a second attempt, and why; the time of each stage; what cleanup removed and retained; what the next release should change.
