# T3 Connect

T3 Connect uses Clerk for cloud identity. The relay manages environment links,
credentials for reaching environments, and managed tunnel allocations. After
bootstrap, clients send application traffic through the environment's tunnel
hostname; the relay Worker does not proxy their HTTP or WebSocket sessions.
The one exception is automation webhooks: the relay forwards
`/v1/hooks/:endpointKey/:hookId/:token` to the environment's tunnel so
senders get a stable URL. `endpointKey` is the 16-hex hash suffix of the
managed tunnel's name, not the environment id. It keeps bodies and tokens out
of its traces and leaves token and signature verification to the environment
([forwarder](../../infra/relay/src/hooks/HookForwarder.ts)).

By default the forwarder stores nothing. An environment can opt in to having
the relay hold requests while it is offline
(`hold_webhooks_while_offline` on its links). Only then does the relay store the
raw request, including the hook token in the path, in a Durable Object with
SQLite storage. There is one object per managed link, keyed by its endpoint
key: each account that links the environment gets its own held requests,
order, and caps. The object pushes held requests back through the tunnel from
its alarm, oldest first within each hook, and backs off while the environment
stays away. A hook that answers busy is skipped for the rest of that run, so
other hooks on the link can overtake it. When
the tunnel reconnects, the environment asks the relay to deliver right away to
each of its links. Requests are deleted once the environment answers, after 24
hours, when their link is unlinked, or when the environment turns holding off,
which clears every link it proved. Both clears are best effort: unlinking logs a
failed clear and continues, and turning holding off stops at the first link it
cannot clear, so those requests wait for the 24-hour expiry. The relay still
never checks the token;
delivery goes through the same environment route.
Every forward carries `x-t3-relay-delivery-id`, so a request that reached the
environment before a timeout and is delivered again later runs once
([inbox object](../../infra/relay/src/hooks/HookInboxObject.ts)).

A Durable Object, not Postgres or Queues, because held requests are write-once,
read-once bodies of up to 1 MiB that need per-link order, caps, and retry
timing. Queues cap messages at 128 KB and cannot hold one link's requests back
while its environment is away.

Clerk, deployment, and native authentication setup live in the
[Connect setup runbook](../operations/connect-setup.md).

## The relay is a trusted broker

An authenticated cloud user still needs an active environment link. The relay
asks that environment to mint a one-time bootstrap credential bound to the
client's DPoP key. The client exchanges it directly with the environment for an
[environment session](./environment-auth.md). The relay never receives that
session token, and possessing the bootstrap credential alone does not permit
redeeming it without the client's private key.

Both sides authenticate this exchange. The environment accepts only bounded,
replay-guarded relay proofs for its own identity, linked user, and requested
operation. Signed environment responses bind the result to the request nonce;
mint responses also bind the credential to the client proof key. The relay
verifies those bindings before returning a credential. This prevents a different
process behind the tunnel from impersonating the linked environment. The checks
meet in the
[environment link service](../../apps/server/src/cloud/CloudLink.ts) and
[relay connector](../../infra/relay/src/environments/EnvironmentConnector.ts).

The relay holds the signing authority for mint requests. DPoP protects an honest
exchange from credential reuse; it does not make a compromised relay signing
key harmless. Keep that trust assumption explicit when changing the protocol.

Device approval, off by default, limits what that authority buys. With
`requireConnectDeviceApproval` on, the environment trusts T3 Connect device
keys, meaning DPoP thumbprints, and not the relay. A mint for an untrusted key
still succeeds, so the relay protocol does not change. The credential it returns
cannot be spent until someone with `access:write` on the environment approves
that key, so a forged mint yields a request that waits for approval, never a
session. The waiting device retries the whole mint, and the environment hands
back the same open request, so approvers see one entry with a stable code
derived from the thumbprint. Approval is per key and does not expire. It ends
only when the key is revoked. Revoking a session bound to a key revokes the key,
all its sessions, and its unspent credentials, unless the caller's own session
holds the same key; otherwise the device would mint itself a new session within
seconds. While approval is off, every key that completes an
exchange is recorded as trusted. Turning approval on therefore keeps current
devices working and lists them for review, including any that got in before.
See `issueConnectCredential` in the
[environment auth service](../../apps/server/src/auth/EnvironmentAuth.ts).

<!-- bottega: The DPoP key is the device identity and survives account sign-out. -->

### Connect sign-out

The device keeps its DPoP key across sign-ins. Sign-out targets the combination
of the verified account, device thumbprint and opaque login id. An account
session's `sid` becomes `connectSignInId(sid)` only after verification. An
OAuth token or custom JWT template cannot assert a login id. The token cache
also separates logins, including when the account and proof key stay the same.

Before contacting other machines, the client saves the requested steps under
the original account. It resolves missing identifiers only from consistent
Connect evidence. A writable host advertising `connectRevocationVersion: 1`
can receive an immediate, scoped request. Older hosts must confirm through
the relay after upgrading. Independent pairings and SSH stay available.

The relay snapshots the account's linked computers except the target under
the account lock. Cached computer ids can reveal a gap in this list but
cannot authorize another recipient. A signed state check wakes each online
host. Only an authenticated positive receipt from the original host key
removes its outstanding item. Repeating the submission returns the original
version and current progress. A host retry gets every outstanding record,
even if it already knows the latest version.

The initiating client tracks host receipts, the live Clerk session lookup,
conditional relay unlink and local cleanup independently. It retries during
discovery or after the original account returns. A different login on the
same computer cannot lose its new link to a late cleanup. A sign-out that
never reached the relay needs the initiating device to submit it again.

<!-- bottega: Distinguish a host's local denial from the receiver's receipt. -->

Removing or replacing a delegation records the receiver and retired session id
in the same transaction that drops the link. The source removes the stored
credential and tries to revoke the session once. A manager with access on both
computers can retry over any authorized connection. The receiver checks the
session id, subject and source. For a legacy link without a public session id,
it can only confirm the absence of matching or unattributed grants.

Account sign-out needs to work without a connected manager. The source retires
the grant and records its reference with the applied revocation version.
The original credential stays in local secret storage for revocation only.
A check can retry through the saved addresses or a replacement link's verified
addresses. It verifies the receiver again and uses only the retired credential.
If the original tunnel is gone, a manager can also use the two-computer retry
above. Neither path ends a replacement session.

After enforcing every local denial the host can admit other authorized logins.
It withholds the positive receipt until the receiver confirms. The source commits
that confirmation before deleting the old credential. If interrupted, the next
check finishes local cleanup before acknowledging the relay.

At `/oauth/token`, Connect peer rules run only after `EnvironmentAuth` verifies
that the bootstrap credential belongs to Connect, so invalid credentials and
ordinary pairing links never mutate Connect settings. A relay denial for an account, device key and login survives a later
sign-in. The relay checks the verified session claim and the host checks
the signed identity again. A missing login id cannot prove a new sign-in
after revocation. Refusal returns `connectRefusalReason: "signed_out"`.

