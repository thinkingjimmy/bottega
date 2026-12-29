# Status page

<!--
[INPUT]: infra/bottega-status and .github/workflows/bottega-status.yml.
[OUTPUT]: What the status page checks, how it alarms, how to deploy it, and what it cannot see.
[POS]: Runbook for https://status.getbottega.app.
[PROTOCOL]: Update this header when making changes.
-->

[`infra/bottega-status`](../../infra/bottega-status) is one Cloudflare Worker with its own D1 database. It checks
the services every minute, shows them at <https://status.getbottega.app>, and mails the owner. It
shares no database and no deployment with the relay.

## What counts as an interruption

- **Checked:** remote control (`/health` of the relay, which also asks its database), sign-in (Clerk) and
  purchases (the billing service). A service without an address in `wrangler.jsonc` is not checked and not
  shown.
- **Down:** three failures in a row. An answer that takes 4 seconds or longer is a failure: the relay can
  still answer `/health` while connecting times out. It ends after five minutes without a failure.
- **Slow:** three answers in a row that take 2 seconds or longer, or fail. The page shows it, and no mail leaves.
- **Mails:** one when a service is down and one when it is back. A mail that fails is sent again the next
  minute. In rare cases a mail can leave twice.
- The page changes by itself. Nobody has to post an incident, so there is no admin page.
- Without a fresh check, or without its database, the page says that it cannot confirm the status.

The billing service reads `/status.json` every 15 minutes and mails the owner when the checks stopped.

**It cannot see** a single computer that does not connect while the services work, a failure of the
payment provider's own page, or an outage of all of Cloudflare.

## Deploy

A push to `main` that changes the folder deploys it. The secret `OWNER_EMAIL` stays on the Worker. It must
be a verified destination address of Cloudflare Email Routing:

```sh
cd infra/bottega-status
npx wrangler secret put OWNER_EMAIL
```

The workflow does not run migrations. Apply a new one before the merge:

```sh
npx wrangler d1 migrations apply bottega-status --remote
```

A new or changed cron schedule can take several minutes to start.

**At the launch of paid plans,** set `BILLING_URL` to `https://billing.getbottega.app/health`.

## Test the alarm

Deploy with an address that fails, wait about three minutes for the mail, and deploy again without it:

```sh
npx wrangler deploy --var BILLING_URL:https://www.getbottega.app/status-alarm-test
```

The public page shows the interruption during the test. Do this only while `BILLING_URL` is empty: the next
command deletes the whole history of the purchases.

```sh
npx wrangler d1 execute bottega-status --remote --command "DELETE FROM incidents WHERE service = 'billing'; DELETE FROM services WHERE id = 'billing'; DELETE FROM days WHERE service = 'billing'"
```
