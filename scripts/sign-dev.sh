#!/usr/bin/env bash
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

# Determine signing identity
IDENTITY="${APPLE_SIGNING_IDENTITY:-}"

if [ -z "$IDENTITY" ]; then
  # Auto-detect Apple Development identity from macOS Keychain
  AUTO_ID=$(security find-identity -v -p codesigning 2>/dev/null | grep "Apple Development:" | head -n 1 | sed -E 's/.*"([^"]+)".*/\1/')
  if [ -n "$AUTO_ID" ]; then
    IDENTITY="$AUTO_ID"
    echo "🔍 Detected Apple Development identity: $IDENTITY"
  fi
fi

if [ -z "$IDENTITY" ]; then
  echo "⚠️ No code-signing identity found in environment (APPLE_SIGNING_IDENTITY) or Keychain."
  echo "ℹ️ Run 'security find-identity -v -p codesigning' to list identities."
  echo "ℹ️ Signing with ad-hoc identity and fixed identifier 'ai.minomeet.desktop'..."
  codesign --force --sign - --identifier ai.minomeet.desktop "$DEBUG_BIN"
else
  echo "✍️ Signing $DEBUG_BIN with identity '$IDENTITY' (identifier: ai.minomeet.desktop)..."
  codesign --force --sign "$IDENTITY" --identifier ai.minomeet.desktop "$DEBUG_BIN"
fi

echo "✅ Binary signed successfully:"
codesign -dv --verbose=1 "$DEBUG_BIN" 2>&1 | grep -E "Identifier|Signature|TeamIdentifier|Authority" || true
