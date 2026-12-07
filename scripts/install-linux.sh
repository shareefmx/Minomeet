#!/usr/bin/env bash
# SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
# SPDX-License-Identifier: MIT

set -euo pipefail

# POSIX staged installer/uninstaller for Linux portable artifacts (AppImage / staged binaries).
# Honors standard DESTDIR, PREFIX, BINDIR, and DATADIR conventions without touching user data.

PREFIX="${PREFIX:-/usr/local}"
BINDIR="${BINDIR:-$PREFIX/bin}"
DATADIR="${DATADIR:-$PREFIX/share}"
DESTDIR="${DESTDIR:-}"
APPIMAGE_PATH=""
MODE="install"

usage() {
  cat <<'EOF'
Usage: install-linux.sh [options]

Options:
  --appimage <path>   Path to Minomeet .AppImage binary to install (required for install)
  --prefix <dir>      Install prefix (default: /usr/local, or $PREFIX)
  --destdir <dir>     Staging root prepended to install paths (or $DESTDIR)
  --uninstall         Remove installed binary, desktop entry, and icon (preserves user data)
  -h, --help          Show this help message
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --appimage) APPIMAGE_PATH="${2:-}"; shift 2 ;;
    --prefix) PREFIX="${2:-}"; BINDIR="$PREFIX/bin"; DATADIR="$PREFIX/share"; shift 2 ;;
    --destdir) DESTDIR="${2:-}"; shift 2 ;;
    --uninstall) MODE="uninstall"; shift ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Unknown option: $1" >&2; usage >&2; exit 2 ;;
  esac
done

DESTDIR="${DESTDIR%/}"
PREFIX="${PREFIX%/}"
[[ -n "$PREFIX" ]] || PREFIX="/usr/local"

TARGET_BIN="${DESTDIR}${BINDIR}/minomeet"
TARGET_APPS_DIR="${DESTDIR}${DATADIR}/applications"
TARGET_DESKTOP="${TARGET_APPS_DIR}/minomeet.desktop"
TARGET_ICON_DIR="${DESTDIR}${DATADIR}/icons/hicolor/256x256/apps"
TARGET_ICON="${TARGET_ICON_DIR}/minomeet.png"

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd -- "$SCRIPT_DIR/.." && pwd)"
DEFAULT_ICON="$REPO_ROOT/frontend/src-tauri/icons/icon_256x256.png"

if [[ "$MODE" == "uninstall" ]]; then
  rm -f "$TARGET_BIN" "$TARGET_DESKTOP" "$TARGET_ICON"
  echo "Uninstalled Minomeet binary/desktop entry from ${DESTDIR:-/}$PREFIX (user meeting data untouched)."
  exit 0
fi

if [[ -z "$APPIMAGE_PATH" || ! -f "$APPIMAGE_PATH" ]]; then
  echo "Error: provide a valid AppImage via --appimage <path>" >&2
  exit 1
fi

install -d "$(dirname -- "$TARGET_BIN")" "$TARGET_APPS_DIR" "$TARGET_ICON_DIR"
install -m 0755 "$APPIMAGE_PATH" "$TARGET_BIN"

if [[ -f "$DEFAULT_ICON" ]]; then
  install -m 0644 "$DEFAULT_ICON" "$TARGET_ICON"
fi

cat > "$TARGET_DESKTOP" <<EOF
[Desktop Entry]
Name=Minomeet AI
Comment=Privacy-first local meeting assistant
Exec=${BINDIR}/minomeet %U
Icon=minomeet
Terminal=false
Type=Application
Categories=AudioVideo;Office;Productivity;
EOF
chmod 0644 "$TARGET_DESKTOP"

echo "Installed Minomeet to $TARGET_BIN"
echo "Desktop entry written to $TARGET_DESKTOP"
