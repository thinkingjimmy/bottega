# Environment authentication

The environment issues its own sessions and enforces their capabilities. Cloud
identity and relay credentials belong to a separate trust boundary, described in
[T3 Connect](./t3-connect.md). A relay token is never an environment login.

## Authority survives transport changes

Pairing delegates a set of scopes. Exchanging a bootstrap credential can narrow
that grant but cannot widen it. The default grant includes access and relay
management: `terminal:operate` is a shell as the server's user and
`orchestration:operate` can start a full-access agent, and either can mint a
session with every scope through `t3 auth session issue`, so withholding
management from the default would not be a boundary. A narrower client gets
explicit scopes. Creating another pairing link requires both `access:write` and
every scope being delegated. The
[auth handlers](../../apps/server/src/auth/http.ts) enforce this at issuance;
client labels and device metadata have no authorization role.

The access read model contains pairing metadata, never recoverable pairing
secrets. Only the creation response returns the raw credential. Otherwise read
access to the connections list would become a way to acquire another client's
authority.

Browser cookies, bearer tokens, and DPoP tokens adapt the same scoped session
model. DPoP binds a token to a client's proof key; an invalid proof must fail
rather than fall back to bearer authentication. The OAuth token-exchange
vocabulary gives these grants a familiar meaning.

<!-- bottega: Document the source and limits of App client selection. -->

The optional `client_surface` in a token exchange selects the App clients a
session can use. A browser cookie is always Web. A successful local desktop
bootstrap selects desktop. A paired or Connect client may declare its surface
after the device proof and grant checks pass. Renewal can fill a missing
surface once on the existing session. A conflicting value fails renewal.
The declaration relies on the authorized client and supplies no hardware
attestation. A missing surface leaves other scopes intact and cannot open a
restricted App.

Restricted App mounts carry an opaque reference to a live socket. The host
authenticates each HTTP request, matches the issuing session and checks its
current expiry, revocation status and surface before serving resources.
Opening and renewing a project mount also depend on the active binding and
snapshot. A disconnected socket cannot renew an old mount.

A device that exchanges a plain pairing link with a DPoP proof gets a one-hour
token on a session that renews: presenting the token, even expired, with a
proof from the same key moves the session's expiry 30 days out and returns a
fresh token for the same session. The session itself must still be unexpired
and unrevoked, so a device idle past the window pairs again. Renewal stays in place rather than issuing a
successor, so live sockets keep their session, Sharing & access shows one row
per device for its whole renewal window, and one revoke ends it. CLI and
desktop sessions never renew, so rotating their credential cuts a device off.

Bottega Connect DPoP sessions renew in place over HTTPS. The host checks the
original account and link credential, device key, sign-in and peer policy.
A relay-authenticated mint binds the sign-in to the session. A legacy row
without that binding cannot use client metadata to claim a new sign-in after
a denial. Unlinking, relinking, revoking the link or signing out the device
blocks renewal. Open Connect sockets have a separate one-hour access deadline
that advances only after successful renewal.

#### Connect revocation checks

Enable `BOTTEGA_CONNECT_HOST_CHECKS=true` only after validating the relay check
and receipt endpoints. Enrollment persists in the host database. Removing the
switch stops new enrollments and keeps existing hosts under the same limits.
Direct pairings and peer-link permissions keep their own rules.

