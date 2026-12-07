#!/usr/bin/env bash
# SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
# SPDX-License-Identifier: MIT

set -euo pipefail

EXPECTED_ARCH=""
APP_PATH=""

while [[ $# -gt 0 ]]; do
  case "$1" in
    --arch)
      if [[ $# -lt 2 ]]; then
        echo "Usage: $0 [--arch arm64|x86_64] /path/to/Minomeet.app" >&2
        exit 2
      fi
      EXPECTED_ARCH="$2"
      shift 2
      ;;
    -h|--help)
      echo "Usage: $0 [--arch arm64|x86_64] /path/to/Minomeet.app" >&2
      exit 0
      ;;
    *)
      if [[ -n "$APP_PATH" ]]; then
        echo "Usage: $0 [--arch arm64|x86_64] /path/to/Minomeet.app" >&2
        exit 2
      fi
      APP_PATH="$1"
      shift
      ;;
  esac
done

if [[ -z "$APP_PATH" || ! -d "$APP_PATH/Contents" ]]; then
  echo "Usage: $0 [--arch arm64|x86_64] /path/to/Minomeet.app" >&2
  exit 2
fi

OTOOL_BIN="${OTOOL_BIN:-otool}"
FILE_BIN="${FILE_BIN:-file}"
for tool in "$OTOOL_BIN" "$FILE_BIN"; do
  if ! command -v "$tool" >/dev/null 2>&1; then
    echo "Required command not found: $tool" >&2
    exit 2
  fi
done

APP_CONTENTS_ABS="$(cd "$APP_PATH/Contents" && pwd -P)"
EXEC_DIR="$APP_CONTENTS_ABS/MacOS"

resolve_in_bundle() {
  local base_dir="$1"
  local rel_path="$2"
  local candidate="$base_dir/$rel_path"
  if [[ ! -e "$candidate" ]]; then
    return 1
  fi
  local cand_dir cand_name cand_abs
  cand_dir="$(cd "$(dirname "$candidate")" 2>/dev/null && pwd -P)" || return 1
  cand_name="$(basename "$candidate")"
  cand_abs="$cand_dir/$cand_name"
  case "$cand_abs" in
    "$APP_CONTENTS_ABS"/*)
      printf '%s\n' "$cand_abs"
      return 0
      ;;
    *)
      return 1
      ;;
  esac
}

extract_rpaths() {
  local target_bin="$1"
  "$OTOOL_BIN" -l "$target_bin" 2>/dev/null \
    | awk '/cmd LC_RPATH/{want=1; next} want && $1 == "path" { print $2; want=0 }'
}

checked=0
failed=0
while IFS= read -r -d '' binary; do
  file_desc="$("$FILE_BIN" "$binary")"
  if ! printf '%s\n' "$file_desc" | grep -q 'Mach-O'; then
    continue
  fi
  checked=$((checked + 1))
  echo "Checking dylib references: $(basename "$binary")"

  if [[ -n "$EXPECTED_ARCH" ]]; then
    if ! printf '%s\n' "$file_desc" | grep -Eq "(^|[^a-zA-Z0-9_])${EXPECTED_ARCH}([^a-zA-Z0-9_]|$)"; then
      echo "ERROR: architecture mismatch in $(basename "$binary"): expected $EXPECTED_ARCH, got: $file_desc" >&2
      failed=1
    fi
  fi

  loader_dir="$(cd "$(dirname "$binary")" && pwd -P)"
  rpaths_raw="$(extract_rpaths "$binary" || true)"
  while IFS= read -r rp; do
    [[ -z "$rp" ]] && continue
    case "$rp" in
      @executable_path|@executable_path/*|@loader_path|@loader_path/*)
        ;;
      *)
        echo "ERROR: non-portable LC_RPATH in $(basename "$binary"): $rp" >&2
        failed=1
        ;;
    esac
  done <<< "$rpaths_raw"

  dependencies="$("$OTOOL_BIN" -L "$binary" | awk '/compatibility version/ { print $1 }')"
  while IFS= read -r dependency; do
    [[ -z "$dependency" ]] && continue
    case "$dependency" in
      /System/Library/*|/Library/Apple/System/Library/*|/usr/lib/*)
        ;;
      @loader_path/*)
        rel="${dependency#@loader_path/}"
        if ! resolve_in_bundle "$loader_dir" "$rel" >/dev/null; then
          echo "ERROR: unresolved @loader_path dependency in $(basename "$binary"): $dependency" >&2
          failed=1
        fi
        ;;
      @executable_path/*)
        rel="${dependency#@executable_path/}"
        base="$EXEC_DIR"
        if [[ ! -d "$base" ]]; then
          base="$loader_dir"
        fi
        if ! resolve_in_bundle "$base" "$rel" >/dev/null; then
          echo "ERROR: unresolved @executable_path dependency in $(basename "$binary"): $dependency" >&2
          failed=1
        fi
        ;;
      @rpath/*)
        rel="${dependency#@rpath/}"
        resolved_rpath=0
        while IFS= read -r rp; do
          [[ -z "$rp" ]] && continue
          rp_dir=""
          case "$rp" in
            @loader_path)
              rp_dir="$loader_dir"
              ;;
            @loader_path/*)
              rp_dir="$loader_dir/${rp#@loader_path/}"
              ;;
            @executable_path)
              rp_dir="$EXEC_DIR"
              ;;
            @executable_path/*)
              rp_dir="$EXEC_DIR/${rp#@executable_path/}"
              ;;
          esac
          if [[ -n "$rp_dir" ]] && resolve_in_bundle "$rp_dir" "$rel" >/dev/null; then
            resolved_rpath=1
            break
          fi
        done <<< "$rpaths_raw"
        if [[ "$resolved_rpath" -eq 0 ]]; then
          echo "ERROR: unresolved @rpath dependency in $(basename "$binary"): $dependency" >&2
          failed=1
        fi
        ;;
      *)
        echo "ERROR: non-portable dylib reference in $(basename "$binary"): $dependency" >&2
        failed=1
        ;;
    esac
  done <<< "$dependencies"
done < <(find "$APP_PATH/Contents" -type f -print0)

if [[ "$checked" -eq 0 ]]; then
  echo "ERROR: no Mach-O binaries found under app Contents" >&2
  exit 1
fi
if [[ "$failed" -ne 0 ]]; then
  exit 1
fi

echo "PASS: checked $checked Mach-O files; no non-portable or unresolved dylib references found."
