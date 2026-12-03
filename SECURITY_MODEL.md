# Bottega app — threat model

Built from the repository's own `SECURITY.md` (the authoritative trust model; this document cites and extends it), `docs/internals/environment-auth.md`, `docs/internals/t3-connect.md`, `docs/internals/remote.md`, `docs/bottega/privacy.md`, and the code at `thinkingjimmy/bottega` (commit 6516ed5). Bottega is a hard fork of T3 Code (see `UPSTREAM.md`). The infrastructure-as-code for the hosted relay is in the same repository (`infra/relay/alchemy.run.ts`: Cloudflare Workers + Durable Objects, PlanetScale Postgres via Hyperdrive, Axiom). No separate infrastructure repository.

Facts marked **(user)** came from the repository owner; everything else is read from the code and docs.

## System overview and trust boundaries

An **environment** is a Bottega server (`apps/server`) running as an OS user. It is deliberately not a sandbox: it runs agents (provider CLIs) and PTYs with that user's privileges. Clients (web, desktop, mobile) gain authority only by **pairing**, which issues a scoped session. A full-scope session equals a shell as that user. Security therefore concerns _who can obtain a session, what each session kind can reach, and whether revocation and ceilings hold_ — not what a full session can do.

Trust boundaries:

1. Network → environment HTTP/WebSocket port (unauthenticated callers).
2. Narrow / MCP / peer-link / guest principals → full authority inside the environment.
3. Agent runtime mode and managed policy ceilings → actual agent actions.
4. Untrusted rendered content (agent output, previews, HTML renders, Apps) → web origin, Electron renderer/preload/IPC.
5. Environment ↔ Bottega Connect relay (`infra/relay`) — relay is a trusted broker for mint requests but never holds environment session tokens.
6. Relay ↔ internet (Clerk-authenticated cloud users, webhook senders, APNs/FCM).

## Components

| Component             | Code                                                                                                                                                                                        | Notes                                                                                                                                               |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Server**            | `apps/server/src` (except auth/mcp/peer/guest), `packages/provider-*`, `packages/source-control-*`, `packages/secret-provider-*`, `packages/ssh`, `packages/tailscale`, `packages/effect-*` | Orchestration, providers, terminals, workspace FS, previews, HTML render, workflows, scheduled tasks/webhooks, secrets, git.                        |
| **Auth**              | `apps/server/src/auth`, `apps/server/src/persistence/Auth*.ts`, `apps/server/src/cloud/CloudLink.ts` (environment side of Connect)                                                          | Pairing, sessions, DPoP, WS tickets, RPC scope enforcement, MCP OAuth, Connect device approval.                                                     |
| **MCP & Peer**        | `apps/server/src/mcp`, `apps/server/src/peer`, `apps/server/src/guest`, `apps/server/src/assets`                                                                                            | MCP tool access, thread access, linkOrigin, peer links, guest shares, signed asset/App URLs.                                                        |
| **Web client**        | `apps/web`, `apps/base`, `packages/client-runtime`, `packages/contracts`, `packages/shared`                                                                                                 | Locally served by `bottega` and hosted public web app.                                                                                              |
| **Desktop**           | `apps/desktop`                                                                                                                                                                              | Electron shell, preload/IPC, preview webviews, keychain, updates.                                                                                   |
| **Mobile**            | `apps/mobile`, `native/`                                                                                                                                                                    | React Native iOS/Android client.                                                                                                                    |
| **Relay**             | `infra/relay`                                                                                                                                                                               | Hosted Connect control plane: Clerk auth, environment links, managed Cloudflare tunnels, mint brokering, webhook forwarding/holding, push delivery. |
| **Tooling & Website** | `apps/website`, `scripts`, `evals`, `packages/lint-rules`, `.github`                                                                                                                        | Marketing site (Next.js/Vercel), build/release scripts, CI.                                                                                         |

Vendored references in `.repos/` and `third-party-licenses/` are excluded from scanning.

## Entry points and who can reach them

