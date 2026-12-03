---
name: bottega-testing
description: How Bottega tests its code, for inherited code and for its own modules (Base, Apps, Open Artifact). Use when you write or change code that needs a test, fix a bug, review a test, decide between a unit test, a browser test and a scenario, add tests to a module that has none, or prepare a release.
---

# Bottega testing

Bottega tests the way upstream T3 Code does. The same rules hold for inherited code and for Bottega's own modules. There is no separate end-to-end suite beyond the scenarios.

Read [docs/internals/testing.md](../../../docs/internals/testing.md) before you write a test. It has the writing rules: what to test and what to leave out, how to wait for work, and how web browser tests render. This skill says which kind of test to use and when it runs.

## Which test, and when it runs

| When                                         | What                                                    | Where                                                                 |
| -------------------------------------------- | ------------------------------------------------------- | --------------------------------------------------------------------- |
| Every change                                 | Unit tests and browser tests                            | Beside the code: `*.test.ts`, `*.logic.test.ts`, `*.browser.test.tsx` |
| A bug fix                                    | A failing test first, then the fix                      | The module's existing test file, in an existing case where one fits   |
| A bug a user can reproduce in the web client | A scenario that fails on the base and passes on the fix | `scripts/scenarios/*.e2e.ts`, run with `vp run scenarios:prove`       |
| Before a release                             | The steps of the release runbook                        | [docs/operations/release.md](../../../docs/operations/release.md)     |

Scenarios do not run on every change. Unit tests and browser tests carry the daily load, so a behavior that matters must be covered there. Before a release, the main-flow scenarios run (Base, Apps, Open Artifact) and the behaviors automation cannot reach are checked by hand; the list is the release runbook.

## Choose the layer

1. Logic (a function, a service method, a reducer, a parser, a permission check): a unit test beside it. A component's logic moves into a `*.logic.ts` file so that it can be tested without rendering.
2. Behavior that needs a real browser (layout and scrolling, focus and pointer input, real workers, a component wired to its hooks): a browser test.
3. A complete user flow across server and client: a scenario. Write one to prove a bug fix, or for a main flow that the release runs.

Test at the lowest layer that fails without the change. Do not repeat a case at a second layer, at each call site, or in web and mobile copies of the same logic. Extend an existing case or table before you add a new one.

Leave out tests for what the types already guarantee, trivial logic, copy text, callback wiring, mock-call mirrors, and props rendered to static markup. A purely visual bug gets before/after captures and no test.

## Bottega's own modules

New behavior in a Bottega module ships with focused tests, the same as inherited code. Test first what can lose or leak a user's data:

- `apps/server/src/projectDb`, `apps/server/src/persistence/bottega`: schema changes, migrations, backups, what a failed write leaves behind.
- `apps/server/src/apps`, `packages/app-sdk`: publishing, permissions and scopes of an App, what an App can read and write.
- `apps/server/src/openArtifact`: ownership checks, feedback authorization, the daemon's lifecycle.
- `apps/server/src/mcp/toolkits/*`: the input a tool accepts and refuses, and what it returns.
- `apps/web/src/bottega`, `apps/base`, `apps/mobile/src/features/apps`: the logic behind a screen as unit tests; a browser test only for item 2 above.

When you add tests to a module that has none, list the behaviors that can break first, most harmful first, and get the list checked before you write the tests. Do not write a test to raise a count.

## Privacy is tested

Bottega reports nothing about its users to its maker. The browser test runs on every push and checks requests during Web startup and on the main workspace pages. Link icons are the only external exception. Get the maintainer's decision and add a row to the privacy policy before adding an exception. [Browser test](../../../apps/web/src/bottega/privacy.browser.test.tsx) · [Privacy policy](../../../docs/bottega/privacy.md)

## Rules that lint enforces

- No sleeps, no polling loops, no per-test timeouts, no retries, no wall-clock deltas. Drain the effect worker or await the event or `Deferred` that marks the milestone.
- A skipped test needs a tracking issue on the line above it.
- A web browser test renders with `await using screen = await render(...)`.
- A test that needs an agent does not spend a real subscription: use the free `Replay (dev)` provider or the replay fixtures.

## Commands

- One file: `vp test run <file>` from the owning package; add `-t "<name>"` for a large file.
- One package's types: `vp run --no-cache --filter <package> typecheck`. A cached run can replay a partial result.
- Before you push: `vp run check:changed`. Do not run repo-wide checks unless asked.
- A scenario: `vp run scenarios:prove`, see [scenarios.md](../../../docs/operations/scenarios.md).

## `e2e/`

Do not add tests to `e2e/`. When you touch a flow that only `e2e/` covers, move it: the logic to unit tests, what needs a browser to a browser test, and the main flow to a scenario that the release runs.
