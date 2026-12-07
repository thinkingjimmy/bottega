# Relay observability

With `RELAY_OBSERVABILITY_ENABLED=false`, use the relay health endpoint and Cloudflare's own Worker metrics. The Worker then omits the Axiom exporter.

> For Bottega maintainers. See [Bottega Connect setup](./connect-setup.md).

## Connect capacity census

The scheduled Worker `bottega-connect-census` reads Cloudflare every 15 minutes and
probes the public relay health endpoint. It writes one event to `bottega-connect-census`
with tunnel counts and downtime, DNS usage and quota, and the health result and
duration. The **Bottega Connect census** workflow deploys the Worker and copies its
secrets; it does not run the census itself.

Age fields cover production managed tunnels only. They use the available Cloudflare
timestamps. `idle_age_unknown` counts production idle tunnels with missing timestamps.
If production tunnels are Down but every one lacks a timestamp, `oldest_down_minutes`
is null; when no production tunnel is Down, it is zero.

If Cloudflare cannot supply a complete inventory, the Worker writes only the time,
health result, duration, and `inventory_ok: false`, then fails. The availability
monitor can still count failed health probes and detect an hour without a complete
inventory. A failure prints only its stage to the Worker's own log. That log is not
stored and is visible only with a live `wrangler tail`, so the Axiom monitor for an
hour without a complete inventory is the failure signal.

Use the existing `CLOUDFLARE_ACCOUNT_ID` secret, a dedicated
`CENSUS_CLOUDFLARE_API_TOKEN` with account-level **Cloudflare One Connector: cloudflared Read**
and **Zone Read** and **DNS Read** on the tunnel zone. Give `CENSUS_AXIOM_INGEST_TOKEN`
ingest permission on the census dataset.
The Axiom edge defaults to `us-east-1`; set the repository variable `CENSUS_AXIOM_EDGE`
to `eu-central-1` for an EU dataset. During a domain migration, set
`CONNECT_CENSUS_ZONE` to the deployed tunnel zone until cutover. The workflow default
is `bottegarelay.com`; after changing either variable, rerun the workflow because the
values are deployed as Worker variables. A successful manual deployment and one
scheduled run must produce an event in Axiom before enabling the email monitors.

## Worker traces

The relay Alchemy stack owns a shared Axiom trace setup:

- `bottega-relay-traces-prod`, the OpenTelemetry trace dataset of the Worker
- `bottega-relay-otel-ingest-prod`, the dataset-scoped Worker ingest token
- `bottega-relay-recent-spans-prod`, a view of recent request and endpoint spans

Only the Worker writes to the dataset. The apps and the user's server send it nothing.

Alchemy stages append their sanitized stage name to isolate resources, for example
`bottega-relay-traces-dev-julius` for a personal stage.

Deploy from `infra/relay` with the normal Alchemy workflow:

```sh
vp run deploy
```

Alchemy resolves account-level Axiom deployment credentials through its provider. At runtime, the
Worker receives only its scoped ingest token.

## What a span records

The relay's spans show if the service is healthy. They do not show who uses it.
[`infra/relay/src/privacy/spanPrivacy.ts`](../../infra/relay/src/privacy/spanPrivacy.ts) holds the
complete list of attributes that a span can carry: counts, durations, status codes, flags, route
templates, the continent of the Cloudflare edge, and names from the code. Each other attribute is
dropped before the export. This includes the ids of users, devices, environments, threads and
tunnels, the request path, the client address, and the user agent. A failed span keeps the type of
its error and not the message. Log lines are not exported.

Cloudflare Workers Logs are off for the Worker, because an invocation log stores the request path
and the client's IP address. To find one user's problem, ask the user for the time and the error
code, then read the spans of that route in that time range.

The Worker emits Effect's built-in HTTP server spans plus endpoint and database child spans.
Effect's OpenTelemetry exporter stores semantic HTTP attributes below the `attributes.` prefix.
For example:

```apl
['bottega-relay-traces-prod']
| where kind == 'server'
| extend endpoint = column_ifexists('attributes.http.route', ''),
    customAttributes = column_ifexists('attributes.custom', dynamic({}))
| project _time, name, trace_id, duration,
    ['attributes.http.request.method'],
    ['attributes.http.response.status_code'],
    endpoint,
    relayOperation = customAttributes['relay']['operation']
| order by _time desc
| limit 200
```

The provisioned view also reads the endpoint from `attributes.http.route`. Relay-specific span
annotations are stored under `attributes.custom`; `relay.operation` is one of the emitted custom
attributes.

Agents should prefer the provisioned view or APL queries for completed incidents instead of
tailing the Cloudflare Worker. The stack does not provision a separate query token. Responders who
need scripted query access use the authorized account-level `AXIOM_TOKEN` together with
`AXIOM_ORG_ID`; scoped ingest tokens remain write-only credentials for their producers.

DPoP proof failures include the stable `relay.dpop.failure_code` span attribute. A `time_window`
failure means that a signed proof was too old or too far in the future for the relay's allowed
window. It can point to a date or time problem on either device, but it can also result from a
delayed request. The client uses this category, and the absence of a category from an older relay,
to decide whether clock skew is confirmed or only one possible cause.

## Webhooks

