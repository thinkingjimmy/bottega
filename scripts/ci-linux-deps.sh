#!/usr/bin/env bash
# [INPUT]: Subcommand (`apt <packages...>` or `chromium`), Linux host with apt/Playwright, optional CI_APT_* / CI_PLAYWRIGHT_* overrides.
# [OUTPUT]: Installed apt packages or Chromium headless shell, bypassing slow Azure Ubuntu mirrors on retry and skipping unnecessary apt runs when Chromium already launches.
# [POS]: Called by `.github/workflows/ci.yml` so downloads have bounded retries and mirror fallback without hanging CI jobs.
# [PROTOCOL]: Update this header when making changes.

set -euo pipefail

APT_MIRRORS_FILE="${CI_APT_MIRRORS_FILE:-/etc/apt/apt-mirrors.txt}"
APT_UPDATE_TIMEOUT="${CI_APT_UPDATE_TIMEOUT:-60}"
APT_DOWNLOAD_TIMEOUT="${CI_APT_DOWNLOAD_TIMEOUT:-60}"
APT_RETRY_DOWNLOAD_TIMEOUT="${CI_APT_RETRY_DOWNLOAD_TIMEOUT:-120}"
PLAYWRIGHT_DOWNLOAD_TIMEOUT="${CI_PLAYWRIGHT_DOWNLOAD_TIMEOUT:-120}"
PLAYWRIGHT_PROBE_TIMEOUT="${CI_PLAYWRIGHT_PROBE_TIMEOUT:-30}"
PLAYWRIGHT_DEPS_TIMEOUT="${CI_PLAYWRIGHT_DEPS_TIMEOUT:-120}"

SUDO=()
if [[ "$(id -u)" -ne 0 ]] && command -v sudo >/dev/null 2>&1; then
  SUDO=(sudo)
fi

APT_OPTS=(
  -o Acquire::Retries=2
  -o Acquire::http::Timeout=30
  -o Acquire::https::Timeout=30
)

run_root() {
  if [[ ${#SUDO[@]} -gt 0 ]]; then
    "${SUDO[@]}" "$@"
  else
    "$@"
  fi
}

disable_azure_mirror() {
  if [[ ! -f "$APT_MIRRORS_FILE" ]]; then
    return 1
  fi
  if ! grep -q 'azure\.archive\.ubuntu\.com' "$APT_MIRRORS_FILE"; then
    return 1
  fi
  local filtered
  filtered="$(grep -v 'azure\.archive\.ubuntu\.com' "$APT_MIRRORS_FILE" || true)"
  if ! grep -Eq '^[^#[:space:]]' <<<"$filtered"; then
    return 1
  fi
  printf '%s\n' "$filtered" | run_root tee "$APT_MIRRORS_FILE" >/dev/null
  echo "Removed azure.archive.ubuntu.com from $APT_MIRRORS_FILE; retrying via remaining mirrors." >&2
  return 0
}

apt_update_and_download() {
  local download_timeout="$1"
  shift
  run_root timeout -k 10 "$APT_UPDATE_TIMEOUT" env DEBIAN_FRONTEND=noninteractive \
    apt-get update "${APT_OPTS[@]}" &&
    run_root timeout -k 10 "$download_timeout" env DEBIAN_FRONTEND=noninteractive \
      apt-get install -y --no-install-recommends --download-only "${APT_OPTS[@]}" "$@"
}

install_apt_packages() {
  if [[ $# -eq 0 ]]; then
    echo "usage: $0 apt <package> [package...]" >&2
    exit 2
  fi
  if ! apt_update_and_download "$APT_DOWNLOAD_TIMEOUT" "$@"; then
    echo "apt download failed or exceeded ${APT_DOWNLOAD_TIMEOUT}s; refreshing mirror list and retrying once." >&2
    disable_azure_mirror || true
    apt_update_and_download "$APT_RETRY_DOWNLOAD_TIMEOUT" "$@"
  fi
  run_root env DEBIAN_FRONTEND=noninteractive \
    apt-get install -y --no-install-recommends --no-download "$@"
}

probe_chromium() {
  timeout -k 10 "$PLAYWRIGHT_PROBE_TIMEOUT" node -e '
    import("playwright")
      .then(async ({ chromium }) => {
        const browser = await chromium.launch({ headless: true });
        await browser.close();
      })
      .catch((error) => {
        console.error(error instanceof Error ? error.message : String(error));
        process.exit(1);
      });
  '
}

install_chromium() {
  if ! timeout -k 10 "$PLAYWRIGHT_DOWNLOAD_TIMEOUT" pnpm exec playwright install --only-shell chromium; then
    echo "Playwright Chromium download failed or exceeded ${PLAYWRIGHT_DOWNLOAD_TIMEOUT}s; retrying once." >&2
    timeout -k 10 "$PLAYWRIGHT_DOWNLOAD_TIMEOUT" pnpm exec playwright install --only-shell chromium
  fi

  if probe_chromium; then
    echo "Chromium headless shell launched cleanly; skipping playwright install-deps."
    return 0
  fi

  echo "Chromium launch probe failed; installing Playwright system dependencies." >&2
  if ! run_root env "PATH=$PATH" "HOME=$HOME" timeout -k 10 "$PLAYWRIGHT_DEPS_TIMEOUT" \
    pnpm exec playwright install-deps chromium; then
    echo "Playwright install-deps failed or exceeded ${PLAYWRIGHT_DEPS_TIMEOUT}s; retrying once without Azure mirror." >&2
    run_root env DEBIAN_FRONTEND=noninteractive dpkg --configure -a || true
    disable_azure_mirror || true
    run_root env "PATH=$PATH" "HOME=$HOME" timeout -k 10 "$PLAYWRIGHT_DEPS_TIMEOUT" \
      pnpm exec playwright install-deps chromium
  fi

  probe_chromium
}

case "${1:-}" in
  apt)
    shift
    install_apt_packages "$@"
    ;;
  chromium)
    install_chromium
    ;;
  *)
    echo "usage: $0 <apt <packages...>|chromium>" >&2
    exit 2
    ;;
esac
