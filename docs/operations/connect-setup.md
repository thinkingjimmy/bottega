# Bottega Connect setup

Deployment and client configuration for Bottega Connect. The [architecture note](../internals/t3-connect.md)
explains the trust boundaries; the [relay README](../../infra/relay/README.md#deployment) owns relay
provisioning instructions.

## Public application configuration

Bottega Connect is disabled in a fresh clone. To build against the production deployment, copy the
repository-root example:

```sh
cp .env.example .env
```

The example includes the public Clerk publishable key, token selection and relay URL for desktop
and web sign-in. Copy it before building the desktop package so the renderer and the native
sign-in bridge use the same instance. CLI login also needs the public OAuth client ID.

For another deployment, set these values in the repository-root `.env` or `.env.local`:

```dotenv
T3CODE_CLERK_PUBLISHABLE_KEY=<publishable key>
T3CODE_CLERK_JWT_TEMPLATE=@session
T3CODE_CLERK_CLI_OAUTH_CLIENT_ID=<public OAuth application client ID>
T3CODE_RELAY_URL=https://relay.example.com
```

Process variables take precedence over `.env.local`, then `.env`. Use these canonical names.
The build loader supplies framework-specific aliases. These values are public identifiers.
`CLERK_SECRET_KEY` belongs only in the relay's secrets, never in client configuration.

Client and bundled-server builds embed the public values, so set them before building.
EAS preview and production environments need the publishable key, token selection, and relay URL.
Bundled servers also accept runtime overrides for operator-managed deployments.

The private planning repository holds the M6 deployment values under `deploy/relay/`. Use
`infra/relay/.env.example` as the reference for environment variables. Store Cloudflare, Clerk,
and PlanetScale secrets in CI. The production API uses `relay.getbottega.app`. Host
tunnels use first-level names in the separate `bottegarelay.com` zone. Both zones
must be active in the deployment account. The tunnel zone needs a wildcard edge
certificate and the deployment token needs permission to edit its DNS records.

Bottega Connect shows computers signed in to the same account. Turn on remote control on the host.
Keep a trusted device available if that host requires approval. The client learns eligible direct
addresses over the authenticated connection. Changing networks needs no new pairing.
Deploy `prod` before personal stages because it owns the retained database that their branches
depend on. The stack's `PublishClientConfig` action writes the resulting relay URL back to the root `.env`.

## CLI OAuth application

In Clerk's OAuth applications settings:

1. Create a public OAuth application for the Bottega CLI, using authorization-code exchange with PKCE.
2. Allow the redirect URI `http://127.0.0.1:34338/callback`.
3. Enable the `openid`, `profile`, `email`, and `offline_access` scopes.
4. Enable **Device authorization grant** on the application. Headless and SSH authorization use
   it, and Clerk only advertises the device endpoint once it is on. The feature is in beta and
   Clerk enables it per account on request.
5. Set `T3CODE_CLERK_CLI_OAUTH_CLIENT_ID` to the generated public client ID in local and release
   build environments.

## Session tokens and legacy JWT templates

Connect needs the signed session ID to distinguish a revoked login from a later login on the
same device. Clerk's [named JWT templates](https://clerk.com/docs/guides/sessions/jwt-templates)
cannot include `sid`. For a new release, set `T3CODE_CLERK_JWT_TEMPLATE=@session` in each client
build. This reserved value requests a fresh session token from Clerk. Set
`CLERK_JWT_AUDIENCE=bottega-relay` on the relay and include the matching audience in
[Clerk's session token claims](https://clerk.com/docs/guides/sessions/customize-session-tokens).
Preserve any existing audiences required by other services. A single audience looks like this.

```json
{ "aud": "bottega-relay" }
```

Keep the `bottega-relay` template with that audience for older builds. A named value in
`T3CODE_CLERK_JWT_TEMPLATE` still selects that template. The relay workflow checks the named
template for compatibility. This check cannot establish that session tokens have the correct
audience. CLI OAuth remains separate.

Before distributing a build, use a test account in an isolated deployment. Verify that the
relay accepts a session token for its audience and rejects one with a missing or different
audience. Check that the host receives the same opaque sign-in ID as the client, and that it
changes on a new sign-in with the same device key. Keep raw tokens and session IDs out of logs.
If any check fails, stop the rollout. Keep the relay's audience check enabled.

<!-- bottega: An enrolled host needs the check endpoint even while rollout is paused. -->

## Rolling out login revocation and renewal

1. Apply relay migrations `20261226010000` (revocations) and `20261226050000` (device
   notices) in order. Release the relay first. With two linked test hosts,
   leave one offline, submit a sign-out, and stop the requester. Check that an old host can
   still connect and stays pending. Bring the offline host back with the new build. Require
   delivery, local enforcement, an individual receipt and an explicit unchanged response on
   the next check. Repeat the submission and verify the same result.
2. Verify host migrations `009` through `013` on a disposable database.
   Sign out a computer while a source that delegates to it is offline. Remove the
   original test tunnel. Bring the source back and verify that the old login is
   denied and the receipt stays pending. Use another authorized connection to
   confirm the old session ended. Check that a replacement grant still works and
   the source has removed the old credential. Start the server with
   `BOTTEGA_CONNECT_HOST_CHECKS=true` on a small group of hosts.
   This enrolls the host database on first use. The default leaves existing deployments
   unenrolled. Verify the first complete check, restart and wake each host, then check its
   saved deadline. A missing endpoint, timeout or partial response must leave the previous
   deadline unchanged. Without a trustworthy check, suspend Connect access. Stop expansion
   on any failure. Keep independent pairings intact.
3. Distribute clients that understand capped tokens and check notifications. Verify renewal
   over the previously verified HTTPS tunnel with a live LAN socket and an attachment read.
   The original socket must still work after renewal. A revoked login must stop working
   immediately on delivery, including on open sockets.
4. Expand route recovery, device notices and delegation recovery only after both checks
   pass. Test that the original run survives a lost reply and a read alert remains distinct
   from an explicit confirmation.

To pause a release, stop distributing it. Removing `BOTTEGA_CONNECT_HOST_CHECKS` prevents
new enrollments. Enrolled hosts continue to enforce the deadline and need the relay check
and receipt endpoints. Ship a compatible build with the affected optional behavior
disabled. Builds can hide `connect-lan-renewal`, `connect-notice-sync` and
`connect-delegation-retry` separately in `BOTTEGA_HIDDEN_FEATURES`. Keep expiration,
local alerts, removal of old confirmations and outstanding revocations active.

An old host binary refuses a newer migration ledger. Never edit the ledger or
restore an old authorization database to force a downgrade. Retain outstanding deliveries,
denials and the last complete check. The two-hour ceiling includes sleep and the remaining
token lifetime. Retry outstanding deliveries after recovery.

## Desktop OAuth redirects

Enable Clerk's Native API and add the desktop redirects to its SSO redirect allowlist:

```text
bottega-dev://app/
bottega://app/
https://www.getbottega.app/auth/desktop/
```

Add the corresponding origin to the Clerk instance's Backend API `allowed_origins` array.
Development uses `bottega-dev://app`; production uses `bottega://app`. Update the array with
`PATCH https://api.clerk.com/v1/instance` using the Clerk secret key, preserving existing entries.
The Clerk Electron integration handles token
persistence and system-browser callback delivery.

## Mobile OAuth and native sign-in redirects

In the Clerk instance selected by the app's publishable key, add the supported callbacks for each variant to **Native applications > Allowlist for mobile SSO redirect**:

| Variant     | Onboarding `useSSO` callback     | Native Android SDK callback                      |
| ----------- | -------------------------------- | ------------------------------------------------ |
| Development | `bottega-dev://sso-callback`     | `clerk://app.getbottega.mobile.dev.callback`     |
| Preview     | `bottega-preview://sso-callback` | `clerk://app.getbottega.mobile.preview.callback` |
| Production  | `bottega://sso-callback`         | `clerk://app.getbottega.mobile.callback`         |

Preserve existing entries. The `sso-callback` entries serve the custom onboarding Google and Apple sign-in flows on both iOS and Android, while the `clerk://` entries serve Clerk's native Android SDK. A private development build using the production Clerk key still needs its development callbacks allowed by that instance's administrator; rebuilding the same package does not change the allowlist.

## Desktop passkeys

For a production macOS app with bundle ID `app.getbottega.desktop`:

1. Create an explicit macOS App ID in the Apple Developer portal with **Associated Domains**.
2. Create a provisioning profile for that App ID and the distribution signing certificate.
3. In Clerk's Native API settings, add an iOS app with the same Apple Team ID and bundle ID.
   This setting also configures Electron/macOS passkeys.
4. Check `https://<frontend-api>/.well-known/apple-app-site-association`. Its
   `webcredentials.apps` must include `<TEAM_ID>.app.getbottega.desktop`.
5. Configure signing as described in the [release runbook](./release.md#2-apple-signing--notarization-setup-macos).

Local signed builds additionally use:

```dotenv
T3CODE_APPLE_TEAM_ID=ABC1234567
T3CODE_MACOS_PROVISIONING_PROFILE=/absolute/path/to/Bottega.provisionprofile
# Override only when the RP domain differs from the Clerk Frontend API hostname.
T3CODE_CLERK_PASSKEY_RP_DOMAINS=example.clerk.accounts.dev,clerk.example.com
```

Without the override, the build derives the RP domain from the Clerk publishable key.
After changing Associated Domains, bump the build version before rebuilding. macOS can otherwise
reuse stale Shared Web Credentials metadata for the same app/version pair.

The ordinary `dev:desktop` launcher is unsigned and cannot exercise macOS passkeys. For renderer
HMR, install a signed build, start `vp run dev:web`, and launch the installed executable with the
actual web and server ports. For example, with the default ports:

```sh
VITE_DEV_SERVER_URL=http://127.0.0.1:5733 \
T3CODE_PORT=13773 \
  "/Applications/Bottega.app/Contents/MacOS/Bottega"
```

Rebuild the signed app after native dependency, main-process, preload, entitlement, provisioning,
or signing changes. Renderer edits can reuse it. Verify the installed bundle before testing:

```sh
codesign --verify --deep --strict "/Applications/Bottega.app"
codesign -d --entitlements :- "/Applications/Bottega.app"
```

## Restricting sign-ups

Use Clerk's allowlist for permitted email addresses or domains, or Restricted mode for invitation-only
sign-up. An enabled empty allowlist blocks all new sign-ups.

Sign-up restrictions do not revoke an existing account's access. Ban the account in Clerk when
its active sessions and future sign-ins must be disabled.

## Billing

Billing is off in every deployment until it is turned on. With billing off the relay allows each
account three computers with remote control on, as before, sends nothing to the billing service,
and answers "off" to every question about plans.

The relay reads five values at deploy time. The [relay workflow](../../.github/workflows/relay.yml)
passes them from the repository's secrets and variables; an unset one arrives empty and counts as
unset.

| Value                     | Kind     | Meaning                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ------------------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `RELAY_BILLING_MODE`      | Variable | Only the exact text `enabled` turns billing on. Every other value, a typo included, means off.                                                                                                                                                                                                                                                                                                                                                     |
| `BILLING_URL`             | Variable | The address of the billing service, without a path — a domain of its own (a Worker custom domain), not a `workers.dev` address: the relay's cron and queue cannot fetch a `workers.dev` address of the same Cloudflare account (404, error 1042), although its requests can, so a trial would never start and expiry would never run. The relay calls `<BILLING_URL>/v1/...` and sends browsers to `<BILLING_URL>/buy` and `<BILLING_URL>/orders`. |
| `BILLING_API_SECRET`      | Secret   | Shared with the billing service. The relay sends it as a bearer token, and the billing service sends it to `POST /v1/internal/billing/account-changed` on the relay.                                                                                                                                                                                                                                                                               |
| `BILLING_LINK_SECRET`     | Secret   | Shared with the billing service. The relay signs the 10-minute links that a browser opens at the billing service with it.                                                                                                                                                                                                                                                                                                                          |
| `RELAY_BILLING_STARTS_AT` | Variable | Optional ISO 8601 time when billing is planned to start. While billing is off, a computer that asks for its plan is told to ask again at this time. A text that is not a time is ignored, with one warning in the log.                                                                                                                                                                                                                             |

Billing is on only when `RELAY_BILLING_MODE` is `enabled` and the address and both secrets are
set. When one of the three is missing, the mode is `off` whatever the variable says. Use two
different secrets, and different ones for each stage.

To turn billing on: deploy the billing service, set the address and the two secrets, deploy the
relay once with the mode still `off`, then set `RELAY_BILLING_MODE` to `enabled` and deploy again.
To turn it off, set the mode back to `off` and deploy: the limit is three computers again at once.
The rows the relay wrote for billing stay. With billing off the relay writes no billing row: an
account that is deleted meanwhile loses its row, and the billing service is not told about it.
The relay's `relay_account_deletions` table lists those accounts; tell the billing service about
them by hand before billing is turned on again.

No value can fail a deployment: a value the relay cannot read leaves billing off.

With billing on, the relay's five-minute cron also acts by itself. It removes the tunnels of an
account whose trial or plan has ended, removes the hostnames and DNS records a day later, turns
off the computers that a smaller plan has no place for, and removes the tunnels that links which
are off or gone left behind. When the billing service cannot be asked, it changes nothing. Turning billing off stops this work and does not undo it: a computer
that was turned off stays off until its user turns it on. See
[the plan pass in the architecture note](../internals/t3-connect.md#the-relay-acts-when-a-plan-ends-or-shrinks).

When the billing service does not answer within 5 seconds, or answers something the relay cannot
read, the relay has no plan for that request. It then allows three computers, as with billing off,
and refuses a fourth with the tunnel limit's own answer. See
[billing in the architecture note](../internals/t3-connect.md#a-plan-decides-how-many-computers-are-on).
