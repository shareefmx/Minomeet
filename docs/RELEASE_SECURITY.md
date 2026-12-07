# Release Security & Distribution Integrity

This document explains how Minomeet builds, verifies, attests, and distributes installers across macOS, Windows, and Linux.

## Release Workflow Controls (`.github/workflows/release.yml`)

1. **Duplicate & Concurrency Protection:** `concurrency` locks release runs per ref (`cancel-in-progress: false`), and `create-release` checks `git rev-parse refs/tags/v<VERSION>` so duplicate tags are rejected before packaging.
2. **Version Parity Verification:** `scripts/verify-release.mjs` ensures `frontend/package.json`, `frontend/src-tauri/Cargo.toml`, `frontend/src-tauri/tauri.conf.json`, and `CHANGELOG.md` match before publication.
3. **Per-Platform Portability Checks:**
   - **macOS:** `scripts/sign-macos-sidecars.sh` + `scripts/check-dylibs.sh` fail builds if any Mach-O binary references `/opt/homebrew/`, `/usr/local/`, or non-portable rpaths; `liblzma` compiles statically (`LZMA_API_STATIC=1`).
   - **Windows:** `.github/verify-portable-ggml.cjs` verifies GGML portability before bundling.
   - **Linux:** `.github/verify-portable-ggml.cjs` + `scripts/verify-linux-packages.sh` validate `.deb` metadata, `ldd` resolution, and `.AppImage` extraction cleanly without `libwayland-client.so*`.
4. **Integrity Checksums, SBOM & Provenance:**
   - **Updater Signatures:** Minisign signatures (`.sig`) are verified against `plugins.updater.pubkey` using `minisign -Vm` before generating `latest.json`.
   - **SHA-256 Checksums:** `SHA256SUMS.txt` is generated for every DMG, MSI, EXE, DEB, and AppImage.
   - **Optional GPG Checksum Signature:** When `GPG_PRIVATE_KEY` is configured in GitHub Secrets, CI detached-signs `SHA256SUMS.txt` into `SHA256SUMS.txt.asc` + `minomeet-release.asc`.
   - **SBOM & Artifact Attestation:** `anchore/sbom-action` generates `minomeet-sbom.spdx.json` and `minomeet-sbom.cdx.json`, and `actions/attest-build-provenance` issues SLSA provenance attestations for release installers.

## Platform Signing Status & OS Warnings

- **Important:** SHA-256 checksums, OpenSSF badges, SBOMs, and GitHub artifact attestations **do not** bypass **Windows SmartScreen** or **Apple Gatekeeper** prompts.
- **macOS:** Builds use free ad-hoc signing (`signingIdentity: "-"`) and are **not notarized by Apple**. Eliminating Gatekeeper dialogs requires enrolling in the paid Apple Developer Program ($99/year) with Developer ID certificates + `notarytool`.
- **Windows:** Installers are currently unsigned (`sign-binaries: false`), though [sign-windows.ps1](../frontend/src-tauri/scripts/sign-windows.ps1) is pre-wired for DigiCert KeyLocker (`DIGICERT_KEYPAIR_ALIAS`), and Microsoft Store / SignPath OSS options are documented separately.
