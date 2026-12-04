# Bottega

Bottega is a workspace for coding agents and the things they make. A Node WebSocket server wraps provider CLIs and agents (Claude Code, Codex, Cursor, OpenCode, ACP agents and more) and serves web, desktop, and mobile clients. On top of that engine Bottega adds its own products: **Base** (project databases), **Apps** (small apps an agent builds and a user runs), and **Open Artifact** (documents, slides, sheets and canvases beside the conversation).

Two goals decide between options:

- **Easy to use, also for people who do not write code.** Prefer the simpler screen, plain words, and a working default over a setting. A developer feature stays, with a simpler surface.
- **Private.** Bottega reports nothing about its users to its maker: no telemetry, no analytics, no crash reports. The code that would send them does not exist in this repository. End-to-end encryption for Bottega Connect is planned and is not shipped yet; do not describe it as available.

Bottega is a hard fork of [T3 Code](https://github.com/pingdotgg/t3code). The engine follows upstream; the products above and most of the client design are Bottega's own. [UPSTREAM.md](UPSTREAM.md) records the baseline, what is followed, and what is left out.

These instructions are good defaults; the developer's request overrides them. If a rule fights the task in front of you, say so and get a human sign-off before you break it.

A developer's global or personal rule file may disagree with this file. In this repository this file wins for directory `README.md` files, file headers, and tests: no member-list README, the header form in [New files](#new-files), and the test rules of the `bottega-testing` skill.

## Terminology

- **you** = the agent reading this file. **we / the maintainer** = Jimmy and the people building Bottega. **user** = the person who directs coding agents in Bottega. **agent** = a coding agent that runs inside Bottega.
- **upstream** = T3 Code. **inherited** = a file or directory that came from upstream.
- Domain terms (environment, project, thread, turn, provider, checkpoint): [glossary.md](docs/internals/glossary.md).

## Fork rules

These rules are specific to Bottega. Read them before the engineering rules.

### Names

- The product is Bottega, the CLI is `bottega`, the data directory is `~/.bottega` (`BOTTEGA_HOME`).
- A name that only code reads keeps upstream's form, so that upstream commits still apply: the `@t3tools/*` package scope, `T3CODE_*` environment variables, `t3.json`, and the `t3code/*` lint rules. Do not rename them in passing.
- A name that a user sees says Bottega.

### Inherited code

- Inherited code keeps its path and file name: `apps/server`, `apps/web`, `apps/desktop`, `apps/mobile`, `packages/*`, `infra/relay`, `scripts/`, `native/`. Inherited internal docs stay in `docs/internals`, `docs/orchestration-v2` and `docs/operations`; code comments link to them.
- Keep each change to an inherited file small. Put the logic in a new file; the inherited file gets one call or one registration.
- Put `// bottega: <reason>` above each change to an inherited file.
- In `apps/server/src/ws.ts` and `packages/contracts/src/rpc.ts`, keep the additions together in one place.
- To hide an upstream feature, use `BOTTEGA_HIDDEN_FEATURES` at the entry point. Do not delete the implementation.
- Code that reports usage or user data to a vendor does not come in, and neither does any feature that [UPSTREAM.md](UPSTREAM.md) lists as refused. See [privacy.md](docs/bottega/privacy.md).

### Where new code goes

- Server modules: `apps/server/src/projectDb/`, `apps/server/src/apps/`, `apps/server/src/openArtifact/`
- Host migrations: `apps/server/src/persistence/bottega/` (own numbers, own ledger; never add a file to upstream's `Migrations/`)
- Built-in skills: `apps/server/skills/`
- MCP toolkits: `apps/server/src/mcp/toolkits/base/`, `apps/server/src/mcp/toolkits/app/`
- Contract types: `packages/contracts/src/bottega.ts`
- App SDK: `packages/app-sdk/`
- Web UI: `apps/web/src/bottega/`
- Mobile UI: `apps/mobile/src/features/apps/`
- Base: `apps/base/`. Website: `apps/website/`. Developer documents: `docs/bottega/`
- [interfaces.md](docs/bottega/interfaces.md) is the contract for every new module.

### New files

- Keep code concise and clear. There is no limit on the length of a file, the number of files in a directory, or the depth of directories. Never join statements onto one line, or split a module, to fit a size.
- A new file starts with an `[INPUT]/[OUTPUT]/[POS]/[PROTOCOL]` header; the last line is `[PROTOCOL]: Update this header when making changes.` Inherited files do not get one.
- Do not add a `README.md` that lists the members of a directory. Such lists conflict on every change.

### Upstream sync

- Upstream commits come in with `git cherry-pick -x`, never with a merge of `upstream/main`. Follow the `bottega-upstream-sync` skill and [UPSTREAM.md](UPSTREAM.md).
- An upstream `fix` that adds or changes a control on a screen that exists comes in, drawn in Bottega's design, and the weekly report lists it. An upstream `feat`, a new screen or flow, and any change to onboarding, to sign-in and accounts, to permissions and consent, or to what leaves the machine wait for the maintainer's decision, whatever upstream labels them. [UPSTREAM.md](UPSTREAM.md#rhythm) says when a sync runs and who lands it.

### Public repository

This repository is public. No file contains a secret, an internal address, a price, or a path of a developer's machine.

## The three ways to hurt yourself

1. **Killing by pattern.** Never `pkill -f`, `pgrep | kill`, or `kill` a PID you found by matching a name, path, or worktree string. Your own agent process has this worktree's path in its argv, and this machine runs other dev servers. Kill only a PID you captured at spawn, or the owner of your port after you confirm that its working directory is your worktree.
2. **Writing to the live install.** `~/.bottega/userdata` is the developer's real Bottega database, in use while you work. Reading or copying from it is fine. Never start a server against it, never open it read-write, never clean it up.
3. **Baking in origins.** Never set `VITE_HTTP_URL` or `VITE_WS_URL` for dev. Dev is single-origin and Vite proxies `/api`, `/ws`, `/oauth`, and `/.well-known`. Setting them bakes localhost into the bundle and silently breaks every remote browser.

## Hit every surface

The most common defect here is a change that works on the path you tested and is missing everywhere else. Before you call frontend work done, walk this list and say which entries applied:

- **Entry points.** Chat view, Settings, command palette, and keybindings. Fixing one is not fixing the feature.
- **Clients.** Web, desktop (Electron shell/IPC), and mobile (React Native). Shared logic lives in `packages/client-runtime`.
- **Providers.** Every provider adapter needs a decision, even if the decision is "not supported here".
- **Agents.** A capability that a user triggers is a service method that MCP tools and scheduled tasks can reach, not inline handler code.
- **Contracts.** Wire changes go in `packages/contracts` so that server, web, mobile, and desktop follow.
- **Reverse states.** Every way in needs a way out and a way to see it (snooze/unsnooze, close/reopen). A one-way door is a bug.
- **Connection modes.** Local, remote/relay, and tunnel; multi-device and multi-environment.
- **Languages.** Translate user-facing copy in `apps/{web,mobile}/src/i18n/translations` (`vp run i18n:generate` / `vp run i18n:check`) and in `apps/website/lib/i18n`.
- **Docs.** Check whether the change makes existing guidance inaccurate. Follow [Documentation](#documentation).

## Dev servers and test data

See [development.md](docs/operations/development.md) for setup, ports, seeding (`vp run migrate-dev-db`), and the reusable dev credential. Agent-specific rules:

- **Worktree setup:** Wait while `.bottega/setup-running` names a live PID; do not run `vp i` at the same time. If no `.bottega/setup-*` marker exists, run `vp i` yourself.
- **Process lifecycle:** Start dev servers, Metro, and builds from your own shell so that they exit with your session. Never detach them (`nohup`, `setsid`, `tmux`, `systemd-run`) unless asked. Stop them with your harness's own stop; `vp` does not forward SIGTERM to its children.
- **Sharing (`vp run dev --share`):** Wait for `pairingUrl:` and hand the full URL to the user. Never open it yourself or consume the user's one-time pairing link. Mint another with `node apps/server/src/bin.ts pair`.
- **Test data:** Copy in, never symlink. Refresh `statev2.sqlite`, not `state.sqlite`. Bring `secrets` / `settings.json` only if the flow under test needs them.
- **Extra checkouts:** Make one with `node scripts/bottega-work.ts tree <name> <git worktree add arguments>`. It goes in `bottega-work/trees/<name>` beside the main checkout, not beside this worktree and not in `/tmp`. Captures, review pages and reports go in the directory that `node scripts/bottega-work.ts artifacts <name>` prints. Remove your worktree with `git worktree remove` when your branch is pushed and you hand back. Whoever merges a pull request runs `node scripts/bottega-work.ts sweep`: it removes the worktrees, artifacts and local branches of merged work and leaves anything with uncommitted changes.

## Verifying

- Bottega tests the way upstream does: unit tests and browser tests on every change, and a failing test first for a bug fix. Use the `bottega-testing` skill and [testing.md](docs/internals/testing.md) before you write or review a test. There is no separate end-to-end suite; logic lives in unit tests, browser behavior in browser tests, and main flows in the scenarios of `scripts/scenarios/`.
- The Web privacy browser test runs on every push. Update the privacy policy before adding an exception. [Browser test](apps/web/src/bottega/privacy.browser.test.tsx) · [Privacy policy](docs/bottega/privacy.md)
- Before you push, run `vp run check:changed`. **Do not run repo-wide checks** (`vp check`, `vp run -r test`, `vp run -r typecheck`) unless asked. CI owns the full suite.
- Iterate with `vp test run <files>`. Typecheck one package with `vp run --no-cache --filter <package> typecheck`: a cached run can replay a partial result.
- Give a user-visible frontend change one pass in a real client: the `test-t3-app` skill for web, `test-t3-mobile` for mobile (primary agent only). Walk the flow as a user and fix what is rough before you hand back.

## Evals

`evals/` checks how real models behave with Bottega's model-facing text: agent instructions, MCP tool descriptions and schemas, and generated titles. Before you change that text, read [evals/README.md](evals/README.md) and run the evals it names. A fix for a model behavior bug adds a case that fails before the fix.

## Pull requests

- Never make a PR unless the developer explicitly asks for one. A PR is not a draft unless asked.
- Conventional commit titles in plain language: `fix(web): new threads no longer spike CPU`.
- Body: the problem in a sentence or two, then how you fixed it.
- A title, a body and a commit message name no agent, model, or tool.
- UI changes need before/after images; motion or timing needs a short video. Upload PR evidence to GitHub. Never commit PR-only screenshots or assets.
- One request is one PR. Split only when asked.
- When a review bot reports a finding, check it against the source. Fix the real ones and dismiss a false positive with a written reason.

## Documentation

Most code changes do not need a documentation change. Agents can read the code.

- `docs/internals/` is for architectural decisions and their reasons, constraints that span components, and traps that are hard to find in the source. If the code answers the question, leave it out.
- Do not list fields, methods, constants, timeouts, or migration numbers, narrate control flow, or append PR summaries. Anything that can drift will drift.
- A local reason that the code cannot show goes in a short code comment.
- When a documented decision changes, rewrite or remove the affected text. Do not append another account.
- `docs/bottega/` holds Bottega's own developer documents. `docs/operations/` holds maintainer setup, release, and debugging runbooks.
- Keep the header of a new Bottega file in step with the code (see [New files](#new-files)).

## Plans and work artifacts

- Development todo lists, plans, roadmaps, and requirement documents do not belong in this repository. Save them in the planning repository, `project-rocket` (private, checked out beside this one), and follow that repository's own rules.
- Do not commit research notes, review pages, captures, or scratch files either. Keep them outside the worktree, in `bottega-work/artifacts` (see [Dev servers and test data](#dev-servers-and-test-data)).
- A merged PR is the implementation record.

## Where code lives

- `apps/server` - WebSocket, event-sourced orchestration (`Orchestrator` → `EventSink` → `EffectWorker`), providers, checkpointing, and Bottega's server modules. Read [effect-services.md](docs/internals/effect-services.md) first.
- `apps/web` - React/Vite UI; `apps/web/src/bottega` is Bottega's own UI. `apps/desktop` wraps the web UI in Electron. `apps/mobile` is React Native.
- `apps/base` - Base. `apps/website` - the website.
- `packages/contracts` - Effect/Schema wire contracts plus small derived helpers. No heavy runtime logic.
- `packages/shared` - shared runtime utilities, subpath exports, no barrel.
- `packages/client-runtime` - client connection and domain state shared by web and mobile.
- `.repos/` - read-only reference sources of Effect and other libraries, not in the repository. Fetch them with `pnpm run sync:repos`; never edit or import from them.

Read the matching document in `docs/internals/` before you change code in an area: [overview](docs/internals/overview.md) and [glossary](docs/internals/glossary.md) (architecture), [effect-services](docs/internals/effect-services.md), [providers](docs/internals/providers.md), [environment-auth](docs/internals/environment-auth.md) with [SECURITY.md](SECURITY.md), [remote](docs/internals/remote.md), [t3-connect](docs/internals/t3-connect.md) (Bottega Connect and the relay), [server-updates](docs/internals/server-updates.md), [connection-runtime](docs/internals/connection-runtime.md), [web-ui](docs/internals/web-ui.md), [mobile-layout](docs/internals/mobile-layout.md), [mobile-navigation](docs/internals/mobile-navigation.md), [mobile-development](docs/internals/mobile-development.md), [i18n](docs/internals/i18n.md), [testing](docs/internals/testing.md), [performance-regressions](docs/internals/performance-regressions.md). Scripts: [scripts/README.md](scripts/README.md). Releases: [release.md](docs/operations/release.md).

## Taste

- Understand the real constraint, then choose the smallest model that makes the correct behavior unsurprising. Do not keep complexity because it exists or add machinery because it looks impressive. Fight scope creep.
- Complexity belongs at the adapter boundary. Orchestration stays pure, UI stays dumb.
- Client mutations use `createEnvironmentRpcCommand`, declare protected methods in `CLIENT_GUARDED_RPC_SCOPES`, and gate UI with `permissionAtom` (the server stays authoritative). Keep raw RPC clients inside `rpc/`.
- Server features are Effect services that use `Effect.fn("Service.operation")` with thin transport handlers.
- `apps/web/src/components/ui` exports own their look (`shadcn/no-restyle` enforces this).
- Inferred types over annotations. `any` is the enemy.
- Default to no comment. Write one only for a constraint, an external quirk, or an invariant that the code cannot show (1–4 lines; `t3code/no-low-value-comments` enforces this).
- React effects are only for synchronizing with external systems. Derive in render and act in handlers; an effect that remains states its reason with `// oxlint-disable-next-line t3code/no-unreasoned-state-sync -- <why>`.
- No continuously repainting animations; they peg the GPU on high-refresh displays.
- Performance is a feature: watch what goes over the WebSocket and what a list renders.
- Security matters, but do not over-index on dev-mode features. Read [SECURITY.md](SECURITY.md) before you audit or triage a report.
