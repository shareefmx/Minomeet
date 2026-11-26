#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

echo "=== Minomeet Icon Asset Generator ==="
echo "Repo root: $REPO_ROOT"

# Step 1: Run Python image processor
python3 "$SCRIPT_DIR/make-icons.py"

# Step 2: Run Tauri icon generator from frontend
echo "Generating platform icons via Tauri CLI..."
cd "$REPO_ROOT/frontend"
pnpm tauri icon ../design/logo-master.png

# Step 3: Copy icon.icns -> app_icon.icns and icon.ico -> app_icon.ico for compatibility with tauri.conf.json
cp -f "$REPO_ROOT/frontend/src-tauri/icons/icon.icns" "$REPO_ROOT/frontend/src-tauri/icons/app_icon.icns"
cp -f "$REPO_ROOT/frontend/src-tauri/icons/icon.ico" "$REPO_ROOT/frontend/src-tauri/icons/app_icon.ico"

# Step 4: Copy to web companion if present
if [ -d "$REPO_ROOT/Minomeet-prototype/client/dist" ]; then
  cp -f "$REPO_ROOT/frontend/public/logo-collapsed.png" "$REPO_ROOT/Minomeet-prototype/client/dist/"
  cp -f "$REPO_ROOT/frontend/public/logo.png" "$REPO_ROOT/Minomeet-prototype/client/dist/"
  cp -f "$REPO_ROOT/frontend/public/favicon.ico" "$REPO_ROOT/Minomeet-prototype/client/dist/"
fi

echo "=== Icon Asset Generation Finished Successfully ==="