The host also maintains a local sign-out rule for older peers. If the login
was unknown at sign-out, this rule adopts the first id on a verified Connect
exchange and refuses it. A successful exchange for a different login may
clear that exact local rule under the settings write lock. It cannot clear
the original login's durable denial or another device's rule.

A remembered "Disconnect", by contrast, is refused no matter what sign-in id is
presented, until the user reconnects the device on that computer. While device
approval is off, disconnected peers pass relay mint and are refused at
`/oauth/token` with `connectRefusalReason: "disconnected"` so relay-only
clients stop retrying and show why access was paused; while device approval is
on, mint still refuses disconnected peers before approval requests can be
created. On mixed-route connections (independent direct route plus Connect), if
every route fails, the client retains the structured Connect refusal in a
retryable failure so UI and diagnosis explain the refusal while independent
direct routes remain eligible to reconnect. A computer on a build from before
this rule blocks a signed-out key outright and never reads the sign-in id, so a
device that no longer rotates its key stays out of that computer until the
computer updates. The updated computer then treats the old block as a sign-out
with no known sign-in id. Legacy relays leave that id unverified. When the
relay signs the login on a mint, the host binds it to the grant and rejects
conflicting client metadata. Device approval remains a separate check. See
[Connect revocation checks](environment-auth.md#connect-revocation-checks).

Managed tunnels expose only this server's own loopback HTTP origin. The link
proof signs that origin from the server's listening address and ignores the
caller's, so any client holding `relay:configure`, local or remote, can link
without being able to point the tunnel at another service on the host. The
relay refuses to relink an active environment id under a different key: an
account bearer alone would otherwise take over that environment's tunnel and
trusted key with an origin it signed itself. Unlinking first releases the
tunnel. The
relay resolves endpoints from its own managed allocations rather than a
caller-supplied URL. Health and mint
requests must not follow redirects. These restrictions keep endpoint discovery
from turning into arbitrary relay egress or exposing another service on the
environment host.

## A link outlives a connector process

CLI authorization, desired exposure, and a running connector have different
lifetimes. Linking can record intent while the server is stopped. Startup
reconciles that intent. CLI logout removes the stored cloud credential and
disables exposure without uninstalling the environment's background service.

Managed allocations belong to a user/environment pair. Provisioning checkpoints
external tunnel and DNS resources so retries can reconcile partial work. A
normal shutdown of a CLI-managed link releases its tunnel to avoid paying for
an idle resource, retaining the hostname reservation for the next startup.
It also retains the allocation record so the environment remains "offline"
rather than becoming "not authorized".

<!-- bottega: A start asks the relay before it links with a tunnel; only `connect remote on` turns an off computer on. -->

That shutdown leaves a CLI host with its "managed" wish, its account and its
credential, and no tunnel config. A host whose remote control the account turned
off while it was stopped holds exactly the same state, so the host cannot tell
the two apart, and no stored note can: any record of "the user asked for the
tunnel" is older or newer than a turn-off the host never saw, and the host
cannot order them. The relay holds the decision. Before a start links with a
tunnel, it reads the account's listing with the CLI sign-in the link itself
uses. A computer the relay lists without a tunnel stays off, whatever stored
the wish: nothing is provisioned and the wish becomes publish-only. The listing
decides, not the stored link, because `connect link` drops a link that carries
a revoked mark; such a computer gets its link back without a tunnel. So
`bottega connect` and `connect link` on a stopped computer that was turned off
elsewhere do not turn it on; the start logs that `bottega connect remote on`
does. The host's own credential cannot ask this question: the recovery
registration needs the tunnel id that the shutdown dropped, and the recovery
request provisions a tunnel when the link is on.

`bottega connect remote on` is the one command that turns an off computer on.
It needs a running server, which makes the start-up link with a tunnel at once
and stores the "managed" wish only when the relay links. A refusal, such as the
account's tunnel limit, leaves the wish as it was, so no later start provisions
by itself. A link the relay made stays, with its wish, when the tunnel then
fails to start on the host: remote control is on for the account, and the
command says that a restart finishes it. `bottega connect remote off` asks the
relay's listing too, because a wish changed while the computer was stopped says
nothing about the link the relay still holds. It changes the stored state only
on evidence that the relay holds the computer as off, and reports success only
when the running server no longer holds a tunnel. A running server owns its
stored wish and rewrites it under its own lock, so the command writes nothing
after the server answers; a write made later could overwrite a turn-on that
completed in between. With no server, the command writes the off state under
the lock that keeps a server from starting, and only for the link it turned off
([host logic](../../apps/server/src/bottega/remoteControl.ts)).

Two gaps remain. A host without a CLI sign-in, such as one added with
`bottega connect --for`, cannot read the listing and links as before. A host
that was removed from the account while it was stopped is not in the listing,
which is not the answer "off", so it links again.

Two cases must retain the tunnel across shutdown. A link installed through a
client has no startup provisioning path and depends on its stored connector
token. An update handoff immediately starts a replacement server, and replacing
the tunnel would add routing propagation delay to every update. These exceptions
belong to [shutdown handling](../../apps/server/src/cloud/CloudLink.ts).

Release and unlink claim the allocation generation before deleting external
resources. A delayed cleanup must not delete a tunnel reused by a concurrent
restart or relink. Unlink commits authorization revocation before external
teardown, because a database failure must leave the active link usable. Failed
teardown retains enough state to retry. See the
[managed endpoint lifecycle](../../infra/relay/src/environments/ManagedEndpointProvider.ts).

## Idle tunnels are reclaimed and recovered

Cloudflare bills a tunnel whether or not a connector is attached, so a laptop
that sleeps with a linked environment leaves a paid tunnel behind. The relay's
five-minute maintenance job can reclaim those tunnels. `RELAY_TUNNEL_CLEANUP_MODE`
selects `off`, `dry-run`, or `enabled`, with `off` as the default. The mode is
read at deploy time, so changing it means a relay deploy, not a variable flip.
A candidate is a same-stage tunnel that Cloudflare reports down for at least
five minutes, or one that never connected and is at least an hour old. The
longer grace for never-connected tunnels covers a pairing still in progress.

<!-- bottega: Production also reclaims allocations without a recovery registration after seven days. -->

The normal cleanup requires a recovery registration. Production also enables
`RELAY_LEGACY_TUNNEL_CLEANUP_MODE` for allocations without one. Their tunnels
must be Down for seven days, or seven days old if they never connected.
Allocations with no recorded tunnel ID, or a
different tunnel ID, are skipped because a provision may own them. A tunnel with
no allocation row at all is counted as `skippedOrphan` and never deleted: there
is no row to lock, so a relink that adopts it by name could race the delete.
Clear those by hand. Each sweep is bounded: at most ten list requests, 100 deletions, a
two-minute deadline, and an early stop on a Cloudflare rate limit. Each sweep
starts one budget further along the candidate list, so a block of deletes that
keep failing cannot starve the tunnels listed after them. See the
[reaper](../../infra/relay/src/environments/ManagedEndpointReaper.ts).

A host registers recovery at startup by sending its tunnel ID and loopback
origin with a short-lived signature from the environment key. Registration
touches Cloudflare only when the local host or port changed, and once per
existing allocation on the first registration after the upgrade because the
stored origin is empty. First registrations are jittered so an auto-update wave
does not hit the relay at once. The host stores a confirmed-origin marker with
the connector config, and a later boot starts the connector before registration
only when that marker matches the current config and port. If registration
cannot reach the relay for ten minutes, the host starts its stored config anyway
and keeps registering in the background until it can reconcile the origin.
If the connector exits, or `cloudflared` reports repeated tunnel
rejections, the host asks the relay for a replacement, at most once every two
minutes. The relay
provisions under the same allocation, so the hostname and DNS record survive
and clients keep their bindings. Every mutation on an allocation bumps its
`generation`, and deletion locks the row at the generation it claimed, so a
host that reconnects mid-sweep wins.

<!-- bottega: On a full account a computer takes the place of another one in two steps. -->

## A full account switches remote control in two steps

When the account's limit is reached, the user can switch remote control from
another computer to this one. The other computer must stay usable until this
one can be reached, so the relay does not turn it off when it writes the new
link. The client prepares a swap and links with its request id, the relay keeps
the new computer unusable, and the new computer confirms. Only the confirmation
turns the other computer off.

Other requests arrive in the middle of a swap: a relink of either computer, a
turn-off, a second prepare, a late request with an old id. The swap holds
because of a few rules, and each rule is enforced in one place.

- **One pending swap per account.** Prepare answers the same id for the same
  two computers and refuses every other pair. A partial unique index on the
  swap table says the same. An expired swap is withdrawn before the next one
  is recorded.
- **A link is admitted when it commits, not only before it provisions.**
  Provisioning runs without the account lock, so the transaction that writes a
  link that turns a computer on takes the lock and decides again
  (`commitLink` in the relay module). A link that names its swap needs that
  swap live, and then the two computers hold one place. Any other link needs a
  place of its own, unless the computer is on already. At the commit, what the
  attempt provisioned a moment ago is not a place the computer held, and the
  allocation must still be exactly as that provisioning left it.
- **A named swap must be this computer's live swap.** A request that names any
  other id is refused before it changes anything, and again at its commit.
- **The link rows are locked before a swap is decided.** Confirm, cancel and
  expiry run under the account lock and lock the link rows of both computers.
  An ordinary turn-off or unlink writes those rows, so it waits: one that
  commits first makes the confirmation refuse, and one that arrives later
  applies after it. The confirmation needs the link that was made for the
  swap; the swap row remembers the credential that link issued, which only a
  new link replaces. It also checks the
  account's capacity again, because the replaced computer's link can read "on"
  a moment after its tunnel went and another computer took the place.
- **A withdrawal is one transaction.** It removes the swap and turns the new
  computer's link off together, so the computer is never usable unconfirmed.
  A link without a tunnel of that computer is such a withdrawal: its own
  transaction does both, and the tunnel is released after it.
- **A confirmed swap answers again.** While its record is kept, a repeated
  confirmation gets the stored success and changes nothing.
- **One teardown, and it never deletes a tunnel in use.** A turn-off, a
  withdrawn swap, a link refused at its commit, the release of a link without
  a tunnel and the leftover of a computer without a link all use
  `removeTunnelNobodyUses`. It takes the deprovision claim under the account
  lock, together with the read of the link, and never while the computer's
  committed link is on. With the allocation check at the commit, a teardown
  and a link commit cannot cross.
- **No link removes a tunnel before its own commit.** A link without a tunnel
  releases the tunnel its computer had after its transaction. One teardown
  must stay early: a computer without a link may have a leftover tunnel, and
  provisioning would adopt it by name with its old connector. That teardown
  runs only for a request that its commit would not refuse, checked under the
  account lock in the transaction that takes the claim.
- **"Not usable yet" is read with the link.** A connection, a status request,
  a held webhook and the account's listing read the link and its unconfirmed
  swap in one statement (`remoteControlSwapPlaces.ts`). The sign-in reservation
  uses the same condition, so a computer that waits for its confirmation does
  not count as on.

The computer keeps the request id with its link: it is stored or cleared in
the locked update that installs the link, before the tunnel's config, and an
unlink clears it. The confirmation is bound to that link and stops when the
stored id or credential changes. Before every confirmation request its own
public address must answer through the tunnel, with the reachability check
that the server already runs.

The client keeps a pending switch outside the Settings screen. Its deadline is
absolute, from the moment the relay recorded the swap, also while the link
request runs. From the moment the user chooses the switch the screen is ahead
of the relay on purpose: this computer's row reads on with "Your devices can
use this computer in a few seconds.", not dimmed and not answering a click,
and the replaced computer reads "Remote control is off" in map, list and card.
A failure puts both computers back. The truth does not change: the other
computer really stays on until this one is confirmed. A switch ends as
switched when the account's listing shows this computer with its tunnel,
whatever else was heard, and the row is done then.
It ends otherwise only on an answer of the relay: a cancel that fails is asked
again. When nothing establishes the outcome within a minute after the
deadline, the row is freed with one notice, and the switch is watched on in
the background.

See the [relay module](../../infra/relay/src/bottega/remoteControlSwaps.ts), the
[host module](../../apps/server/src/bottega/remoteControlSwap.ts) and the
[client module](../../apps/web/src/bottega/access/remoteControlSwitch.ts).

## A plan decides how many computers are on

Bottega Connect can bill. The account's entitlement (trial, plan, end date) lives
in Bottega's billing service, a separate private service. The relay asks it and
keeps no record of orders. Billing is off unless the relay's configuration turns
it on ([setup](../operations/connect-setup.md#billing)). With billing off the
capacity check runs the upstream code unchanged: the tunnel cap of three, counted
by allocations. Nothing asks the billing service and no billing row is written.

With billing on, these rules hold, and each is enforced in one place.

- **The plan decides instead of the tunnel cap.** `withCapacity` hands the
  whole decision to the billing module, which has its own count and its own
  transaction. An account whose trial or plan has ended is refused with
  `plan_expired`, a full one with `plan_full` and the computers that were
  counted. A swap and a link's commit ask the same function
  (`placeRefusal`), so a full plan is "full" for "switch to this computer".
- **On means the link is on.** A computer holds a place while its committed
  link has a tunnel, also after the reaper released its idle tunnel: a
  computer that sleeps is still on. The upstream count is by allocation, and
  there a sleeping computer loses its place to the next one. A valid sign-in
  reservation of another computer holds a place too. The two computers of an
  unconfirmed swap hold one place, as with billing off.
- **Expired is checked before the place a computer holds.** A computer that is
  on relinks without a question when the account is full. It does not when
  the plan has ended. The link checks this again at its commit, with the plan
  as it is after provisioning.
- **No request to the billing service runs inside a transaction.** The account
  lock is a transaction lock, and a request can take 5 seconds. Every caller
  reads the plan before it opens its transaction (`withPlan`): the capacity
  check before provisioning, the link before its commit, swap prepare, swap
  confirm, and the teardown of a leftover tunnel. The decision under the lock
  only reads what was passed in. The story suite fails when the fake billing
  service is called from inside a transaction.
- **The lock decides only with a reading that is still current.** The answer
  is kept for 60 seconds at most and never past the moment it changes by time
  alone, and an expired answer is never kept. A reading is still taken before
  the lock, so the decision under the lock checks it first: its version is
  not below the highest version the cache row heard of, and the time is
  before its next change. When either fails, nothing is decided, neither a
  refusal nor a place: the decision leaves its transaction, the caller asks
  the service without the cache, takes the lock again and decides again. So a
  plan that ended, or a notice that arrived, while a request waited for the
  lock does not turn a computer on.
- **A plan refuses only on a question that started after the refusal first
  showed.** When the decision would refuse with `plan_expired` or
  `plan_full`, it leaves its transaction and the caller asks the service
  again, also when the first reading was not from the cache. So a user who
  paid a moment ago is not refused. One request asks again twice at most, for
  both rules together; after that it decides as without a plan.
- **The cache is a table, and it knows versions.** Worker isolates share
  nothing, and the billing service tells the relay once when an account
  changes (`POST /v1/internal/billing/account-changed`), so the answer is a
  row. The row keeps the highest version the relay heard of, also with no
  answer: a notice for an account without a row makes one. An answer with a
  lower version is neither kept nor used. The relay asks again, twice at
  most, and then has no plan for the request.
- **Without a plan the relay's own limit decides.** When the service does not
  answer in 5 seconds, answers an error or something the relay cannot read,
  the relay has no plan. It allows three computers and refuses a fourth with
  the tunnel limit's own answer, never with `plan_full` or `plan_expired`.
  A Worker instance that got no answer does not ask again for 10 seconds, so
  a service that hangs does not cost every request its 5 seconds. The plan
  endpoints answer an error then, not "off": "off" tells a client to hide
  plans.
- **The trial starts with the first turn-on, and the link does not wait for
  it.** The transaction that writes an account's first link with a tunnel
  records the time. A reservation, a link without a tunnel and a link that
  rolls back record nothing. The report to the billing service is a job on
  the tunnel release queue, where the relay puts its other work that follows
  a response. The cron reports every start the service has not accepted, with
  the recorded time; the service keeps the first start it is told.
- **A purchase is a signed link.** The relay never talks to the payment
  processor. It signs a link to the billing service that names the account,
  the offer and the computers the user chose, valid for 10 minutes, and checks
  first that those computers are the account's. The link to the checkout
  carries the account's email; the link to the orders carries none.
- **The billing service never keeps a deleted account.** The transaction that
  records a deletion removes the account's billing row and puts the account
  id in a retry table. From then on its trial start is not reported, and a
  cache write, a trial start and a change notice check the record in the
  statement that writes, so they write nothing. Only the cron tells the
  service, from the retry table, and not before 60 seconds after the record.
  A request takes 5 seconds at most, so a report that was on its way has
  ended by then, and the service's deletion removes what that report made.
  The relay's own deletion does not wait for any of this.
- **The cron does not stop for one account, and its two passes do not wait
  for each other.** The trial reports are one pass and the deletions are
  another, each with its own time budget. A report or a deletion that the
  service refuses for one account goes behind the other pending work of its
  pass. A request that gets no answer ends its pass only: reports that keep
  failing never keep a deletion from the service.
- **An ended plan refuses each request that would use a computer.** A device
  gets no credential to connect (`plan_expired`), also after the computer's
  tunnel is gone. A sign-in gets no reservation, so the account turns nothing
  on by itself. The account's phones get no agent activity; the relay still
  stores it. A plan the relay cannot read refuses none of these.
- **Each of these refusals follows the place decision's protocol.** The plan is
  read before any transaction. It decides only while the reading is still
  current (`readingIsCurrent`), and an end refuses only when a question that
  started after the end first showed confirmed it; else the plan is read
  again, twice at most, and then nothing is refused. The reservation checks
  the reading inside its locked decision. So a plan that ends, or a payment
  that arrives, while the plan is looked up decides the request. A
  reservation that closes anyway, because another computer is on or holds
  one, asks nobody.
- **The push check is where a push is sent.** The APNs and the FCM delivery
  ask it for each job, so a job that was queued before the end and the replay
  of a registration send nothing; the publish asks it too, to queue nothing.
  Only the job that ends a Live Activity passes, so a stale card leaves the
  phone.
  For this check alone a Worker instance remembers a confirmed end for 60
  seconds: a computer of an older version publishes each step, and each
  would ask the billing service. The memory is of one version of the plan.
  Each check reads the version the billing row heard of, and a newer one
  there, from a payment's notice, drops the memory: the next push asks the
  service and goes out.
- **The listing marks, it does not refuse.** Each computer that is on reads
  `remoteControlPaused` from one reading of the plan. An ended plan is never
  cached, so each listing of an ended account with a computer on asks the
  service.
- **One function answers for a computer, and the newer fact decides a pause.**
  `resolveEnvironmentAvailability` reads the connection and the account's
  listing and gives every screen the same answer. A working connection is
  "online" whatever a listing says. Else the listing's mark and a connection
  that the relay refused with `plan_expired` (failure cause
  `remote_control_paused`) each carry a time, the listing the time its
  request was sent, and the newer one decides between "paused" and not. A
  listing that is newer than the refusal and has no mark ends the pause.
- **The plan refusal ends an attempt of a relay-only computer.** A route that
  the client learned through the relay can fail for an ordinary reason in
  the same attempt; the refusal still wins, and the connection is blocked. A
  computer with a route of its own (direct or SSH) keeps retrying on it.
  Nothing tries a blocked connection again, so `retryUnpausedEnvironments`
  does once when a newer listing has no mark, also for a computer that is
  asleep: the connection then follows its normal course.
- **The phone looks for the end of a pause, and sells nothing.** While an
  explanation of a pause is visible on the focused screen and the app is in
  the foreground, the phone sends the wakeup `account-recheck`: at once, and
  each minute. Discovery lists at once for it, outside the cooldown of a
  focused window, and keeps its list when nothing changed; a changed mark
  replaces the listing. A full refresh would empty the list on screen each
  minute. An ask of the last 5 seconds also answers an explanation that
  appears again, so a listing and a refusal that disagree for a moment do
  not make the phone ask as fast as the network answers. The phone shows no
  price and no way to buy, and a test reads the strings and the link targets
  of its Connect screens for them in every language.
- **Web and the desktop relist in two more cases, only while the window is
  visible.** A listing where a computer has a tunnel whose allocation the
  relay still answers `managed_endpoint_allocation_not_ready` lists again
  after 3 seconds, until the computer reads online or 2 minutes have passed
  since it first read as not-ready; a computer out of its 2 minutes does not
  start them again when an unchanged listing republishes. And the recovery
  watch lists every 10 seconds for the first 2 minutes, then every 60,
  because the computer's return is the one change nobody can see coming.
  Three screens ask: a displayed thread with the composer's bar (off,
  paused or connecting), a displayed thread whose connection only a new
  listing brings back, and the Connect page while the host of a computer on
  it refuses this device. The second case is a refusal of the host, or a
  tunnel that is still not up after the connecting bar ended: such a
  connection stays blocked until a listing reads the computer online. Both send
  the same `account-recheck` wakeup as the phone
  ([connectRelisting.ts](../../apps/web/src/bottega/connect/connectRelisting.ts)).
  A client hears nothing when its own computer's remote control is turned
  off elsewhere: the link state is an answer of the Connect page's own
  request, and no channel of the always-on connection carries it, so the
  computer reads off at the next wakeup's listing.
- **Off, then ended, then full, the same for both recovery requests.** A
  computer that asks for its tunnel reads `remote_control_off` first: a
  computer that was turned off does not wait for a plan. Then the place
  decision runs, the one of a link: `plan_expired`, then `plan_full`. The
  registration runs it before it asks Cloudflare, with the pending swap of
  its computer, so the new computer of a swap registers before it confirms.
  A known limit: until that swap is confirmed, the same computer's recovery
  answers `plan_full`, because a recovery names no swap.
  The recovery runs it before provisioning and once more after it, because
  the plan can end while the tunnel is made; a refusal then releases the
  tunnel this attempt made, pinned to that tunnel, and keeps one that is
  connected. A computer that is on holds its place under a smaller plan:
  which computers that plan keeps is the cron's decision.
- **The relay says when a refused computer asks again.** A refusal of a
  recovery carries `retryAt`: 5 minutes while the plan ended less than 7
  days ago, 1 hour up to 30 days, 1 day after that, and 5 minutes for a full
  plan. The relay decides, so a change needs no release of the app. A
  refusal of a link or of a credential carries none: a person asked.
- **A purchase makes its computer ask fast.** A purchase link that names the
  computer it was started on records that computer and the time. For 30
  minutes a refusal to that computer says 10 seconds; each computer has its
  own half hour. The cron's prune removes a start that is older, and all go
  with the account's deletion, in the same statements as its billing row.
- **A computer is told when to read its plan again, by one rule.** The link's
  answer, both answers of the recovery and the computer's plan carry
  `planNextCheckAt`, also for a computer whose remote control is off: the
  end of the trial or of the paid plan. With billing off it is the planned
  start of billing plus a delay of up to 10 minutes that the relay derives
  from the computer's id, so the computers do not all ask at once and one
  computer reads the same time in every answer. An account's first link
  carries none: its trial starts after the response.

Known limits of these requests, each covered elsewhere:

- A device that connects waits one second for the billing service, which may
  take five. Without an answer it gets its credential. Once the service said
  that the plan ended, the confirmation is waited for.
- A plan that ends in the seconds while the computer makes a credential, or
  that the billing service reports late, is not caught by that request: the
  computer's own pause and the cron, within five minutes, end what the
  credential opened.
- A plan that ends in the seconds after a recovery's second check, while its
  record is written, is not caught by that request either: the same two
  cover it.
- A swap that expires while the registration waits for the account lock
  still counts for that registration, which answers `ready`; the next
  recovery answers `plan_full`.
- A tunnel whose release failed after a refused recovery stays until the
  cron's sweep of an ended account's tunnels removes it; no computer was
  given its token.

What the relay does by itself when a plan ends or shrinks is the next section.
What a computer does by itself when it hears of the end is the section after it.

See the [relay module](../../infra/relay/src/bottega/billing/Billing.ts) and its
[stories](../../infra/relay/stories/Billing.story.ts), and for the requests of
an ended plan [planRequests.ts](../../infra/relay/src/bottega/billing/planRequests.ts),
[planRecovery.ts](../../infra/relay/src/bottega/billing/planRecovery.ts)
and [their stories](../../infra/relay/stories/BillingRequests.story.ts).

## The relay acts when a plan ends or shrinks

A computer that runs an old version, or changed code, does not stop by itself
when its account's plan ends. So the relay's five-minute cron has a plan pass.
It runs only with billing on. Most of its rules are about one risk: the pass
looks, and something changes before it acts.

- **Batch by batch, from a cursor.** The pass takes the accounts that have a
  linked computer 100 at a time, in the order of their ids. It reads the
  plans of one batch in one request, acts on the accounts of that batch whose
  plan asks for a change, and moves its cursor behind the batch. While it
  works on one account, the cursor stays before that account. So a run that
  runs out of time, or stops, is continued by the next run with the account
  it was at, never with the round, and every account is reached. One round
  ends at the cursor it began at, and then the cursor is removed.
- **A read that fails stops the run, and a stop is final.** When a batch, or a
  question about one account, gets no answer from the billing service, the
  run stops there: nothing more is changed, also no sweep and no notices.
  What was done for earlier accounts stands, because each was confirmed by
  its own question. A question the service refuses for one account skips that
  account. A Cloudflare rate limit stops the run in the same way, wherever
  it shows. The stop is recorded before it is raised, and nothing is written
  after it, so a part whose time runs out cannot hide it.
- **No account is changed from the batch answer alone.** Before each removal
  and before each turn-off the pass asks the service about that account
  alone, without the cache and outside any transaction, and decides from
  that answer. What is slow comes before it: telling a computer, and asking
  Cloudflare for connection states. When the answer no longer agrees with the
  batch (the account paid, or its plan ended), the account waits for the next
  run.
- **Every target is pinned when it is chosen.** An allocation is pinned by its
  generation and `updatedAt`, a link by its `updatedAt`. `release` and
  `deprovision` take the pin, and a claim that finds it moved removes
  nothing: a relink or a provisioning since then keeps its tunnel, and the
  next run chooses again.
- **An expired account loses its tunnels, not its links.** Each computer is
  told through its tunnel to check its state. Then the tunnel is
  disconnected and deleted. The hostname and the DNS record stay. The link
  stays on, because "on" is the user's choice: a computer that is paused
  comes back by itself after a payment, and one the user turned off does
  not. The tunnels are found by allocation, so the tunnel of a link that is
  off goes too.
- **A day later the allocation goes.** 24 hours after the plan ended, the pass
  withdraws the account's allocations with their DNS records, and the links
  stay on.
- **A paused computer comes back by its own recovery.** Until the account
  pays, the recovery of a computer the pass paused answers `plan_expired`
  with `retryAt`, and the listing marks the computer `remoteControlPaused`:
  the mark reads the link and the plan, not the allocation. After a payment
  the recovery makes a new tunnel at the address that the devices know,
  because the hostname is derived from the computer. Within the day it uses
  the DNS record that was kept, and later it makes a new record.
- **A smaller plan turns the other computers off, one by one.** When an
  account that is not expired has more computers on than its plan allows,
  each of the others is turned off as a user turns one off from another
  computer: the link is committed off, the computer is told, and the
  teardown is queued, before the next one is decided. The computer that
  ranks last goes first, so the better ones are still on when the user
  changes something meanwhile. An expired account is never in this step:
  its limit is 0, and every computer's choice is kept.
- **Which computers stay.** First the plan's candidates that are on, in the
  plan's order: the computer the user chose when buying, then, for a plan
  bought after the last one ended, the computer it was bought on. Then the
  most recently online: a tunnel that is connected before one that is not,
  then the later time, then the smaller environment id. Cloudflare is always
  asked for these states. For a computer it cannot answer for, the link's
  `updatedAt` at the look is the time.
- **Nothing is turned off while a sign-in or a switch is under way.** While an
  account has a valid sign-in reservation or a pending switch, the pass
  leaves all its computers on. Both end within 15 minutes and say then who
  is on, and a later run decides. A reserved computer that finds the plan
  full joins without remote control.
- **One look decides, under the account lock.** The link rows are locked as
  they are read, and the turn-off commit of every caller takes the account
  lock (`commitRemoteControlOff`), so a user's turn-off waits for the
  decision or comes before it. The commit takes its time under the lock: a
  provisioning that waited for the lock wrote its allocation earlier, so the
  link reads as withdrawn after it and the place is free at once. A computer that was on in the look keeps the
  state Cloudflare gave, whatever was written to its link since: a
  preference write does not make a computer the newest. A computer that was
  not on in the look and is on now is the user's newest action and stays
  first. When a computer of the look went off by another hand, the look no
  longer says who stays: the pass leaves the transaction and looks at the
  account again, twice at most. The last read before the decision checks
  that the plan is still current (`readingIsCurrent`, the rule a link's
  commit uses), and the write follows it in the same transaction.
- **Leftovers are swept.** An allocation whose link is off, revoked or was
  never made, and that nothing wrote for 10 minutes, is removed in every
  account, ended or not, through `removeTunnelNobodyUses`, which refuses
  while the committed link is on. A link that is being made writes its
  allocation within seconds, and the queue's retries of a teardown have ended
  after 10 minutes. This finishes a turn-off whose teardown the queue gave up
  or a run that was cut off never queued. The sweep takes its allocations in
  random order.
- **A computer is told until it reads.** A computer asks for its plan only at
  the time the relay gave it. When the service accepts a trial's start, from
  the queue or from the cron, the computers that are on were answered before
  the trial existed, so each gets a row. Each pass tells the waiting
  computers that have a tunnel, the one told longest ago first, 500 in a
  run. The plan endpoint removes the row when the computer reads.

One limit is known. A payment that the relay hears of in the instant between
the pass's last question and the provider's claim of the allocation can cost
that account its tunnel once; the computer asks for a new one by itself,
because its plan is paid. The provider's own `release` and `deprovision` call
Cloudflare inside the transaction that locks the allocation row, and the pass
uses them as they are.

See the [pass](../../infra/relay/src/bottega/billing/cron.ts) and its
[stories](../../infra/relay/stories/BillingCron.story.ts).

<!-- bottega: A computer pauses remote control by itself when its account's plan ends. -->

## A computer pauses itself when its plan ends

Remote control of a computer has three states, which the computer stores:
on, off, and paused. Paused means that the user's choice is still "on" and the
account's plan has ended. The relay decides that; the computer only keeps the
answer ([state](../../apps/server/src/bottega/remoteControl.ts),
[requests](../../apps/server/src/bottega/connectPlan.ts),
[timers](../../apps/server/src/bottega/connectPlanTimers.ts)).

- **The paused mark is the truth, and a pause can be finished later.** A pause
  writes `cloud-remote-control-paused` first. Then it stops the connector,
  removes the tunnel config and revokes Connect access as a turn-off does. The
  link, the credential, the account and the CLI's "managed" wish stay. While
  the mark is set the computer is paused, whatever else it stores: the three
  entrances that issue, exchange and renew Connect access refuse, no connector
  starts from a tunnel config that is still there, and the next start, the
  next registration and the next pause finish what a server that stopped
  half-way left. A new link removes the mark.
- **The mark is not the revoked mark, and it wins beside one.** A revoked mark
  means that the relay no longer accepts the link, and the user links again. A
  paused computer keeps a valid link. With both marks, as after a 401 to a
  paused computer, the start still finishes the pause's cleanup and starts no
  tunnel that was left; the computer reads "off", because a rejected link
  does not come back by itself, and it asks the relay for nothing. Only a
  refusal by the plan, which is an answer for the link, removes a revoked
  mark; the cleanup at a start does not.
- **An ended plan pauses; a plan without a place only waits.** `plan_expired`
  pauses, from the plan read, the recovery registration, the tunnel recovery
  and the start-up link. `plan_full` takes nothing from a computer that holds
  a tunnel: it keeps the tunnel, its sessions and a switch that can still
  confirm, because a recovery names no swap and reads "full" until the switch
  is confirmed. A computer without a tunnel has nothing to keep and waits as a
  paused one does. Both ask again at the relay's `retryAt`.
  `remote_control_off` turns off. A relay that cannot be asked changes
  nothing: the computer keeps its state and asks again.
- **The user's choice wins over the plan.** A turn-off of a paused computer
  makes it off, also when no sign-in can tell the relay
  (`POST /api/connect/remote-control/turn-off-paused`): the choice is
  withdrawn on the computer, and it asks for its tunnel no more. A stored wish
  for a link without a tunnel is read before a paused computer asks for its
  tunnel and before a tunnel that came back is installed, and it wins; the
  ordinary tunnel recovery reads it too before it installs. A turn-on that
  waits for the tunnel of a paused computer makes no link when the wait ends
  without a tunnel: a turn-off that came meanwhile is the later choice. The
  command line reports a turn-off only when the computer stores "off" and no
  tunnel config; a rejected link that kept its tunnel config is not one.
- **Everything asynchronous belongs to one link generation.** The generation
  is the credential and a count that moves on every link, turn-off, pause and
  resume; an unlink takes the credential. A plan answer, a recovery answer and
  a timer carry the generation they were started for, and do nothing once it
  has moved: no state changes, no timer changes, no tunnel is installed. So a
  request for the tunnel that is on its way when the user turns the computer
  off installs nothing afterwards. This holds for the ordinary tunnel recovery
  as well: it checks the generation it started with right before it installs.
  A late 401 marks the link revoked only while the credential and the
  generation are still the ones that were sent. A request for the tunnel
  belongs to its generation too: the retry of a link that replaced another
  starts its own request and never joins the old one, which could not arm the
  new link's timer. The count is in memory: nothing asynchronous outlives the
  server.
- **Two locks, and neither is taken twice.** The start-up link holds the
  link-state lock when the relay refuses it, so it calls the pause's locked
  core; every other caller takes the lock around it. One plan read runs at a
  time. When its answer says "off" for a computer that is on, it runs the
  state check that registers the tunnel, not the sync: the sync reads the plan
  of a computer that was paused meanwhile, and would wait for the read it
  runs in.
- **A pause whose cleanup fails is still a pause.** The mark is written first.
  When the stop of the connector, a removal or the revocation fails after it,
  the retry timer is armed all the same, and the next start or registration
  finishes the cleanup.
- **The computer asks at these moments, and at no interval.** At its start;
  once after each link and after each return from a pause; at the
  `planNextCheckAt` of a plan answer, with one timer that every plan answer
  replaces; when the relay's check-state notice arrives; when its connector
  reports a lost connection or asks for a recovery; and when a client calls
  `POST /api/connect/plan/check`. The last three share one read per
  10 seconds. A read without an answer is asked again after a minute, and only
  a plan answer ends that retry.
- **What the computer knows about billing is per link: unknown, on, or off.**
  The first plan answer after a link says which. While it is unknown or on,
  the relay's notices, the connector's reports and the clients read the plan.
  Once the relay said that billing is off, or has no plan endpoint (404), they
  ask nothing more for that link; a notice still runs the state check. The
  knowledge starts again with the next link generation, and when the relay
  answers a registration, a link or a recovery with a `planNextCheckAt` that
  is not null: a plan matters now. That field is used for nothing else; the
  time of the next read comes from plan answers only. The time that a relay
  without billing named for the start of billing still reads.
- **A paused computer asks for its tunnel with its own credential.** It makes
  no link: at its start the link of the CLI's wish is skipped. Its request runs
  through the tunnel recovery, so one request runs at a time. It does not wait
  for the recovery's cool-down, and a request that leaves it paused does not
  count toward it. The request never fails inside the recovery, so the lock is
  held for one request: the wait for `retryAt` is a timer outside the lock
  (never sooner than 10 seconds, never later than 24 hours, 5 minutes without
  a time), and a relay that cannot be asked is asked again after a minute.
  "Try now" ends the timer and asks at once; while a request runs it starts no
  other. The ordinary recovery of a connector keeps its cool-down and its
  back-off.
- **A sync does not undo a pause it caused.** A foreground sync whose own
  registration heard the refusal leaves the computer paused with the relay's
  time. Only a computer that was paused before the sync reads its plan in it:
  the answer says whether it is off, still paused, or may ask for its tunnel.
- **A paused computer publishes no agent activity, and does not say that it
  does.** The descriptor's capability is false while the mark is set, and the
  stored preference stays. It publishes again when its tunnel is back.

Two limits. The times are the relay's, compared with the computer's clock: a
computer whose clock is ahead asks early, every minute for `planNextCheckAt`
and every 10 seconds for `retryAt`, until the relay's clock arrives. A
computer that never reaches the relay does not learn that its plan ended;
the relay then refuses the credentials that devices need to connect, and its
plan pass takes the tunnel.

## The clients show the plan and start a purchase

The desktop and web client read the plan from one source, so the Connect page
and the settings sidebar say the same
([plan state](../../packages/client-runtime/src/bottega/connectPlanWatch.ts)),
and every purchase goes through one flow
([purchase flow](../../packages/client-runtime/src/bottega/connectPurchaseFlow.ts)).
One [store](../../packages/client-runtime/src/bottega/connectPlanStore.ts) holds
both with the decision whether the relay bills.
These rules span the client, the relay and the website:

- **"Off" shows nothing, and ends the questions.** While the relay answers
  `billing: "off"`, the client has no plan line, button, notice, dialog,
  price or search entry. Off is the relay's configuration, not an account's.
  The answer holds for one hour: billing can have been switched on meanwhile,
  so after it the next moment that would ask anyway asks again — a screen
  that shows the plan opens or the window returns to it — and a paused
  computer lifts what is left of the hour, because "paused" proves that the
  relay bills. Nothing asks by a timer, and a late answer of a request that
  was sent before the "off" does not turn billing on again. A request without an answer is not "off":
  the client keeps what it shows. The sign-in page cannot ask about an account, so it
  names the trial only where the relay's last answer on that client said
  that it bills.
- **"Paused" is said only where the relay pauses.** The notice of an ended
  plan says that remote control is paused and comes back by itself after a
  purchase. The relay's plan pass does both (the section above), and the
  notice shows only while the relay bills, so the wording is not shown where
  computers do not pause.
- **"Paused" for this computer is the computer's word.** The client reads
  on, off or paused from `remoteControl` in the computer's link state
  ([reading](../../apps/web/src/bottega/access/remoteControlState.ts)). A
  server that reports that field knows plans: its row follows it alone, so a
  computer that says "on" under an ended plan reads on, and the notice at the
  top of the page says why nothing reaches it. A server without the field
  reads from its tunnel, its row says "paused" from the plan, and it gets none
  of the plan's requests. A paused computer is on by the user's choice, so
  its switch shows "on" and cannot move.
- **What the switch shows and what devices reach are two answers.** The
  switch follows the operation the user asked for until the computer has
  caught up. Devices never reach a computer that says "paused": not over a
  tunnel config that a stopped server left, and not while a turn-on is in
  progress. The device map, the sidebar's count and the gate of "Use Bottega
  in another app" read that second answer from the same source.
- **A turn-off has two facts, and each reader takes its own.** The relay's
  answer is its word that the computer is off there: it turned it off now, or
  it was off already ("not linked" is no failure); only a lost answer says
  nothing. This computer is off only when its own state reads "off". The
  switch reports the second fact. A purchase that turns computers off
  continues on the first, for each computer: a computer that is off only by
  its own word still counts in the plan
  ([sequence](../../apps/web/src/bottega/access/remoteControlTurnOff.ts)).
- **A turn-off of a paused computer never depends on the relay.** When the
  sign-in gives no token, the relay gives no answer, or the computer still
  says "paused" after its sync, the client calls `turn-off-paused`: the
  computer would otherwise come back by itself. That needs the permission to
  change the computer's Connect state, not the one to link it, so a client
  that cannot turn the computer on can still turn it off.
- **A turn-on that meets an ended plan is an answer, not an error.** A paused
  computer makes no link: the client calls the computer's own turn-on, which
  asks for the tunnel and answers "paused" or "on". Any other computer links,
  and the relay's `plan_expired` is the truth: the control then says that
  remote control is still paused, with the way to the plans, and shows no
  error. For a server that knows plans the client first reads the plan again
  when its last answer said "ended", only to save that link.
- **The client tells its computer when the plan may have changed.** A paused
  computer asks the relay at the relay's pace, up to a day. The client calls
  `POST /api/connect/plan/check` on its own computer when the plan's version
  or status changes, right after the relay made a purchase link, and when the
  buyer returns with a purchase that waits or is recorded. It also calls once
  when the Connect page opens, and when the window returns, while the
  computer is paused or the plan has ended; the window's return reads the
  plan first, so one change sends one call. A paused computer comes back at
  once when the user opens Bottega on it, wherever the user looks: a piece
  that is always mounted calls while the computer's own link state reads
  "paused", when the app starts or learns of the pause and each time the
  window returns, without reading the account's plan
  ([piece](../../apps/web/src/bottega/connect/PausedHostPlanCheck.tsx)). It
  sends at most one call in 10
  seconds: a change inside them is sent once at their end, because a payment
  can land right after a check, and a screen inside them is not sent. A
  change sends none once the relay said that it does not bill — but a screen
  that asks may send then, because with billing off its "due" means the
  computer is paused, and the computer comes back sooner when it asks now —
  and none goes to a server
  that does not report `remoteControl`
  ([check](../../packages/client-runtime/src/bottega/hostPlanCheck.ts)).
- **What the client starts for a paused computer belongs to its sign-in.** A
  check that waits, a turn-on that waits for the plan, and the refusal a
  turn-on left are dropped when the sign-in changes, also to the same
  account: none of them reaches the next one.
- **A purchase has one owner.** The flow belongs to the sign-in that started
  it; a sign-out and a sign-in of the same account end it too. Before each
  turn-off, before the link request and before the page opens it checks that
  the sign-in is the same, that the relay still bills, and that no payment
  of the account began to wait. One purchase runs at a time in a window. Two
  windows of one account can each open a checkout: a recorded purchase never
  blocks another.
- **Every click that can end in a checkout takes the browser page first.**
  A browser opens a tab only inside a click, so "Buy", "Renew", "Upgrade" and
  "Continue to payment" each take one before the first request, and the flow
  closes it when it stops or shows the keep step. No path opens a page later.
- **The purchase acts on the plan of now, and only on what the user saw.**
  The flow reads the plan and the account's computers again. A read without
  an answer stops it; an older answer is not the plan of now. The offer must
  still be in the plan at the amount and currency the user clicked, and the
  plan's version must still be the one the screen showed: a plan that moved
  stops the purchase before anything is turned off, and the link names that
  version as `seenVersion`, so a paid account does not get a second checkout.
  The keep step is shown again when confirming it would do more than it said: turn
  computers off now instead of at the new year, or turn off a computer that
  was not in its list.
- **A purchase that stops after a turn-off says which computers are off.**
  Only their own keyboards turn them on again. A computer that the relay
  took but whose own host did not confirm counts as off. When a turn-off
  fails without an answer about the relay's part, the plan of now decides,
  and without it the message says that the computer may be off.
- **The purchase names a computer only as a computer of the account.** The
  relay refuses a link that names any other computer, so the client sends
  this computer's id only when the listing that the flow reads at its start
  has it.
- **A waiting payment follows its purchase, not the account.** The account
  is "paid" before and after a renewal, and a payment in another window also
  changes the plan's version. So "confirming your payment" is kept by
  purchase id in the client's storage, which every window of the account
  reads. One client can wait for several purchases of the account; each is
  polled and ends on its own, and buying stays closed while any of them
  waits. The screens show the newest waiting one, else the newest held one.
  An accepted purchase ends when a plan read that started after the relay's
  "recorded" answer has succeeded: a read without an answer keeps it, and
  the next tick or the next window's return asks again. A purchase recorded
  with `outcome: "review"` gives no plan yet: it stays, and buying stays
  closed. When the plan's version moves — with two purchases, another one
  can have moved it — it is not dropped: its status is asked again, a check
  that still lasts keeps it at the new version, and any other answer settles
  it. The user can close the notice of the one that is shown.
- **The checkout returns through one link, and the link is not trusted.**
  The website's "purchase done" page opens
  `<app scheme>://connect/purchase?purchase=<id>&state=<state>`. The desktop
  app turns it into the Connect page's address with the same two values, and
  the web client reads them from that address directly
  ([contract](../../packages/shared/src/bottega/connectPurchaseReturn.ts)).
  Anyone can write such a link, so the client takes an id only in the
  billing service's form and a state only from its set, and asks the relay
  about the purchase before it shows anything: a purchase the relay does not
  hold for the account changes nothing. A return can belong to another
  account than the one that is signed in, so an id no purchase of this
  client claims is saved first and asked for each sign-in that bills: the
  relay's "unknown" keeps it for the account it belongs to, twelve answers
  lost in a row stop the asking until the next window's return or sign-in,
  and a day after it arrived the record drops it. Nothing of it shows before
  the relay confirmed that it is this account's. The id is checked whatever
  the state says. No state with a purchase id is a paid purchase to ask about;
  `state=recorded` with an id reads the plan again; `link-expired`,
  `not-allowed` and `unavailable` mean that no checkout was opened, and may
  come without an id.

## A paid T3 Chat plan raises the tunnel cap

T3 Chat uses WorkOS, not Clerk, so the two accounts are linked by consent
rather than by a shared identity. The relay and T3 Chat share one secret
(`T3CHAT_LINK_SECRET` here, `T3CODE_LINK_SECRET` there). The relay signs a
short-lived token naming the Clerk user and email; the user confirms it while
signed in to T3 Chat, and T3 Chat stores the link. T3 Chat owns the link and the
plan, so the relay keeps no copy. It asks T3 Chat only when an account reaches
its normal cap for a new environment, and any failure keeps the normal cap.
An environment that already holds a counted slot restarts without asking, so a
downgrade or a T3 Chat outage only blocks new environments. A manual override
row replaces the default for new environments, and a T3 Chat plan does not
raise it
([limits](../../infra/relay/src/environments/ManagedTunnelLimits.ts)).

## The relay client follows the server's pin

The host runs `cloudflared` pinned by `CLOUDFLARED_VERSION` in
[`relayClient.ts`](../../packages/shared/src/relayClient.ts), and bumping it there
(version, URLs, and checksums) is the whole release step. A linked host that
starts a server with a new pin keeps its connector up on the newest older managed
release, installs the pinned one in the background, then starts a second
connector on it for the same tunnel. The old connector stops only after the new
one registers, so the swap never takes the host off the relay. If the new one
fails to spawn, the old one keeps serving and the install retries later. A host
with no relay client installs one first. A `cloudflared` on `PATH` or an explicit `T3CODE_CLOUDFLARED_PATH` is the
user's choice and is never replaced, since linking asks before downloading.

Once the pinned release registers a connection, managed releases older than the
pin are deleted except the newest of them. That one, and any newer release, can
belong to another server sharing the same T3 home, such as a rollback after a
failed update, which could not run again without it.

The version comes from running `cloudflared version`, not from the folder name.
Connectors from before `--no-autoupdate` replaced themselves in place, so a
managed folder can hold another release. Such a binary still runs as a fallback
while the pin installs. Every binary needs `CLOUDFLARED_MIN_VERSION`, the oldest
release that accepts every flag the connector is started with and rejects the
compromised eMudhra intermediates. No binary below it runs, even as a fallback,
so a host without an eligible one stays off the relay until it has one. Raise it
whenever a new flag or security fix needs it.

## OAuth traps

<!-- bottega: A named template has no authenticated login identifier. -->

Interactive clients request a fresh Clerk session token with the relay audience.
Only a verified session token carries the login ID used for revocation.
Keep the [named template](../operations/connect-setup.md#session-tokens-and-legacy-jwt-templates)
available for older clients. The headless CLI uses the same Clerk application
with a separate OAuth flow.
The CLI is a public OAuth client using PKCE and stores no client secret.

Loopback CLI authorization starts on the hosted `/connect` page so sign-in
completes before entering Clerk's authorize endpoint. Sending a signed-out
browser straight to that endpoint loses the authorize parameters during the
sign-in redirect. The [shared flow](../../packages/shared/src/connectAuth.ts)
preserves PKCE and state for the loopback callback.

SSH and headless sessions use Clerk's OAuth device authorization grant because
the browser cannot ordinarily reach a listener on the remote machine. The CLI
polls Clerk's token endpoint directly while the user approves a short code on
Clerk's hosted device page; the hosted app plays no part and there is no
redirect URI or PKCE. The grant must be enabled on the CLI OAuth application
or the device endpoint returns an error before any prompt is shown.
