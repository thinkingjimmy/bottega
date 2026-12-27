---
name: bottega-upstream-sync
description: Bring upstream T3 Code commits into Bottega (engine picks, client-only picks in lanes, sorting what is left into auto, hand and review, the review page with captures for the owner, conflict rules, closing checks, landing on main). Use when asked to sync, merge, or catch up with upstream, to take a specific upstream commit or feature, to show the owner which upstream changes need a decision, or to measure how far Bottega is behind.
---

# Bottega upstream sync

Bottega never merges `upstream/main`. It cherry-picks, so every upstream commit stays one reviewable unit and the tools can count what is in. `UPSTREAM.md` is the authority for the rules and the record; read it first and update it last. This skill is the procedure.

## 0. Before anything

- Work in a worktree of its own (`node scripts/bottega-work.ts tree sync-<N> -b bottega/upstream-sync-<N> origin/main`; the last line it prints is the path), never in the owner's checkout. The owner keeps working there.
- `git fetch upstream` once, at the start. Never again during the sync: batch boundaries are commit ids of that fetch.
- Measure first: `node scripts/bottega-sync.ts status --to upstream/main` and `node scripts/bottega-sync.ts list`. Report numbers from the tools, never from arithmetic of your own.
- A round goes in this order: engine commits (section 1), client lanes (section 2), then sort what is still out (section 2b). The sort decides who does the rest: a subagent, an agent with a prompt, or the owner on a review page (section 2c).
- `UPSTREAM.md` ("Rhythm") says when a run happens and who lands it. The daily run does section 1 and the `auto` class of section 2b. The weekly run does the `hand` class, the comparison of section 2a, the review page and the weekly report. A run lands its own work only when the landing conditions there hold. Check the release freeze first: `gh issue list --repo <origin repository> --state open --search "Release freeze in:title"`.

## 1. Engine commits (`apps/server`, `packages/*`, `infra/relay`)

1. One batch is one upstream day. Find the last commit of each day; pass it as `--to`.
2. Decide each `feat` row before picking:
   - Its purpose is to report user data to the maker, or TanStack Source → refuse, record under "Features that are refused".
   - Its engine part only serves code Bottega deleted → skip, record under "Does not apply".
   - The owner said no → skip, record under "Features that wait for a product decision".
   - It changes what a user sees in a client (a new control, setting, screen, flow, file type or action), and Bottega does not hide that surface already → pick it and hide its entry point in the same batch: one id in `BOTTEGA_HIDDEN_FEATURES` and an `isHidden` guard at each entry point; the implementation stays. Record it under "Features that wait for a product decision" with the id. If a guard at the entry point cannot hide it, do not pick it: record it there with the later commits that wait for it.
   - Otherwise → pick. A skipped feature blocks the later fixes that build on it.
3. A batch that adds migrations: run `pick --feats --to <commit of each migration>` one segment at a time and settle that segment's open commits before the next. The server refuses to start with a gap in migration numbers.
4. `node scripts/bottega-sync.ts pick --feats --to <end> --log .bottega/sync/<name>.tsv`. Settle each `open` commit by hand, oldest first, with the conflict rules in section 3.
5. Close the batch, in this order, each must pass: `node scripts/bottega-rebrand.ts apply <start>` → `pnpm install` → set `agentContextBudget.json` to the measured values → `pnpm run i18n:generate` and `pnpm run i18n:check` → `node scripts/bottega-sync.ts catalogs <start>` → `CHECK_CHANGED_TIMEOUT=3000 pnpm run check:changed <start>`.
6. Update `UPSTREAM.md` ("Engine synced to", counts from `status`, rows for everything left out, a "Sync history" row with `node scripts/bottega-sync.ts surface`). Push the branch to `main` as a fast-forward only after step 5 is green and the landing conditions of `UPSTREAM.md` hold: start the `CI` workflow on the branch (`gh workflow run CI --ref <branch>`) and push when every job has passed.

## 2. Client-only commits (`apps/web`, `apps/mobile`, `apps/desktop`)

These are many and mostly mechanical, so a script does the mechanical part and people only see the rest.

