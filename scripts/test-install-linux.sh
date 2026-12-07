#!/usr/bin/env bash
# SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
# SPDX-License-Identifier: MIT

set -euo pipefail

ROOT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
INSTALLER="$ROOT_DIR/scripts/install-linux.sh"

TMP_ROOT="$(mktemp -d "${TMPDIR:-/tmp}/minomeet-install-test.XXXXXX")"
trap 'rm -rf "$TMP_ROOT"' EXIT

FAKE_APPIMAGE="$TMP_ROOT/Minomeet_0.1.30_amd64.AppImage"
printf '#!/bin/sh\necho synthetic-appimage\n' > "$FAKE_APPIMAGE"
chmod 0755 "$FAKE_APPIMAGE"

STAGE_DIR="$TMP_ROOT/stage"
USER_DATA_DIR="$TMP_ROOT/user-xdg-data/ai.minomeet.desktop"
mkdir -p "$STAGE_DIR" "$USER_DATA_DIR"
printf 'sqlite-user-meetings' > "$USER_DATA_DIR/meeting_minutes.sqlite"

# Test DESTDIR + PREFIX installation writes only inside STAGE_DIR
DESTDIR="$STAGE_DIR" PREFIX="/opt/minomeet" "$INSTALLER" --appimage "$FAKE_APPIMAGE"

test -x "$STAGE_DIR/opt/minomeet/bin/minomeet"
test -f "$STAGE_DIR/opt/minomeet/share/applications/minomeet.desktop"
test -f "$STAGE_DIR/opt/minomeet/share/icons/hicolor/256x256/apps/minomeet.png"
grep -q '^Exec=/opt/minomeet/bin/minomeet %U$' "$STAGE_DIR/opt/minomeet/share/applications/minomeet.desktop"

# Test uninstall removes packaged artifacts but NEVER deletes user meeting data
DESTDIR="$STAGE_DIR" PREFIX="/opt/minomeet" "$INSTALLER" --uninstall

test ! -e "$STAGE_DIR/opt/minomeet/bin/minomeet"
test ! -e "$STAGE_DIR/opt/minomeet/share/applications/minomeet.desktop"
test ! -e "$STAGE_DIR/opt/minomeet/share/icons/hicolor/256x256/apps/minomeet.png"
test -f "$USER_DATA_DIR/meeting_minutes.sqlite"

echo "PASS: POSIX DESTDIR/PREFIX install & data-preserving uninstall verified."
