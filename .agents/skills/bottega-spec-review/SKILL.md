---
name: bottega-spec-review
description: Have an opposite-model reviewer check a requirements document (PRD) or technical design (tech-design) in a two-round loop confined to two threads (author thread A and one reused reviewer thread B), pairing a user-flow walkthrough and unstated design decision log with Bottega in-place action cards (PRD pauses with a one-click review card; tech-design auto-starts in parallel). Use automatically after drafting a PRD or technical design document, or when asked for a spec review, proposal review, 方案评审, 需求评审, or 设计评审.
---

# Review a proposal or technical design

<!--
[INPUT]: Draft PRD or technical design document(s), running notes of unstated product/design decisions made during drafting, current codebase baseline, and Bottega orchestration/action tools (`orchestrator_capabilities`, `delegate_task`, `t3_thread_send`, `bottega_register_actions`).
[OUTPUT]: Stage-appropriate pre-review handoff (doc link, user flow walkthrough, 3-column design decision log, plus a `followup_prompt` start card for PRDs or auto-launched review + `open_target` card for tech designs), revised spec document(s) after at most two opposite-model rounds in one reused child thread, and a concise post-review summary with flow/decision deltas.
[POS]: Repository skill pairing with `bottega-pr-review` to surface hidden assumptions for non-technical product decisions and catch engineering/constraint gaps before implementation starts.
[PROTOCOL]: Update this header when making changes.
-->

An opposite-family model reads a draft PRD or technical design before implementation starts. It catches what the authoring model misses: contradictions with the live codebase, hidden assumptions and mediocre defaults, missing product states or cross-surface gaps, privacy/security/Connect rule breaks, unverified technical assumptions, and scope creep.

Make the smallest edit to the spec that answers a real finding. Push back on a wrong one with evidence from the codebase, product goals, or scope boundaries. Do not let the review bloat the proposal. Keep the review in conversation and update the spec directly — do not create `review.md` or `review-v2.md` files unless the developer explicitly asks.

## When to run

- Run automatically after drafting a new **requirements document (PRD / product proposal)** or **technical design document (`tech-design`)**:
  - **PRD (human-facing product & UX decisions):** present the pre-review brief first (doc link, user flow walkthrough, `D1..Dn` decision log) and attach a one-click `followup_prompt` action card to start the opposite-model review — unless the user explicitly asked to start reviewing immediately.
  - **`tech-design` (engineering & contract verification):** auto-start Round 1 with the opposite model immediately in parallel, present the pre-review brief right away, and attach an `open_target` action card to open Thread B.
- Run once per document stage (once after the PRD first draft; once again if a separate technical design first draft is written later).
- Also run directly from Round 1 when the user clicks the start-review card, asks to review an existing spec, or explicitly says to skip the PRD pause and auto-review.
- Skip it for typo fixes, wording-only tweaks, status/checklist updates, backlog entries, README index updates, or revisions that only apply the developer's direct decisions.
- Never run this skill from inside a reviewer thread (Thread B).

## Limits

- **Strictly 2 threads total:** the authoring thread (**Thread A**) and **one** reviewer child thread (**Thread B**). Round 1 creates Thread B via `delegate_task`; Round 2 reuses that exact `childThreadId` via `t3_thread_send`. Never spawn a second reviewer thread, and never let Thread B start agents or threads.
- **2 rounds at most.** Round 1 reads the whole draft against the codebase. Round 2 continues in the same Thread B with Round 1's conversation context intact (do **not** pass `freshContext: true`) and checks only the open findings and the sections that changed since Round 1.
- A third round only while a `blocker` about authentication, permissions, privacy, data loss, or cross-device security stays open with evidence, or when the developer asks — still sent to the same `childThreadId` via `t3_thread_send`.
- Stop after Round 1 if the verdict is `APPROVE` or every finding is `nit`. A declined `nit` or wording-only fix needs no Round 2.
- A timeout, an error, or no reply is not an approval. Reaching the last round is not an approval.
- Keep a numbered list of findings (`F1`, `F2`, ...) with `id`, `severity`, and `outcome`. Never renumber or guess an entry.

## 1. Set the scope and prepare the pre-review brief

Identify the exact spec file(s) (absolute paths), the document stage (`PRD` or `tech-design`), and the relevant repository path plus its current commit SHA (`git rev-parse --short HEAD`) so Thread B verifies claims against live code.

