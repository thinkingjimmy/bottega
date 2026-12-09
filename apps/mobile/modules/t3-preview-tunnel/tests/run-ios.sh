#!/bin/bash
# [INPUT]: The iOS preview tunnel Swift sources and test suite.
# [OUTPUT]: Runs the native Swift unit tests for host rewriting and SOCKS5 tunneling on macOS.
# [POS]: Fast host-side test runner for the t3-preview-tunnel iOS module.
# [PROTOCOL]: Update this header when making changes.
set -euo pipefail
module_dir=$(cd "$(dirname "$0")/.." && pwd)
sdk=$(xcrun --sdk macosx --show-sdk-path)
compiler=$(xcrun --find swiftc)
output=$(mktemp -d)
trap 'rm -rf "$output"' EXIT

# Compile T3SocksListener and any Bottega helpers beside it with only T3Loopback stubbed.
sources=("$module_dir/ios/T3SocksListener.swift")
for extra in "$module_dir"/ios/Bottega*.swift; do
  if [ -f "$extra" ]; then
    sources+=("$extra")
  fi
done

"$compiler" -sdk "$sdk" \
  "${sources[@]}" \
  "$module_dir/tests/ios/main.swift" \
  -o "$output/preview-tunnel-tests"
"$output/preview-tunnel-tests"
