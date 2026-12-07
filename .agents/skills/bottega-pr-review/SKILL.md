---
name: bottega-pr-review
description: Have a second model review a Bottega change before it becomes a pull request, in a short loop of review, answer and review again. Use before you open a pull request when the change alters behavior, and before you push new work to an open one. Use also when asked to review a branch before a pull request, to run a review loop or a sol loop, or 提 PR 前审查.
---

# Review before a pull request

A second model reads the change before the pull request exists. It finds what the model that wrote the change does not see: bugs, callers that break, and breaks of Bottega's rules. The review bot on GitHub reads the pull request when it opens, and does not read a later push; this step finds the same problems before the push.

Make the smallest change that answers a real finding. Push back on a wrong one, with evidence. Do not let the review make the change larger.

## When to run

- Run it when the change alters behavior: code, a migration, a script, a workflow.
- Run it one time for a pull request, before the pull request opens. On an open pull request, run it again only before a push that adds new work. A push that only answers a review finding, repairs a failed check or merges `main` does not need it.
- Skip it when the change is only documents, translations, images or a version number. Skip it for the pull request of an upstream sync; the sync skills have their own closing checks.
- Run it after `vp run check:changed` passes and before the push. Do not push while the loop runs.

## Limits

- 2 rounds at most. Round 1 reads the whole change. A later round reads only the code that changed since the round before and the findings that stay open.
- A third round only while a finding about authentication, permissions, privacy, data loss or concurrency stays open with evidence, or when the developer asks.
- Stop when a round has only `nit` findings. A nit that you decline, and a fix to a comment, a document or formatting, need no new round.
- One reviewer. The reviewer starts no agents.
- A timeout, an error or no reply is not an approval. The last round is not an approval.
- Keep a list of the findings: id, severity, outcome. Never guess an entry.

## 1. Set the scope

Run `git status --short`. Do not stash, discard or include changes that are not part of this work; if they do not separate cleanly by path, stop and ask.

Run `git fetch origin`. The base is `git merge-base HEAD origin/main`. The change is the base to the working tree in the paths of this work, with the untracked files. Use the same diff command in every round.

Write the intent and what is out of scope in one or two sentences. Run `vp run check:changed`. Do not send a change that fails it.

## 2. Start the reviewer

The reviewer is OpenAI's newest Sol model. Set its effort to `high` where the route has that option. It gets the brief and no history. Do not use a different model without telling the developer.

- **In Bottega** (the tools `orchestrator_capabilities` and `delegate_task` are listed): call `orchestrator_capabilities` and take the Codex provider's newest Sol model from its result; do not write a model id from memory. Call `delegate_task` for each round with that provider and model, `role: "review"`, `mode: "async"` and a new `clientRequestId`. Keep the `taskId`. Do not continue a review with `t3_thread_send` on the `childThreadId`. Wait for the completion notice; do not poll.
- **Elsewhere**, with the `codex` command: `codex debug models` lists the models. Write the brief to a file outside the repository and run `codex exec --sandbox read-only --ephemeral -m <model> -c model_reasoning_effort="high" -C <repo> -o <reply file> - < <brief file>`. For a later round, run it again with the brief and the list.
- If no route can run the reviewer, stop and tell the developer. Do not report a review that did not run.

Do not edit the files of the change while a round runs.

The brief for round 1:

```
Review only. Do not edit, commit, push, comment on a pull request, or start agents.
Repo: <absolute path>  Base: <sha>
Intent: <intent>  Out of scope: <out of scope>
Checks: <what ran, and the result>
Read the change: git diff <base> [-- <paths>]; git status --short (read the untracked files).
Read AGENTS.md and docs/internals/testing.md first. They are the rules of this repository.
Read the code around each change. Find:
- bugs, callers that break, and behavior that does not match the intent;
- breaks of the repository's rules. Look first for: logic added to an inherited file
  where the rule asks for a new file and one call; a missing `// bottega:` comment or
  file header; a test of a kind that testing.md leaves out; a user-facing change that
  misses a client, a provider, a connection mode, a way back, or a translation; code
  that reports about users; a secret, an internal address, or a path of a machine.
Do not review style unless it hides a bug. Hold the change to the smallest one that
meets the intent: name the code, guards and tests that the intent does not need, and
say delete, trim or fold. Ask for a test only when you name the regression it catches
and why the present checks miss it.
blocker = the intended case is wrong, or a rule under "Always" in AGENTS.md is broken.
should = a real bug that callers will hit, or a different rule of the repository is broken.
nit = everything else.
Reply:
VERDICT: APPROVE or CHANGES
F1 [blocker|should|nit] <file>:<line> <claim>. Fix: <suggestion>
Keep each id the same in later rounds.
```

## 3. Answer the findings

Check each finding and its severity against the source yourself. A finding about a different path, a rare case, a small cost, or a test that does not clear the bar of the `bottega-testing` skill is a nit, whatever label it came with.

- **You agree:** make the smallest fix. Prefer to delete or narrow over a new guard, helper or option. Prove the fix. Keep a permanent test only if the `bottega-testing` skill asks for one.
- **You disagree:** say why, with evidence: a file and line, a test, or output.
- **A nit, or out of scope:** decline it in one line and list it as a follow-up.

Update the list. Run `vp run check:changed` again. If the review made the diff larger, cut first. Do not agree only to end the loop.

## 4. The next round

Start one only when a round remains and one of these is true: a `blocker` or `should` is open, behavior code changed, or the approval does not cover the present diff. Send the brief of round 1, the list with `fixed`, `disagree` or `declined` and the evidence for each, and the change since the last round. Tell the reviewer to read only the open ids and the changed code, and to mark each old id `resolved` or `still open: <reason>`.

## 5. Finish

- **Agreed:** the verdict on the present diff is APPROVE, no `blocker` or `should` is open, and you have no concern of your own.
- **Fixed after the last round:** the rounds ended, you agree with each finding that was open, and you fixed it. No reviewer read these fixes; name them in the report.
- **Not agreed:** the rounds ended and a finding stays disputed. Give both sides in two or three lines each. The developer decides.

Push only if the developer asked for the push or the pull request. The title, the body and the commits of the pull request do not name this review, the reviewer, or its model.

Report to the developer: the rounds and the reviewer's model, the findings that you fixed and the ones that you declined with the reason for each, the size of the diff before and after, and whether you pushed.
