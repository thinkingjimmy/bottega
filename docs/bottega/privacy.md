# Privacy

> L3 | Parent: [Bottega](../../README.md)
> [PROTOCOL]: Update this header when making changes.

## The promise

Bottega does not report data about its users to the maker of the product. No usage events, no crash reports, no traces, no identifiers. This is a product promise and a difference from T3 Code, which Bottega is a fork of.

"Switched off by default" does not keep the promise. The code that sends must not exist in the product, so that no environment variable, build flag, setting, or policy can turn it on.

This zero-telemetry boundary applies to the Bottega product itself (the server, desktop, web, and mobile clients, and the relay). The public marketing website (`www.getbottega.app`, `apps/website`) is outside this no-telemetry restriction and may collect standard website analytics, except on app-facing utility routes such as `/auth/desktop/`.

## What was removed

T3 Code has these paths. Bottega deleted each of them, with the settings, identifiers, and build values that served it.

| Path                  | What it sent                                                                                                         | Where                                       |
| --------------------- | -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| Product analytics     | Usage events for turns, features, providers and models, with hashed account and install ids and a device description | An analytics host that the maker configures |
| Connection traces     | Spans of connection and relay operations, with environment ids and error stacks. On by default in a release build    | The maker's tracing account                 |
| Mobile reports        | Crashes, JavaScript errors, logs, and startup metrics. On by default                                                 | The relay, then the maker's tracing account |
| Developer build cache | Task names, run times, developer identity, host                                                                      | A service of the upstream maker             |

## What still leaves the machine

Each row is needed for a function. None of them reports usage to the maker.

| What                                      | When                                                                                                              | To                                                                                                                                                                                                           | What it carries                                                                                                                                                                                                                                           |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Agent work                                | The user sends a message                                                                                          | The provider of the agent that the user installed and chose                                                                                                                                                  | Prompts, code, and what that provider's own program sends. Bottega does not control it                                                                                                                                                                    |
| App update check                          | Desktop start, then at intervals                                                                                  | The release page of the Bottega repository on GitHub                                                                                                                                                         | App version, platform, channel                                                                                                                                                                                                                            |
| Provider program versions and model lists | At intervals, when the setting is on                                                                              | The package registry or the provider                                                                                                                                                                         | Program names                                                                                                                                                                                                                                             |
| Provider CLI installers and sign-in       | The user clicks Install or submits a sign-in code or API key for Claude Code, Codex, or Antigravity CLI           | The provider's official install script (`claude.ai`, `chatgpt.com`, `antigravity.google`), and for a remote computer, that computer (forwarded through the Bottega relay when connected via Bottega Connect) | Standard download requests to the provider; sign-in codes and API keys are sent only to the selected computer's CLI over the active connection (including the Bottega relay when connected via Bottega Connect) and are never stored or logged by Bottega |
| Model prices                              | Once a day                                                                                                        | A public price file on GitHub                                                                                                                                                                                | Nothing                                                                                                                                                                                                                                                   |
| Tunnel program                            | The user turns on Bottega Connect                                                                                 | The Cloudflare release files on GitHub                                                                                                                                                                       | Nothing                                                                                                                                                                                                                                                   |
| Bottega Connect                           | The user signs in and links a machine or a phone                                                                  | The sign-in service and the Bottega relay                                                                                                                                                                    | Account, machine and device names, push tokens, and the traffic that the relay forwards                                                                                                                                                                   |
| Desktop sign-in return page               | The user signs in on desktop                                                                                      | The Bottega website (`www.getbottega.app/auth/desktop/`)                                                                                                                                                     | Nothing sent by the app (a `HEAD` check confirms the static page is reachable); the page loads no analytics scripts, completes the sign-in redirect locally, and hands it back to the desktop app                                                         |
| Link icons                                | A chat shows a link to a public site, or a preview tab has no icon of its own                                     | Google's icon service                                                                                                                                                                                        | The host name of the site. A private or local host is never sent                                                                                                                                                                                          |
| Map tiles                                 | The user opens a map view in Base                                                                                 | OpenFreeMap                                                                                                                                                                                                  | The map area that is on the screen. No referrer                                                                                                                                                                                                           |
| App libraries                             | An App that an agent made loads a library                                                                         | `esm.sh`, `cdn.jsdelivr.net`                                                                                                                                                                                 | The library name                                                                                                                                                                                                                                          |
| Agent feedback                            | The user asks an agent to report a problem with Bottega, approves the card, and submits the issue form that opens | A new issue in the Bottega repository on GitHub, under the user's GitHub account                                                                                                                             | The report that the card shows: kind, subject, three short texts, and an outline of recent turns (tool names, outcomes, durations, message lengths). No message text                                                                                      |
| Trace export                              | The user enters a collector address in Settings                                                                   | That collector                                                                                                                                                                                               | Traces and metrics of the user's own server                                                                                                                                                                                                               |