Write the intent, target phase, and what is explicitly out of scope in two to four sentences. Save the draft to disk before starting Round 1, and do not edit the spec files while a round runs.

Prepare two concise explanations from your draft (shared with the user before Round 1 completes, and with the decision log passed to Thread B so it can challenge hidden defaults):

1. **User flow walkthrough:** explain in plain words how a user moves end-to-end from entry point to outcome, plus key branches (empty, error, offline, cancel, way back out, and client/device differences). For a backend-only `tech-design`, walk through the triggering user action and end-to-end system/data flow. Keep it scannable in under a minute — no internal jargon in a PRD walkthrough.
2. **Design decision log (`D1`, `D2`, ...):** surface every material product, UX, taste, scope, or architecture decision that was **not** specified in the user's prompt and that you decided while drafting. Use a 3-column table (match the conversation language, e.g. `编号 | 决策 | 考虑过的其他做法 | 为什么这么定`):

   | ID  | Decision       | Other options considered      | Why                             |
   | --- | -------------- | ----------------------------- | ------------------------------- |
   | D1  | What you chose | Real alternatives you weighed | Concrete reason for this choice |
   - Include only decisions the user did not already specify and might reasonably want to change (skip trivial filler or decisions already fixed by `AGENTS.md`).
   - List only genuine, plausible alternatives — never invent strawman options just to pad the table. Number rows (`D1`, `D2`, ...) so the user can steer in one line (e.g. "change D3 to option B").

## 2. Pick the opposite model

Call `orchestrator_capabilities` once and read `inheritedProviderInstanceId`, `inheritedModel`, and the matching provider's `driverKind` to determine Thread A's model. Never guess from memory.

Choose Thread B from the **opposite model family** at `xhigh`:

