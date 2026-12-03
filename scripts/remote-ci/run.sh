#!/usr/bin/env bash
# [INPUT]: A Linux host with Docker reached over SSH (BOTTEGA_CI_HOST), this checkout, and optionally gh.
# [OUTPUT]: The result of the CI checks for one commit, also reported as a GitHub commit status.
# [POS]: Runs the CI commands without GitHub Actions minutes. See README.md.
# [PROTOCOL]: Update this header when making changes.
set -euo pipefail

config="${BOTTEGA_CI_CONFIG:-$HOME/.config/bottega-ci.env}"
# shellcheck disable=SC1090
[ -f "$config" ] && . "$config"
: "${BOTTEGA_CI_HOST:?Set BOTTEGA_CI_HOST=user@host in $config}"

mode="${1:-accept}"
case "$mode" in
  fast | accept | full) ;;
  *)
    echo "Usage: run.sh [fast|accept|full] [ref]" >&2
    exit 2
    ;;
esac
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
root="$(git -C "$here" rev-parse --show-toplevel)"
sha="$(git -C "$root" rev-parse --verify "${2:-HEAD}^{commit}")"

ssh_opts=(-o BatchMode=yes -o ConnectTimeout=10)
[ -n "${BOTTEGA_CI_SSH_KEY:-}" ] && ssh_opts+=(-i "$BOTTEGA_CI_SSH_KEY" -o IdentitiesOnly=yes)
remote() { ssh "${ssh_opts[@]}" "$BOTTEGA_CI_HOST" "$@"; }

echo "remote-ci: $mode for ${sha:0:10}"
remote 'mkdir -p ~/bottega-ci && { [ -d ~/bottega-ci/repo.git ] || git init -q --bare ~/bottega-ci/repo.git; }'
GIT_SSH_COMMAND="ssh ${ssh_opts[*]}" git -C "$root" push -q \
  "ssh://$BOTTEGA_CI_HOST/~/bottega-ci/repo.git" "$sha:refs/ci/$sha"
remote 'docker build -q -t bottega-ci -' <"$here/Dockerfile" >/dev/null

status=0
remote "set -e
  work=\$(mktemp -d \"\$HOME/bottega-ci/work-XXXXXXXX\")
  trap 'rm -rf \"\$work\"' EXIT
  git init -q \"\$work\"
  git -C \"\$work\" fetch -q \"\$HOME/bottega-ci/repo.git\" refs/ci/$sha
  git -C \"\$work\" sparse-checkout set --no-cone '/*' '!/.repos/' '!/apps/mobile/modules/t3-terminal/Vendor/**/*.a'
  git -C \"\$work\" checkout -q $sha
  docker run --rm --init --ipc=host -e BOTTEGA_CI_MODE=$mode \
    -v \"\$work\":/work -v bottega-ci-pnpm:/pnpm-store -v bottega-ci-electron:/home/ubuntu/.cache/electron \
    bottega-ci bash scripts/remote-ci/inside.sh" || status=$?

state=success
[ "$status" -eq 0 ] || state=failure
echo "remote-ci: $state"
if command -v gh >/dev/null && slug="$(git -C "$root" remote get-url origin | sed -E 's#(git@github.com:|https://github.com/)##; s#\.git$##')"; then
  gh api -X POST "repos/$slug/statuses/$sha" -f state="$state" -f context="remote-ci/$mode" \
    -f description="Run by scripts/remote-ci/run.sh" >/dev/null 2>&1 || echo "remote-ci: commit status not written (is the commit pushed?)"
fi
exit "$status"
