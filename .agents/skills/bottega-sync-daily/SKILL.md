---
name: bottega-sync-daily
description: Run the daily upstream sync of Bottega. It brings in the engine commits and the client-only commits that apply by themselves, and lands them when the landing conditions hold. Use when asked to run the daily sync, the daily upstream sync, or 每日同步.
---

# Daily upstream sync

This is one run of the daily work in `UPSTREAM.md` ("Rhythm"). The rules are in `UPSTREAM.md` and the procedure is the `bottega-upstream-sync` skill. Read both first, with `AGENTS.md`. This skill says only what this run covers, in which order, and how it ends.

## Scope

Engine commits (sync skill section 1) and the client-only commits of the class `auto` (sections 2 and 2b step 1), with the comparison of section 2a for the lane. Not the `hand` class and not the review page: the weekly run takes them (`bottega-sync-weekly`).

## Order

1. Check the release freeze (`UPSTREAM.md`, "Release freeze"). If it is on, do the work on your branches and land nothing.
2. Work in worktrees made with `node scripts/bottega-work.ts tree <name> …`, never in the main checkout. If the main checkout is on a branch that does not have that script, make the worktree with `git worktree add` in `bottega-work/trees/` beside the main checkout.
3. `git fetch upstream` once. The sync point is `upstream/main` of that fetch. Pass its id as `--to` in every tool call and put it in the report.
4. Engine first: one batch for each upstream day, each with every closing step. Decide each `feat` before you pick (sync skill section 1 step 2): a feature that a user would see comes in hidden or waits. Land the batch when the landing conditions hold.
5. Then the `auto` lane, from the new `main`, as a pull request. Make the comparison of section 2a and upload its pairs to the pull request. Land it when the landing conditions hold. If you cannot make the comparison, leave the pull request open and say so.
6. When a landing condition does not hold, land nothing, keep the branch, and report which condition failed and why.
7. Stop and ask the owner only where the rules say so: a permission, consent or secret fix that you cannot show intact end to end; a feature that is refused or doubtful; a migration that cannot go in number order.
8. At the end remove your worktrees and run `node scripts/bottega-work.ts sweep`.

## Facts that hold on every machine

- Give `--repo <the origin repository>` to every `gh` command. A checkout with an `upstream` remote can make `gh` choose upstream.
- A CI job can fail without a failing test. Rerun the failed jobs once. If one fails again, do not land.
- A client that you cannot run here (no emulator, no device) is listed as not verified. Do not install a toolchain for it.
- Never use `~/.bottega`, never `--no-verify`, never kill a process by name or path.

## Report

In the owner's language, short, with the conclusion first:

1. What landed, with the sync point and the numbers of `status` before and after.
2. Each pull request and its state.
3. Each feature that came in hidden or that waits, and each small visible change, with the commit to revert.
4. Each thing that did not land, with the condition that failed.
5. Each question for the owner.
6. What you verified and what you did not.
