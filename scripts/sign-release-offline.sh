#!/usr/bin/env bash
# SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
# SPDX-License-Identifier: MIT

set -euo pipefail

# Offline cryptographic release signing & signed-tag helper for maintainers.
# Keeps private GPG signing keys strictly off GitHub Actions runners and
# verifies detached signatures before pushing to GitHub Releases.

usage() {
  cat <<'EOF'
Usage:
  scripts/sign-release-offline.sh --tag v0.1.31 [--gpg-key <KEY_ID_OR_FPR>] [--dir release-assets]
  scripts/sign-release-offline.sh --verify-only --dir release-assets

Operations:
  1. Creates (or verifies) a GPG-signed annotated Git tag (git tag -s).
  2. Detached-signs SHA256SUMS.txt into SHA256SUMS.txt.asc using an offline GPG key.
  3. Exports public key minomeet-release.asc and verifies all signatures before upload.
EOF
}

TAG=""
GPG_KEY=""
ASSETS_DIR="release-assets"
VERIFY_ONLY=0

while [ "$#" -gt 0 ]; do
  case "$1" in
    --tag) TAG="$2"; shift 2 ;;
    --gpg-key) GPG_KEY="$2"; shift 2 ;;
    --dir) ASSETS_DIR="$2"; shift 2 ;;
    --verify-only) VERIFY_ONLY=1; shift 1 ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Unknown option: $1" >&2; usage; exit 2 ;;
  esac
done

SUMS="$ASSETS_DIR/SHA256SUMS.txt"
SIG="$ASSETS_DIR/SHA256SUMS.txt.asc"
PUB="$ASSETS_DIR/minomeet-release.asc"

if [ "$VERIFY_ONLY" -eq 1 ]; then
  test -s "$SUMS"
  test -s "$SIG"
  test -s "$PUB"
  TMP_GPG="$(mktemp -d)"
  trap 'rm -rf "$TMP_GPG"' EXIT
  chmod 700 "$TMP_GPG"
  GNUPGHOME="$TMP_GPG" gpg --batch --import "$PUB"
  GNUPGHOME="$TMP_GPG" gpg --batch --verify "$SIG" "$SUMS"
  (cd "$ASSETS_DIR" && (sha256sum -c SHA256SUMS.txt --ignore-missing || shasum -a 256 -c SHA256SUMS.txt --ignore-missing))
  echo "PASS: Offline GPG signature and SHA256SUMS verified cleanly."
  exit 0
fi

if [ -z "$TAG" ]; then
  echo "Error: --tag is required unless --verify-only is used." >&2
  exit 2
fi

KEY_ARGS=()
if [ -n "$GPG_KEY" ]; then
  KEY_ARGS=(-u "$GPG_KEY")
fi

if ! git rev-parse -q --verify "refs/tags/$TAG" >/dev/null; then
  git tag -s "$TAG" "${KEY_ARGS[@]}" -m "Minomeet release $TAG"
fi
git verify-tag "$TAG"

if [ -f "$SUMS" ]; then
  if [ -n "$GPG_KEY" ]; then
    gpg --batch --yes --default-key "$GPG_KEY" --armor --detach-sign -o "$SIG" "$SUMS"
    gpg --armor --export "$GPG_KEY" > "$PUB"
  else
    gpg --batch --yes --armor --detach-sign -o "$SIG" "$SUMS"
    gpg --armor --export > "$PUB"
  fi
  gpg --verify "$SIG" "$SUMS"
  echo "PASS: Signed $SUMS -> $SIG and verified tag $TAG."
else
  echo "Verified signed Git tag $TAG ($SUMS not present in $ASSETS_DIR; sign checksums after downloading release assets)."
fi
