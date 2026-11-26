#!/usr/bin/env bash
# Minomeet first-run reset (macOS). Developer use only.
# Keeps: source code, node_modules, target/ (unless requested otherwise).
# Usage:
#   scripts/reset-first-run.sh --dry-run          # show what would happen
#   scripts/reset-first-run.sh                    # reset (asks to confirm)
#   scripts/reset-first-run.sh --hide-models      # move models aside (to test downloads)
#   scripts/reset-first-run.sh --restore-models   # move hidden models back
#   scripts/reset-first-run.sh --delete-models    # also delete downloaded models (backed up first)
#   scripts/reset-first-run.sh --clear-recordings # also delete recordings (backed up first)
#   scripts/reset-first-run.sh --clear-next-cache # also remove frontend/.next (build cache)
set -euo pipefail

DRY=0; HIDE=0; RESTORE=0; NEXT=0; YES=0; DEL_MODELS=0; DEL_RECORDINGS=0
for a in "$@"; do case "$a" in
  --dry-run) DRY=1;; --hide-models) HIDE=1;; --restore-models) RESTORE=1;;
  --clear-next-cache) NEXT=1;; --yes) YES=1;;
  --delete-models) DEL_MODELS=1;; --clear-recordings) DEL_RECORDINGS=1;;
  *) echo "Unknown option: $a"; exit 2;; esac; done

IDS=("ai.minomeet.desktop" "com.minomeet.desktop" "com.minomeet.app" "minomeet")
KEYCHAIN_SERVICES=("minomeet-calendar" "ai.minomeet.desktop" "com.minomeet.desktop" "minomeet" "minomeet-ai")
LIB="$HOME/Library"
SUPPORT="$LIB/Application Support"
TS="$(date +%Y%m%d-%H%M%S)"
BACKUP="$HOME/minomeet-reset-backup-$TS"
HOLD_FILE="$HOME/.minomeet-models-hold"
REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"

run() { if [ "$DRY" = 1 ]; then echo "[dry-run] $*"; else eval "$@"; fi; }
say() { printf '\n== %s ==\n' "$*"; }

# ---- restore models mode ----
if [ "$RESTORE" = 1 ]; then
  [ -f "$HOLD_FILE" ] || { echo "No hidden models recorded."; exit 1; }
  while IFS='|' read -r held original; do
    [ -d "$held" ] || { echo "Missing: $held"; continue; }
    mkdir -p "$(dirname "$original")"
    [ -e "$original" ] && { echo "Target exists, not overwriting: $original"; continue; }
    mv "$held" "$original" && echo "Restored: $original"
  done < "$HOLD_FILE"
  rm -f "$HOLD_FILE"; exit 0
fi

say "1. Stop Minomeet and dev servers"
run 'pkill -x minomeet 2>/dev/null || true'
run 'pkill -f "target/debug/minomeet" 2>/dev/null || true'
run 'lsof -ti :3118 2>/dev/null | xargs kill 2>/dev/null || true'
sleep 1

say "2. Snapshot of protected data (models + recordings)"
snap() { for d in "$@"; do [ -d "$d" ] && find "$d" -type f -exec stat -f "%z %N" {} \; 2>/dev/null; done | sort; }
PROTECTED=()
for id in "${IDS[@]}"; do [ -d "$SUPPORT/$id/models" ] && PROTECTED+=("$SUPPORT/$id/models"); done
for r in "$HOME/Movies/minomeet-recordings" "$HOME/Documents/Minomeet/Recordings"; do [ -d "$r" ] && PROTECTED+=("$r"); done
echo "Protected folders:"; printf '  %s\n' "${PROTECTED[@]:-none}"
BEFORE="$(mktemp)"; snap "${PROTECTED[@]:-}" > "$BEFORE" || true
echo "Protected file count: $(wc -l < "$BEFORE" | tr -d ' ')"

if [ "$DRY" = 0 ] && [ "$YES" = 0 ]; then
  echo; echo "This clears settings, database, onboarding flags, tokens, caches."
  echo "Backup will be saved to: $BACKUP"
  read -r -p "Type RESET to continue: " ans; [ "$ans" = "RESET" ] || { echo "Cancelled."; exit 1; }
fi

say "3. Backup (everything into $BACKUP)"
run "mkdir -p '$BACKUP'"
for id in "${IDS[@]}"; do
  if [ -d "$SUPPORT/$id" ]; then
    if [ "$DEL_MODELS" = 1 ]; then
      run "rsync -a '$SUPPORT/$id/' '$BACKUP/support-$id/'"
    else
      run "rsync -a --exclude 'models' '$SUPPORT/$id/' '$BACKUP/support-$id/'"
    fi
  fi
done
if [ "$DEL_RECORDINGS" = 1 ]; then
  for r in "$HOME/Movies/minomeet-recordings" "$HOME/Documents/Minomeet/Recordings"; do
    if [ -d "$r" ]; then
      run "rsync -a '$r/' '$BACKUP/recordings/'"
    fi
  done
fi

