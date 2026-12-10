#!/usr/bin/env bash
# SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
# SPDX-License-Identifier: MIT

set -euo pipefail

usage() {
  cat <<'EOF'
Usage:
  scripts/verify-linux-packages.sh --bundle-dir <target/.../bundle>
  scripts/verify-linux-packages.sh [--deb <path.deb>] [--appimage <path.AppImage>]

Validates Minomeet Linux packages:
  - .deb: metadata (dpkg-deb --info), contents, desktop entry, ELF binary discovery,
    declared dependencies (libvulkan1, libpulse0, libasound2), and ldd shared-library
    resolution with zero "not found" entries.
  - .AppImage: extraction (APPIMAGE_EXTRACT_AND_RUN=1), executable AppRun, desktop
    entry, zero bundled libwayland-client.so* libraries, and ELF binary presence.
EOF
}

DEB_PATH=""
APPIMAGE_PATH=""
BUNDLE_DIR=""

while [[ $# -gt 0 ]]; do
  case "$1" in
    --deb)
      [[ $# -ge 2 ]] || { echo "Missing argument for --deb" >&2; exit 2; }
      DEB_PATH="$2"
      shift 2
      ;;
    --appimage)
      [[ $# -ge 2 ]] || { echo "Missing argument for --appimage" >&2; exit 2; }
      APPIMAGE_PATH="$2"
      shift 2
      ;;
    --bundle-dir)
      [[ $# -ge 2 ]] || { echo "Missing argument for --bundle-dir" >&2; exit 2; }
      BUNDLE_DIR="$2"
      shift 2
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "Unknown argument: $1" >&2
      usage >&2
      exit 2
      ;;
  esac
done

if [[ -n "$BUNDLE_DIR" ]]; then
  [[ -d "$BUNDLE_DIR" ]] || { echo "Bundle directory not found: $BUNDLE_DIR" >&2; exit 1; }
  if [[ -z "$DEB_PATH" && -d "$BUNDLE_DIR/deb" ]]; then
    DEB_PATH="$(find "$BUNDLE_DIR/deb" -maxdepth 1 -type f -name '*.deb' | head -n 1 || true)"
  fi
  if [[ -z "$APPIMAGE_PATH" && -d "$BUNDLE_DIR/appimage" ]]; then
    APPIMAGE_PATH="$(find "$BUNDLE_DIR/appimage" -maxdepth 1 -type f -name '*.AppImage' | head -n 1 || true)"
  fi
fi

if [[ -z "$DEB_PATH" && -z "$APPIMAGE_PATH" ]]; then
  echo "No .deb or .AppImage specified or found." >&2
  usage >&2
  exit 2
fi

TMP_ROOT="$(mktemp -d "${TMPDIR:-/tmp}/minomeet-linux-verify.XXXXXX")"
cleanup() {
  rm -rf "$TMP_ROOT"
}
trap cleanup EXIT

require_cmd() {
  command -v "$1" >/dev/null 2>&1 || {
    echo "Required tool not found on PATH: $1" >&2
    exit 1
  }
}

check_elf_ldd() {
  local root_dir="$1"
  local label="$2"
  local elf_count=0
  while IFS= read -r -d '' bin_file; do
    local file_desc
    file_desc="$(file "$bin_file")"
    if grep -qE 'ELF (64-bit|32-bit)' <<<"$file_desc"; then
      elf_count=$((elf_count + 1))
      echo "  [ELF] ${bin_file#"$root_dir/"}"
      if command -v ldd >/dev/null 2>&1; then
        local ldd_out
        ldd_out="$(ldd "$bin_file" 2>&1 || true)"
        if grep -q 'not found' <<<"$ldd_out"; then
          echo "ERROR: Unresolved shared library dependency in ${bin_file#"$root_dir/"}:" >&2
          echo "$ldd_out" | grep 'not found' >&2
          exit 1
        fi
      fi
    fi
  done < <(find "$root_dir" -type f -print0)

  if [[ "$elf_count" -eq 0 ]]; then
    echo "ERROR: No ELF executables/libraries found inside $label" >&2
    exit 1
  fi
  echo "  Verified $elf_count ELF file(s) in $label."
}

if [[ -n "$DEB_PATH" ]]; then
  [[ -f "$DEB_PATH" ]] || { echo ".deb not found: $DEB_PATH" >&2; exit 1; }
  require_cmd dpkg-deb
  require_cmd file

  echo "=== Verifying Debian package: $DEB_PATH ==="
  DEB_INFO="$(dpkg-deb --info "$DEB_PATH")"
  echo "$DEB_INFO"

  for dep in libvulkan1 libpulse0 libasound2; do
    if ! grep -q "$dep" <<<"$DEB_INFO"; then
      echo "ERROR: Expected dependency '$dep' missing from .deb metadata" >&2
      exit 1
    fi
  done

  DEB_CONTENTS="$(dpkg-deb --contents "$DEB_PATH")"
  if ! grep -q '\.desktop$' <<<"$DEB_CONTENTS"; then
    echo "ERROR: No .desktop entry found inside .deb contents" >&2
    exit 1
  fi

  DEB_EXTRACT="$TMP_ROOT/deb"
  mkdir -p "$DEB_EXTRACT"
  dpkg-deb -x "$DEB_PATH" "$DEB_EXTRACT"
  check_elf_ldd "$DEB_EXTRACT" "$(basename "$DEB_PATH")"
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$DEB_PATH"
  fi
fi

if [[ -n "$APPIMAGE_PATH" ]]; then
  [[ -f "$APPIMAGE_PATH" ]] || { echo "AppImage not found: $APPIMAGE_PATH" >&2; exit 1; }
  require_cmd file

  echo "=== Verifying AppImage: $APPIMAGE_PATH ==="
  chmod +x "$APPIMAGE_PATH"
  APPIMAGE_ABS="$(cd -- "$(dirname -- "$APPIMAGE_PATH")" && pwd)/$(basename -- "$APPIMAGE_PATH")"
  APPIMAGE_DIR="$TMP_ROOT/appimage"
  mkdir -p "$APPIMAGE_DIR"
  (
    cd "$APPIMAGE_DIR"
    APPIMAGE_EXTRACT_AND_RUN=1 "$APPIMAGE_ABS" --appimage-extract >/dev/null
  )

  SQUASH_DIR="$APPIMAGE_DIR/squashfs-root"
  [[ -d "$SQUASH_DIR" ]] || { echo "ERROR: squashfs-root not created by AppImage extraction" >&2; exit 1; }
  [[ -x "$SQUASH_DIR/AppRun" ]] || { echo "ERROR: AppRun missing or not executable in AppImage" >&2; exit 1; }

  DESKTOP_COUNT="$(find "$SQUASH_DIR" -maxdepth 2 -name '*.desktop' | wc -l | tr -d ' ')"
  if [[ "$DESKTOP_COUNT" -eq 0 ]]; then
    echo "ERROR: No .desktop entry found in AppImage" >&2
    exit 1
  fi

  WAYLAND_HITS="$(find "$SQUASH_DIR" -name 'libwayland-client.so*' -print)"
  if [[ -n "$WAYLAND_HITS" ]]; then
    echo "ERROR: Forbidden libwayland-client.so* found in AppImage:" >&2
    echo "$WAYLAND_HITS" >&2
    exit 1
  fi

  check_elf_ldd "$SQUASH_DIR" "$(basename "$APPIMAGE_PATH")"
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$APPIMAGE_PATH"
  fi
fi

echo "Linux package verification passed."