- **Thread A is Codex / GPT** (`inheritedModel` starts with `"gpt-"` or Thread A's `driverKind` is `"codex"`):
  - Select the enabled provider with `driverKind: "antigravity"` and `canRunCrossProviderChildTask: true`, `target.model: "gemini-4-neon"`, and verify the model lists option `thought_level` containing `"xhigh"`.
  - Set `target.providerInstanceId` to that provider's ID and `target.options: { thought_level: "xhigh" }`.
- **Thread A is Antigravity / Gemini** (`inheritedModel` starts with `"gemini-"` or Thread A's `driverKind` is `"antigravity"`):
  - Select the enabled provider with `driverKind: "codex"` and `canRunCrossProviderChildTask: true`, `target.model: "gpt-6.3-astra"`, and verify the model lists option `reasoningEffort` containing `"xhigh"`.
  - Set `target.providerInstanceId` to that provider's ID and `target.options: { reasoningEffort: "xhigh" }`.
- **Thread A is another provider or model family** (for example Claude on `claudeAgent`):
  - Select `gpt-6.3-astra` (`driverKind: "codex"`, `reasoningEffort: "xhigh"`) if available; otherwise `gemini-4-neon` (`driverKind: "antigravity"`, `thought_level: "xhigh"`).

Note the option key difference: Codex uses `reasoningEffort`; Antigravity uses `thought_level`. Always confirm the exact provider ID, model ID, option ID, and `"xhigh"` value from `orchestrator_capabilities`.

If `orchestrator_capabilities` is unavailable, or the required opposite provider, model, or `xhigh` setting is disabled or unavailable, stop and tell the developer. Never substitute the same model family as Thread A.

## 3. PRD handoff gate (skip for `tech-design` or immediate-review requests)

When the document stage is **`PRD`** and the user has **not** already asked to start reviewing immediately (nor clicked the start-review card):

1. Do **not** call `delegate_task` yet.
2. Register one non-blocking in-place action card via `bottega_register_actions` (deferred tool: look up with `tool_search` and call with `tool_call`):
   - `key`: `"start-spec-review"`
   - `label` (max 48 chars): e.g. `启动相反模型评审（<Opposite Model> · 2 轮）` or `Start <Opposite Model> review (2 rounds)`
   - `action`: `{ "kind": "followup_prompt", "prompt": "Start bottega-spec-review for <spec absolute path>.", "sideEffect": "workspace" }`
3. Reply to the user with:
   - **Spec link(s)** — clickable path(s) to the drafted PRD.
   - **User flow walkthrough** — from Step 1.
   - **Design decision log (`D1..Dn`)** — the 3-column table from Step 1.
   - **Start-review action card** — embed the returned `markdown` anchor directly beneath the table (if `bottega_register_actions` is unavailable, ask the user in one line to confirm starting the review or adjust any `D#` row first).
4. End the turn. When the user clicks the card (or replies with `D#` edits and asks to review), apply any requested edits to the PRD and update `D1..Dn` first, then proceed immediately to Step 4.

## 4. Round 1 — start Thread B

Enter this step immediately for **`tech-design`** drafts, when the user clicked the PRD start-review card, or when asked to review an existing spec directly.

Call `delegate_task` **once** with:

- `target`: `{ providerInstanceId, model, options }` from Step 2
- `role: "review"`
- `mode: "async"`
- `title`: `Review: <short spec topic>`
- `clientRequestId`: a unique ID for Round 1 (for example `spec-review-<slug>-r1`)
- `task`: the Round 1 brief below (including the current `D1..Dn` design decision log)

Keep the returned `childThreadId`, `taskId`, and `link`.

Optionally register a read-only `open_target` action card via `bottega_register_actions` (`key: "open-review-thread"`, `label`: `查看评审线程 B（<Opposite Model>）` / `Open reviewer thread B`, `action: { "kind": "open_target", "target": { "type": "thread", "threadId": "<childThreadId>" } }`) so the user can jump straight to Thread B in one click.

**Before ending this turn to wait for Thread B:**

- If the pre-review brief was **not** already sent in Step 3 (for example, `tech-design` auto-parallel launch or manual review on an existing doc), send the user:
  1. **Spec link(s)** — clickable path(s).
  2. **User / execution flow walkthrough** — from Step 1.
  3. **Design decision log (`D1..Dn`)** — the 3-column table from Step 1.
  4. **Review started** — Thread B's `link` verbatim, the opposite model running Round 1, and the `open_target` card anchor beneath.
- If the pre-review brief was **already** sent in Step 3 (PRD card clicked), keep the acknowledgment concise: note any `D#` edits just applied (if any), Thread B's `link` verbatim + opposite model, and the `open_target` card anchor.

Wait for the completion notice and do not poll (`task_status`, `sleep`, timers). If the completion notice truncates Thread B's reply, read the full message with `t3_thread_read` on `childThreadId`.

The brief for Round 1:

```
Review only. Do not edit files, create review.md, run destructive commands, or start agents or reviews.
Spec file(s): <absolute path(s)>
Stage: <PRD | tech-design>
Codebase: <absolute repo path> at <short sha>
Intent: <intent and target phase>
Out of scope: <out of scope>
Author's unstated decisions (D1..Dn):
<compact D1..Dn table from Step 1, updated with any user edits>
Read the spec file(s) and AGENTS.md first (plus DESIGN.md for UI-facing proposals, SECURITY.md for auth/permissions/network proposals).
Verify claims against the actual codebase — do not review prose in isolation. Find:
- contradictions with live code, APIs, schemas, protocols, or upstream constraints;
- weak defaults or hidden assumptions in the author's decision log (D1..Dn) where another
  option fits the codebase or user better, or where a real trade-off needs the developer's call;
- missing user flows, error/offline/empty/cancel/retry states, or missed surfaces
  (web, desktop, mobile, providers, local/relay/tunnel connection modes, way back out);
- breaks of Bottega's product, privacy, security, or Bottega Connect rules (no telemetry,
  no premature upload/access before consent, immediate revocations, no permission expansion
  on route switch, no unshipped E2EE claims, simpler default over extra settings);
- for tech-design: data-model, transaction, concurrency/idempotency, migration, upgrade,
  uninstall, or module-boundary flaws (`AGENTS.md` "Changing code"), and unverified
  assumptions that require a spike before implementation;
- scope creep, phase-2 work leaking into phase 1, or untestable acceptance criteria:
  name what to delete, narrow, or defer.
Do not review prose style or formatting unless ambiguity causes a product or engineering flaw.
Separate objective findings from genuine product trade-offs that require the developer's call
(label trade-offs `needs developer decision`).
blocker = fatal product, architecture, data-loss, or security/privacy flaw; a claim contradicted
  by live code that breaks the core flow; or a violation of AGENTS.md Always / Product / Connect rules.
should = material missing state, ambiguous contract, edge case, cross-surface gap, or scope bloat
  that will cause rework during implementation.
nit = minor wording, optional follow-up, or phase-2 suggestion.
Reply:
VERDICT: APPROVE or CHANGES
F1 [blocker|should|nit] <file>:<section or line> <claim with code/spec evidence>. Fix: <suggestion>
Keep each id the same in round 2.
```

## 5. Answer the findings

Check every finding and its severity against the spec and the live codebase yourself. A finding about phase-2 scope, a rare hypothetical, or wording polish is a `nit`, whatever label it came with.

- **You agree:** make the smallest, clearest revision directly in the spec document (rewrite in place; do not append a changelog and do not create `review.md`). Prefer deleting, narrowing, or simplifying over adding settings or extra abstractions. Note if the edit changes the user flow or any `D#` decision.
- **You disagree:** explain why with concrete evidence (`file:line` in the codebase, product goal, or explicit out-of-scope boundary).
- **Genuine product trade-off (`needs developer decision`):** do not silently guess if the developer has not decided. Note the recommended default and mark the finding `needs decision` for the final report.
- **A `nit`, or out of scope:** decline it in one line and note it as a deferred follow-up if useful.

Update the findings list (`F1`..`Fn`) with `fixed`, `disagree`, `declined`, or `needs decision` plus the evidence or edited section for each. If the review inflated the spec's scope, trim first. Do not agree only to end the loop.

## 6. Round 2 — continue in the same Thread B

Run Round 2 only when a round remains and at least one of these is true: a `blocker` or `should` is open or disputed, or you made substantive revisions to the spec in Step 5.

Continue in the **same Thread B** using `t3_thread_send` — do **not** call `delegate_task` a second time. (If `t3_thread_send` is not directly declared, look up its schema with `tool_search` and invoke it via `tool_call`.)

Call `t3_thread_send` with:

- `threadId`: the saved `childThreadId` from Round 1
- `mode: "auto"`
- `clientRequestId`: a new unique ID (for example `spec-review-<slug>-r2`)
- Omit `freshContext` so Thread B keeps its Round 1 context
- `message`: the Round 2 follow-up below

```
Round 2 follow-up in this thread. Review only. Do not edit files, create review.md, run destructive commands, or start agents or reviews.
Re-read only the changed sections of the spec file(s) and check the findings below.
Updated spec file(s): <absolute path(s)>
Changed sections: <short list of edited sections>
Findings status from Round 1:
<F1..Fn with fixed / disagree / declined / needs decision + evidence>
For each prior id, mark it `resolved`, `still open: <reason>`, or `defer to developer: <two-line trade-off>`.
Add a new id (continuing the numbering) only if a revision introduced a new blocker or should issue.
Reply:
VERDICT: APPROVE or CHANGES
F1 [resolved|still open|defer to developer] ...
```

Sending to a finished delegated child thread starts a follow-up delegated task (returning its `taskId`) and wakes Thread A automatically when Round 2 completes. Wait for the completion notice and do not poll. Do not edit the spec files while Round 2 runs.

If `t3_thread_send` fails because Thread B is no longer sendable, stop and tell the developer — do not spawn a third thread to work around it.

## 7. Finish and report

- **Agreed:** the verdict on the current spec is `APPROVE`, no `blocker` or `should` stays open, and you have no remaining concern of your own.
- **Fixed after Round 2:** the 2 rounds ended, you agree with every remaining finding, and you updated the spec directly. No reviewer read those final edits; name them explicitly in the report.
- **Disputed or needs developer decision:** the 2 rounds ended with an unresolved disagreement or a product trade-off. Give both sides in two to three lines each with evidence so the developer can decide.

Report concisely to the developer in Thread A:

- Rounds run, models used (Thread A vs Thread B), and Thread B's `link` verbatim (plus an `open_target` card if useful).
- Spec file(s) revised.
- Findings fixed, findings declined (with reason), and any disputed or needs-decision items awaiting the developer's call.
- **User flow & decision log deltas:** list only the user-flow steps or `D#` decisions that changed (or were added) during review, so the developer sees the current decision menu without re-reading unchanged rows.
