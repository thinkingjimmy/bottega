# scripts/remote-ci/

> L2 | Parent: [Repository README](../../README.md)

Runs the CI commands on a Linux machine over SSH, inside a container. It uses no GitHub Actions minutes. Use it while the repository is private; the workflow in `.github/workflows/ci.yml` stays the reference.

- `run.sh`: Pushes one commit to the host, builds the image, runs the checks in a container, and writes a `remote-ci/<mode>` commit status with `gh`.
- `inside.sh`: The commands that run in the container. Keep them the same as the workflow.
- `Dockerfile`: Ubuntu 24.04 with the pinned Node and Playwright versions, OpenSSH, and the test libraries.

## Use

```sh
scripts/remote-ci/run.sh fast          # install, typecheck, lint, language check
scripts/remote-ci/run.sh accept        # fast, then SQLite on Node and Electron and M0 through M5
scripts/remote-ci/run.sh full          # accept plus the Web, desktop, mobile, package, and server test suites
scripts/remote-ci/run.sh full <ref>  # a commit other than HEAD
```

The run uses the committed tree. Uncommitted changes are not included.

## Host

The host needs Docker, Git, and an SSH login for a user in the `docker` group. Put the connection in `~/.config/bottega-ci.env`, outside the repository:

```sh
BOTTEGA_CI_HOST=user@host
BOTTEGA_CI_SSH_KEY=$HOME/.ssh/bottega-ci/id_ed25519
```

The host keeps a bare copy of the repository and a temporary checkout per run under `~/bottega-ci/`, and two Docker volumes for the pnpm store and the Electron download.

Push the tested branch to the private origin to publish its `remote-ci/full` commit status.

[PROTOCOL]: Update this header when making changes.
