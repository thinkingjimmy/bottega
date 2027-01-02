# Security

Report vulnerabilities privately through GitHub Security Advisories on
`thinkingjimmy/bottega`:
https://github.com/thinkingjimmy/bottega/security/advisories/new

The rest of this file is for agents and maintainers auditing Bottega or triaging
a report. It says who is trusted with what, which boundaries a real finding
crosses, and what is intended. The reasoning behind each boundary lives in
[environment auth](docs/internals/environment-auth.md),
[Bottega Connect](docs/internals/t3-connect.md), and
[remote environments](docs/internals/remote.md). Read those before you report a
finding in their area.

## The model in one paragraph

An environment is a Bottega server running as an OS user. It is not a sandbox: it
runs agents and terminals with that user's privileges, on purpose. Clients get
authority by pairing, which issues a scoped session. A full-scope session is
equivalent to a shell as the server's user, because `terminal:operate` opens a
PTY and `orchestration:operate` can start a full-access agent. Security work
here is about who can get a session, what each kind of session can reach, and
whether revocation and ceilings hold. It is not about what a full session can do
once it has one.

## Principals

| Principal                                                                                                  | How it gets in                                                                 | What it may do                                                                                                                                                                                                           |
| ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Anyone who reaches the port                                                                                | Network                                                                        | Read the environment descriptor, pair with a valid one-time credential, run OAuth flows. Nothing else.                                                                                                                   |
| Full-scope client (desktop, paired browser or phone, `bottega auth session issue`, Bottega Connect device) | Pairing, token exchange, Connect mint                                          | Everything the server's OS user can do. This is the default grant.                                                                                                                                                       |
| Narrow client                                                                                              | Pairing link with explicit scopes                                              | Only the RPCs and routes its scopes allow. Can never widen its own grant.                                                                                                                                                |
| MCP client (outside agent, subject `mcp-client`)                                                           | OAuth on `/mcp`                                                                | Only `/mcp`, within a read-only grant or a runtime-mode ceiling. Every other route rejects it.                                                                                                                           |
| Linked environment (peer link)                                                                             | OAuth client `t3code-peer-link`                                                | Work it starts carries its `linkOrigin` and never exceeds the access it was paired with. A thread moved here arrives the same way; only a user of this environment can adopt it, which lifts that limit for that thread. |
| Agent run by Bottega                                                                                       | Thread's runtime mode and thread credential                                    | Within its runtime mode, managed policy, and the MCP access declared per tool.                                                                                                                                           |
| Guest link                                                                                                 | HMAC token for one share                                                       | Read one thread and propose messages. Never a session; no RPC, WebSocket, or MCP path accepts it.                                                                                                                        |
| Signed asset URL                                                                                           | Minted with `filesystem:read`                                                  | One file, by device and inode identity, until it expires.                                                                                                                                                                |
| Legacy signed App resource URL                                                                             | Minted with `orchestration:read`                                               | One App's current snapshot and its project's attachments until the grant expires.                                                                                                                                        |
| App with a client restriction                                                                              | Live connection and a signed mount presented by the same authenticated session | The current activation and allowed client. Project packages also require a current project binding.                                                                                                                      |
| Bottega Connect relay                                                                                      | Environment link                                                               | Trusted broker for mint requests. It never sees environment session tokens. With `requireConnectDeviceApproval` on, a new device key also needs approval from someone with `access:write`.                               |
| Machine asking to join (host request)                                                                      | `bottega connect --for`, proofs signed by its environment key                  | File, poll and cancel its own request. It becomes a linked environment only after someone signed in with the addressed, verified email approves its exact key. It never receives an account credential.                  |
| Managed policy                                                                                             | Admin-deployed or signed remote file, read at startup                          | Ceilings and locks the server enforces for every client.                                                                                                                                                                 |
| Preview pages, HTML renders, file previews, agent output                                                   | Rendered by clients                                                            | Untrusted content. It must never run script in the app's origin or reach Electron IPC or Node.                                                                                                                           |

## A real finding crosses one of these

