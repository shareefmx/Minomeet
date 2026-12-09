#!/usr/bin/env bash
# SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
# SPDX-License-Identifier: MIT

set -euo pipefail

ROOT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
TARGET="${1:-}"
HOST_ARCH="$(uname -m)"

if [[ "$(uname -s)" != "Darwin" ]]; then
  echo "Run this script on macOS. Intel and Apple Silicon builds use native runners." >&2
  exit 2
fi

if [[ -z "$TARGET" ]]; then
  case "$HOST_ARCH" in
    arm64) TARGET="aarch64-apple-darwin" ;;
    x86_64) TARGET="x86_64-apple-darwin" ;;
    *) echo "Unsupported macOS host architecture: $HOST_ARCH" >&2; exit 2 ;;
  esac
fi

case "$TARGET" in
  aarch64-apple-darwin) EXPECTED_ARCH="arm64" ;;
  x86_64-apple-darwin) EXPECTED_ARCH="x86_64" ;;
  *) echo "Unsupported macOS target: $TARGET" >&2; exit 2 ;;
esac

if [[ "$HOST_ARCH" != "$EXPECTED_ARCH" ]]; then
  echo "Target $TARGET requires a native $EXPECTED_ARCH runner; this host is $HOST_ARCH." >&2
  echo "Use the matching GitHub Actions runner to produce the other architecture." >&2
  exit 2
fi

for command_name in node pnpm cargo rustup codesign hdiutil xcrun xcode-select lipo file shasum spctl; do
  if ! command -v "$command_name" >/dev/null 2>&1; then
    echo "Required command not found: $command_name" >&2
    exit 1
  fi
done

xcode-select -p >/dev/null
rustup target add "$TARGET"

VERSION="$(node -e "console.log(require('$ROOT_DIR/frontend/src-tauri/tauri.conf.json').version)")"
BIN_DIR="$ROOT_DIR/frontend/src-tauri/binaries"
TARGET_DIR="$ROOT_DIR/target/$TARGET/release"
BUNDLE_DIR="$TARGET_DIR/bundle"
SIDECARS=("$BIN_DIR/ffmpeg-$TARGET" "$BIN_DIR/llama-helper-$TARGET")
BACKUP_DIR="$(mktemp -d "${TMPDIR:-/tmp}/minomeet-sidecar-backup.XXXXXX")"
MOUNT_DIR=""
MOUNTED=0

for sidecar in "${SIDECARS[@]}"; do
  if [[ -f "$sidecar" ]]; then
    cp -p "$sidecar" "$BACKUP_DIR/$(basename "$sidecar")"
  fi
done

cleanup() {
  if [[ "$MOUNTED" == "1" && -n "$MOUNT_DIR" ]]; then
    hdiutil detach "$MOUNT_DIR" -quiet || true
  fi
  for sidecar in "${SIDECARS[@]}"; do
    backup="$BACKUP_DIR/$(basename "$sidecar")"
    if [[ -f "$backup" ]]; then
      cp -p "$backup" "$sidecar"
    else
      rm -f "$sidecar"
    fi
  done
  rm -rf "$BACKUP_DIR"
}
trap cleanup EXIT

if [[ ! -d "$ROOT_DIR/frontend/node_modules" ]]; then
  echo "Installing frontend dependencies from the frozen pnpm lockfile."
  pnpm --dir "$ROOT_DIR/frontend" install --frozen-lockfile
fi

echo "Fetching the pinned LGPL FFmpeg for $TARGET."
node "$ROOT_DIR/scripts/fetch-ffmpeg.mjs" --target "$TARGET"

echo "Building the Metal-enabled llama-helper for $TARGET."
(
  cd "$ROOT_DIR"
  CMAKE_DISABLE_FIND_PACKAGE_OpenSSL=TRUE \
    CMAKE_OSX_ARCHITECTURES="$EXPECTED_ARCH" \
    PKG_CONFIG_PATH='' \
    LIBRARY_PATH='' \
    LZMA_API_STATIC=1 \
    cargo build --release --target "$TARGET" -p llama-helper --features metal
)

mkdir -p "$BIN_DIR"
cp "$TARGET_DIR/llama-helper" "$BIN_DIR/llama-helper-$TARGET"
chmod 755 "$BIN_DIR/llama-helper-$TARGET"

"$ROOT_DIR/scripts/sign-macos-sidecars.sh" "$TARGET"

echo "Removing only stale Tauri bundle outputs for $TARGET."
rm -rf "$BUNDLE_DIR/macos" "$BUNDLE_DIR/dmg"

