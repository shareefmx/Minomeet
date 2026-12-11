<!--
SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
SPDX-License-Identifier: MIT
-->

# Minomeet Quality and Security Report

**Snapshot checked:** 2026-12-11 · **Main source commit:** `77aec45688790575ffe16fd291d2fc8f846833f8` · **Latest stable:** [`v0.1.31`](https://github.com/shareefmx/Minomeet/releases/tag/v0.1.31).

## Current measurements

| Measure | Result | Source |
|---|---:|---|
| Combined Codecov line coverage | **80.05%** (`60,575 / 75,670` lines; 242 files) | [Codecov main](https://app.codecov.io/gh/shareefmx/Minomeet) |
| Frontend flag | **91.08%** (`19,325 / 21,217` lines; 112 files) | [Codecov frontend](https://app.codecov.io/gh/shareefmx/Minomeet/flags/frontend) |
| Backend flag | **75.75%** (`41,252 / 54,453` lines; 130 files) | [Codecov backend](https://app.codecov.io/gh/shareefmx/Minomeet/flags/backend) |
| OpenSSF Scorecard | **7.1 / 10** (current main workflow passed) | [Scorecard API](https://api.scorecard.dev/projects/github.com/shareefmx/Minomeet) |
| OpenSSF Best Practices | **Gold** (official project badge) | [Project 17654](https://www.bestpractices.dev/projects/17654) |
| REUSE | **Compliant**; service reported `991 / 991` files on 2026-12-11 | [REUSE report](https://api.reuse.software/info/github.com/shareefmx/Minomeet) |

The combined line coverage is above 80% without excluding production paths. The frontend flag is above 80%; the backend flag remains below it. The Codecov project target is 85% with an informational status while below target. The Codecov API returned no branch coverage records in this snapshot, so branch coverage is **not measured** and must not be interpreted as 100%.

Coverage is reported for `frontend/src/` and `frontend/src-tauri/src/` with separate `frontend` and `backend` flags. The denominator includes files without coverage records; the configuration does not omit difficult source files to raise the percentage. The figures above come from Codecov's public `main` totals and are not the same as older local test-run tables in this repository.

## CI and test status

The main-branch CI, three-platform Build Test, CodeQL, Security Scanning, REUSE/SPDX, Scorecard, and SonarCloud runs on source commit `77aec456` all completed successfully on 2026-12-11. The v0.1.31 release workflow completed on its release source commit `595c642`; later main changes were documentation and quality-report updates. Open the [workflow page](https://github.com/shareefmx/Minomeet/actions) to see exact runs, job summaries, and test counts. A successful workflow means that run completed successfully; it is not an independent audit.

The build workflow runs frontend type checking, linting and tests, Rust formatting/Clippy and unit/integration tests, and coverage generation/upload. The security workflow runs Semgrep, secret/dependency checks, and audit tooling. The fuzz workflow runs the configured sanitizer and fuzz-boundary suites. The REUSE workflow checks SPDX licensing. DCO enforcement applies to commits.

## Dependency audit notes

The main security workflow on `77aec456` passed Cargo Audit, pnpm Audit, OSV-Scanner, Semgrep, and Gitleaks. See [`DEPENDENCY_SECURITY.md`](DEPENDENCY_SECURITY.md) and the exact current workflow logs for scanner output and unmaintained-crate notices; a successful workflow is not an independent audit.

## Release signing and SBOM status

The published `v0.1.31` release includes `SHA256SUMS.txt`, its verified Cosign Sigstore bundle, SPDX and CycloneDX SBOMs, a GitHub build-provenance bundle, and platform-specific Minisign updater signatures. Installer checksums and updater signatures were independently verified against the release assets; the provenance bundle was verified against the release workflow and source commit. Offline GPG signature files are not attached. See the [release verification guide](RELEASE_VERIFICATION.md) and [live security page](https://minomeet.in/security/) for current evidence and instructions.

macOS release apps are ad-hoc signed and not Apple notarized. Windows installers do not have an Authenticode publisher signature. The installer and platform-specific user instructions document these limits and do not recommend clearing quarantine or disabling SmartScreen.

## Earlier local coverage data

Older reports in this repository record individual pre-merge frontend or Rust runs and historical branches. Their figures are kept only as dated evidence; use the Codecov measurements above for the current main-branch line-coverage baseline.