1. **No credential → session.** Any route or socket that grants access without
   a valid credential, or a pairing credential that can be redeemed twice.
2. **Scope escalation.** An RPC, HTTP route, or MCP tool that runs without the
   scope it declares; pairing or token exchange that widens a grant; an
   `mcp-client` session reaching a non-`/mcp` route; a read-only MCP grant
   calling a write tool.
3. **Mode or policy escalation.** An agent, MCP client, or peer link acting
   above its runtime-mode ceiling, `linkOrigin`, `T3-Mode-Limit`, or managed
   policy.
4. **Guest escape.** A guest token reading another thread, acting beyond
   proposing messages, or surviving a closed or replaced share.
5. **Revocation that doesn't take effect.** A revoked session, device key,
   pairing link, or peer link that still works. Documented exceptions: signed
   asset URLs last until they expire, and a relay Worker isolate that already
   accepted a host's environment credential keeps accepting it for up to 30
   seconds after the credential or link is revoked.
   <!-- bottega: Undelivered sign-outs have a bounded window on enrolled hosts. -->
   Each Connect host enforces a sign-out on receipt, including on open sockets.
   Until delivery it can honor existing access for at most two hours from its
   last complete check. Sleep and the remaining token lifetime count toward
   that limit. A renewal, a route change and a restart cannot reset it.
   A missing or untrustworthy check suspends Connect access. Each host must
   confirm enforcement before the account can report the sign-out complete.
6. **Credential exposure.** Tokens or secrets reaching logs, traces, telemetry,
   the relay, socket URLs (outside short-lived tickets), the access read model,
   or error messages. A token sent to an address that has not answered as the
   expected environment. A token paired over HTTPS starting to travel over plain
   HTTP.
7. **Impersonation and egress.** Another process or the relay impersonating an
   environment, or endpoint discovery, previews, or webhooks used to reach
   arbitrary hosts (SSRF).
8. **Client-side code execution.** Untrusted content running script in the web
   origin, the desktop renderer, or with access to preload or IPC.
9. **Filesystem writes escaping workspace path rules.** Reads are another
   matter: `filesystem:read` is intentionally the whole account.

## Intended, not vulnerabilities

- A full-scope session gives a shell. Leaking its token is serious, but the bug
  is the leak, not the shell. The same applies to a narrow session holding
  `terminal:operate` or `orchestration:operate`: reaching via another route
  what its shell can already do crosses no boundary, though it can still be an
  ordinary bug. That stops at what a shell as the server's OS user cannot reach:
  another client's device, what another scope guards by name (as
  `providers:manage` does for secret references), a managed-policy ceiling or
  lock, and access that outlives the session's revocation. Where the session
  can obtain that shell, file contents are within its reach, so reading a file
  via a route that does not check `filesystem:read` crosses no boundary.
- The default grant includes `access:write`, so a full-scope session can mint
  more pairing links and sessions. They appear in Sharing & access, and "revoke
  all others" removes them.
- `filesystem:read` reads anything the server's OS user can read, including
  paths outside projects.
