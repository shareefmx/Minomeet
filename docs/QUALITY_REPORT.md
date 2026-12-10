<!--
SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
SPDX-License-Identifier: MIT
-->

# Minomeet Quality and Security Report

**Snapshot checked:** 2026-12-10 · **Main commit:** `cf9e0a61a0ebb4858dbf037982206476fdc26403` · **Latest stable:** `v0.1.30`.

## Current measurements

| Measure | Result | Source |
|---|---:|---|
| Combined Codecov line coverage | **80.03%** (`60,126 / 75,123` lines; 241 files) | [Codecov main](https://app.codecov.io/gh/shareefmx/Minomeet) |
| Frontend flag | **91.29%** (`18,844 / 20,640` lines; 111 files) | [Codecov frontend](https://app.codecov.io/gh/shareefmx/Minomeet/flags/frontend) |
| Backend flag | **75.77%** (`41,282 / 54,483` lines; 130 files) | [Codecov backend](https://app.codecov.io/gh/shareefmx/Minomeet/flags/backend) |
| OpenSSF Scorecard | **7.1 / 10** on `cf9e0a6` | [Scorecard API](https://api.scorecard.dev/projects/github.com/shareefmx/Minomeet) |
| OpenSSF Best Practices | **Gold** (official project badge) | [Project 17654](https://www.bestpractices.dev/projects/17654) |
| REUSE | **Compliant**; service reported `983 / 983` files on 2026-12-10 | [REUSE report](https://api.reuse.software/info/github.com/shareefmx/Minomeet) |

The combined line coverage is above 80% without excluding production paths. The frontend flag is above 80%; the backend flag remains below it. The Codecov project target is 85% with an informational status while below target. The Codecov API returned no branch coverage records in this snapshot, so branch coverage is **not measured** and must not be interpreted as 100%.

Coverage is reported for `frontend/src/` and `frontend/src-tauri/src/` with separate `frontend` and `backend` flags. The denominator includes files without coverage records; the configuration does not omit difficult source files to raise the percentage. The figures above come from Codecov's public `main` totals and are not the same as older local test-run tables in this repository.

## CI and test status

The newest main-branch runs checked on 2026-12-10 were successful for Build and Test, CodeQL, Security Scanning, Dynamic Fuzz Testing, REUSE/SPDX, and Scorecard. Open each [workflow page](https://github.com/shareefmx/Minomeet/actions) to see the exact run, commit, job summaries, and test counts. A successful workflow means that run completed successfully; it is not an independent audit.

The build workflow runs frontend type checking, linting and tests, Rust formatting/Clippy and unit/integration tests, and coverage generation/upload. The security workflow runs Semgrep, secret/dependency checks, and audit tooling. The fuzz workflow runs the configured sanitizer and fuzz-boundary suites. The REUSE workflow checks SPDX licensing. DCO enforcement applies to commits.

## Dependency audit notes

The latest main dependency checks reported no known vulnerable packages. `cargo audit` and OSV-Scanner still report four unmaintained Rust crates (`chrono`, `zbus_names`, `zvariant`, and `zvariant_derive`) for which the advisories did not list patched versions. These are maintenance notices, not a clean bill of health. See [`DEPENDENCY_SECURITY.md`](DEPENDENCY_SECURITY.md) and the exact current workflow logs before changing dependency status.

## Release signing and SBOM status

The release workflow is configured to generate a SHA-256 manifest, Cosign signature bundle, SPDX and CycloneDX SBOMs, and GitHub build provenance. The current `v0.1.30` release has `SHA256SUMS.txt` and Tauri updater signature sidecars, but it does not have an attached Sigstore bundle for the manifest, SBOMs, build provenance bundle, or offline GPG signature. The [release verification guide](RELEASE_VERIFICATION.md) and [live security page](https://minomeet.in/security/) distinguish workflow configuration from assets actually published.

macOS release apps are ad-hoc signed and not Apple notarized. Windows installers do not have an Authenticode publisher signature. The installer and platform-specific user instructions document these limits and do not recommend clearing quarantine or disabling SmartScreen.

## Earlier local coverage data

Older reports in this repository record individual pre-merge frontend or Rust runs and historical branches. Their figures are kept only as dated evidence; use the Codecov measurements above for the current main-branch line-coverage baseline.
