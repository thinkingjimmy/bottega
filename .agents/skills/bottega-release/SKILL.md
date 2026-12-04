---
name: bottega-release
description: Release a Bottega desktop version. It opens the freeze, builds one signed candidate, checks it, publishes that same build, updates the website with the changelog and its images, and reports. Use when asked to release, publish or ship a version, or 发版.
---

# Release

`docs/operations/release.md` is the runbook: what is checked and why. This skill is the order of one release and what runs at the same time. Read the runbook and `AGENTS.md` first.

## Order

1. Open the freeze: an issue with the title `Release freeze vX.Y.Z` (`UPSTREAM.md`, "Release freeze"). Record the commit of `main` that you release. Every step below uses that commit.
2. Start the candidate build: `gh workflow run build-desktop.yml --ref main -f version=X.Y.Z -f sign_macos=true`. It builds the three platforms once, signed and notarized. Do not wait for it: do steps 3 and 4 while it runs.
3. Do the checks of the runbook: the main-flow scenarios and the manual scripts. A check that fails is fixed at its cause or reported. Never loosen it.
4. Prepare the website pull request and do not merge it yet: the changelog entry in each language (`apps/website/content/changelog.*.md`), `apps/website/lib/release.json`, and the images (see below).
5. Ask the owner once: which hand checks of the runbook to do on the candidate, and whether to publish. Give the download links of the candidate from its run.
6. Publish the candidate without a second build. First `gh workflow run build-desktop.yml --ref main -f promote_run_id=<run id> -f promote_dry_run=true`, which must pass. Then the same command with `promote_dry_run=false`. If the promotion cannot run, push the tag `vX.Y.Z` on the same commit; that builds again.
7. Verify what is public: the size and SHA-512 of each installer against its update manifest, and each `latest*.yml` address.
8. Merge the website pull request, wait for the deployment, and check the live pages in each language: three download links and the new entry.
9. Close the freeze issue. Run `node scripts/bottega-work.ts sweep`.

## The changelog and its images

- Write for a user, not for a developer: what they can do now, one sentence for each change. A fix that a user would not notice stays out.
- At most two images for a version, and only for a change that a reader cannot picture from the sentence. A change with motion gets a short loop, not a still.
- Take the images from the pull requests of this release: each UI change has before/after captures. Capture again only when none fits.
- Show the feature alone, not the whole window: light theme, English interface, the width and frame of the earlier entries. One image serves every language; only its alt text is translated.

## Report

In the owner's language, with the conclusion first: what is public and where; what was checked, and what was skipped by the owner's decision; each check that needed a second attempt, and why; the time of each stage; what the next release should change.
