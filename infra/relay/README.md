# Bottega Connect Relay

> [!NOTE]
> Sign in to T3 Connect from the app under Settings > Sharing & access.

The relay is the hosted control plane for T3 Connect. It helps clients discover and connect to
remote environments, manages the cloud-side records needed for those connections, and delivers
optional mobile notifications and Live Activities.

The relay is intentionally not in the hot path for normal T3 Code traffic. After a client connects,
regular API and WebSocket traffic goes directly between that client and the selected environment.
See the [T3 Connect architecture note](../../docs/internals/t3-connect.md) for the larger system
design.

## Responsibilities

The relay currently owns:

- Linking T3 Code environments to a cloud account.
- Provisioning and tracking managed environment endpoints.
- Issuing short-lived credentials used to connect clients to linked environments.
- Listing linked environments and registered mobile devices for an account.
- Registering mobile notification preferences and APNs or FCM tokens.
- Receiving published agent activity and delivering notifications or Live Activity updates.
- Persisting relay state and exposing relay-specific traces for diagnostics.

The environment server and relay have separate credentials and trust boundaries. Read
[Environment Authentication Profile](../../docs/internals/environment-auth.md) before changing token,
credential, or authorization behavior.

## Code Map

- [`alchemy.run.ts`](./alchemy.run.ts) defines the deployed Alchemy stack.
- [`scripts/`](./scripts/) checks production configuration and contains operator probes.
- [`src/worker.ts`](./src/worker.ts) wires Cloudflare bindings, runtime layers, queues, and HTTP APIs.
- [`src/http/Api.ts`](./src/http/Api.ts) contains the relay HTTP handlers and authentication
  boundaries.
- [`src/environments`](./src/environments) contains environment linking, credentials, endpoint
  provisioning, and connection flows.
- [`src/agentActivity`](./src/agentActivity) contains mobile device registration, activity state,
  APNs and FCM delivery, and queue processing.
- [`src/auth`](./src/auth) contains relay token and DPoP proof handling.
- [`src/privacy`](./src/privacy) filters what a span can carry to the trace export. Read its README
  before you add a span attribute or a Worker entry point.
