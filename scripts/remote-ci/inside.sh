#!/usr/bin/env bash
# [INPUT]: A checkout mounted at /work inside the bottega-ci image, and the mode in BOTTEGA_CI_MODE.
# [OUTPUT]: The exit status of the same commands the CI workflow runs for that mode.
# [POS]: The container side of run.sh.
# [PROTOCOL]: Update this header when making changes.
set -euo pipefail
step() { printf '\n== %s\n' "$*"; "$@"; }

mode="${BOTTEGA_CI_MODE:-accept}"

step pnpm install --frozen-lockfile
step pnpm run typecheck
step pnpm run lint
step pnpm run i18n:check
[ "$mode" = fast ] && exit 0

failure=0
check() { step "$@" || failure=1; }

check pnpm --dir apps/desktop run ensure:electron
if [ "$mode" = full ]; then
  check pnpm --dir apps/web exec vp test run --project unit --maxWorkers=2
  for batch in 1 3 5 2 4 6; do
    check pnpm --dir apps/web exec vp test run --project browser --shard="$batch/6" --maxWorkers=1
  done
  check pnpm --dir apps/desktop run test --maxWorkers=2
  check pnpm --dir apps/mobile exec vp test run --maxWorkers=2
  check pnpm --filter '!bottega' --filter '!@t3tools/web' --filter '!@t3tools/desktop' \
    --filter '!@t3tools/mobile' -r --no-bail --workspace-concurrency=2 run test --maxWorkers=2
  for shard in 1 2 3 4 5 6; do
    check pnpm --dir apps/server run test --shard="$shard/6" --maxWorkers=2
  done
fi

check pnpm run test:m1:sqlite
check pnpm run test:m1:electron
check pnpm run test:m0
check pnpm run test:m1
check pnpm run test:m2
check pnpm run test:m3
check pnpm run test:m4
check pnpm run test:m5
check pnpm run test:m6:directory
check pnpm run test:m6:remote
exit "$failure"
