# Release verification

This guide distinguishes files that are attached to the current release from evidence that the release workflow is configured to generate. Check the [live security page](https://minomeet.in/security/) and [GitHub release](https://github.com/shareefmx/Minomeet/releases/latest) for the current stable version and exact asset list before using optional verification steps.

## Current published release

Last verified: **2026-12-12**, stable release `v0.1.32`.

| Evidence or file | Attached to `v0.1.32`? | What it verifies |
|---|---:|---|
| `SHA256SUMS.txt` | Yes | Published SHA-256 values for the release files. |
| Tauri updater `.sig` sidecars and `latest.json` | Yes | Tauri updater signature material for supported auto-update artifacts; distinct from Sigstore. |
| `SHA256SUMS.txt.sigstore.json` | Yes | Sigstore verification bundle for the checksum manifest. |
| `minomeet-sbom.spdx.json` and `minomeet-sbom.cdx.json` | Yes | SPDX and CycloneDX software bills of materials. |
| `minomeet-v0.1.32-provenance.sigstore.json` | Yes | GitHub Actions build provenance bundle. |
| GPG detached checksum signature | No | No GPG checksum signature is attached. |

The v0.1.32 release workflow passed all four platform build jobs and `validate-and-publish`; its validation checked the checksum bundle, updater signatures, provenance, and SBOM evidence before publication. All 20 published asset URLs returned HTTP 200 during the 2026-12-12 check. The v0.1.31 Apple Silicon and Intel DMGs were previously downloaded and matched against that release's manifest; those historical app bundles reported version `0.1.31` and `LSMinimumSystemVersion=10.13`, and `codesign --verify --deep --strict` passed for both. Current builds are ad-hoc signed, not Apple Developer ID signed or notarized. The plist minimum is 10.13; Apple Silicon hardware requires macOS 11 or later.

## Official command-line installers

The platform-aware commands on the website fetch the official installer scripts from `minomeet.in`; each script selects the current stable release and verifies the platform asset against `SHA256SUMS.txt`. Inspect the [macOS](https://minomeet.in/install.sh), [Linux](https://minomeet.in/install-linux.sh), or [Windows](https://minomeet.in/install.ps1) script before running it if you want to review its behavior. Linux defaults to a per-user x86_64 AppImage install; its optional Debian package path asks before using `sudo apt-get`. Windows installs the x64 MSI with the normal UAC flow and does not change execution policy.

The installers check any Sigstore checksum bundle or GitHub build-provenance bundle attached to a release. If such evidence is present but its verifier is unavailable or verification fails, installation stops. The `--check`/`-Check` mode reads release metadata and the checksum manifest without downloading the package. The `--dry-run`/`-DryRun` mode downloads and verifies the package without installing it. Neither mode converts a checksum match into independent proof of publisher identity; see [the evidence table](#verify-stronger-evidence-when-a-release-includes-it) for what is attached to each release.

## Verify an attached checksum manifest

Download the platform installer and `SHA256SUMS.txt` from the same official GitHub release. Use the matching command:

### macOS

```sh
shasum -a 256 -c --ignore-missing SHA256SUMS.txt
```

### Linux

```sh
sha256sum -c --ignore-missing SHA256SUMS.txt
```

### Windows PowerShell

```powershell
Get-FileHash .\Minomeet_0.1.32_x64-setup.exe -Algorithm SHA256
```

Compare the displayed hash to the exact installer entry in `SHA256SUMS.txt`. A matching digest detects file corruption or a mismatch with that manifest. If the downloaded file is absent from the manifest, a checksum does not match, or the current release page lists unexpected assets, stop and report the problem.

## Verify stronger evidence when a release includes it

The release workflow is configured to generate a keyless Cosign bundle, SPDX and CycloneDX SBOMs, and GitHub build provenance. It attaches the GitHub Actions provenance bundle as `minomeet-v<VERSION>-provenance.sigstore.json`; the platform installers look for that exact filename and require verification when it exists. For each release, the workflow now requires its provenance bundle and required evidence files before making the release public. These files are usable only after they appear in that release's attachment list.

If `SHA256SUMS.txt.sigstore.json` is attached, verify the manifest with Cosign:

```sh
cosign verify-blob \
  --bundle SHA256SUMS.txt.sigstore.json \
  --certificate-identity-regexp '^https://github\.com/shareefmx/Minomeet/\.github/workflows/release\.yml@' \
  --certificate-oidc-issuer 'https://token.actions.githubusercontent.com' \
  SHA256SUMS.txt
```

If GitHub build provenance is attached for a downloaded artifact, install the GitHub CLI and verify that artifact against this repository:

```sh
gh attestation verify Minomeet_0.1.32_aarch64.dmg --repo shareefmx/Minomeet
```

If either file is absent, do not substitute a badge, workflow configuration, or a sidecar for another signature type. The current status is listed on the [security page](https://minomeet.in/security/).

## Platform signing limitations

- **macOS:** Releases use an ad-hoc signature. They are not signed with an Apple Developer ID certificate and are not notarized by Apple. After verifying the source and checksum, macOS may require the documented **System Settings → Privacy & Security → Open Anyway** flow. If it says the app is damaged or the checksum does not match, stop; do not remove quarantine or bypass Gatekeeper. See [Apple's instructions](https://support.apple.com/en-us/102445) and the [installation guide](INSTALLATION.md).
- **Windows:** The EXE and MSI installers do not have an Authenticode publisher certificate. SmartScreen may warn. Verify the exact file and source; do not disable SmartScreen.
- **Linux:** Use the published DEB or AppImage only after verifying its manifest entry. No RPM is currently attached.

## Key handling and tags

No private key or password belongs in the source tree or release assets. Keyless Cosign and GitHub attestations use short-lived GitHub Actions OIDC identity. The Tauri updater signing key is stored only in protected GitHub Actions secrets and has a corresponding public key in `frontend/src-tauri/tauri.conf.json`.

The v0.1.32 build uses updater public key ID `4A2116F4E71DB7E9`, introduced in v0.1.31. Users on v0.1.30 or earlier must perform a one-time manual installation of the latest release after verifying the official package checksum. The older app cannot verify an updater signature made by the new key; once v0.1.31 or later is installed, subsequent updater signatures are checked against the new embedded public key. Never bypass Minisign verification.

Historical release tags `v0.1.18` through `v0.1.30` were created as unsigned lightweight tags. They are preserved. New public release tags follow the signed-tag policy in `.github/workflows/release.yml`; verify a tag with:

```sh
git fetch --tags
git verify-tag vX.Y.Z
```
