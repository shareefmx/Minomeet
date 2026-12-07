# Release Security & Distribution Integrity

This document summarizes `.github/workflows/release.yml` integrity controls. See [docs/RELEASE_VERIFICATION.md](RELEASE_VERIFICATION.md) for full user verification commands, public key fingerprints, and our signed Git tag policy.

## Release Workflow Controls (`.github/workflows/release.yml`)

1. **Duplicate & Signed-Tag Verification:** Concurrency locks per ref; `create-release` checks `refs/tags/v<VERSION>` and enforces `git verify-tag` when triggered on a pre-created release tag.
2. **Version Parity Verification:** `scripts/verify-release.mjs --pre-release` confirms `frontend/package.json`, `frontend/src-tauri/Cargo.toml`, `frontend/src-tauri/tauri.conf.json`, and `CHANGELOG.md` match before packaging.
3. **All Actions Pinned to 40-Character SHAs:** All third-party GitHub Actions in `release.yml`, `build.yml`, `build-macos.yml`, `build-linux.yml`, `build-windows.yml`, `ci.yml`, and `security.yml` are pinned to immutable commit SHAs.
4. **Per-Platform Portability Checks:**
   - **macOS:** `scripts/sign-macos-sidecars.sh` + `scripts/check-dylibs.sh` reject `/opt/homebrew/` or `/usr/local/` leaks; `liblzma` compiles statically (`LZMA_API_STATIC=1`).
   - **Windows & Linux:** `.github/verify-portable-ggml.cjs` verifies portable `x86-64-v2` builds; `scripts/verify-linux-packages.sh` validates `.deb` & `.AppImage` extraction cleanly.
5. **Cryptographic Signing, Provenance & SBOMs:**
   - **Updater Signatures:** Minisign `.sig` verified against `plugins.updater.pubkey` via `minisign -Vm` before publishing `latest.json`.
   - **Keyless Sigstore Cosign:** Signs `SHA256SUMS.txt` into `SHA256SUMS.txt.sigstore.json` via short-lived OIDC (`id-token: write`, no long-lived CI private key stored) and verifies immediately with `cosign verify-blob`.
   - **SLSA Provenance & SBOMs:** `actions/attest-build-provenance` + `anchore/sbom-action` (SPDX & CycloneDX JSON).
   - **Offline / Optional GPG:** Supports detached-signing `SHA256SUMS.txt.asc` offline via `scripts/sign-release-offline.sh`.

## Platform Signing Disclosure
- OpenSSF checksums, Minisign, Cosign, SBOMs, and GitHub Attestations verify integrity **but do not suppress** Windows SmartScreen or Apple Gatekeeper dialogs without paid commercial Authenticode / Apple Developer ID certificates.
- Windows releases set `sign-binaries: false` by default cleanly ([`sign-windows.ps1`](../frontend/src-tauri/scripts/sign-windows.ps1) is pre-wired for DigiCert KeyLocker when configured).