say "4. Clear app data"
for id in "${IDS[@]}"; do
  D="$SUPPORT/$id"
  [ -d "$D" ] || continue
  if [ "$DEL_MODELS" = 1 ]; then
    run "rm -rf '$D'"
  else
    while IFS= read -r item; do
      run "rm -rf '$item'"
    done < <(find "$D" -mindepth 1 -maxdepth 1 ! -name models)
    if [ "$HIDE" = 1 ] && [ -d "$D/models" ]; then
      HELD="$HOME/minomeet-models-hold-$id-$TS"
      run "mv '$D/models' '$HELD'"
      run "echo '$HELD|$D/models' >> '$HOLD_FILE'"
      echo "Models moved aside: $HELD (restore with --restore-models)"
    fi
  fi
done
if [ "$DEL_RECORDINGS" = 1 ]; then
  for r in "$HOME/Movies/minomeet-recordings" "$HOME/Documents/Minomeet/Recordings"; do
    [ -d "$r" ] && run "rm -rf '$r'"
  done
fi

say "5. Clear WebView storage, caches, prefs, logs, saved state"
for id in "${IDS[@]}"; do
  for p in "$LIB/WebKit/$id" "$LIB/Caches/$id" "$LIB/HTTPStorages/$id" \
           "$LIB/Saved Application State/$id.savedState" "$LIB/Preferences/$id.plist" \
           "$LIB/Logs/$id" "$LIB/Application Support/CrashReporter/minomeet"*; do
    [ -e "$p" ] && run "rm -rf '$p'"
  done
  run "defaults delete '$id' 2>/dev/null || true"
done
run 'killall cfprefsd 2>/dev/null || true'

say "6. Remove saved keys from the macOS keychain"
for svc in "${KEYCHAIN_SERVICES[@]}"; do
  if [ "$DRY" = 1 ]; then
    security find-generic-password -s "$svc" >/dev/null 2>&1 && echo "[dry-run] would delete keychain items for service: $svc"
  else
    n=0; while security delete-generic-password -s "$svc" >/dev/null 2>&1; do n=$((n+1)); done
    [ "$n" -gt 0 ] && echo "Deleted $n keychain item(s) for: $svc"
  fi
done

say "7. Temporary files"
run 'rm -rf "${TMPDIR:-/tmp}"/minomeet* /tmp/minomeet* 2>/dev/null || true'
if [ "$NEXT" = 1 ]; then run "rm -rf '$REPO_ROOT/frontend/.next'"; fi

say "8. Verify protected data status"
AFTER="$(mktemp)"; snap "${PROTECTED[@]:-}" > "$AFTER" || true
if [ "$DEL_MODELS" = 1 ] || [ "$DEL_RECORDINGS" = 1 ]; then
  echo "Models and/or recordings cleared as requested; safely preserved in $BACKUP."
elif [ "$HIDE" = 1 ] && [ "$DRY" = 0 ]; then
  echo "Models were moved aside on purpose; skipping model comparison."
elif diff -q "$BEFORE" "$AFTER" >/dev/null; then echo "PASS: models and recordings identical."
else echo "FAIL: protected files changed!"; diff "$BEFORE" "$AFTER" | head -20; exit 1; fi

say "9. Verify clean first-run state"
FAIL=0
chk() { if [ "$DRY" = 1 ]; then return; fi; if eval "$2"; then echo "PASS: $1"; else echo "FAIL: $1"; FAIL=1; fi; }
for id in "${IDS[@]}"; do
  D="$SUPPORT/$id"
  chk "$id: no onboarding file"   "[ ! -d '$D' ] || [ -z \"\$(find '$D' -name 'onboarding-status*' 2>/dev/null)\" ]"
  chk "$id: no sqlite database"   "[ ! -d '$D' ] || [ -z \"\$(find '$D' -name '*.sqlite*' 2>/dev/null)\" ]"
  chk "$id: no settings/token files" "[ ! -d '$D' ] || [ -z \"\$(find '$D' \\( -name 'settings*' -o -name 'calendar_tokens*' -o -name 'calendar.key' \\) 2>/dev/null)\" ]"
  if [ "$DEL_MODELS" = 1 ]; then
    chk "$id: no models on disk" "[ ! -d '$D/models' ] || [ -z \"\$(find '$D/models' -type f 2>/dev/null)\" ]"
  fi
done
if [ "$DEL_RECORDINGS" = 1 ]; then
  chk "no recordings on disk" "[ ! -d '$HOME/Movies/minomeet-recordings' ] || [ -z \"\$(find '$HOME/Movies/minomeet-recordings' -type f 2>/dev/null)\" ]"
fi
if [ "$NEXT" = 1 ]; then
  chk "no .next cache" "[ ! -d '$REPO_ROOT/frontend/.next' ]"
fi
for svc in "${KEYCHAIN_SERVICES[@]}"; do chk "keychain empty: $svc" "! security find-generic-password -s '$svc' >/dev/null 2>&1"; done
chk "port 3118 free" "! lsof -ti :3118 >/dev/null 2>&1"

echo; echo "Backup: $BACKUP"
[ "$FAIL" = 0 ] && echo "Ready. Start with: cd frontend && pnpm tauri:dev:metal" || { echo "Some checks failed."; exit 1; }
