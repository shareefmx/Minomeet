#!/usr/bin/env bash
# SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
# SPDX-License-Identifier: MIT

set -euo pipefail

ROOT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
TEMP_DIR="$(mktemp -d "${TMPDIR:-/tmp}/minomeet-dylib-test.XXXXXX")"
trap 'rm -rf "$TEMP_DIR"' EXIT

APP_PATH="$TEMP_DIR/Minomeet.app"
mkdir -p "$APP_PATH/Contents/MacOS" "$APP_PATH/Contents/Frameworks" "$TEMP_DIR/mock-bin"
: > "$APP_PATH/Contents/MacOS/minomeet"

cat > "$TEMP_DIR/mock-bin/file" <<'MOCK_FILE'
#!/usr/bin/env bash
echo "${MOCK_FILE_DESC:-Mach-O 64-bit executable arm64}"
MOCK_FILE

cat > "$TEMP_DIR/mock-bin/otool" <<'MOCK_OTOOL'
#!/usr/bin/env bash
if [[ "$1" == "-l" ]]; then
  if [[ -n "${MOCK_RPATH:-}" ]]; then
    printf 'Load command 99\n          cmd LC_RPATH\n      cmdsize 32\n         path %s (offset 12)\n' "$MOCK_RPATH"
  fi
  exit 0
fi
printf '%s:\n' "$2"
printf '    %s (compatibility version 1.0.0, current version 1.0.0)\n' "$MOCK_DEPENDENCY"
MOCK_OTOOL
chmod +x "$TEMP_DIR/mock-bin/file" "$TEMP_DIR/mock-bin/otool"

export FILE_BIN="$TEMP_DIR/mock-bin/file"
export OTOOL_BIN="$TEMP_DIR/mock-bin/otool"
export MOCK_FILE_DESC='Mach-O 64-bit executable arm64'
export MOCK_RPATH=''

# 1. System framework + matching architecture passes
export MOCK_DEPENDENCY='/System/Library/Frameworks/Cocoa.framework/Versions/A/Cocoa'
"$ROOT_DIR/scripts/check-dylibs.sh" --arch arm64 "$APP_PATH"

# 2. Bundled @rpath resolved through portable LC_RPATH passes
: > "$APP_PATH/Contents/Frameworks/libfoo.dylib"
export MOCK_RPATH='@executable_path/../Frameworks'
export MOCK_DEPENDENCY='@rpath/libfoo.dylib'
"$ROOT_DIR/scripts/check-dylibs.sh" --arch arm64 "$APP_PATH"
rm -f "$APP_PATH/Contents/Frameworks/libfoo.dylib"

# 3. Missing @rpath target fails
if "$ROOT_DIR/scripts/check-dylibs.sh" "$APP_PATH" >"$TEMP_DIR/unresolved.log" 2>&1; then
  echo "ERROR: checker accepted an unresolved @rpath dependency." >&2
  exit 1
fi
grep -q 'unresolved @rpath dependency' "$TEMP_DIR/unresolved.log"

# 4. Non-portable LC_RPATH fails
export MOCK_RPATH='/opt/homebrew/lib'
export MOCK_DEPENDENCY='/System/Library/Frameworks/Cocoa.framework/Versions/A/Cocoa'
if "$ROOT_DIR/scripts/check-dylibs.sh" "$APP_PATH" >"$TEMP_DIR/bad-rpath.log" 2>&1; then
  echo "ERROR: checker accepted a Homebrew LC_RPATH." >&2
  exit 1
fi
grep -q 'non-portable LC_RPATH' "$TEMP_DIR/bad-rpath.log"
export MOCK_RPATH=''

# 5. Direct Homebrew dylib reference fails
export MOCK_DEPENDENCY='/opt/homebrew/opt/xz/lib/liblzma.5.dylib'
if "$ROOT_DIR/scripts/check-dylibs.sh" "$APP_PATH" >"$TEMP_DIR/reject.log" 2>&1; then
  echo "ERROR: checker accepted a Homebrew dylib reference." >&2
  exit 1
fi
grep -q 'non-portable dylib reference' "$TEMP_DIR/reject.log"

# 6. Architecture mismatch fails
export MOCK_DEPENDENCY='/System/Library/Frameworks/Cocoa.framework/Versions/A/Cocoa'
if "$ROOT_DIR/scripts/check-dylibs.sh" --arch x86_64 "$APP_PATH" >"$TEMP_DIR/arch.log" 2>&1; then
  echo "ERROR: checker accepted an arm64 binary for --arch x86_64." >&2
  exit 1
fi
grep -q 'architecture mismatch' "$TEMP_DIR/arch.log"

echo "PASS: dylib checker validates system libs, bundled @rpath resolution, LC_RPATH, Homebrew rejection, and architecture."
