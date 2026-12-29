# Bottega

Bottega is a workspace for coding agents and the things they make. A Node WebSocket server wraps provider CLIs and agents and serves web, desktop, and mobile clients. Bottega adds its own products: Base, Apps, and Open Artifact. It is a hard fork of [T3 Code](https://github.com/pingdotgg/t3code): the engine follows upstream by cherry-pick, and [UPSTREAM.md](UPSTREAM.md) has the record. "Inherited" means a file that came from upstream.

The developer's request overrides these rules. If a rule fights the task, say so and get a sign-off before you break it. This file wins over a personal rule file for file headers, directory READMEs, and tests.

## Always

- Before you push, run `vp run check:changed`. Do not run repo-wide checks (`vp check`, `vp run -r test`, `vp run -r typecheck`); CI owns the full suite.
- Never kill a process that you found by a name, path, or worktree pattern. Kill only a PID that you captured at spawn.
- `~/.bottega/userdata` is the developer's live database. Never start a server against it, open it read-write, or clean it up.
- Never push or make a pull request unless the developer asks.
- The Bottega product (server, clients, relay) reports nothing about its users to its maker: no telemetry, no analytics, no crash reports. Add no code that does, and bring in no feature that [UPSTREAM.md](UPSTREAM.md) lists as refused. The public marketing website (`apps/website`, excluding app-facing utility routes such as `/auth/desktop/` and `/purchase/done/`) is outside the no-telemetry restriction. [privacy.md](docs/bottega/privacy.md) is the policy; update it before you add an exception to the privacy test. End-to-end encryption for Bottega Connect is not shipped; do not describe it as available.
- The repository is public. No file contains a secret, an internal address, or a path of a developer's machine.

## Product

Two goals decide between options. Easy to use, also for people who do not write code: the simpler screen, plain words, a working default over a setting. Private: Bottega keeps what its users do to itself.

### Bottega Connect

**People connect a computer once. Bottega manages network routes automatically.** Show each computer once. A network change must never require people to pick a route or pair again. Keep addresses and protocols in diagnostics.

Keep a working connection until its replacement verifies the same computer, authenticates and finishes syncing. Preserve drafts and keep threads and running tasks on their original computer. Never repeat work on reconnect. Keep remote control and agent delegation separate. Honor revocations immediately and never expand permissions when switching routes. Recover quietly unless work is blocked, the user needs to act or a security alert is due.

## Changing code

- An inherited file keeps its path and name. Keep each change to it small: the logic goes in a new file and the inherited file gets one call. Put `// bottega: <reason>` above each change.
- A name that only code reads keeps upstream's form (`@t3tools/*`, `T3CODE_*`, `t3.json`, the `t3code/*` lint rules). A name that a user sees says Bottega.
- To hide an upstream feature, use `BOTTEGA_HIDDEN_FEATURES` at the entry point. Do not delete the implementation.
- New code goes in Bottega's directories: `apps/server/src/{bottega,projectDb,apps,openArtifact}`, `apps/server/src/persistence/bottega` (own migration numbers; never a file in upstream's `Migrations/`), `apps/web/src/bottega`, `apps/mobile/src/features/apps`, `packages/contracts/src/bottega.ts`, `packages/app-sdk`, `apps/base`, `apps/website`, `docs/bottega`. The relay's own modules go in `infra/relay/src/bottega`, and its deployment and operations scripts in `infra/relay/scripts`, beside the inherited ones. [interfaces.md](docs/bottega/interfaces.md) is the contract for a new module.
- A new file starts with the `[INPUT]/[OUTPUT]/[POS]/[PROTOCOL]` header; its last line is `[PROTOCOL]: Update this header when making changes.` Inherited files do not get one. Do not add a `README.md` that lists the members of a directory.
- A user-facing change is done when you have walked its surfaces: each entry point (chat, settings, command palette, keybindings), each client (web, desktop, mobile), each provider, the way back out of each state, the connection modes (local, relay, tunnel), and the translations (`vp run i18n:generate`, `vp run i18n:check`). Give it one pass in a real client with the `test-t3-app` or `test-t3-mobile` skill.
- A capability that a user triggers is a service method that MCP tools and scheduled tasks can reach. Wire changes go in `packages/contracts`.
- A bug fix starts with a failing test. Use the `bottega-testing` skill before you write or review a test.
- Before you change text that a model reads (agent instructions, MCP tool descriptions, generated titles), read [evals/README.md](evals/README.md).
- Read the matching document in `docs/internals/` before you change an area, [DESIGN.md](DESIGN.md) before you design or change product or website UI, and [SECURITY.md](SECURITY.md) before you change authentication or triage a security report.
- Choose the smallest model that makes the correct behavior unsurprising. Fight scope creep.

