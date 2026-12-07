# Release

> For the maintainer. This runbook replaces upstream's release workflow, which this repository does not have.

A release is a tag `vX.Y.Z` on a commit of `main`. The tag triggers `build-desktop.yml`, which builds macOS ARM64 (signed and notarized), Windows x64 (unsigned) and Linux x64, and then publishes one GitHub Release with the installers, `latest-mac.yml`, `latest.yml`, `latest-linux.yml` and the blockmaps. The version comes from the tag. The installed desktop app reads the release through electron-updater and updates itself.

## Before the release

Open an issue with the title `Release freeze vX.Y.Z` first. While it is open, the upstream sync lands nothing on `main` ([UPSTREAM.md](../../UPSTREAM.md#release-freeze)). Close it after the tag.

Run the main-flow scenarios, the manual scripts, and smoke-test what automation cannot reach, in a packaged app where noted. Each scenario runs alone with `pnpm --dir scripts exec e2e run scenarios/<name>.e2e.ts` or all together with `vp run scenarios`.

Main-flow scenarios:

- `pnpm --dir scripts exec e2e run scenarios/app-publish-and-open.e2e.ts` — an agent publishes an App and the user opens it beside a chat; a row written through the App survives a reload.
- `pnpm --dir scripts exec e2e run scenarios/base-record-and-view.e2e.ts` — the Base main flow: record and view.
- `pnpm --dir scripts exec e2e run scenarios/artifact-create-and-reopen.e2e.ts` — an artifact is created and reopened; everything except the streamed picture.

Manual scripts (never part of CI):

- `pnpm run test:acp` — real ACP agents answer in their threads; needs the agent binaries logged in.
- `pnpm tsx scripts/mobile-e2e.ts --m7` — the mobile acceptance check against a native build: pairing with a server lists and opens the project's Apps, and an App's writes reach the same project database the web client sees.

Check by hand, grouped by product.

Apps:

- In a packaged app with a second paired device or host: an App beside a remote chat loads and writes through that same environment.
- With two paired computers: the controlling machine edits a remote Base cell and the write lands in the host's project database; a remote App insert reaches the host within seconds; unsigned App and SDK routes on the remote host answer 401.
- Sharing & access on two real hosts: the first-connection guide walks a real pairing end to end; disconnecting the last device returns the page to setup; a linked host shows its account state in a signed-out browser.
- With two Bottega processes against the same project folder: both publish the same App at once and the versions come out consecutive, with no lost or corrupted snapshot.
- The App check tool end to end: an agent authors an App, the check opens it in its own browser, drives its entry action, and returns findings (failed actions, navigation attempts, schema mismatches) with inspectable images.
- Reload an App document on a hash route: the App reconnects to the host and keeps working. Let a resource grant expire, then reload: the host retries once and the App loads.
- A successful SDK call sends no error report to the server; a failing one appears in the App's error history once, not per repetition.

Base:

- No packaged-app-only checks are known yet; the scenario covers the main flow.

Open Artifact:

- An opened artifact paints its content in the surface (streamed preview); the scenario harness gets no stream frame, so check this by opening an artifact in the packaged app or a real dev server.
- A PDF dropped into a project renders in the document view with its pages and text.
- Design artifacts end to end (needs the daemon and a browser): create a design, save a PNG export, take and release control of the preview through the panel menu.
- With two paired clients or a tunnel: a read-only client views the same design; an owner comment goes through the preview tunnel; feedback from two clients reaches the agent once each, in order.
- Daemon lifecycle (two processes): the daemon stops with the Bottega server; after a hard stop the lock is released and a design opens again; feedback queued while the daemon was down retries in order after its restart.
- Ask Agent on a native tab: a note sent with a selected shape reaches the agent once, with the shape.

Chat and composer:

- In a real client: a sketch drawn in the composer survives a save and a reload of the draft with its editable source, and discarding changes keeps the last saved sketch. The permission slider previews each mode while dragged and applies the stop where it is released; a release outside the track cancels.
- Background work with real processes and ports: the first Stop reports its failure in the thread without killing the process when the terminal lookup fails; the retry resolves the command's process and closes only its listening ports; a second client watching the same thread clears the command without interrupting the thread. Three concurrent background commands share the composer with independent notices. Stopping earlier background commands preserves a foreground question waiting on the agent.
- Browser control (streamed preview — the scenario harness gets no stream frame): the streamed Browser halo follows the agent's preview; the corner button opens the same preview in the right panel; Take control hands the page to the user and Release returns it to the agent; stopping an agent blocked at a page dialog interrupts the action and hands the page back.

Appearance:

- In the Appearance picker with real network: a recommended font downloads on demand and renders its preview; a failed download can be retried; offline, a previously downloaded font is restored from the cache and still renders.

Desktop:

- In the packaged desktop app, secrets are stored in the OS keychain and survive a restart; a missing keychain entry is reported, not crashed on.

Packaged CLI install (macOS archive or npm tarball):

- Install Bottega from the release archive into a home that already has a same-version T3 installation and launch agent: the install lands in the default Bottega home alongside T3, `service status` reports Bottega not installed with only the T3 service present, the T3 launch agent stays intact, and the CLI refuses an update without a configured release source. With the npm tarball: the generated `bottega` command installs and runs offline.

## Managed tunnel cleanup rollout

Before each release, check the Cloudflare tunnel inventory. For a production tunnel
named `t3coderelay-managedendpoint-prod-<16 lowercase hex digits>` that has been Down for more than eight days,
confirm that the relay has no allocation for it and recheck its status before deleting
it. Check tunnels outside production against their owning stages. Keep
`RELAY_TUNNEL_CLEANUP_MODE=enabled` in personal stage environments and destroy the
stage when testing ends. Compare the tunnel zone's `prod-` DNS record count with
the number of linked computers, including offline computers.

The five-minute sweep releases registered tunnels after five minutes Down or one
hour Inactive. Production gives hosts that never registered recovery seven days.
To pause either policy, set its workflow value to `"off"`
(`RELAY_TUNNEL_CLEANUP_MODE` or `RELAY_LEGACY_TUNNEL_CLEANUP_MODE`). Run **Bottega
Relay** on `main`, review the plan, then run it with **apply**. The workflow checks
that the deployed `/health` returns HTTP 200 and reports `ok: true`.

For a tunnel zone move with unrelated changes in the full stack plan, choose
**connect-settings**. Set the repository variable `CONNECT_RUNTIME_TOKEN_NAME`
to the exact account-owned token used by the production relay. Run the preview
while computers are connected. After reviewing it, sign out on the computers
and confirm their sign-out when applying the same commit with the preview fingerprint. The workflow stages
the existing Worker code with the new Connect settings, moves the runtime DNS
grant to the new zone, and verifies traffic and health. A failed health check
restores the previous version and DNS grant. Keep the computers signed out if a write is unconfirmed.
A retry can verify a serving candidate with the target grant, or finish a marked rollback once
the original version is serving. When a retry cannot advance, check the deployment log, Cloudflare
audit log, active version and token scope. Wait for outstanding requests to settle.

- With an inactive candidate and the original still serving, finish the switch by moving the
  designated grant to the target if needed and routing 100% to the reviewed candidate. Its
  annotation carries the preview fingerprint. Retry the same preview to verify health.
- With a rollback marker and the candidate still serving, route 100% to the original version
  named in the marker, then retry the same preview to restore the original DNS grant.
- To abort while the original already serves, restore its DNS grant if it points to the target.

Before reconnecting the computers, verify the selected version serves all traffic, the designated
grant matches its tunnel zone, and `/health` returns HTTP 200 with `ok: true`.
The next full stack preview will
still show the retained zone adoption because this operation updates Cloudflare
directly. Verify both device records and a client connection after sign-in.

## Steps

A candidate builds once and is published as it is; nothing is built twice.

1. Check that `main` is where the release should be.
2. Run `build-desktop.yml` by hand on `main` with `version` set to `X.Y.Z` and `sign_macos` on. The run builds the same installers, update manifests, and version stamping that the tag `vX.Y.Z` on that commit would build.
3. When the run ends green, run `build-desktop.yml` again with `promote_run_id` set to the candidate's run id. With `promote_dry_run` on it verifies the candidate and reports only. With `promote_dry_run` off it verifies the candidate again, creates the tag `vX.Y.Z` at the candidate's commit, and publishes the GitHub Release from the candidate's artifacts. It refuses a candidate whose macOS build was not signed. The tag the workflow makes does not start a second build: GitHub never starts workflows for refs the workflow token creates.
4. If a platform fails, no release is published. Fix the cause and start a new candidate. A tag is never moved.

The tag-push path stays as the fallback: `git tag vX.Y.Z <commit> && git push origin vX.Y.Z` builds and publishes in one run, exactly as before.

## After the release

Update `apps/website/lib/release.json` (version, tag, assets) and the website changelog. Until the first release of this repository is published, the website's download button keeps the old snapshot.

## Testing an update

Install version N from the release, publish N+1, open the app. It finds the update, downloads it, and restarts into N+1. On macOS only a signed build can update.

## Not part of it yet

- No nightly channel.
- No CLI archive and no npm package: `bottega update` needs a release mirror (`BOTTEGA_RELEASE_BASE_URL`).
- Mobile goes through `mobile.yml` and EAS.
- The relay goes through `relay.yml`.