| Entry point                                                                              | Reachable by                                                                    | Enforcement                                                                                                       |
| ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Environment descriptor, pairing, token exchange, OAuth (`apps/server/src/auth/http.ts`)  | Anyone who reaches the port (loopback, LAN/tailnet, Connect tunnel)             | One-time pairing credentials, DPoP (`auth/dpop.ts`), `EnvironmentAuth.ts`                                         |
| WebSocket RPC (`ws.ts`)                                                                  | Holders of a session + short-lived WS ticket                                    | `RpcScopeAuthorization` / `auth/RpcAuthorization.ts` per-RPC scope                                                |
| `/mcp` (`mcp/McpHttpServer.ts`)                                                          | OAuth `mcp-client` sessions, peer links, Bottega-run agents (thread credential) | `McpOAuth.ts`, `McpToolAccess.ts`, `threadAccess.ts`, `linkOrigin.ts`                                             |
| Guest routes (`guest/http.ts`)                                                           | Anyone with an HMAC guest token for a share                                     | `GuestShareService.ts`                                                                                            |
| Signed asset / App resource URLs (`assets/AssetAccess.ts`)                               | Holder of the URL until expiry                                                  | Device+inode identity check, signer keys                                                                          |
| Webhook routes for scheduled tasks / workflows (`scheduledTasks/webhookVerification.ts`) | Internet senders via relay `/v1/hooks/:endpointKey/:hookId/:token`              | Token/signature verified by the environment (relay never checks)                                                  |
| Preview tunnels / HTML render proxy (`preview/`, `htmlRender/publicProxy.ts`)            | Clients with `preview:operate`                                                  | Egress must not reach arbitrary hosts                                                                             |
| Relay HTTP API (`infra/relay/src/http/Api.ts`)                                           | Internet; Clerk users; environments (signed proofs); devices (DPoP)             | Clerk `verifyToken`, relay JWTs (`shared/relayJwt`), `auth/DpopProofs.ts`, `environments/EnvironmentConnector.ts` |
| Desktop IPC (`apps/desktop/src/preload.ts`, `ipc/`)                                      | Desktop renderer only                                                           | `contextIsolation`, `sandbox`, `nodeIntegration=false`                                                            |

## Assets and data sensitivity

- Environment session tokens, pairing credentials, WS tickets, DPoP keys — equivalent to a shell as the user (critical).
- Relay mint signing key, Clerk secrets, Cloudflare/PlanetScale credentials (critical: a compromised mint key can mint for every linked environment unless device approval is on).
- Stored provider credentials and secrets (`secrets/`, `auth/ServerSecretStore.ts`, desktop keychain) — user's API keys and tokens.
- User source code, threads, agent transcripts in `~/.bottega/userdata` SQLite.
- Push tokens, account/device names in the relay database.
- Held webhook bodies (including hook tokens) in relay Durable Objects when `hold_webhooks_while_offline` is on.

## Attacker profiles that matter

1. **Network attacker reaching the port** (LAN, tailnet, public via misconfiguration or Connect tunnel) with no credential.
2. **Narrow-scope client** trying to widen its grant.
3. **Outside MCP agent** with a read-only or mode-limited grant; **peer-linked environment** paired below full access.
4. **Guest link holder** (one shared thread).
5. **Malicious content author**: agent output, a repository's files, a previewed web page, or an App that tries to run script in the app origin or reach Electron IPC/Node; prompt injection that tries to act _above_ the agent's runtime mode.
6. **Internet attacker against the relay**: the relay is live in production and anyone on the internet can sign up through Clerk **(user)**, so assume an attacker with their own valid Clerk account, trying to take over another account's environment link/tunnel, mint credentials, read held webhooks, or use the relay for SSRF.
7. **Revoked principal** (session, device key, pairing link, peer link) trying to keep access.

Out of scope per `SECURITY.md`: an attacker already running code as the same OS user; what a full-scope session can do.

## Existing controls