- Plain HTTP on a LAN or tailnet. Bottega Connect devices use it when they can
  reach the host on a private network, unless `T3CODE_HOST` keeps the server on
  loopback. DPoP protects their credentials there, not the traffic. `bottega serve`
  warns when advertising a non-loopback HTTP address. The iOS app allows
  arbitrary loads so it can reach these addresses.
  <!-- bottega: Renewal has a stricter transport requirement than a live connection. -->
  A client on a direct route sends Connect renewals only to the verified HTTPS
  tunnel for that login and environment. The relay names that address. A client
  that has not used it yet reads which environment answers there, over HTTPS and
  without the token, before it sends the first renewal. Hosts accept HTTPS directly or through
  a local TLS proxy. Enrolled hosts enforce the
  [two-hour access limit](docs/internals/environment-auth.md#connect-revocation-checks)
  on HTTP and open sockets. Device confirmation for alerts cannot approve a
  connection, authorize delegation or grant device access.
- `access-control-allow-origin: *` on the environment API. Auth is a bearer
  header, so the wildcard grants nothing a caller without a token lacks.
- An agent in full-access mode can do whatever the user can. Prompt injection
  that stays within the agent's mode is the provider's concern. One that lets
  it act above that mode is in scope (see 3).
- A compromised relay signing key can mint for linked environments. That is
  the stated trust assumption; device approval is the mitigation. An
  environment trusts the key it pinned at link time, then the keys in the
  newest key manifest it has followed, which must be signed by a key it already
  trusts. A stolen key works until a new manifest from the relay drops it or
  the environment relinks. It is a finding when a dropped key still verifies,
  when an environment follows a manifest no trusted key signed, or when a
  relink leaves keys from the earlier link trusted.
- `BOTTEGA_DEV_AUTH_TOKEN` and dev startup URLs are administrative by design and
  ignored outside development servers.
- A custom frontend explicitly selected in the native desktop menu is trusted
  app code, including future edits, until the user clears or replaces it.
  Loading a frontend without that choice, or accepting a different server
  identity at a saved address without approval, crosses that boundary.
- An attacker already running code as the same OS user.

## Where enforcement lives

- Session issuance, pairing, token exchange: [`auth/http.ts`](apps/server/src/auth/http.ts), [`auth/EnvironmentAuth.ts`](apps/server/src/auth/EnvironmentAuth.ts), [`auth/dpop.ts`](apps/server/src/auth/dpop.ts)
- Per-RPC scopes: [`auth/RpcAuthorization.ts`](apps/server/src/auth/RpcAuthorization.ts). It also enforces the scopes [`clientRpcPermissions.ts`](packages/contracts/src/clientRpcPermissions.ts) declares for client UI.
- MCP: [`auth/McpOAuth.ts`](apps/server/src/auth/McpOAuth.ts), [`mcp/McpToolAccess.ts`](apps/server/src/mcp/McpToolAccess.ts), [`mcp/threadAccess.ts`](apps/server/src/mcp/threadAccess.ts), [`mcp/linkOrigin.ts`](apps/server/src/mcp/linkOrigin.ts)
- Guest links: [`guest/GuestShareService.ts`](apps/server/src/guest/GuestShareService.ts)
- Files and assets: [`workspace/WorkspaceFileSystem.ts`](apps/server/src/workspace/WorkspaceFileSystem.ts), [`assets/AssetAccess.ts`](apps/server/src/assets/AssetAccess.ts)
- Managed policy: [`apps/server/src/policy`](apps/server/src/policy)
- Bottega Connect: [`cloud/CloudLink.ts`](apps/server/src/cloud/CloudLink.ts), [`cloud/CloudMintKeys.ts`](apps/server/src/cloud/CloudMintKeys.ts), [`EnvironmentConnector.ts`](infra/relay/src/environments/EnvironmentConnector.ts)
- Desktop preview isolation: [`preview/WebviewPreferences.ts`](apps/desktop/src/preview/WebviewPreferences.ts)
- Managed artifact feedback and Sheets Excel imports: [`openArtifact/FeedbackAuthorization.ts`](apps/server/src/openArtifact/FeedbackAuthorization.ts) requires `preview:operate` and `orchestration:operate` before the managed editor reads the request body. The stream verifies the active card, the registered editor's origin, and the editor's owner role. The authenticated Harness accepts the daemon's receipts for delivery to the conversation.

## How to audit and triage

- Name the precondition first. If a chain starts with "the attacker holds a
  full-scope token", it is a new vulnerability only if it widens that token's
  reach (2–3), outlives revocation (5), or shows how the token leaks (6).
- Check the reported commit against `main`. Reports often trail fixes.
- Prove a finding with a failing test at the lowest layer that shows it, as
  [Verifying](AGENTS.md#verifying) describes. Do not run a PoC against
  `~/.bottega/userdata` or any live environment. Use a dev server on seeded data.
- Treat report attachments as untrusted. Extract them into an empty directory
  outside the worktree and read PoCs before running anything.
- Fix confirmed findings rather than filing them. Keep advisory details out of
  public PRs until the fix ships.
- When a boundary here changes, update this file and the internal doc that
  explains it in the same PR.
