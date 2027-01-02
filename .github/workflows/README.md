# workflows/

> L2 | Parent [Repository README](../../README.md)

- `ci.yml` runs type, lint, and language checks for each push. Its `changes` job classifies changed files via `scripts/lib/ci-changes.cjs`: when every changed file is under `docs/**` (excluding `docs/bottega/connection-troubleshooting.md`, whose headings are tested), a root `*.md` file, or `.agents/**`, pull requests and pushes to `main` skip `workspace-tests`, `server-tests`, and `acceptance` while still running `checks`. For code changes, `changes` walks the workspace dependency graph (including cross-package test reads) so unaffected app suites skip and the `packages` suite runs only affected non-app packages; changes to `apps/server/skills/**`, `skills/**`, `evals/**`, CI files, manifests, unknown paths, diff failures, and manual (`workflow_dispatch`) runs without `base_ref` execute the full suite: unit tests, Web browser tests, server shards, and project database acceptance tests in plain Node and Electron on Linux. Client, server, and package suites run on separate runners. The website is a leaf package, so its changes never enter the product suites; the `website` job runs its build (with its i18n and SEO audits) on pull requests and pushes to `main` whenever `apps/website` is affected. Whenever the Web browser suites do not run (non-`main` branch pushes, documents-only changes, or changes that do not affect Web), `checks` runs the Web privacy browser check directly so it still runs on every push and pull request. Concurrency cancels only older runs of the same pull request; runs on `main` never cancel. Each job and step carries a timeout limit sized to its normal duration. The server shards split the test files by the durations in `apps/server/src/bottega/ciShardWeights.json`, which were recorded on these runners; when one shard takes much longer than the others, record them again with `node scripts/ci-shard-weights.ts <run id>`.

- `relay.yml` checks the Bottega Connect deployment secrets, prepares an Alchemy plan, and can apply it. It has no automatic trigger: start it by hand from `main`. By default, a run checks the credentials and prints the plan. A run with the `apply` checkbox set also deploys to production and checks the relay health endpoint. The repository variable `RELAY_RUNS_ON` selects a self-hosted runner for this job while the repository is private. The value has the same JSON format as `CI_RUNS_ON`. Without the variable, the job uses `ubuntu-latest`.

