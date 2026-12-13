<!--
SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
SPDX-License-Identifier: MIT
-->

# Minomeet AI — Security & Trust Center

This is a dated, evidence-based summary. It distinguishes current measurements and release attachments from capabilities configured in CI. Open the [live security page](https://minomeet.in/security/) for metrics refreshed during website deployment and the exact latest release inventory.

**Snapshot checked:** 2026-12-13 · **Main commit:** `037a053ff8d5e5070f9800cadebed091a9225d49` · **Latest stable release:** [`v0.1.33`](https://github.com/shareefmx/Minomeet/releases/tag/v0.1.33).

## 1. Current project signals

| Program | Verified status in this snapshot | Source and scope |
|---|---|---|
| OpenSSF Scorecard | **7.1 / 10** | Official Scorecard API reported `main` commit `037a053` on 2026-12-13. [Scorecard viewer](https://scorecard.dev/viewer/?uri=github.com/shareefmx/Minomeet). |
| OpenSSF Best Practices | **Gold** | Official Project 17654 badge/API reports Gold; last update shown by the API was 2026-12-08. This is a project self-assessment against published criteria, not a penetration test. [Project assessment](https://www.bestpractices.dev/projects/17654). |
| Codecov | **80.19% overall** | `60,925 / 75,975` lines. The `frontend` flag is `91.10%`; `backend` is `75.94%`. Production source remains in scope; no artificial exclusions were added. [Codecov dashboard](https://app.codecov.io/gh/shareefmx/Minomeet). |
| REUSE | **Compliant** | REUSE workflow `49101122445` passed for the current main commit. [REUSE report](https://api.reuse.software/info/github.com/shareefmx/Minomeet). |
| GitHub Actions | **Latest checked main runs passed** | CI `49101122448`, Build Test `49101122499`, CodeQL `49101122483`, Security Scanning `49101122407`, fuzz `49101122423`, REUSE `49101122445`, Scorecard `49101122532`, and SonarCloud `49101122437` passed for main commit `037a053`. Release run `49101169110` also passed and published v0.1.33. |

The website's metrics snapshot fetches these public services during its build and serves same-origin JSON. If a source is unavailable, it keeps the last successful value and labels it stale; the page links to each source. The website does not call Codecov or OpenSSF APIs directly from a visitor's browser.

## 2. Security checks in CI

The project runs:

- GitHub CodeQL for Rust, JavaScript/TypeScript, and workflow analysis.
- Semgrep, Gitleaks, OSV-Scanner, `cargo audit`, `cargo deny`, and `pnpm audit` through the security workflow.
- Continuous fuzz boundary checks and `cargo-fuzz` targets through the fuzz workflow.
- REUSE/SPDX compliance through the REUSE workflow.
- OpenSSF Scorecard through its scheduled and event-triggered workflow.
- DCO sign-off checks for contributed commits.

Successful automation only describes the commit and checks shown by a workflow run. It does not prove that the product has no vulnerabilities. Dependency audit output may include unmaintained-crate notices without a fixed upstream version; inspect the current job logs and [`DEPENDENCY_SECURITY.md`](DEPENDENCY_SECURITY.md) before treating such notices as resolved.

## 3. Current release verification evidence

The latest stable release checked here is `v0.1.33`:

| Evidence | Attached? | Limitation |
|---|---:|---|
| `SHA256SUMS.txt` | Yes | Confirms a downloaded file matches the published digest. |
| Tauri updater `.sig` sidecars and `latest.json` | Yes | Used by Tauri's updater verification; not a Sigstore signature on the checksum manifest. |
| `SHA256SUMS.txt.sigstore.json` | Yes | Sigstore bundle for the checksum manifest. |
| SPDX and CycloneDX SBOMs | Yes | Both SBOM formats are attached to this release. |
| GitHub build provenance bundle | Yes | Provenance evidence for the release build. |
| GPG checksum signature | No | No offline GPG signature is attached. |

The v0.1.33 release workflow validated the Cosign manifest bundle, both SBOM formats, and GitHub build provenance before publishing. Independent checks verified all 20 assets, six checksums, six updater signatures, the checksum Sigstore bundle, and six installer attestations. Check the [release asset list](https://github.com/shareefmx/Minomeet/releases/tag/v0.1.33) and [release verification guide](RELEASE_VERIFICATION.md) for its exact evidence files.

## 4. Platform signing and installation limits

- **macOS:** Current releases do not have Apple Developer ID distribution signing or notarization because the project does not currently have a paid Apple Developer Program membership. App bundles are ad-hoc signed. After verifying the source and checksum, a user may need Apple's supported **System Settings → Privacy & Security → Open Anyway** process. If macOS reports malware, an invalid signature, a damaged app, or another genuine integrity problem, stop and report it. Do not remove quarantine or bypass Gatekeeper.
- **Windows:** Current MSI and setup EXE releases do not have publicly trusted publisher signing through Microsoft Azure Artifact Signing or another trusted certificate. SmartScreen may warn. Verify the exact release asset and checksum; do not disable SmartScreen. Stop and report malware, invalid-signature, or file-damage warnings.
- **Linux:** The current release provides x64 DEB and AppImage files. No RPM is attached.

Ad-hoc signing, SHA-256 checksums, Sigstore/Cosign, build attestations, SBOMs, and OpenSSF badges do not replace platform signing or notarization. Lack of platform signing alone does not establish safety or danger. Sponsorship can help fund platform signing, independent reviews, infrastructure, and maintenance through [GitHub Sponsors](https://github.com/sponsors/shareefmx).

The official [macOS installer](https://minomeet.in/install.sh), [Linux installer](https://minomeet.in/install-linux.sh), and [Windows PowerShell installer](https://minomeet.in/install.ps1) select stable GitHub release assets and verify the exact checksum-manifest entry. They verify attached Sigstore or GitHub provenance evidence and fail if such evidence exists but its verifier is unavailable. The macOS script detects Apple Silicon, Intel, and Rosetta, inspects the DMG/app bundle, asks before replacement, and does not use `sudo` or remove quarantine. Linux defaults to a per-user x86_64 AppImage install under `~/.local`; the optional DEB flow asks before using `sudo apt-get`. Windows uses the standard MSI and UAC flow without changing PowerShell execution policy or disabling SmartScreen. All provide safe metadata-check or package dry-run modes, and none remove user data.

## 5. Data handling and reporting

Minomeet stores meetings, transcripts, and notes locally by default. Speech models run on the device. Optional cloud AI, calendar synchronization, user-selected webhooks, model downloads, and GitHub update checks create network traffic only when configured or requested. Credentials are stored using platform secure storage and are not included in JSON backups.

Report suspected vulnerabilities privately through [GitHub Private Vulnerability Reporting](https://github.com/shareefmx/Minomeet/security/advisories/new). See [`SECURITY.md`](../SECURITY.md), [`VULNERABILITY_RESPONSE.md`](VULNERABILITY_RESPONSE.md), [`PRIVACY_ARCHITECTURE.md`](PRIVACY_ARCHITECTURE.md), and [`THREAT_MODEL.md`](THREAT_MODEL.md) for policy and technical detail.

## 6. Known limitations

- Automated badges, CI runs, coverage, and the OpenSSF assessment are not independent penetration-test results.
- macOS releases are not Apple notarized; Windows installers are not Authenticode signed.
- Release evidence varies by version; check the attachment list for the specific release you install. v0.1.33 includes its checksum manifest, Sigstore bundle, SBOMs, and build-provenance bundle.
- Coverage is above 80% overall, but the backend flag remains below 80%. Both frontend and backend source paths remain counted.
- Maintainer diversity and independent code review depend on external human contributors and cannot be satisfied by automation.