- Every RPC declares a scope; `RpcAuthorization.ts` checks it before any handler. `packages/contracts/src/clientRpcPermissions.ts` only drives UI.
- Token exchange intersects requested scopes with the pairing grant; creating pairing links requires `access:write` plus every delegated scope.
- DPoP-bound tokens; invalid proofs fail closed (no bearer fallback); `jti` replay markers (`auth/replayMarkers.ts`).
- Long-lived tokens never in socket URLs — short-lived route-named WS tickets.
- `mcp-client` subject rejected on every non-`/mcp` route; MCP tools must declare access to compile.
- Guest tokens never enter `SessionStore`; share replacement/closure revokes all tokens.
- Constant-time comparisons (`timingSafeEqual`) in `McpOAuth.ts`, `auth/utils.ts`, `GuestShareService.ts`, `webhookVerification.ts`, `FeedbackAuthorization.ts`.
- Headless background service closes non-loopback/private/tailnet peers.
- Relay: signed, nonce-bound environment responses; refuses relinking an active environment id under a different key; resolves endpoints only from its own allocations; health/mint requests do not follow redirects; span attribute allowlist (`infra/relay/src/privacy/spanPrivacy.ts`).
- Electron: `contextIsolation=true, sandbox=true, nodeIntegration=false` on windows, popups and preview webviews (`preview/WebviewPreferences.ts`, `window/DesktopWindow.ts`).
- Managed policy ceilings (`apps/server/src/policy`).
- No telemetry to the maker (privacy promise, `docs/bottega/privacy.md`).

## Security Invariants

**Authentication — no credential → session (CWE-287, CWE-294, CWE-613).** Every session originates from `EnvironmentAuth.ts` issuance through `auth/http.ts`. Pairing credentials are single-use and spent atomically in `PairingGrantStore.ts`; a DPoP proof that fails verification in `auth/dpop.ts` rejects the request rather than falling back to bearer. Dev credentials (`ReusableDevAuth.ts`, `BOTTEGA_DEV_AUTH_TOKEN`) are honored only on development servers. A rejected normal credential never falls back to the reusable credential. Anti-pattern: any new HTTP route or WebSocket upgrade registered outside the authenticated router, or a pairing redeem path that reads then writes without the transactional spend.

**Authorization / scope enforcement (CWE-285, CWE-862, CWE-269).** Each RPC is declared with its required scope and checked by the `RpcScopeAuthorization` middleware from `RpcAuthorization.ts` before the handler runs; HTTP routes check scope explicitly (e.g. `FeedbackAuthorization.ts` requires `preview:operate` and `orchestration:operate` before reading the body). Token exchange may only narrow. Anti-pattern: gating on `clientRpcPermissions.ts` or client labels, or a handler that assumes a scope because the socket is authenticated.

**MCP, peer links and mode ceilings (CWE-269, CWE-863).** On `/mcp`, `McpToolAccess.ts` declarations decide who may call each tool; read-only grants (`orchestration:read`) pass only tools declared as reads; tool parameters only pick targets and `threadAccess.ts` checks the target where it lives. Peer-link work carries an immutable `linkOrigin` (`mcp/linkOrigin.ts`) and `T3-Mode-Limit`; linked work may change only threads with the same origin. `PeerClientPairing.ts` refuses below-full links. Anti-pattern: a tool handler that re-derives authority from parameters, or a forwarded call that drops the mode limit.

**Guest isolation (CWE-639).** Guest tokens are HMACs of thread + share id under a server key verified in constant time in `GuestShareService.ts`; validity is the current share in the thread projection. Anti-pattern: accepting a guest token on any RPC/WS/MCP path, or checking a cached share rather than the live projection.

**Revocation (CWE-613).** Revoking a session/device key/pairing link/peer link takes effect immediately; DPoP-renewing sessions renew in place only when unexpired and unrevoked; Connect key revocation revokes all its sessions and unspent credentials. Documented exception: signed asset URLs live until expiry. Anti-pattern: caches of session validity on live sockets that are not invalidated on revoke.

**Credential exposure (CWE-532, CWE-200, CWE-319).** Tokens and secrets use `effect/Redacted`; they must not reach logs (`serverLogger.ts`), traces, the relay, socket URLs (outside short-lived tickets), the access read model (no recoverable pairing secrets), or error messages. A token paired over HTTPS never moves to plain HTTP; a learned route must answer as the same environment before receiving a credential (`packages/client-runtime/src/connection/driver.ts`). Signed App paths stay out of request logs. Relay spans carry only allowlisted attributes.

**SSRF and egress (CWE-918).** Relay endpoints come only from its own managed allocations; health/mint requests do not follow redirects (`EnvironmentConnector.ts`). Managed tunnels expose only the server's own loopback origin, signed from its listening address. Preview tunnels, HTML render public proxy (`htmlRender/publicProxy.ts`), link-icon fetches, and webhook/workflow HTTP steps must not be steerable to arbitrary internal hosts by a lower-privileged principal. Gap to verify: there is no single shared egress guard in `outboundHttp.ts` (it only configures the undici dispatcher), so each fetcher must validate destinations itself.

