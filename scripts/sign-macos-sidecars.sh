#!/usr/bin/env bash
# SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
# SPDX-License-Identifier: MIT

set -euo pipefail

ROOT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
TARGET="${1:-}"

if [[ "$(uname -s)" != "Darwin" ]]; then
  echo "This script only signs macOS Mach-O sidecars." >&2
  exit 2
fi

if [[ -z "$TARGET" ]]; then
  TARGET="$(rustc -vV | awk '/^host:/ { print $2 }')"
fi

case "$TARGET" in
  aarch64-apple-darwin) EXPECTED_ARCH="arm64" ;;
  x86_64-apple-darwin) EXPECTED_ARCH="x86_64" ;;
  *)
    echo "Unsupported macOS target: $TARGET" >&2
    exit 2
    ;;
esac

BIN_DIR="$ROOT_DIR/frontend/src-tauri/binaries"
SIDECARS=("$BIN_DIR/ffmpeg-$TARGET" "$BIN_DIR/llama-helper-$TARGET")

for binary in "${SIDECARS[@]}"; do
  if [[ ! -f "$binary" ]]; then
    echo "Missing expected sidecar: $binary" >&2
    exit 1
  fi

  binary_type="$(file "$binary")"
  if [[ "$binary_type" != *Mach-O* ]]; then
    echo "Expected a Mach-O executable, got: $binary" >&2
    exit 1
  fi

  chmod 755 "$binary"
  lipo "$binary" -verify_arch "$EXPECTED_ARCH"
  identifier="ai.minomeet.sidecar.$(basename "$binary" | tr '[:upper:]_' '[:lower:].')"
  echo "Ad-hoc signing $binary ($EXPECTED_ARCH) as $identifier"
  codesign --force --sign - --timestamp=none --identifier "$identifier" "$binary"
  codesign --verify --strict --verbose=2 "$binary"
done
