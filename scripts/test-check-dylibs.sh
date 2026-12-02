#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
TEMP_DIR="$(mktemp -d "${TMPDIR:-/tmp}/minomeet-dylib-test.XXXXXX")"
trap 'rm -rf "$TEMP_DIR"' EXIT

APP_PATH="$TEMP_DIR/Minomeet.app"
mkdir -p "$APP_PATH/Contents/MacOS" "$TEMP_DIR/mock-bin"
: > "$APP_PATH/Contents/MacOS/minomeet"

cat > "$TEMP_DIR/mock-bin/file" <<'MOCK_FILE'
#!/usr/bin/env bash
echo 'Mach-O 64-bit executable arm64'
MOCK_FILE

cat > "$TEMP_DIR/mock-bin/otool" <<'MOCK_OTOOL'
#!/usr/bin/env bash
printf '%s:\n' "$2"
printf '    %s (compatibility version 1.0.0, current version 1.0.0)\n' "$MOCK_DEPENDENCY"
MOCK_OTOOL
chmod +x "$TEMP_DIR/mock-bin/file" "$TEMP_DIR/mock-bin/otool"

export FILE_BIN="$TEMP_DIR/mock-bin/file"
export OTOOL_BIN="$TEMP_DIR/mock-bin/otool"
export MOCK_DEPENDENCY='/System/Library/Frameworks/Cocoa.framework/Versions/A/Cocoa'
"$ROOT_DIR/scripts/check-dylibs.sh" "$APP_PATH"

export MOCK_DEPENDENCY='/opt/homebrew/opt/xz/lib/liblzma.5.dylib'
if "$ROOT_DIR/scripts/check-dylibs.sh" "$APP_PATH" >"$TEMP_DIR/reject.log" 2>&1; then
  echo "ERROR: checker accepted a Homebrew dylib reference." >&2
  exit 1
fi
if ! grep -q 'non-portable dylib reference' "$TEMP_DIR/reject.log"; then
  cat "$TEMP_DIR/reject.log" >&2
  echo "ERROR: checker failed for an unexpected reason." >&2
  exit 1
fi

echo "PASS: dylib checker accepts system libraries and rejects Homebrew paths."
