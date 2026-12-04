#!/usr/bin/env bash
# [INPUT]: Subcommand (`apt <packages...>` or `chromium`), Linux host with apt/Playwright, optional CI_APT_* / CI_PLAYWRIGHT_* / CI_CHROMIUM_CACHE_HIT overrides.
# [OUTPUT]: Installed apt packages or cached/verified Chromium headless shell, printing apt logs on timeout/failure and bypassing slow Azure Ubuntu mirrors on retry.
# [POS]: Called by `.github/workflows/ci.yml` and `.github/actions/setup-chromium/action.yml` so downloads have bounded retries, cache reuse, and mirror fallback.
# [PROTOCOL]: Update this header when making changes.

set -euo pipefail

APT_MIRRORS_FILE="${CI_APT_MIRRORS_FILE:-/etc/apt/apt-mirrors.txt}"
APT_UPDATE_TIMEOUT="${CI_APT_UPDATE_TIMEOUT:-60}"
APT_DOWNLOAD_TIMEOUT="${CI_APT_DOWNLOAD_TIMEOUT:-60}"
APT_RETRY_DOWNLOAD_TIMEOUT="${CI_APT_RETRY_DOWNLOAD_TIMEOUT:-120}"
APT_INSTALL_TIMEOUT="${CI_APT_INSTALL_TIMEOUT:-90}"
PLAYWRIGHT_DOWNLOAD_TIMEOUT="${CI_PLAYWRIGHT_DOWNLOAD_TIMEOUT:-120}"
PLAYWRIGHT_PROBE_TIMEOUT="${CI_PLAYWRIGHT_PROBE_TIMEOUT:-30}"
PLAYWRIGHT_DEPS_TIMEOUT="${CI_PLAYWRIGHT_DEPS_TIMEOUT:-120}"
PLAYWRIGHT_BROWSERS_DIR="${PLAYWRIGHT_BROWSERS_PATH:-$HOME/.cache/ms-playwright}"

SUDO=()
if [[ "$(id -u)" -ne 0 ]] && command -v sudo >/dev/null 2>&1; then
  SUDO=(sudo)
fi

APT_OPTS=(
  -o Acquire::Retries=2
  -o Acquire::http::Timeout=5
  -o Acquire::https::Timeout=5
  -o Acquire::Languages=none
  -o Acquire::IndexTargets::deb::DEP-11::DefaultEnabled=false
  -o Acquire::IndexTargets::deb::CNF::DefaultEnabled=false
)

run_root() {
  if [[ ${#SUDO[@]} -gt 0 ]]; then
    "${SUDO[@]}" "$@"
  else
    "$@"
  fi
}

run_logged_root_timeout() {
  local label="$1"
  local seconds="$2"
  shift 2
  local log_file
  log_file="$(mktemp "${RUNNER_TEMP:-/tmp}/ci-linux-deps.XXXXXX.log")"
  local status=0
  run_root timeout -k 10 "$seconds" "$@" >"$log_file" 2>&1 || status=$?
  cat "$log_file"
  rm -f "$log_file"
  if [[ "$status" -eq 124 || "$status" -eq 137 ]]; then
    echo "::error::${label} did not finish in ${seconds}s" >&2
  fi
  return "$status"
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
  run_logged_root_timeout "apt-get update" "$APT_UPDATE_TIMEOUT" \
    env DEBIAN_FRONTEND=noninteractive apt-get update "${APT_OPTS[@]}" &&
    run_logged_root_timeout "apt-get download" "$download_timeout" \
      env DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends --download-only "${APT_OPTS[@]}" "$@"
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
  run_logged_root_timeout "apt-get install" "$APT_INSTALL_TIMEOUT" \
    env DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends --no-download "$@"
}

find_chromium_binary() {
  if [[ ! -d "$PLAYWRIGHT_BROWSERS_DIR" ]]; then
    return 1
  fi
  find "$PLAYWRIGHT_BROWSERS_DIR" -name chrome-headless-shell -type f -print -quit 2>/dev/null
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

check_chromium_ready() {
  local binary="$1"
  if [[ -n "$binary" ]] && command -v ldd >/dev/null 2>&1; then
    local missing
    missing="$(ldd "$binary" 2>/dev/null | grep '=> not found' || true)"
    if [[ -n "$missing" ]]; then
      echo "Missing Chromium shared libraries for $binary:" >&2
      echo "$missing" >&2
      return 1
    fi
  fi
  probe_chromium
}

install_chromium() {
  local browser
  browser="$(find_chromium_binary || true)"
  if [[ "${CI_CHROMIUM_CACHE_HIT:-}" == "true" && -n "$browser" ]]; then
    echo "Using cached Chromium headless shell ($browser); skipping download."
  else
    if ! timeout -k 10 "$PLAYWRIGHT_DOWNLOAD_TIMEOUT" pnpm exec playwright install --only-shell chromium; then
      echo "Playwright Chromium download failed or exceeded ${PLAYWRIGHT_DOWNLOAD_TIMEOUT}s; retrying once." >&2
      timeout -k 10 "$PLAYWRIGHT_DOWNLOAD_TIMEOUT" pnpm exec playwright install --only-shell chromium
    fi
    browser="$(find_chromium_binary || true)"
  fi

  if check_chromium_ready "$browser"; then
    echo "Chromium headless shell is ready; skipping playwright install-deps."
    return 0
  fi

  echo "Chromium dependency check failed; installing Playwright system dependencies." >&2
  if ! run_logged_root_timeout "playwright install-deps" "$PLAYWRIGHT_DEPS_TIMEOUT" \
    env "PATH=$PATH" "HOME=$HOME" pnpm exec playwright install-deps chromium; then
    echo "Playwright install-deps failed or exceeded ${PLAYWRIGHT_DEPS_TIMEOUT}s; retrying once without Azure mirror." >&2
    run_root env DEBIAN_FRONTEND=noninteractive dpkg --configure -a || true
    disable_azure_mirror || true
    run_logged_root_timeout "playwright install-deps retry" "$PLAYWRIGHT_DEPS_TIMEOUT" \
      env "PATH=$PATH" "HOME=$HOME" pnpm exec playwright install-deps chromium
  fi

  check_chromium_ready "$browser"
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