echo "Building Minomeet v$VERSION for $TARGET with ad-hoc bundle signing."
(
  cd "$ROOT_DIR/frontend"
  CI=true \
    APPLE_SIGNING_IDENTITY=- \
    TAURI_BUILD_TARGET="$TARGET" \
    PKG_CONFIG_PATH='' \
    LIBRARY_PATH='' \
    LZMA_API_STATIC=1 \
    pnpm tauri:build:metal
)

APP_PATH="$BUNDLE_DIR/macos/Minomeet.app"
DMG_PATH="$BUNDLE_DIR/dmg/Minomeet_${VERSION}_$( [[ "$TARGET" == "aarch64-apple-darwin" ]] && echo aarch64 || echo x64 ).dmg"
REPORT_PATH="$BUNDLE_DIR/dmg/MACOS_BUILD_REPORT.txt"

if [[ ! -d "$APP_PATH" ]]; then
  echo "Tauri did not produce the expected app bundle: $APP_PATH" >&2
  exit 1
fi
if [[ ! -f "$DMG_PATH" ]]; then
  echo "Tauri did not produce the expected DMG: $DMG_PATH" >&2
  find "$BUNDLE_DIR" -maxdepth 3 -type f -print >&2
  exit 1
fi

echo "=== Check app Mach-O dependencies ==="
"$ROOT_DIR/scripts/test-check-dylibs.sh"
"$ROOT_DIR/scripts/check-dylibs.sh" --arch "$EXPECTED_ARCH" "$APP_PATH"

echo "=== Ad-hoc signature details ==="
codesign -dv --verbose=4 "$APP_PATH" 2>&1 | tee "$BUNDLE_DIR/dmg/CODESIGN_DETAILS.txt"
if ! grep -q 'Signature=adhoc' "$BUNDLE_DIR/dmg/CODESIGN_DETAILS.txt"; then
  echo "The app bundle does not report an ad-hoc signature." >&2
  exit 1
fi

echo "=== Verify app bundle and nested Mach-O code ==="
codesign --verify --deep --strict --verbose=2 "$APP_PATH"
while IFS= read -r -d '' executable; do
  executable_type="$(file "$executable")"
  if [[ "$executable_type" == *Mach-O* ]]; then
    echo "Verifying nested code: $executable"
    codesign --verify --strict --verbose=2 "$executable"
  fi
done < <(find "$APP_PATH/Contents" -type f -print0)

echo "=== Verify DMG image ==="
hdiutil verify "$DMG_PATH"
MOUNT_DIR="$(mktemp -d "${TMPDIR:-/tmp}/minomeet-dmg-verify.XXXXXX")"
hdiutil attach -readonly -nobrowse -mountpoint "$MOUNT_DIR" "$DMG_PATH" >/dev/null
MOUNTED=1
if [[ ! -d "$MOUNT_DIR/Minomeet.app" ]]; then
  echo "The DMG does not contain Minomeet.app at its root." >&2
  exit 1
fi
codesign --verify --deep --strict --verbose=2 "$MOUNT_DIR/Minomeet.app"
hdiutil detach "$MOUNT_DIR" -quiet
MOUNTED=0
rmdir "$MOUNT_DIR"
MOUNT_DIR=""

CHECKSUM="$(shasum -a 256 "$DMG_PATH")"
printf '%s\n' "$CHECKSUM" > "$DMG_PATH.sha256"

SPCTL_OUTPUT="$BUNDLE_DIR/dmg/SPCTL_ASSESSMENT.txt"
if spctl --assess --type execute --verbose=4 "$APP_PATH" >"$SPCTL_OUTPUT" 2>&1; then
  SPCTL_RESULT="accepted by this local system"
else
  SPCTL_RESULT="rejected by Gatekeeper as expected for ad-hoc, unnotarized software"
fi

{
  echo "Minomeet macOS build report"
  echo "Version: $VERSION"
  echo "Target: $TARGET"
  echo "Architecture: $EXPECTED_ARCH"
  echo "Signing identity: ad-hoc (-)"
  echo "Notarized: no"
  echo "App signature: valid (codesign --verify --deep --strict)"
  echo "DMG: valid (hdiutil verify)"
  echo "Gatekeeper assessment: $SPCTL_RESULT"
  echo "DMG SHA-256: ${CHECKSUM%% *}"
} | tee "$REPORT_PATH"

echo "App: $APP_PATH"
echo "DMG: $DMG_PATH"
echo "Checksum: $DMG_PATH.sha256"
echo "Report: $REPORT_PATH"
