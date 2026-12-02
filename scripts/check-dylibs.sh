#!/usr/bin/env bash
set -euo pipefail

APP_PATH="${1:-}"
if [[ -z "$APP_PATH" || ! -d "$APP_PATH/Contents" ]]; then
  echo "Usage: $0 /path/to/Minomeet.app" >&2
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

checked=0
failed=0
while IFS= read -r -d '' binary; do
  if ! "$FILE_BIN" "$binary" | grep -q 'Mach-O'; then
    continue
  fi
  checked=$((checked + 1))
  echo "Checking dylib references: $(basename "$binary")"

  dependencies=$("$OTOOL_BIN" -L "$binary" | awk '/compatibility version/ { print $1 }')
  while IFS= read -r dependency; do
    [[ -z "$dependency" ]] && continue
    case "$dependency" in
      /System/Library/*|/Library/Apple/System/Library/*|/usr/lib/*|@rpath/*|@loader_path/*|@executable_path/*)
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

echo "PASS: checked $checked Mach-O files; no non-portable dylib references found."