1. Make a lane worktree from `origin/main` and install: `node scripts/bottega-work.ts tree lane -b bottega/client-lane origin/main`, then `pnpm install` in the path it prints.
2. `node scripts/bottega-sync-clients.ts run --worktree <that path>`. It picks every client-only upstream commit that is not in Bottega, in upstream order, with `-x`, in rounds until a round brings nothing new in. It settles three cases by itself and aborts every other conflict:
   - conflict only in translation catalogs or the lockfile → keeps Bottega's copy (the catalog step restores upstream's entries later);
   - a conflict in any other file → aborted and left for the hand list. (`--take-unowned` lets the script take the commit's version of a file Bottega never changed; it is off by default because whole-file takes pulled in code from commits that were not picked and 29 of 100 picks had to be reverted.)
   - a later round retries what failed, because a conflict often disappears once its predecessor is in.
3. Gate the lane before merging it. Run in the lane: rebrand apply, typecheck of web, mobile and desktop, `check:changed <base>`. For each failure decide:
   - The pick needs upstream code that is a small client-only fix → pick that fix too.
   - The pick needs a refactor or feature Bottega does not have → `git revert` the pick and record it.
   - A test case rode in for code Bottega does not have, or asserts a design Bottega replaced → remove the case and record the commit it belongs to. Never loosen an assertion, add a timeout, or skip a test to get green.
4. Run the catalog step in the lane: `node scripts/bottega-sync.ts catalog <id>…` for every `auto` row, `pnpm run i18n:generate`, real translations in the nine visible locales, `i18n:check`, `catalogs <base>`.
5. The rows the script left as `conflict` are the hand list. Work it by file family, the family with the most conflicts first, with the rules in section 3.

6. **Converge a directory instead of picking commit by commit** when all three hold: every upstream commit that touches the directory and is still out is on the client list (`git log <baseline>..<sync point> -- <dir>` minus the picked ones; none refused, none engine); Bottega has no file of its own there; and Bottega's design edits there are in a handful of files (own commits or `// bottega:` lines). Then: take the directory's content at the sync point, re-apply Bottega's edits to those few files by hand, pick the commits that also change files outside the directory as real picks afterwards, and record the others in one commit that carries one `(cherry picked from commit <40 hex>)` line each. This took 69 commits of the file-preview family in one pass after commit-by-commit picks had conflicted on all of them, because an earlier settlement had already moved several files to a later upstream state.
   Never converge a directory when a commit that touches it is refused or still out for a reason: the content would bring that commit in unseen. Compare the surface before and after with captures; the lead takes them.

7. **A surface that is Bottega's design goes in commit by commit, never by converging.** This is the sidebar method; use it when most files of the directory carry Bottega's own commits (the sidebar: 22 of 31 files, about 3,700 lines apart from upstream).
   1. List the upstream commits still out that touch the directory, in upstream order (`git log <baseline>..<sync point> -- <dir>` minus the picked ones).
   2. Sort each one before picking, from its subject and diff:
      - a behaviour fix → pick it;
      - a `fix` that adds, changes or moves a control or a text on a screen that exists → pick it into Bottega's design (step 5) and list it for the weekly report with its capture;
      - a `feat`, a new screen or flow, or a change to onboarding, to sign-in and accounts, to permissions and consent, or to what leaves the machine → hold it. The owner decides, one line each on what it would change. Do not take such a commit apart on your own.
      - a change that only restyles Bottega's design → "parts left out", not picked;
      - a fix to a component Bottega does not render → "does not apply", not picked. Check first that the component is still reachable; the sidebar's update capsule was.
   3. Pick in a lane with `git cherry-pick -x`, one at a time, at most about 8 minutes each. In a conflict Bottega's layout, texts, controls, radii and every `// bottega:` line stay, and only the fix's logic goes in. Check `DESIGN.md` and `docs/bottega/design-cases.md` for protected invariants on touched surfaces so upstream hunks do not regress shipped Bottega designs. Never take a whole file from upstream here. A commit that needs code of a commit still out, or whose target structure differs (Bottega's draft block, folder header, sidebar context), is aborted and recorded with its reason. A commit that could not be settled often can after a later one is in: retry once at the end.
   4. Count `// bottega:` and `isHidden(` lines in the directory before and after. None may be lost.
   5. An approved feature or a small visible change is drawn with the components and classes of the Bottega code around it; its behaviour is upstream's. When the owner says "as upstream", remove Bottega's parallel control too, so there is one entry and not two.

## 2a. The comparison the owner gets for every visible change

The owner judges a merge by looking, so a client lane is not merged until the lead has made this. A list of file names is not a comparison. The comparison also decides the landing: a lane whose pairs show no visible change, or only small changes as `UPSTREAM.md` defines them, lands by the landing conditions there. Its pairs go into the weekly report. Upload the pairs to the lane's pull request before it lands. A lane without its pairs does not land.

1. The lane stays unmerged. "Before" is the sync worktree at the lane's base; "after" is the lane. Run both dev servers at the same time (`pnpm exec vp run dev --no-seed`; each worktree has its own ports and its own `.bottega`).
2. Same data in both: stop both servers and copy `<sync worktree>/.bottega/userdata` into the lane's `.bottega/` before starting them. Never use `~/.bottega`. Make threads without a paid model: `node apps/server/src/bin.ts thread start --base-dir .bottega --provider devReplay --model showcase <path inside the project> "go"`. A list that must overflow (for example "Show more" after six) needs that many threads.
3. Capture with Playwright from `node_modules/playwright`, one persistent browser profile per server (a pairing token works once), same viewport, the same steps on both sides. The file tree and some menus sit in a closed shadow root: click by coordinates there.
4. Capture each state the change touches: idle, hovered, the opened menu, each mode of the surface. A fix that shows only in a state you cannot produce (an available update, a failed install) is reported as "not captured, covered by tests".
5. Compare by numbers first (`ffmpeg -i before.png -i after.png -filter_complex psnr -f null -`, cropped to the surface): `inf` means identical pixels. Look at every pair that is not `inf`.
6. Give the owner one image per state with before on the left and after on the right (`ffmpeg -i before.png -i after.png -filter_complex hstack=inputs=2 pair.png`), and under it one line that names what changed, or "no visible change, and that is the point" for a behaviour fix. Name what to look at: a pair with no visible difference and no explanation reads as a failed capture.
7. Report what the captures surfaced, not only what was planned: a control that now exists twice, a row that shifts on hover or load (check `docs/bottega/design-cases.md` invariants), an icon that changed.

To run surfaces in parallel, the lead runs one `run` per lane worktree from its own shells (`--surface web|mobile|desktop`). A subagent that must commit runs in the foreground: in this environment a background agent cannot commit.

## 2b. Sort what is still out, then give each class to the right hands

`node scripts/bottega-sync-clients.ts triage` sorts every client commit that is not in Bottega. It reads only: it tries each commit against `HEAD` with `git merge-tree` and looks the commit up under "Not picked" in `UPSTREAM.md`. Run it after the lanes, and again at the start of any catch-up pass.

| Class     | The tool means                                                                                      | Who takes it                                 |
| --------- | --------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| `auto`    | It applies, or conflicts only in catalogs, the lockfile, or docs Bottega deleted.                   | One subagent, with the lane script.          |
| `hand`    | It conflicts in files Bottega changed (the files are printed).                                      | An agent with a written prompt.              |
| `review`  | Its subject starts with `feat`, or its row waits under "Features that wait for a product decision". | The owner, on the review page of section 2c. |
| `settled` | A row in `UPSTREAM.md` already says why it is out (refused, does not apply, parts left out).        | Nobody, until its reason is gone.            |

1. **`auto` goes to one foreground subagent.** The lead makes the lane worktree and installs. The subagent runs `node scripts/bottega-sync-clients.ts run --worktree <lane>`, the gate of section 2 step 3 and the catalog step of step 4, commits, and does not push. The lead reads the diff, opens a pull request, and merges it with a merge commit when the landing conditions of `UPSTREAM.md` hold. The trial is one commit against `HEAD`: a commit that applies alone can still need the commit before it, so the gate decides, not the clean apply (`f822f02f66` applied cleanly and missed the code it builds on).
2. **`hand` goes out as prompts, one for each file family.** A prompt names its commits by id in upstream order, the commits that are out of its scope, the rules (section 2 step 7, sections 3 and 4), the checks, the comparison of section 2a, the record in `UPSTREAM.md`, and delivery as a pull request, never a push to `main`. The agent that made the pull request merges it, with a merge commit, when the landing conditions of `UPSTREAM.md` hold. Before you write it:
   - Close the set. For the files its commits change, list the other upstream commits that are still out (`git log <baseline>..<sync point> -- <file>`, minus the picked ones). An earlier one is a prerequisite: put it in the prompt or name it as the blocker.
   - Commits that need each other's code are one group in one prompt: upstream order, in segments that each pass the gate, and a segment that fails is reverted so that a whole prefix is delivered. The draft-workspace chain was nine commits that no single pick could bring in.
   - Two prompts whose commits change the same files run one after the other. Tell the owner which one waits for which.
3. **`review` goes to the owner, not into a branch.** The tool only knows the `feat` prefix. A `fix` that adds or changes a control on a screen that exists is a small visible change: the hand pass picks it into Bottega's design (section 2 step 7.2) and the weekly report lists it. A `fix` that brings a new screen or flow, or that changes onboarding, sign-in and accounts, permissions and consent, or what leaves the machine, is `review` too: the hand pass holds it and it joins the page. Two of the eight changes on the first page were `fix` commits upstream. A `feat` that is only a development tool is not for the owner: give it a row under "Does not apply to Bottega".
4. **`settled` rows are read again when a round ends.** A row whose reason names a commit that is in now is `hand` again (`b4a5a4927f` after `e6ae5810a3`).

## 2c. The review page: what the owner decides by looking

The owner decides a `review` change from a capture, not from a commit subject. Make one page for each round. It is a table (name, upstream id, platform, what changes, capture) and one section for each change with before and after.

1. **Check Bottega first.** Read the commit's diff and search the files it changes for Bottega's own commits and `// bottega:` lines. Sort its parts into: Bottega already has it by its own code, Bottega differs by design, missing. The page shows only what is missing or differs, and says which. `b972842270` went on the first page whole; Bottega already had two of its three parts.
2. **Take the captures from the upstream pull request**: `node scripts/bottega-sync-review.ts media --out <round>/media <PR number>…`. Read the pull request text for which file is before and which is after. The tool sends no credentials, because the links lead to hosts outside GitHub; never add a token to such a request.
3. **A pull request without captures is captured from upstream itself.** `node scripts/bottega-work.ts tree upstream-shot --detach <sync point>`, `pnpm install`, `pnpm exec vp run dev --no-seed --home-dir <that worktree>/.shot-home` (never the real `~/.t3` or `~/.bottega`), a pairing token from `node apps/server/src/bin.ts pair --base-dir <that home>`, then Playwright. A state that passes in a moment is held by stopping its cause in the page (the held send: a `createImageBitmap` that never resolves). A control that only the desktop app shows needs a stand-in for `window.desktopBridge`. Say under such a capture that it was staged. Stop the server by the PID you started and remove the worktree.
4. **Write the manifest** as `<round>/review.json` next to `media/`, outside the repository (the directory that `node scripts/bottega-work.ts artifacts sync-<round>` prints). Its fields are in the header of `scripts/bottega-sync-review.ts`. For each change: a name in the owner's words, one sentence on what changes, and facts with these labels where they apply: how it is now, how it is after, how it meets Bottega's design, which commits come in with it (ids in backticks), what cannot be verified on this machine. The texts are in the owner's language.
5. **Build**: `node scripts/bottega-sync-review.ts build --manifest <round>/review.json --out <round>/index.html`. The page is one file with every capture inside it. A page that pointed at files beside it showed no image in the owner's viewer.
6. **Check it the way it failed**: copy `index.html` alone into another directory, open it there with Playwright, and assert that no image has `naturalWidth === 0` and no video has an error. Look at one screenshot of the table and one of a section.
7. The page says that the captures show upstream's interface, not Bottega's.
8. **After the owner answers**: an approved change is `hand` work, in a prompt, together with the commits that build on it. "As upstream" means Bottega's parallel code goes (section 2 step 7.5); say which code that is and what stays. A declined change keeps its row under "Features that wait for a product decision" with the date. Build the page again from the manifest so that it shows the decisions.

## 3. Conflict rules (walk them in this order)

```
Does the conflicted file exist only because Bottega deleted it (docs/user, telemetry, tracing)?
└── Yes → it stays deleted; leave out the calls into it.
Is the file an engine file?
└── Yes → take upstream's change, keep every `// bottega:` edit next to it.
Is it a client file Bottega never changed?
└── Yes → take upstream's hunks. If they need code Bottega lacks, convert by hand; do not import that code.
Is it a client file Bottega redesigned?
├── The commit fixes behaviour → put the fix into Bottega's layout. Layout, texts and controls stay Bottega's.
├── The commit adds or changes a control → `UPSTREAM.md` ("Visible changes") decides: a small change comes in, drawn in Bottega's design; a change that waits is left out and recorded.
└── The commit only restyles the surface → leave that part out, record it under "Parts left out".
Is it a permission, consent, or secret fix?
└── The server guard and the upstream client path must be intact end to end. If you cannot show that in the code, stop and ask.
```

When Bottega's own edit and upstream's new code do the same thing, remove Bottega's edit: one fork edit less is one future conflict less.

Upstream commits that touch `oxlint-plugin-t3code/` are picked with `git -c merge.directoryRenames=true cherry-pick -x …`, so changed and new rule files land in `packages/lint-rules/`. After the pick, `git ls-files oxlint-plugin-t3code` must print nothing.

## 4. Guards that this fork learned the hard way

- **A pick keeps upstream's author and ends with the full line `(cherry picked from commit <40 hex>)`.** The tools count picks by that line, plus the list in `scripts/bottega-sync-ledger.json` when the history is one root commit (`node scripts/bottega-sync.ts ledger` writes it before the public repository is made); a short id makes the commit look unpicked forever. After a hand-settled conflict use `git -c core.editor=true cherry-pick --continue`; if a hook dropped the pick state, commit with upstream's author, message and that line. Fix a miss with an empty record commit, never by rewriting history.
- **A reverted pick still counts as in.** `status` and `triage` count the cherry-pick line, not what a later `Revert` did. Give every reverted pick a row under "Parts left out" under its upstream id, and bring it back with `git revert <the revert>`, not with a second pick.
- **The script never deletes a file for you.** A whole-file take once removed a live component through rename detection; a commit that deletes or renames a file Bottega has is hand work.
- **Never `--no-verify`.** The hook is the only gate between a scripted pick and the branch.
- **Typecheck with `--no-cache` at every close.** `vp run` can replay a cached, partial typecheck: one real error (a `.pipe()` chain past 20 steps in `server.ts`) showed as a single unrelated line in the gate and as 292 errors in a fresh run. `pnpm exec vp run --no-cache --filter <package> typecheck` is the proof; a pick that adds a step to the server layer chain needs the chain split.
- **Run `catalogs <start>` at every close.** A parse-merge once emptied a whole Russian catalog and `i18n:check` still passed, because the generator refilled it with English.
- **Compare `agentContextBudget.json` with upstream's file at the batch end.** A large drop means a test measured with upstream's names, or instructions were lost; do not just write the new number.
- **Server names in picked tests.** Bottega registers its MCP server as `bottega` / `bottega-direct`. A picked test that passes `t3-code` as the adapter's own server tests nothing; change the literal, not the assertion.
- **No half features.** When a pick brings a control or a test whose behaviour belongs to an unpicked commit, either complete that commit or take the piece out.
- **Delegated work runs in windows of at most 35 minutes** with a clean checkpoint and a state file. Longer handoffs lose their tool access here.
- **A catalog conflict is settled by key, not by hand.** The catalogs keep their keys sorted. When a merge or a rebase of Bottega's own branches stops on a catalog, run `node scripts/i18n-catalog.ts merge`: it merges each conflicted catalog key by key and regenerates. For an upstream pick use `resolve` and `catalog <id>` (section 2 step 4).
- **Hidden stays hidden.** New entry points to a hidden feature go behind its id in `packages/shared/src/bottegaFeatures.ts`.

## 5. What to tell the owner at the end

The daily run tells the owner what landed, with the numbers of `status`, and why it stopped if it did. The weekly run writes the weekly report that `UPSTREAM.md` describes. Both draw on the following.

Numbers from `status`, `surface` and `triage` (how many are `auto`, `hand`, `review`, `settled`, and who has each class now); the review page when a change waits for a decision; what was refused, skipped, reverted or left out and why; every user-visible change (consent asks, onboarding steps, new settings); what was verified and what was not (Linux CI, end-to-end tests, mobile).