- [`src/bottega/billing`](./src/bottega/billing) asks Bottega's billing service what an account's
  plan allows, and on the five-minute cron takes the tunnels of an account whose plan ended and
  turns off the computers a smaller plan has no place for. It is off unless `RELAY_BILLING_MODE`
  enables it; see [Billing](../../docs/operations/connect-setup.md#billing).
- [`src/persistence/schema.ts`](./src/persistence/schema.ts) defines persisted relay state. Keep
  schema and migration changes together.
- [`src/bottega/schema.ts`](./src/bottega/schema.ts) defines Bottega's own tables and re-exports
  the inherited schema. It is the file drizzle-kit reads (`src/db.ts`), so a Bottega table needs no
  change to `persistence/schema.ts`. Generate its migration with
  `drizzle-kit generate --dialect postgresql --schema ./src/bottega/schema.ts --out ./migrations/postgres --name bottega_<name>`.
  A Bottega migration and an upstream one that touch different tables may both follow the same
  earlier migration. A deploy refuses a migration that sorts before one the database already
  applied: when an upstream sync brings a migration with an earlier timestamp than the newest
  Bottega one, rename its directory to sort last.

Shared request and response schemas live in
[`packages/contracts/src/relay.ts`](../../packages/contracts/src/relay.ts). Shared client-side relay
calls live in
[`packages/client-runtime/src/relay/managedRelay.ts`](../../packages/client-runtime/src/relay/managedRelay.ts).

## Working Locally

Install dependencies from the repository root, then run relay-focused checks from this directory:

```sh
vp install
cd infra/relay
vp test run
```

To run a smaller test set while iterating:

```sh
vp test run stories/AuthAndLinking.story.ts
```

Story suites (`stories/*.story.ts`) boot the real relay runtime (`src/runtime.ts`) via
`testkit/story/Story.ts` against migrated in-memory Postgres (`PGlite`) and real SQLite
`HookInboxStore`, faking only external boundaries (`IdentityProvider`, Cloudflare,
APNs/FCM/Bottega account/billing service/Axiom HTTP).

To run the opt-in live E2E suite against a real deployed personal/preview stage (Cloudflare +
PlanetScale + Clerk, hard-guarded against `prod`):

```sh
RELAY_LIVE_URL=https://relay-dev-$USER.<your-zone> CLERK_SECRET_KEY=sk_test_... \
  vp run --filter t3code-relay test:live
```

Pass `RELAY_LIVE_CLERK_USER_ID` (required when `CLERK_SECRET_KEY` is a `sk_live_*` key, so live
Clerk never receives ephemeral user create/delete webhooks) or `RELAY_LIVE_CLERK_TOKEN`. With a
`sk_test_*` key, omitting both mints and deletes an ephemeral Clerk user. Set `RELAY_LIVE_DEPLOY=1`
(with Alchemy stage env configured) to run a full Alchemy deploy → verify → destroy cycle
(`NO_DESTROY=1` keeps the stage for debugging).

Use your own user, never the one the deploy workflow uses: a tunnel your run leaves behind counts
against that user's limit and can block deploys. Local runs all link the same environment, so run one
at a time per user and stage.

Before considering a change complete, run the repository-wide checks from the root:

```sh
vp run check
```

Backend changes should include tests. Prefer testing the real business logic with external
dependencies represented at their boundary rather than mocking internal behavior.

## Deployment

The relay deploys with the Alchemy CLI (`vp run --filter t3code-relay deploy` is `alchemy deploy`
in this directory):

```sh
vp run --filter t3code-relay deploy
```

The stack provisions the Cloudflare Worker and queues, managed endpoint resources, database
connectivity, and relay tracing resources. Copy [`infra/relay/.env.example`](./.env.example) to
`infra/relay/.env` and fill in the deployment-specific values before deploying. Alchemy loads that
file from the relay directory. Runtime secrets include Clerk, APNs, and optional FCM credentials. Set
`APNS_ENABLED=false` for an Android-only development deployment without Apple credentials. Production adopts
the configured API and tunnel DNS zones as retained Cloudflare resources. Personal stages reference
the production-owned zones. Set `RELAY_OBSERVABILITY_ENABLED=false` to run without Axiom. The
private deployment configuration and DNS decisions live in the planning repository.

The `prod` Alchemy stage owns the retained PlanetScale database and is the shared hosted relay for
stable and nightly clients. Every other stage references that database and provisions an isolated
PlanetScale branch and runtime role for local development, so deploy `prod` before creating
developer stages:

```sh
vp run --filter t3code-relay deploy -- --stage prod
vp run --filter t3code-relay deploy -- --env-file .env.local
```

Alchemy defaults personal deployments to the `dev_$USER` stage. Relay custom domains apply the same
DNS-safe sanitization as Alchemy physical resource names, so `prod` uses
`relay.<RELAY_API_ZONE_NAME>` and `dev_julius` uses
`relay-dev-julius.<RELAY_API_ZONE_NAME>`. Managed environment endpoints are provisioned below
`RELAY_TUNNEL_ZONE_NAME`, which may be a different Cloudflare zone. Production tunnel hostnames use
`prod-<digest>.<RELAY_TUNNEL_ZONE_NAME>`; personal stages use
`<stage>-<digest>.<RELAY_TUNNEL_ZONE_NAME>`. `RELAY_DOMAIN` remains available as an explicit API
domain override.

The stack's `PublishClientConfig` action ([`src/clientConfig.ts`](./src/clientConfig.ts)) writes the
deployed relay URL into the repository-root `.env`, so subsequent source builds point at the relay
that was just deployed without copying the value manually. It runs only when the URL changed, and
`T3CODE_RELAY_CLIENT_CONFIG_ENV` redirects it to another file.

### Deployment credentials

The [relay workflow](../../.github/workflows/relay.yml) plans or deploys the production stack.
It has no automatic trigger: start it by hand from `main`. By default, a run checks the credentials
and prints the plan. A run with the `apply` checkbox set also deploys. The repository variable
`RELAY_RUNS_ON` selects a self-hosted runner while the repository is private. Without it, the job
uses `ubuntu-latest`.
Its preflight checks the production Clerk instance, the active DNS zone, and the retained
PlanetScale branch before Alchemy runs. Apply runs also set up the matching Clerk template
and desktop origins. The acceptance CI exercises the client against isolated servers.

<!-- bottega: Keep both token types available through the staged transition. -->

- Alchemy uses `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`, `PLANETSCALE_ORGANIZATION`,
  `PLANETSCALE_API_TOKEN_ID`, and `PLANETSCALE_API_TOKEN` to provision resources.
- The Worker uses `CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`, and `CLERK_JWT_AUDIENCE` to
  authenticate clients. Keep `CLERK_JWT_TEMPLATE` set to the legacy template name. New clients
  use session tokens. Verify the session audience and login binding separately before
  [rolling out host checks](../../docs/operations/connect-setup.md#rolling-out-login-revocation-and-renewal).
- Observability uses `AXIOM_ORG_ID` and `AXIOM_TOKEN` when enabled. See
  [Relay alerts](../../docs/operations/relay-observability.md#alerts) for optional monitor settings.
- When enabling push notifications, supply the APNs settings or `FCM_SERVICE_ACCOUNT` for the
  corresponding platform.

Supply the deployed relay URL and Clerk publishable key to subsequent client builds.

See:

- [Bottega Connect setup](../../docs/operations/connect-setup.md) for Clerk keys, JWT templates, and sign-up restrictions.
- [Relay Observability](../../docs/operations/relay-observability.md) for deployment tracing and diagnostics.
- [T3 Connect architecture](../../docs/internals/t3-connect.md) for environment linking and trust boundaries.
