<!--
SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
SPDX-License-Identifier: MIT
-->

# Minomeet Quality and Security Report

**Snapshot checked:** 2026-12-13 · **Main source commit:** `400525a2c8baea017e2b1e29c4488c588ad379a8` · **Latest stable:** [`v0.1.32`](https://github.com/shareefmx/Minomeet/releases/tag/v0.1.32).

## Current measurements

| Measure | Result | Source |
|---|---:|---|
| Combined Codecov line coverage | **80.22%** (`61,016 / 76,057` lines) | [Codecov main](https://app.codecov.io/gh/shareefmx/Minomeet) |
| Frontend flag | **91.10%** (`19,375 / 21,267` lines) | [Codecov frontend](https://app.codecov.io/gh/shareefmx/Minomeet/flags/frontend) |
| Backend flag | **76.00%** (`41,641 / 54,790` lines) | [Codecov backend](https://app.codecov.io/gh/shareefmx/Minomeet/flags/backend) |
| OpenSSF Scorecard | **7.1 / 10** for main commit `400525a` (current main workflow passed) | [Scorecard API](https://api.scorecard.dev/projects/github.com/shareefmx/Minomeet) |
| OpenSSF Best Practices | **Gold** (official project badge) | [Project 17654](https://www.bestpractices.dev/projects/17654) |
| REUSE | **Compliant**; the main-commit REUSE workflow passed | [REUSE report](https://api.reuse.software/info/github.com/shareefmx/Minomeet) |

The combined line coverage is above 80% without excluding production paths. The frontend flag is above 80%; the backend flag remains below it. The Codecov project target is 85% with an informational status while below target. The Codecov API returned no branch coverage records in this snapshot, so branch coverage is **not measured** and must not be interpreted as 100%.

Coverage is reported for `frontend/src/` and `frontend/src-tauri/src/` with separate `frontend` and `backend` flags. The denominator includes files without coverage records; the configuration does not omit difficult source files to raise the percentage. The figures above come from Codecov's public `main` totals and are not the same as older local test-run tables in this repository.

## CI and test status

On main commit `400525a`, CI Quality & Tests `49094130018`, CodeQL `49094129955`, Security Scanning `49094130021`, fuzz `49094129959`, REUSE/SPDX `49094130003`, SonarCloud `49094129992`, and Scorecard `49094129982` completed successfully. Both frontend and backend coverage uploads succeeded and Codecov reports the totals above. Cross-platform Build Test `49094130017` was still running when this snapshot was recorded. The v0.1.32 release workflow `48961022640` also completed successfully. Open the [workflow page](https://github.com/shareefmx/Minomeet/actions) to see job summaries and test counts. A successful workflow means that run completed successfully; it is not an independent audit.

The build workflow runs frontend type checking, linting and tests, Rust formatting/Clippy and unit/integration tests, and coverage generation/upload. The security workflow runs Semgrep, secret/dependency checks, and audit tooling. The fuzz workflow runs the configured sanitizer and fuzz-boundary suites. The REUSE workflow checks SPDX licensing. DCO enforcement applies to commits.

## Dependency audit notes

The security workflow `49094130021` on `400525a` passed Cargo Audit, pnpm Audit, OSV-Scanner, Semgrep, and Gitleaks. See [`DEPENDENCY_SECURITY.md`](DEPENDENCY_SECURITY.md) and the exact workflow logs for scanner output and unmaintained-crate notices; a successful workflow is not an independent audit.

## Release signing and SBOM status

The published `v0.1.32` release includes `SHA256SUMS.txt`, its verified Cosign Sigstore bundle, SPDX and CycloneDX SBOMs, a GitHub build-provenance bundle, and platform-specific Minisign updater signatures. The release workflow verified these assets before publication, and every release asset URL returned HTTP 200 in the 2026-12-12 check. Offline GPG signature files are not attached. See the [release verification guide](RELEASE_VERIFICATION.md) and [live security page](https://minomeet.in/security/) for current evidence and instructions.

macOS release apps are ad-hoc signed and not Apple notarized. Windows installers do not have an Authenticode publisher signature. The installer and platform-specific user instructions document these limits and do not recommend clearing quarantine or disabling SmartScreen.

## Earlier local coverage data

Older reports in this repository record individual pre-merge frontend or Rust runs and historical branches. Their figures are kept only as dated evidence; use the Codecov measurements above for the current main-branch line-coverage baseline.
