<!--
SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
SPDX-License-Identifier: MIT
-->

# Minomeet Quality and Security Report

**Snapshot checked:** 2026-12-12 · **Main source commit:** `2ca30c3d938edd16b1ef2c54844e7593a67834cb` · **Latest stable:** [`v0.1.32`](https://github.com/shareefmx/Minomeet/releases/tag/v0.1.32).

## Current measurements

| Measure | Result | Source |
|---|---:|---|
| Combined Codecov line coverage | **80.17%** (`60,898 / 75,961` lines) | [Codecov main](https://app.codecov.io/gh/shareefmx/Minomeet) |
| Frontend flag | **91.09%** | [Codecov frontend](https://app.codecov.io/gh/shareefmx/Minomeet/flags/frontend) |
| Backend flag | **75.93%** | [Codecov backend](https://app.codecov.io/gh/shareefmx/Minomeet/flags/backend) |
| OpenSSF Scorecard | **7.1 / 10** for main commit `2ca30c3` (current main workflow passed) | [Scorecard API](https://api.scorecard.dev/projects/github.com/shareefmx/Minomeet) |
| OpenSSF Best Practices | **Gold** (official project badge) | [Project 17654](https://www.bestpractices.dev/projects/17654) |
| REUSE | **Compliant**; the main-commit REUSE workflow passed | [REUSE report](https://api.reuse.software/info/github.com/shareefmx/Minomeet) |

The combined line coverage is above 80% without excluding production paths. The frontend flag is above 80%; the backend flag remains below it. The Codecov project target is 85% with an informational status while below target. The Codecov API returned no branch coverage records in this snapshot, so branch coverage is **not measured** and must not be interpreted as 100%.

Coverage is reported for `frontend/src/` and `frontend/src-tauri/src/` with separate `frontend` and `backend` flags. The denominator includes files without coverage records; the configuration does not omit difficult source files to raise the percentage. The figures above come from Codecov's public `main` totals and are not the same as older local test-run tables in this repository.

## CI and test status

The main-branch CI, three-platform Build Test, CodeQL, Security Scanning, fuzz, REUSE/SPDX, Scorecard, and SonarCloud runs on source commit `2ca30c3` all completed successfully on 2026-12-12 (run IDs `48959355280`, `48959355289`, `48959355282`, `48959355255`, `48959355220`, `48959355307`, `48959355231`, and `48959355297`). The v0.1.32 release workflow `48961022640` also completed successfully. Open the [workflow page](https://github.com/shareefmx/Minomeet/actions) to see job summaries and test counts. A successful workflow means that run completed successfully; it is not an independent audit.

The build workflow runs frontend type checking, linting and tests, Rust formatting/Clippy and unit/integration tests, and coverage generation/upload. The security workflow runs Semgrep, secret/dependency checks, and audit tooling. The fuzz workflow runs the configured sanitizer and fuzz-boundary suites. The REUSE workflow checks SPDX licensing. DCO enforcement applies to commits.

## Dependency audit notes

The main security workflow on `2ca30c3` passed Cargo Audit, pnpm Audit, OSV-Scanner, Semgrep, and Gitleaks. See [`DEPENDENCY_SECURITY.md`](DEPENDENCY_SECURITY.md) and the exact current workflow logs for scanner output and unmaintained-crate notices; a successful workflow is not an independent audit.

## Release signing and SBOM status

The published `v0.1.32` release includes `SHA256SUMS.txt`, its verified Cosign Sigstore bundle, SPDX and CycloneDX SBOMs, a GitHub build-provenance bundle, and platform-specific Minisign updater signatures. The release workflow verified these assets before publication, and every release asset URL returned HTTP 200 in the 2026-12-12 check. Offline GPG signature files are not attached. See the [release verification guide](RELEASE_VERIFICATION.md) and [live security page](https://minomeet.in/security/) for current evidence and instructions.

macOS release apps are ad-hoc signed and not Apple notarized. Windows installers do not have an Authenticode publisher signature. The installer and platform-specific user instructions document these limits and do not recommend clearing quarantine or disabling SmartScreen.

## Earlier local coverage data

Older reports in this repository record individual pre-merge frontend or Rust runs and historical branches. Their figures are kept only as dated evidence; use the Codecov measurements above for the current main-branch line-coverage baseline.
