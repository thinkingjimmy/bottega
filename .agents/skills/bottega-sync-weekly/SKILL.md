---
name: bottega-sync-weekly
description: Run the weekly upstream sync of Bottega. It brings the client-only commits that conflict with Bottega's design into that design, makes the comparison and the review page, and writes the weekly report for the owner. Use when asked to run the weekly sync, the weekly upstream sync, the weekly report, or 每周同步.
---

# Weekly upstream sync

This is one run of the weekly work in `UPSTREAM.md` ("Rhythm"). The rules are in `UPSTREAM.md` and the procedure is the `bottega-upstream-sync` skill. Read both first, with `AGENTS.md`, the `test-t3-app` skill and the `test-t3-mobile` skill. This skill says only what this run covers, in which order, and how it ends.

## Scope

The client-only commits of the class `hand`, the comparison, the review page, and the weekly report. The sync point is "Engine synced to" in `UPSTREAM.md` on `origin/main`: do not fetch upstream, and pass that id as `--to` in every tool call. If the last daily run did not land, say so first and work with what is on `main`.

## Order

1. Check the release freeze (`UPSTREAM.md`, "Release freeze"). If it is on, do the work on your branch and land nothing.
2. Work in a worktree made with `node scripts/bottega-work.ts tree <name> …`, never in the main checkout. If the main checkout is on a branch that does not have that script, make the worktree with `git worktree add` in `bottega-work/trees/` beside the main checkout.
3. `triage`. The scope is the `hand` class. Read the `settled` rows again (sync skill section 2b step 4).
4. Close the set and group the commits by file family (section 2b step 2). Pick in upstream order, in segments that each pass the gate. A segment that fails is reverted, so that a whole prefix is delivered.
5. Sort each visible change by "Visible changes" of `UPSTREAM.md`. A small change comes in, drawn in Bottega's design, and goes on the list for the report with its capture and the commit to revert. A change that waits is held, gets its row in `UPSTREAM.md`, and goes on the review page (section 2c).
6. Make the comparison of section 2a. Put captures, the review page and the report in the directory that `node scripts/bottega-work.ts artifacts <name>` prints. A small visible change of the week that has no capture yet gets one now, also one that an engine batch or a daily lane brought in.
7. One pull request. Merge it yourself, with a merge commit, only when every landing condition holds. When one does not hold, leave it open and report which condition failed and why.
8. Update `UPSTREAM.md`: each commit left out gets a row with its reason, and the sync history gets its row.
9. Write the weekly report. Save it in the artifacts directory and give it as your final message.
10. At the end remove your worktree and run `node scripts/bottega-work.ts sweep`.

## Facts that hold on every machine

- Give `--repo <the origin repository>` to every `gh` command. A checkout with an `upstream` remote can make `gh` choose upstream.
- A CI job can fail without a failing test. Rerun the failed jobs once. If one fails again, do not land.
- A client that you cannot run here (no emulator, no device) is listed as not verified. Do not install a toolchain for it.
- Never use `~/.bottega`, never `--no-verify`, never kill a process by name or path.

## The weekly report

In the owner's language. Put the conclusion first and keep each item to one line. Use these sections, in this order, and leave out none; an empty section says "none":

1. Conclusion of the week: how far Bottega is behind now, and whether anything needs the owner.
2. Needs your decision: each change that waits, with the path of the review page.
3. In by default, can be reverted: each small visible change, what the user sees, the capture, the commit to revert.
4. Landed by itself: one line for each run of the week (date, numbers, pull request).
5. Not in: each feature skipped, each part left out, each security fix that needs a port, with the reason.
6. Stopped: each run that stopped, and why.
7. Not verified: for example Android, a real device, a packaged app.
8. Needs a new build to reach users: desktop main-process and mobile native changes.
9. Numbers: `status` and `triage` at the start and at the end of the week.