- For privacy-filtered relay spans, set `RELAY_OBSERVABILITY_ENABLED` to `true` and supply the `AXIOM_TOKEN` and `AXIOM_ORG_ID` secrets. The `RELAY_ALERT_NOTIFIER_ID` repository variable enables the health dashboard and paging alerts. The optional `RELAY_WARNING_NOTIFIER_ID` routes warnings to a separate Axiom notifier.
- `website.yml` builds the website in `apps/website` and deploys it to Cloudflare when `main` changes the website or `packages/shared`. It can also be started by hand from `main`; a run from another branch deploys nothing. It uses the `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` secrets and the `CI_RUNS_ON` runner variable.
- `connect-census.yml` deploys the `bottega-connect-census` Cloudflare Worker when `main` changes its scripts, Wrangler configuration, or workflow. It can also be started by hand from `main`; a run from another branch deploys nothing. The Worker, not the workflow, takes the fifteen-minute census. The job uses the `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` deployment secrets, deploys the zone and Axiom edge as variables, and copies the three census secrets into the Worker with `wrangler secret bulk` without putting them in command arguments.
- `mobile.yml` runs from `main` and builds the latest published desktop tag for iOS, Android, or both. It uses `EXPO_TOKEN` for EAS, checks the [shared release version](../../docs/operations/release.md#mobile-versions-and-store-builds) and stops before store submission.
- `testflight.yml` runs on `main` after either stable desktop publication path. The dispatch job alone needs `actions: write`. The [TestFlight job](../../docs/operations/release.md#automatic-testflight) builds the published commit with `EXPO_TOKEN`, verifies the signed IPA with `APPLE_TEAM_ID` and uses the three `APPLE_API_*` secrets in `desktop-signing` to submit for external beta review with automatic notification. The team key must have TestFlight access. Retry a failed job in its original run to recover the saved EAS build ID.

- `build-desktop.yml` packages macOS ARM64, Windows x64, and Linux x64 when you push a `v*.*.*` tag, and then publishes one GitHub Release for the tag with the installers, the `latest*.yml` update manifests, and the blockmaps. Use **Run workflow** on `main` for the same builds on demand; manual builds have no update feed and publish no release. Set the `version` input for a release candidate: the run stamps the version and the update manifests exactly as the tag would and records the candidate facts in a `candidate-info` artifact. A second run with `promote_run_id` set to the candidate's run id builds nothing; it checks that the candidate was a successful manual run of this workflow on `main` with `version` set, verifies and reassembles the candidate's artifacts with the same steps the tag path uses, refuses an unsigned macOS build, and, only with `promote_dry_run` off, creates the tag at the candidate's commit and publishes the release. The verification and assembly live in `.github/actions/publish-release` and are shared by both paths. The run stores the installers in Actions artifacts for 14 days. Windows produces an unsigned NSIS installer and Linux produces an AppImage and a DEB.

### macOS signing

Version tags always require a signed and notarized Mac build. Clear **Sign and notarize the macOS build** on a manual run to build a Mac package for testing without Developer ID signing.

Set the following secrets in the `desktop-signing` environment, which allows only `main` and `v*.*.*` tags.

| Secret                       | Value                                                                            |
| ---------------------------- | -------------------------------------------------------------------------------- |
| `CSC_LINK`                   | Base64 Developer ID Application PKCS#12 file with its private key                |
| `CSC_KEY_PASSWORD`           | PKCS#12 export password                                                          |
| `APPLE_TEAM_ID`              | Apple Developer Team ID                                                          |
| `APPLE_API_KEY`              | App Store Connect team API key file contents                                     |
| `APPLE_API_KEY_ID`           | App Store Connect API key ID                                                     |
| `APPLE_API_ISSUER`           | App Store Connect API issuer ID                                                  |
| `MACOS_PROVISIONING_PROFILE` | Base64 Developer ID profile for `app.getbottega.desktop` with Associated Domains |

The Mac job checks the signature and stapled notarization ticket on the app inside the ZIP.

## Runner

The repository variable `CI_RUNS_ON` selects the runner for every job. The value is JSON: a label string or a label array, for example `["self-hosted","linux","x64"]`. Without the variable, the jobs use `ubuntu-latest`.

A hosted runner has two cores with two threads each, and the CPU model differs from run to run: the same suite took about 1.5 times as long on the slowest model as on the fastest. Compare two settings in one job on one runner, not across runs. The worker counts of the Web unit and mobile suites were set that way; for the packages the comparison showed no clear difference. A cache of the pnpm store was measured and left out: restoring about 900 MB took 23 seconds and the install from it another 23 seconds, as long as an install from the registry.

A download from GitHub can stall without an error, so in `ci.yml` the checkout (except in `changes`) and the full workspace install stop early and run once more. The full install also skips the postinstall of `react-native-enriched-markdown`, which downloads native sources that only an iOS or Android build needs.

The test jobs cache Playwright's Chromium headless shell in `~/.cache/ms-playwright` through `.github/actions/setup-chromium` and verify it via `scripts/ci-linux-deps.sh`, running `playwright install-deps` only when shared libraries are missing or Chromium cannot launch on the host. The desktop suite installs `libsecret` with bounded `apt-get` timeouts (printing the apt log on failure or timeout and falling back past `azure.archive.ubuntu.com` on retry). A self-hosted host that is not Debian or Ubuntu must run the jobs in a container or have these dependencies installed.

Do not use a self-hosted runner while the repository is public: a pull request from a fork would run its code on that machine.

[PROTOCOL]: Update this header when making changes.
