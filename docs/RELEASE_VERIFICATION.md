# Release Verification & Signed Git Tag Policy (`signed_releases` & `version_tags_signed`)

Minomeet AI distributes cross-platform installers verified with **SHA-256 checksums**, **Minisign updater signatures**, **keyless Sigstore Cosign signatures**, **SLSA Build Provenance attestations**, **SPDX/CycloneDX SBOMs**, and optional **offline GPG signatures**.

---

## 1. Public Key Fingerprints & Verification Channels

| Mechanism | Verification Scope | Public Verification Material |
|---|---|---|
| **Tauri Updater / Minisign (Ed25519)** | Auto-updater tarballs/installers & `latest.json` | Embedded in `frontend/src-tauri/tauri.conf.json` (`plugins.updater.pubkey`): `RWUK+k9g+5X4Qb1j6F0/y4HehIvqTc6F/1pmFxyf08iMRQ7WWDUNzAvUN` (Minisign key ID `6F107EE53ED893FE`) |
| **Sigstore Cosign (Keyless OIDC)** | `SHA256SUMS.txt` covering all DMG, MSI, EXE, DEB, AppImage installers | Ephemeral OIDC certificate bound to `.github/workflows/release.yml` on `https://github.com/shareefmx/Minomeet` (`SHA256SUMS.txt.sigstore.json`) |
| **SLSA Build Provenance** | Every release DMG, MSI, EXE, DEB, AppImage | GitHub Artifact Attestations (`actions/attest-build-provenance`, verifiable via `gh attestation verify`) |
| **Offline GPG (Maintainer Key)** | Optional detached signature `SHA256SUMS.txt.asc` + annotated signed Git tags (`git tag -s`) | Release asset `minomeet-release.asc` signed by maintainer offline key (`scripts/sign-release-offline.sh`) |

*(Note on OS Trust Prompts: OpenSSF release signatures, Minisign, Cosign, and GPG verify publisher integrity and download authenticity cleanly, **but do not remove Windows SmartScreen or Apple Gatekeeper dialogs**, which require paid Microsoft Authenticode / Apple Developer ID notarization credentials.)*

---

## 2. User Verification Commands

Download your installer plus `SHA256SUMS.txt` (and `SHA256SUMS.txt.sigstore.json` / `SHA256SUMS.txt.asc` + `minomeet-release.asc` if present) from [GitHub Releases](https://github.com/shareefmx/Minomeet/releases/latest):

### macOS
```sh
shasum -a 256 -c SHA256SUMS.txt --ignore-missing
# Optional Sigstore bundle check (requires cosign CLI):
cosign verify-blob --bundle SHA256SUMS.txt.sigstore.json \
  --certificate-identity-regexp "^https://github\.com/shareefmx/Minomeet/\.github/workflows/release\.yml@" \
  --certificate-oidc-issuer "https://token.actions.githubusercontent.com" SHA256SUMS.txt
# Optional GitHub CLI provenance check:
gh attestation verify Minomeet_*_aarch64.dmg --repo shareefmx/Minomeet
```

### Windows (PowerShell)
```powershell
Get-FileHash .\Minomeet_*_x64-setup.exe -Algorithm SHA256
# Compare output hash with the corresponding line in SHA256SUMS.txt
# Optional GitHub CLI provenance check:
gh attestation verify .\Minomeet_*_x64-setup.exe --repo shareefmx/Minomeet
```

### Linux
```sh
sha256sum -c SHA256SUMS.txt --ignore-missing
# If GPG signature is attached:
gpg --import minomeet-release.asc
gpg --verify SHA256SUMS.txt.asc SHA256SUMS.txt
# Or test Sigstore bundle:
cosign verify-blob --bundle SHA256SUMS.txt.sigstore.json \
  --certificate-identity-regexp "^https://github\.com/shareefmx/Minomeet/\.github/workflows/release\.yml@" \
  --certificate-oidc-issuer "https://token.actions.githubusercontent.com" SHA256SUMS.txt
```

---

## 3. Private Key Separation & Compromised Key Response

- **Private Key Separation:** No private GPG key or signing password is ever committed to Git or bundled in installers. Keyless Cosign & SLSA provenance rely on short-lived GitHub OIDC tokens (`id-token: write`) with zero stored private key material; offline GPG signing uses [`scripts/sign-release-offline.sh`](../scripts/sign-release-offline.sh) on the maintainer's local machine. Only `TAURI_SIGNING_PRIVATE_KEY` (used exclusively by Tauri updater `.sig` generation in protected release builds) resides in GitHub Actions Secrets, separate from public distribution URLs.
- **Compromise / Rotation Response:** Immediately revoke compromised keys, publish a GitHub Security Advisory, rotate `TAURI_SIGNING_PRIVATE_KEY` + `tauri.conf.json` `pubkey` (or new GPG subkey), and re-issue signed checksums cleanly.

---

## 4. Signed Git Tag Release Policy (`version_tags_signed`)

- **Policy:** Going forward, every major (`vX.0.0`), minor (`v0.Y.0`), and publicly disclosed security-fix release tag **must** be an annotated GPG-signed Git tag created offline via `git tag -s vX.Y.Z` (helper: [`scripts/sign-release-offline.sh`](../scripts/sign-release-offline.sh)) before running `.github/workflows/release.yml`, which verifies `git verify-tag "v${VERSION}"`.
- **Verify Any Signed Tag:**
  ```sh
  git fetch --tags
  git verify-tag vX.Y.Z
  ```
- **Honest Historical Status:** Existing historical tags created automatically by prior GitHub Release workflows (`v0.1.18`–`v0.1.30`) are lightweight/unsigned (`git verify-tag` returns non-zero). Published tags are preserved unmodified to avoid rewriting immutable release history; future releases enforce `git tag -s`.