The host checks once per linked account on startup, resume, reconnection and
relay notice. A staggered 15-minute check runs independently of billing.
A newer notice keeps access paused until the host processes that version.
The host records each denied key and sign-in, ends the affected local sessions
and retires the associated outgoing grant. A failed local step keeps access paused.
After enforcing all local denials, the host saves the check and allows unaffected
logins. A missing [receiver confirmation](t3-connect.md#connect-sign-out) keeps
the sign-out pending at the relay. Retrying it preserves later logins.

Only a complete, current relay response can refresh the two-hour limit. An
unchanged version still requires explicit confirmation. The host compares
wall time with monotonic elapsed time and includes system uptime on Linux
to count suspend. On restart it can spend only the time left on the same
account, environment and link. Missing evidence, uncertain elapsed time or
an unapplied local revocation pauses access until the next complete check.

Token issuance, renewal, HTTP and active sockets all enforce the earlier
deadline. A capped token carries `connect_renewal_capped` and
`connect_checked_at` alongside its actual `expires_in`. The session's
`bottega.connect.subscribeChecks` stream replays the latest completion, even if the
version is unchanged. The notification cannot extend a session by itself.

A [peer link](remote.md#peer-links)'s session renews on use instead: its
bearer token is never reissued, so the session row alone holds its deadline and
the token's own expiry is ignored. Authenticating a call from it moves the
row 30 days out, at most once a day so a busy link does not write on every
call. Only an unexpired, unrevoked row moves, so an idle link still ends after
30 days and a revoke is final. Other MCP clients keep the fixed 30 days their
token carries.

### Guest links are not sessions

A [guest link](https://github.com/pingdotgg/t3code/tree/v0.1.11/docs/user/guest-links.md) gives one browser read access to one
thread and a way to propose messages. Its tokens are HMACs of the thread and
share id under a server key ([GuestShareService](../../apps/server/src/guest/GuestShareService.ts)),
so nothing secret is stored. The share in the thread projection is the only
state: replacing, closing, or archiving it revokes every token, and the
orchestrator's serial commands make redeeming and sending happen once. Guest
tokens never enter `SessionStore`, so no RPC, WebSocket, or MCP path can accept
one. Guest routes also require T3 Connect to still serve the link's hostname;
the request's Host header is not checked, because a LAN client can forge it.

### MCP clients are a separate audience

Agents T3 Code did not launch sign in to `/mcp` through a narrow OAuth
authorization-code server ([McpOAuth](../../apps/server/src/auth/McpOAuth.ts)).
It accepts loopback redirect URIs for agents on the user's machine and any
HTTPS redirect for hosted agents (ChatGPT, bots). An HTTPS redirect means a
link someone else sends the owner can deliver access to that someone, so the
approval page names the host access goes to and approving stays the owner's
call. Every client is public and proves itself with PKCE; a client that asks
for a secret is registered without one. Client registration is stateless, so an unauthenticated caller cannot grow server
state. Approval spends a one-time pairing code, or uses a browser session with
`access:write`; proof-bound T3 Connect codes are refused without being spent.

The user grants either read-only access or a runtime-mode ceiling, not a
scope list: MCP tools are all orchestration, and `orchestration:operate`
alone would let an agent start a thread in full access and act through it.
The result is an ordinary session with subject `mcp-client`. A read-only
grant holds `orchestration:read` alone. On `/mcp` it passes only tools
declared as reads in [McpToolAccess](../../apps/server/src/mcp/McpToolAccess.ts),
where every tool must declare who may call it to compile. Any other grant adds
`orchestration:operate` and a signed ceiling. Only `/mcp` accepts these sessions, and for a
[peer link](remote.md#peer-links)'s session alone the thread routes in
[linkThreadHttp](../../apps/server/src/peer/linkThreadHttp.ts), which only read, and the
client pairing described below. Every other HTTP and WebSocket
path rejects that subject, because the RPC surface would let the agent act
above its ceiling. Inside MCP the credential sets the limits and tool
parameters only pick targets; see
[threadAccess](../../apps/server/src/mcp/threadAccess.ts).

These clients have no calling thread, so `/mcp` does not offer them tools that
act as one, such as `request_secret` or `delegate_task`. Hiding is only
discovery: the handlers still refuse such a call with
`thread_credential_required`. A secret card belongs to a thread's run, so an
outside agent that needs a secret starts a thread and lets that agent ask.

A full-access [peer link](../../apps/server/src/peer/PeerClientPairing.ts) may
mint a one-time pairing for a client of the environment that holds it. Its
agents already run as this machine's user and could run `t3 auth pairing create`,
so this adds no authority; a narrower link would gain some, so it is refused
here, on the linked side, whatever the linking side sent. The pairing carries
the client's scopes on the linking environment intersected with a normal
pairing's. A person starts it: the linking environment exposes it as a WebSocket
RPC behind `access:write`, and the linked side as an HTTP route that accepts only
a link's session. It is not an MCP tool, because a tool is reachable by whatever
holds a thread credential, and hiding one from tool listings is only discovery.

Issuer and resource URLs come from the request's Host and
`X-Forwarded-Proto`, so one server answers over loopback, Tailscale Serve and a
T3 Connect tunnel. A proxy that rewrites Host or drops the protocol header
breaks sign-in.

Bearer and DPoP clients obtain short-lived WebSocket tickets through authenticated
HTTP so long-lived tokens stay out of socket URLs. A ticket names the route it
opens: the RPC socket, or the media routes (device hub, preview stream), which
share one ticket across `<img>`, `EventSource` and several sockets. A DPoP
client's RPC ticket is bound to its proof key and the upgrade carries a fresh
proof in the `dpop` query parameter, since a WebSocket cannot set headers; a
ticket captured on a plain HTTP LAN route is useless without the key, and the
proof's `jti` is consumed like any other. Media tickets stay bearer because each
media request would need its own proof. Clients that predate this mint unbound
tickets that open either route. Browser sessions can authenticate the upgrade
with their cookie. A successful handshake grants no
extra authority: [every RPC declares a required
scope](../../apps/server/src/auth/RpcAuthorization.ts), and the WebSocket RPC
group's `RpcScopeAuthorization` middleware checks it before any handler runs.

Managed artifact previews use the environment session to authorize their stream or
tunnel. A viewer with orchestration read access can select an existing stream
for an artifact card linked to that thread. Opening a new preview requires
`preview:operate`. Sending feedback and importing an Excel file into Sheets
require both `preview:operate` and `orchestration:operate` before the editor reads
the request body. The host authorizes the loopback request and keeps the paired
client credential within Bottega. The authenticated Harness submits the durable
receipt to the correct conversation.

Scope changes must not prevent older clients from connecting. Token exchange
intersects recognized requests with the pairing grant; retired and unknown names
are dropped. A request with no granted scopes fails before consuming the link.
Stored credentials are never expanded when scopes split.

Auth responses keep `scopes` within the original wire vocabulary and include
`permissions` for the exact grant. New clients use `permissions` when present,
even if empty. Older servers omit it, so clients use legacy parent checks for
features those servers already support. These client checks never change server
authorization. Permission errors likewise retain a legacy `requiredScope` and
add the exact `requiredPermission`, so a denied RPC stays decodable by old clients.
Unknown response permissions are ignored; grant inputs stay strict.

Desktop restarts forget the previous local bearer token, so its reusable
bootstrap grant replaces earlier sessions for the same subject and method.
Revocation and insertion share a [database
transaction](../../apps/server/src/persistence/AuthSessions.ts); a failed
replacement must leave the old credential usable. Pairing and browser sessions
do not follow this replacement rule.

### Reusable dev credential

Web development environments can accept one `T3CODE_DEV_AUTH_TOKEN` across
worktrees and ports on one hostname. The token and startup URLs that contain it
grant administrative access. Desktop and non-development servers ignore it. See
the [development runbook](../operations/development.md#reusable-dev-credential)
for setup.

Each environment hashes the value and seeds its own database record at startup.
Environments do not share SQLite data, signing keys, environment IDs, session
records, pairing grants, or revocation state. Local revocation persists after
restart and does not affect another worktree. Removing or rotating the value
and restarting invalidates the old credential and its WebSocket tickets.

Normal credentials keep precedence. A rejected normal credential never falls
back to the reusable credential. OAuth exchanges create ordinary local bearer
or DPoP children with normal expiry and revocation. The reusable cookie expires
after 30 days.

## The environment is the filesystem boundary

Projects are organizational boundaries, not filesystem sandboxes.
`filesystem:read` permits reading files the server account can read, including
absolute paths outside a project. This lets clients display artifacts that an
agent writes in a temporary directory. Relative paths and writes still follow
the [workspace path rules](../../apps/server/src/workspace/WorkspaceFileSystem.ts).

Signed asset URLs are bearer credentials. A URL for media on the host grants
access to one canonical file and its device/inode identity, not its containing directory.
[Asset access](../../apps/server/src/assets/AssetAccess.ts) rechecks the opened
file's identity when serving it, so atomic replacement requires a new URL while
editing the same file in place does not. An HTML file authorized this way cannot
load sibling assets; directory-scoped workspace previews are a separate grant.
Clients should share the authored file reference so they do not disclose the
temporary URL's credential. `filesystem:read` is checked when the URL is minted,
not when it is served: a URL issued before the grant was revoked keeps working
until it expires, and it is not bound to the session that minted it.

Published App resources and project attachments require `orchestration:read`.
The App iframe has an opaque origin and may load from another environment.
The authenticated App lookup issues a one-hour read grant for that App's
current snapshot and its project's attachments. Each publication gets its own
snapshot identity, so deleting and recreating an App invalidates its old grants.
Signed App paths stay out of request logs and tracing. The same environment
resolves the grant, serves the resources, and runs the App's database RPCs.

Host videos can change in place. Their [HTTP
responses](../../apps/server/src/http.ts) omit cache validators because file
metadata cannot prove byte-for-byte identity for `If-Range`. Adding weak
validators would turn native-player seeks into full downloads.