Local files are not reports: logs, the trace file under `userdata/logs`, usage history, and the resource monitor stay on the machine.

## Agent feedback

T3 Code sends agent feedback through its analytics service, and has a mode in which agents send reports on their own. Bottega keeps the feature and changes how a report leaves the machine:

1. An agent can make a report only when the user asks for one. There is no automatic mode.
2. The report shows in a card in the thread, with everything that it holds. Names of the machine, the user, the project, paths, secrets, and email addresses are replaced before the card shows.
3. The card opens the new-issue form of the Bottega repository on GitHub with the report filled in (`packages/shared/src/bottega/feedbackIssue.ts`). The user can change it, and submits it under the user's own GitHub account. The issue is public.
4. Bottega's server and clients send nothing. The server stores the report in the local table `agent_feedback`, so `bottega feedback list` can show it.

The switch is in Settings → About and is on by default: on means only that an agent can show the card. `bottega feedback` prints the same issue link for a report that the user writes.

## What the relay records

The relay is the hosted service behind Bottega Connect. The maker watches its health and does not record who uses it. A span can carry only the attributes that `infra/relay/src/privacy/spanPrivacy.ts` lists: route templates, status codes, durations, counts, error type names, and the continent. It drops user ids, environment ids, device ids, paths, host names of tunnels, tokens, and error messages. The platform's request logs are off. See [the relay privacy note](../../infra/relay/src/privacy/README.md).

A separate capacity check reads the maker's Cloudflare account and the relay health endpoint. Its Axiom event contains a sample time, tunnel and DNS counts, a DNS quota, downtime in minutes, and the health check result and duration. The check runs as a scheduled Cloudflare Worker in the maker's account. See [Connect capacity census](../operations/relay-observability.md#connect-capacity-census).

## Marketing website

The public marketing website (`www.getbottega.app`, `apps/website`) is outside the product's zero-telemetry restriction. Public marketing pages load Google Analytics (`G-D852HRD2JY`, via Google Tag `googletagmanager.com/gtm.js`) to measure visits and traffic.

App-facing utility routes on the website stay outside website analytics. In particular, `/auth/desktop/` uses an isolated root layout with analytics disabled and sets `referrer: "no-referrer"` so one-time OAuth callback parameters never reach third-party scripts (directly or through same-origin navigation referrers) and desktop sign-in remains free of website tracking.

## The public statement

The website publishes this promise for users at `/privacy-policy/`, in five languages (`apps/website/components/pages/privacy-page.tsx`, text in `apps/website/lib/i18n/catalogs/`). The apps link to it from Settings. When a row of "What still leaves the machine" or the website analytics disclosure changes, change that page in the same change.

## Rules for a change

1. Do not add code to the Bottega product (server, clients, or relay) that sends data about a user, a machine, usage, or an error to the maker, or to a service that the maker configures at build time.
2. Do not add an export that is on by default. An export to an address that the user enters is permitted.
3. Do not add a third-party script, pixel, or SDK that reports in any client (desktop, web, mobile) or on app-facing website utility routes such as `/auth/desktop/`. Public marketing pages in `apps/website` are outside this restriction.
4. A change that makes the product contact a new host adds a row to "What still leaves the machine" in the same change.
5. Agent feedback has one way out: the issue form that the user submits. Do not add a mode that sends a report without the card, a second destination, or message text to the report.
6. A new entry point in the relay goes through `withPrivateSpans`. A new span attribute goes into the list only when it cannot identify a person, an account, a device, or a machine.
7. An upstream commit whose purpose is such a report is refused. [UPSTREAM.md](../../UPSTREAM.md) lists the refused features, and `scripts/bottega-sync.ts` refuses their paths.

## How it is checked

- `apps/server/src/feedback/FeedbackService.test.ts` checks that a report is stored only after the user's answer and that an unprompted report is refused; `apps/web/src/bottega/privacy.browser.test.tsx` checks that the app contacts no other host.
- The browser test checks requests during Web startup and while opening the main workspace views. A request to another host fails the test. Link icons are the only exception. [Browser test](../../apps/web/src/bottega/privacy.browser.test.tsx)
- `infra/relay/src/privacy/spanPrivacy.test.ts` proves that an identifier does not reach the exporter.
- `apps/website/scripts/audit-static-seo.mjs` checks that public marketing pages carry the Google Tag while `/auth/desktop/` loads no analytics scripts and sets `no-referrer`.
- A picked upstream commit that calls a deleted reporting module does not compile.
