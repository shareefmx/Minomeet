<!--
SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
SPDX-License-Identifier: MIT
-->

# Minomeet Quality and Security Report

**Snapshot checked:** 2026-12-13 · **Main source commit:** `037a053ff8d5e5070f9800cadebed091a9225d49` · **Latest stable:** [`v0.1.33`](https://github.com/shareefmx/Minomeet/releases/tag/v0.1.33).

## Current measurements

| Measure | Result | Source |
|---|---:|---|
| Combined Codecov line coverage | **80.19%** (`60,925 / 75,975` lines) | [Codecov main](https://app.codecov.io/gh/shareefmx/Minomeet) |
| Frontend flag | **91.10%** (`19,375 / 21,267` lines) | [Codecov frontend](https://app.codecov.io/gh/shareefmx/Minomeet/flags/frontend) |
| Backend flag | **75.94%** (`41,550 / 54,708` lines) | [Codecov backend](https://app.codecov.io/gh/shareefmx/Minomeet/flags/backend) |
| OpenSSF Scorecard | **7.1 / 10** for main commit `037a053` (current main workflow passed) | [Scorecard API](https://api.securityscorecards.dev/projects/github.com/shareefmx/Minomeet) |
| OpenSSF Best Practices | **Gold** (official project badge) | [Project 17654](https://www.bestpractices.dev/projects/17654) |
| REUSE | **Compliant**; the main-commit REUSE workflow passed | [REUSE report](https://api.reuse.software/info/github.com/shareefmx/Minomeet) |

The combined line coverage is above 80% without excluding production paths. The frontend flag is above 80%; the backend flag remains below it. The Codecov project target is 85% with an informational status while below target. The Codecov API returned no branch coverage records in this snapshot, so branch coverage is **not measured** and must not be interpreted as 100%.

Coverage is reported for `frontend/src/` and `frontend/src-tauri/src/` with separate `frontend` and `backend` flags. The denominator includes files without coverage records; the configuration does not omit difficult source files to raise the percentage. The figures above come from Codecov's public `main` totals and are not the same as older local test-run tables in this repository.

## CI and test status

On main commit `037a053`, CI Quality & Tests `49101122448`, CodeQL `49101122483`, Security Scanning `49101122407`, fuzz `49101122423`, REUSE/SPDX `49101122445`, SonarCloud `49101122437`, Scorecard `49101122532`, and cross-platform Build Test `49101122499` completed successfully. Both coverage uploads succeeded and Codecov reports the totals above. Release workflow `49101169110` built all four targets and published v0.1.33 after its validation gate passed. Open the [workflow page](https://github.com/shareefmx/Minomeet/actions) to see job summaries and test counts. A successful workflow means that run completed successfully; it is not an independent audit.

The build workflow runs frontend type checking, linting and tests, Rust formatting/Clippy and unit/integration tests, and coverage generation/upload. The security workflow runs Semgrep, secret/dependency checks, and audit tooling. The fuzz workflow runs the configured sanitizer and fuzz-boundary suites. The REUSE workflow checks SPDX licensing. DCO enforcement applies to commits.

## Dependency audit notes

The security workflow `49101122407` on `037a053` passed Cargo Audit, pnpm Audit, OSV-Scanner, Semgrep, and Gitleaks. See [`DEPENDENCY_SECURITY.md`](DEPENDENCY_SECURITY.md) and the exact workflow logs for scanner output and unmaintained-crate notices; a successful workflow is not an independent audit.

## Release signing and SBOM status

The published `v0.1.33` release includes `SHA256SUMS.txt`, its verified Cosign Sigstore bundle, SPDX and CycloneDX SBOMs, a GitHub build-provenance bundle, and platform-specific Minisign updater signatures. The release workflow and independent local checks verified these assets before publication. All 20 assets downloaded; six checksum entries, six updater signatures, the Sigstore checksum bundle, and six installer attestations verified. Offline GPG signature files are not attached. See the [release verification guide](RELEASE_VERIFICATION.md) and [live security page](https://minomeet.in/security/) for current evidence and instructions.

macOS release apps are ad-hoc signed and not Apple notarized. Windows installers do not have an Authenticode publisher signature. The installer and platform-specific user instructions document these limits and do not recommend clearing quarantine or disabling SmartScreen.

## Earlier local coverage data

Older reports in this repository record individual pre-merge frontend or Rust runs and historical branches. Their figures are kept only as dated evidence; use the Codecov measurements above for the current main-branch line-coverage baseline.
