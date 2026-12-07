#!/usr/bin/env bash
# SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
# SPDX-License-Identifier: MIT

set -e

# Target binary path resolution
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

DEBUG_BIN=""
if [ -f "$REPO_ROOT/target/debug/minomeet" ]; then
  DEBUG_BIN="$REPO_ROOT/target/debug/minomeet"
elif [ -f "$REPO_ROOT/frontend/src-tauri/target/debug/minomeet" ]; then
  DEBUG_BIN="$REPO_ROOT/frontend/src-tauri/target/debug/minomeet"
fi

if [ -z "$DEBUG_BIN" ]; then
  echo "⚠️ Target debug binary not found. Build the app first (e.g. pnpm tauri:dev:metal)."
  exit 0
fi

# Determine signing identity (defaults to free ad-hoc signing; optional override via APPLE_SIGNING_IDENTITY)
IDENTITY="${APPLE_SIGNING_IDENTITY:--}"

echo "✍️ Signing $DEBUG_BIN with identity '$IDENTITY' (identifier: ai.minomeet.desktop)..."
codesign --force --sign "$IDENTITY" --timestamp=none --identifier ai.minomeet.desktop "$DEBUG_BIN"

echo "✅ Binary signed successfully:"
codesign -dv --verbose=1 "$DEBUG_BIN" 2>&1 | grep -E "Identifier|Signature|TeamIdentifier|Authority" || true