A public webhook request is one `relay.hooks.forward` span. Its `relay.hook.outcome` says what
happened: `forwarded`, `held`, `rate_limited`, `inbox_full`, `not_found`, `payload_too_large`,
`environment_unavailable`, or `environment_timeout`. On a forward, `relay.hook.upstream_status` or
`relay.hook.upstream_error` records the environment's answer, and
`relay.hook.upstream_outcome` what it did with the request (`accepted`, `duplicate`,
`prompt_too_long`, `queue_full`, `rejected_signature`, `expired`, `disabled`, ...), from its
`x-t3-hook-outcome` response header. A held request's delivery records the same on its
`relay.inbox.deliver` span. The relay sends its own `traceparent` with each forward and drops any a
sender supplied, and signs each forward (`x-t3-relay-delivery`) so the environment trusts the
relay's delivery id, receive time and trace context only from the relay. `relay.hook.rate_limit` says which
budget ran out: `endpoint` or `hook`. `relay.hook.rate_limiter_failed_open` is set when the
Cloudflare rate limiter was unavailable and the request went through unlimited.

Held requests are handled in the endpoint's `HookInboxObject`, and each call into it is its own
trace, not a child of the forward span: `relay.inbox.hold`, `relay.inbox.wake`, and
`relay.inbox.deliver` for each alarm run. No attribute joins them to the forward or to an
endpoint. The details are on the child spans: `HookInboxStore.hold` carries
`relay.inbox.refused` when the inbox refused a request (`max_per_hook`, `max_requests`,
`max_bytes`, or `already_held`). `HookInboxStore.deliverDue` carries `relay.inbox.run_result`
(`drained`, `more_pending`, `busy`, or `unreachable`), how many requests it sent and delivered,
the consecutive failures behind the retry delay, the longest time a delivered request waited, and
the backlog left. A run that errored outright has `relay.inbox.run_result = failed` on the root
`relay.inbox.deliver` span instead.

Questions these answer:

```apl
// Webhook outcomes per hour
['bottega-relay-traces-prod']
| where name == 'relay.hooks.forward'
| summarize count() by bin(_time, 1h), outcome = tostring(['attributes.custom']['relay.hook.outcome'])

// Inbox delivery runs stuck behind an unreachable environment, per hour
['bottega-relay-traces-prod']
| where name == 'HookInboxStore.deliverDue'
| extend c = ['attributes.custom']
| where tostring(c['relay.inbox.run_result']) == 'unreachable'
| summarize runs = count(), failures = max(toint(c['relay.inbox.consecutive_failures'])),
    backlog = max(toint(c['relay.inbox.held_count'])) by bin(_time, 1h)
```

## Alerts

The stack provisions threshold monitors and a `bottega-relay-health` dashboard from
[`infra/relay/src/monitoring.ts`](../../infra/relay/src/monitoring.ts) when the deployment sets
`RELAY_ALERT_NOTIFIER_ID`. Paging monitors go to that notifier and need two failing runs in a row.
Warnings go to `RELAY_WARNING_NOTIFIER_ID` when it is set and are otherwise only visible in Axiom.
Each monitor's description gives its healthy baseline.

Monitors count HTTP status codes, not span errors. A request the relay cuts off at its 9 s deadline
ends as an interrupted span without an error flag, but still answers 504. `/connect` 502s are
normal: offline hosts produce most of them, retried by their clients every few seconds.

**Links failing / tunnel recovery failing.** Open the dashboard's "Link failures by error and stage"
table. The stage `ensure-tunnel` or `configure-tunnel` with Cloudflare 429s on the "Cloudflare API calls
by status" chart is the #16810 failure: the account's Cloudflare API rate limit. Ask Cloudflare to
raise it, and check whether something is calling the API in a loop (tunnel recovery from hosts is the
largest caller). Slow Postgres instead points at the database or Hyperdrive.

**Push delivery failing.** Look at the error types of the `relay.apns_deliveries.process_signed_job`
or `relay.fcm.process` spans. An expired APNs key or FCM service account fails every job.

**Cloudflare API rate limited / near its limit.** The warning fires on sustained 429s; the page fires
when they are frequent enough to stall provisioning. Compare the call volume on the dashboard with the
account limit, which Cloudflare raised to 20,000 calls per 5 minutes in October 2026 (peak use then
was about 2,100).

**Traffic dropped.** The Worker is down, a deploy broke it, or spans stopped reaching Axiom. Check
`/health` on your configured Bottega relay first.

**Tunnel cleanup stopped / tunnel deletions failing.** Monitors for the five-minute reaper that deletes
idle Cloudflare tunnels. "Stopped" pages after two hours without a finished sweep, so it also fires
when every sweep fails; a sweep fails when listing tunnels does, behind Cloudflare 429s or listings
that outlast the sweep's list timeout. "Deletions failing" is a warning. Idle tunnels are
billed until the reaper catches up, which the "Idle tunnels in Cloudflare" chart shows. A failed
sweep records no counts, so while sweeps fail the chart stops at the last good one; check the tunnel
list in the Cloudflare dashboard for current numbers. For failed
deletions, read the tunnel list in the Cloudflare dashboard. To pause cleanup,
see [Managed tunnel cleanup rollout](release.md#managed-tunnel-cleanup-rollout).

**Links degraded / database slow.** Warnings for slow degradation. Link failures above 20% over six
hours have so far meant provisioning running into the 9 s deadline, with Postgres latency as the
usual cause.
