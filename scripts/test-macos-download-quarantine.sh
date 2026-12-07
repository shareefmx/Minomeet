#!/usr/bin/env bash
# SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
# SPDX-License-Identifier: MIT

set -euo pipefail

if [[ "$(uname -s)" != "Darwin" ]]; then
  echo "This test requires macOS Gatekeeper and Launch Services." >&2
  exit 2
fi
if [[ $# -lt 1 || $# -gt 2 ]]; then
  echo "Usage: $0 /path/to/Minomeet.dmg [Safari|Chrome|GitHub]" >&2
  exit 2
fi

SOURCE_DMG="$(cd -- "$(dirname -- "$1")" && pwd)/$(basename -- "$1")"
AGENT="${2:-Safari}"
if [[ ! -f "$SOURCE_DMG" ]]; then
  echo "DMG not found: $SOURCE_DMG" >&2
  exit 1
fi
if /usr/bin/pgrep -x minomeet >/dev/null 2>&1; then
  echo "Close Minomeet before running this isolated Launch Services test." >&2
  exit 1
fi

TEMP_ROOT="$(mktemp -d "${TMPDIR:-/tmp}/minomeet-quarantine-test.XXXXXX")"
QUARANTINED_DMG="$TEMP_ROOT/$(basename "$SOURCE_DMG")"
MOUNT_DIR="$TEMP_ROOT/mount"
TEST_APP="$TEMP_ROOT/Applications/Minomeet.app"
SCOPED_APP="$TEMP_ROOT/Applications/Minomeet-scoped-quarantine.app"
TEST_HOME="$TEMP_ROOT/test-home"
mkdir -p "$MOUNT_DIR" "$(dirname "$TEST_APP")" "$TEST_HOME"
MOUNTED=0

cleanup() {
  if [[ "$MOUNTED" == "1" ]]; then
    hdiutil detach "$MOUNT_DIR" -quiet || true
  fi
  rm -rf "$TEMP_ROOT"
}
trap cleanup EXIT

echo "Copying the release DMG and attaching Safari-style quarantine."
echo "Launch tests use a temporary HOME and CFFIXED_USER_HOME; the user's app data remains untouched."
ditto --rsrc --extattr "$SOURCE_DMG" "$QUARANTINED_DMG"
xattr -w com.apple.quarantine "0081;00000000;$AGENT;" "$QUARANTINED_DMG"
echo "DMG quarantine: $(xattr -p com.apple.quarantine "$QUARANTINED_DMG")"

hdiutil verify "$QUARANTINED_DMG"
hdiutil attach -readonly -nobrowse -mountpoint "$MOUNT_DIR" "$QUARANTINED_DMG" >/dev/null
MOUNTED=1
if [[ ! -d "$MOUNT_DIR/Minomeet.app" ]]; then
  echo "The DMG does not contain Minomeet.app at its root." >&2
  exit 1
fi
ditto --rsrc --extattr "$MOUNT_DIR/Minomeet.app" "$TEST_APP"

echo "Applying the exact simulated download quarantine to the extracted app copy."
xattr -w com.apple.quarantine "0081;00000000;$AGENT;" "$TEST_APP"
echo "App quarantine before launch: $(xattr -p com.apple.quarantine "$TEST_APP")"

echo "Verifying the downloaded app signature before launch."
codesign --verify --deep --strict --verbose=2 "$TEST_APP"
echo "Gatekeeper assessment with quarantine (a rejection is expected for ad-hoc, unnotarized code):"
if ! spctl --assess --type execute --verbose=4 "$TEST_APP"; then
  echo "spctl rejected the ad-hoc app while quarantined; this is separate from bundle-signature validity."
fi

echo "Launching the still-quarantined app. A macOS Gatekeeper dialog may require a user decision."
open -n --env "HOME=$TEST_HOME" --env "CFFIXED_USER_HOME=$TEST_HOME" "$TEST_APP" || true
sleep 4
QUARANTINED_PID="$(/usr/bin/pgrep -x minomeet | head -n 1 || true)"
if [[ -n "$QUARANTINED_PID" ]]; then
  echo "Quarantined Launch Services result: Minomeet process started (pid $QUARANTINED_PID)."
else
  echo "Quarantined Launch Services result: Minomeet did not start; inspect the foreground Gatekeeper alert for the exact message."
fi
if [[ -t 0 ]]; then
  read -r -p "Record the visible Gatekeeper result, dismiss any alert, then press Return to continue: " _
fi
if [[ -z "$QUARANTINED_PID" ]]; then
  QUARANTINED_PID="$(/usr/bin/pgrep -x minomeet | head -n 1 || true)"
fi
if [[ -n "$QUARANTINED_PID" ]]; then
  kill -TERM "$QUARANTINED_PID" 2>/dev/null || true
fi

echo "Testing the requested recursive clear (xattr -cr) on the temporary app copy."
if xattr -cr "$TEST_APP"; then
  echo "xattr -cr completed."
  POST_CLEAR_APP="$TEST_APP"
else
  echo "xattr -cr failed on this macOS build; testing a fresh copy with quarantine-only removal."
  ditto --rsrc --extattr "$MOUNT_DIR/Minomeet.app" "$SCOPED_APP"
  xattr -w com.apple.quarantine "0081;00000000;$AGENT;" "$SCOPED_APP"
  xattr -dr com.apple.quarantine "$SCOPED_APP"
  POST_CLEAR_APP="$SCOPED_APP"
fi
if xattr -p com.apple.quarantine "$POST_CLEAR_APP" >/dev/null 2>&1; then
  echo "Quarantine attribute remains on the temporary app copy after the selected removal." >&2
  exit 1
fi
codesign --verify --deep --strict --verbose=2 "$POST_CLEAR_APP"

echo "Launching again after quarantine removal."
open -n --env "HOME=$TEST_HOME" --env "CFFIXED_USER_HOME=$TEST_HOME" "$POST_CLEAR_APP" || true
sleep 5
POST_CLEAR_PID="$(/usr/bin/pgrep -x minomeet | head -n 1 || true)"
if [[ -n "$POST_CLEAR_PID" ]]; then
  echo "After xattr removal: Minomeet process started (pid $POST_CLEAR_PID)."
  kill -TERM "$POST_CLEAR_PID" 2>/dev/null || true
else
  echo "After xattr removal: Minomeet did not start; inspect the app or system log for a runtime failure." >&2
  exit 1
fi

if [[ -n "${QUARANTINED_PID:-}" ]]; then
  kill -TERM "$QUARANTINED_PID" 2>/dev/null || true
fi
echo "Quarantine simulation finished; the temporary app and DMG will now be removed."