## Upstream sync

- Upstream commits come in with `git cherry-pick -x`, never with a merge of `upstream/main`. Follow the `bottega-upstream-sync` skill and [UPSTREAM.md](UPSTREAM.md).
- An upstream `fix` that adds or changes a control on a screen that exists comes in, drawn in Bottega's design, and the weekly report lists it. An upstream `feat`, a new screen or flow, and any change to onboarding, to sign-in and accounts, to permissions and consent, or to what leaves the machine wait for the maintainer's decision, whatever upstream labels them. [UPSTREAM.md](UPSTREAM.md#rhythm) says when a sync runs and who lands it.

## Worktrees and servers

- **Extra checkouts:** Make one with `node scripts/bottega-work.ts tree <name> <git worktree add arguments>`. It goes in `bottega-work/trees/<name>` beside the main checkout, not beside this worktree and not in `/tmp`. Captures, review pages and reports go in the directory that `node scripts/bottega-work.ts artifacts <name>` prints. Remove your worktree with `git worktree remove` when your branch is pushed and you hand back. Whoever merges a pull request runs `node scripts/bottega-work.ts sweep`: it removes the worktrees, artifacts and local branches of merged work and leaves anything with uncommitted changes.
- **Worktree setup:** Wait while `.bottega/setup-running` names a live PID; do not run `vp i` at the same time. If no `.bottega/setup-*` marker exists, run `vp i` yourself.
- **Servers:** Start dev servers, Metro, and builds from your own shell and stop them with your harness's own stop; never detach them. Never set `VITE_HTTP_URL` or `VITE_WS_URL` for dev. With `vp run dev --share`, hand the full `pairingUrl:` to the user and never open it yourself. Copy test data in, never symlink. [development.md](docs/operations/development.md) has the rest.

## Pull requests

- A conventional commit title in plain language: `fix(web): new threads no longer spike CPU`. The body gives the problem, then the fix. A title, a body and a commit message name no agent, model, or tool.
- A UI change needs before/after images, and motion needs a short video. Upload them to GitHub; never commit them. One request is one pull request, and it is not a draft unless asked.
- Before you open a pull request that changes behavior, run the `bottega-pr-review` skill. On an open pull request, run it again only before a push that adds new work, not before one that answers a review or repairs a check. A change of only documents or translations does not need it.
- Check a review bot's finding against the source. Fix a real one, and dismiss a false one with a written reason.

## Documents

- Plans, todo lists, and requirement documents go in the planning repository `project-rocket`, checked out beside this one. Research notes, review pages, and captures go in `bottega-work/artifacts`. A merged pull request is the implementation record.
- While drafting a requirements document (PRD) or technical design (`tech-design`), keep a running list of unstated product/design decisions and alternatives considered; once the draft is saved, automatically run the `bottega-spec-review` skill (PRDs hand off first with a one-click review action card; `tech-design` auto-starts the opposite-model review in parallel).
- A document holds what the code cannot show: a decision and its reason, a constraint that spans components, a trap. When a decision changes, rewrite the text; do not append. [scripts/README.md](scripts/README.md) lists the scripts, and [release.md](docs/operations/release.md) is the release runbook.