**XSS / client-side code execution (CWE-79, CWE-94).** Agent output, previews, HTML renders and Apps are untrusted: Apps load in an opaque-origin iframe; markdown is rendered through the hast pipeline (`apps/web/src/markdown`). `dangerouslySetInnerHTML` appears in a handful of web components and each use must receive sanitized/trusted content. Electron windows, popups and webviews use `contextIsolation`, `sandbox`, `nodeIntegration=false`; preload exposes a narrow `contextBridge` API; `will-attach-webview` hardening applies. Anti-pattern: a new BrowserWindow/webview without these preferences, IPC handlers that act on renderer-supplied paths/URLs without validation, `shell.openExternal` on unvalidated URLs.

**CSRF / cross-origin (CWE-352, CWE-346).** API auth is a bearer header, so `access-control-allow-origin: *` is intended. Browser-cookie sessions must not authorize state-changing requests from other origins; the WebSocket upgrade with a cookie must check Origin. MCP OAuth approval names the redirect host and is the owner's decision.

**Path traversal and file writes (CWE-22, CWE-59).** Reads are intentionally the whole account under `filesystem:read`. Relative paths and all writes go through `WorkspaceFileSystem.ts` / `WorkspacePaths.ts` workspace rules; attachments via `attachmentStore.ts`/`AttachmentUpload.ts`; zip handling (`zipArchive.ts`) must reject entries escaping the destination. Asset URLs bind device+inode (`AssetAccess.ts`).

**Injection (CWE-89, CWE-78).** SQLite access uses Effect SQL tagged templates; `sql.unsafe` is limited to migrations and `persistence/Sqlite.ts`. Process spawning goes through `processRunner.ts` / `process/ProcessLauncher.ts` with argument arrays (no `shell: true` in server code). Git and provider CLIs receive user-controlled refs/paths — values starting with `-` must not be interpretable as options.

**Webhook verification (CWE-345).** Scheduled-task and workflow webhooks verify the token/signature in the environment (`scheduledTasks/webhookVerification.ts`, constant-time); relay delivery ids (`x-t3-relay-delivery-id`) make redelivery idempotent. The relay never verifies hook tokens and must never log them.

**Relay account isolation (CWE-639, CWE-284).** Every relay route is authenticated by Clerk token exchange, relay JWTs or DPoP (`infra/relay/src/http/Api.ts`, `auth/RelayTokens.ts`, `auth/DpopProofs.ts`); environment links, allocations, devices, held hooks and push registrations are keyed to the authenticated account/environment. Anti-pattern: a lookup by environment id or endpoint key without the owning account.

**Secrets and cryptography (CWE-798, CWE-327).** Server secrets live in `ServerSecretStore.ts` / `secrets/`; desktop uses OS keychain (`apps/desktop/src/keychain`, `linuxSecretStorage.ts`); randomness from `SecureRandom`/WebCrypto. The repository is public: no secret, internal address, or price may be committed.

**Supply chain (CWE-829).** Dependency versions pinned in `pnpm-workspace.yaml`/`pnpm-lock.yaml` with `patches/`; desktop auto-update from GitHub releases (`apps/desktop/src/updates`) must verify what it installs; CI workflows in `.github` must not run untrusted PR code with secrets.

## Out of scope / accepted risk

From `SECURITY.md` ("Intended, not vulnerabilities"):

- A full-scope token gives a shell; the default grant includes `access:write`.
- `filesystem:read` reads anything the server user can read.
- Plain HTTP on LAN/tailnet; iOS arbitrary loads.
- `access-control-allow-origin: *` on the bearer-authenticated API.
- Prompt injection that stays within the agent's runtime mode.
- Compromised relay signing key minting for linked environments (mitigation: device approval).
- Dev auth tokens and dev startup URLs on development servers.
- An attacker already running code as the same OS user.

From the owner:

- The marketing website (`apps/website`) is low priority **(user)**: findings that only affect it rank lower.
- All other assets are weighted equally; no single asset is singled out as critical **(user)**.

## Open questions

- Scripts, e2e, evals and CI tooling: no stated priority; they keep the scanner's severity.
- Answered: relay is live with public Clerk sign-up; all assets equal; website low priority **(user)**.
