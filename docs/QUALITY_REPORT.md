<!--
SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
SPDX-License-Identifier: MIT
-->

# Minomeet Quality and Security Report

**Measurement date:** 2026-12-09

**Implementation branch:** `quality/2026-12-09`
**Base commit:** `ea2e748dcac35fc207dd24f6629311fc6fa16a80` (`main` after PR #50)

## Current status

This follow-up adds Codecov Test Analytics for the existing merged Bun JUnit report and Next.js/Webpack bundle analysis during the production build. It retains the earlier dependency security, coverage reporting, SBOM, and Tauri release fixes already merged to `main`. Updater signing remains gated on the release secret. The project does **not** reach the requested 85% coverage or 8.5 Scorecard targets. Those targets remain visible and informational; all production source paths stay in scope.

| Measure | Earlier evidence | Latest local evidence on this branch |
|---|---:|---:|
| Codecov main badge | 40% before PR #50 | No Codecov result for this follow-up branch yet; upload is pending PR CI |
| Frontend line coverage | 6,786 / 20,603 = 32.94% in the pre-change LCOV run; older `docs/TEST_COVERAGE.md` reported 62.68% under its earlier collection method | 6,808 / 20,626 = **33.01%** |
| Rust line coverage | Not measured locally before this branch | 18,898 / 43,691 = **43.25%** |
| Combined observed LCOV lines | Not measured before this branch | 25,706 / 64,317 = **39.97%** (weighted raw LCOV records; Codecov may include additional missed files) |
| OpenSSF Scorecard | 5.6/10 was the starting result described in the supplied brief; the latest measured result before PR #50 was 7.1/10 | Main commit `ea2e748` and this branch have not been rescored by the published workflow |

The historical 62.68% frontend figure came from a different test/coverage collection method and is not directly comparable with the repository-relative merged LCOV produced by the current runner. The current Codecov badge and the local raw LCOV are therefore reported separately. The Codecov denominator cannot be reconstructed from the public badge alone.

## Coverage scope and reporting

- Codecov project and patch targets remain **85%**, with a 1% threshold. They are informational while the baseline is below target; the target was not lowered.
- Included production paths are `frontend/src/` and `frontend/src-tauri/src/`. There are no ignore/exclusion patterns. `include_full_missed_files: true` counts source files without LCOV records as uncovered.
- Coverage is uploaded with separate `frontend` and `backend` flags. Components report recording, import, summary, settings, storage, and calendar paths without removing any source from the overall denominator.
- Bun's LCOV report contains line records only: it emits no branch or function records. Rust LCOV reports lines and functions but no branch records in this run. Rust functions measured **1,779 / 4,951 = 35.93%**. Do not read the absence of branch records as 100% branch coverage.
- The frontend runner now rewrites Bun `SF:src/...` entries to repository paths such as `frontend/src/...`; four regression cases pass. The Rust report is generated with `cargo llvm-cov` and uploaded as an artifact and Codecov report in CI.

## Test Analytics and bundle analysis

- CI already creates a merged `frontend/frontend-junit.xml` from the Bun test batches. The frontend job now uploads that file through the pinned Codecov Action v5 with `report_type: test_results`; the upload runs after test failures unless the job is cancelled and does not turn an analytics outage into a test failure.
- `@codecov/nextjs-webpack-plugin` is pinned to version `2.0.1`, which supports this repository's Next.js 15 and Webpack 5 versions. Bundle analysis runs only for the first production build when `CODECOV_TOKEN` is present; CI clears the token before the second deterministic build to avoid duplicate uploads.
- `bundle_analysis` reports an informational status with a 5% warning threshold. It does not gate merges.
- Test Analytics and bundle data will appear in Codecov after the branch is committed and GitHub Actions uploads the reports; they cannot be measured by the local test/build runs alone.

### Coverage changes and tests

- Added six Bun tests (18 assertions) covering meeting-title cleanup/length boundaries and SemVer prerelease ordering, build metadata, and update decisions. The new `titleValidator.ts` test coverage is 19/19 recorded lines; `semver.ts` is 45/46.
- Added four LCOV repository-path regression cases and three npm Package URL regression checks.
- The frontend coverage run passed **514 tests across 74 files** (64 shared and 10 isolated `mock.module` files), with 0 failures.
- Rust library tests passed **506**, with 0 failures and 2 ignored. Rust integration suites passed **17** (3 build-idempotency, 9 security-fuzz, 5 migration), with 0 failures.

Coverage remains concentrated in large, mostly untested production modules. The biggest frontend gaps in this run are `frontend/src/services/api.ts` (2,564 uncovered lines), `frontend/src/context/MeetingContext.tsx` (1,506), and `frontend/src/components/ModelSettingsModal.tsx` (931). The biggest Rust gaps are `audio/recording_commands.rs` (1,267), `api/api.rs` (1,204), and `audio/import.rs` (844). Reaching 85% requires behavioral tests across these application flows; excluding them or counting only changed code would misstate coverage.

## Dependency and SBOM results

| Check | Result on this branch |
|---|---|
| `pnpm audit` | No known vulnerabilities found |
| `cargo audit` | 0 vulnerabilities; 4 unmaintained notices |
| OSV-Scanner v2.7.1 | 0 invalid-PURL warnings after the SBOM fix; 8 records across lockfile and SBOM, representing the same 4 unmaintained Rust crates |
| SBOM generation | CycloneDX and SPDX generated for 784 Cargo packages, 950 npm packages, and 9 external/vendored components |

The four unmaintained notices are `chrono 0.4.45` (`RUSTSEC-2026-0543`), `zbus_names 4.3.5` (`RUSTSEC-2026-0371`), `zvariant 5.15.1` (`RUSTSEC-2026-0370`), and `zvariant_derive 5.15.1` (`RUSTSEC-2026-0372`). The advisories list no patched versions. The zbus crates are transitive Tauri dependencies; replacing chrono is a broader dependency migration.

This branch upgrades SQLx from 0.8.6 to 0.9.1, which moves SQLite to patched `libsqlite3-sys 0.40.0`, removes unreachable `rsa` from the lockfile, and resolves the two vulnerable package findings from the previous lockfile audit. SQLx 0.9.1 requires Rust 1.94, so the declared project MSRV changes from 1.82 to 1.94. Review this compatibility break before merge. SQLx's newer query API also required bound `QueryBuilder` parameters and audited `AssertSqlSafe` wrappers around SQL that interpolates only static, provider-allowlisted column identifiers; user values remain bound parameters.

The local Tauri CLI initially rejected six mismatched frontend/Rust package versions. The frontend now pins `@tauri-apps/api 2.13.0`, `plugin-process 2.4.0`, `plugin-updater 2.14.1`, `plugin-notification 2.8.1`, `plugin-store 2.5.1`, and `plugin-fs 2.8.0` to the resolved Rust plugin versions. The duplicate `plugin-fs` development dependency was removed.

The SBOM generator previously encoded scoped npm names such as `@scope/package` with `%2F`, which OSV could not parse. It now emits `%40scope/package` and encodes each PURL component separately. The corrected SBOM scan handled all 1,743 components with zero invalid-PURL warnings.

## Scorecard result and limits

The [latest published Scorecard result](https://api.scorecard.dev/projects/github.com/shareefmx/Minomeet) is dated 2026-12-08 and scores main commit `beb03e08` at **7.1/10**. The branch changes above are not reflected until they are merged and a new main scan completes.

| Scorecard check | Main score | Current reason / remaining requirement |
|---|---:|---|
| Dependency-Update-Tool | 10 | Update tool detected |
| Code-Review | 0 | 0/24 approved changesets; needs real independent human review |
| Security-Policy | 10 | Policy detected |
| Packaging | -1 | Scorecard did not detect a packaging workflow |
| Maintained | 0 | Repository is under 90 days old; earliest age-based change is 2027-02-16 |
| Binary-Artifacts | 10 | No committed binaries detected |
| Dangerous-Workflow | 10 | No dangerous workflow patterns detected |
| Token-Permissions | 10 | Least-privilege workflow permissions detected |
| Pinned-Dependencies | 10 | Dependencies pinned |
| CII-Best-Practices | 10 | Scorecard detected a Gold badge; Minomeet's Best Practices project record is Silver, so the check score is not a Gold certification |
| License | 10 | License detected |
| Fuzzing | 10 | Fuzzing detected |
| Signed-Releases | 8 | 5/5 recent releases have signed artifacts |
| SAST | 10 | SAST runs on commits |
| Contributors | 10 | Eight contributing organizations detected |
| Branch-Protection | 3 | Rules are not maximal across development and release branches |
| Vulnerabilities | 0 | 22 findings in the scanned main revision; the updated branch audit now has 0 vulnerable dependencies |
| CI-Tests | 10 | CI test coverage detected on merged PRs |

Age, genuine independent reviews, and repository settings cannot be corrected by code changes. Do not create fake review activity. The project also needs a maintainer decision on how to make its existing release packaging recognizable to Scorecard without changing the release process solely for a score.

## Checks run locally

- `pnpm test:coverage`: 514 passed, 0 failed; 74 files.
- `pnpm typecheck`: passed.
- `pnpm build`: passed; static routes exported after the Tauri package alignment.
- `CMAKE_DISABLE_FIND_PACKAGE_OpenSSL=TRUE LZMA_API_STATIC=1 pnpm tauri build --bundles dmg`: passed; generated `Minomeet_0.1.30_aarch64.dmg` with ad-hoc signing and no Apple notarization.
- The release workflow's unfiltered `pnpm tauri build --target aarch64-apple-darwin` compiled the app and generated the DMG and updater `.app.tar.gz`, then exited 1 because this local environment does not provide `TAURI_SIGNING_PRIVATE_KEY`. The GitHub release workflow supplies that secret; no key was created or exposed here.
- `bash scripts/check-dylibs.sh --arch arm64 target/aarch64-apple-darwin/release/bundle/macos/Minomeet.app`: passed; all 3 Mach-O binaries had portable, resolved dylib references.
- `cargo test --locked -p minomeet --lib -- --test-threads=4`: 506 passed, 0 failed, 2 ignored.
- `cargo test --locked -p minomeet --test security_fuzz --test build_idempotency --test upgrade_migration`: 17 passed, 0 failed.
- `cargo clippy --locked -p minomeet --tests --message-format=short`: passed with existing warnings.
- `cargo llvm-cov --locked --package minomeet --lib --lcov --output-path target/rust-lcov.info`: passed and produced the reported Rust metrics.
- `cargo check --locked -p minomeet`: passed.
- `pnpm audit`, `cargo audit`, and pinned OSV-Scanner: passed with findings/limitations listed above.
- ESLint over `frontend/src`: 0 `react-hooks/rules-of-hooks` errors (the current CI gate); 419 total lint errors and 226 warnings remain in the broader repository lint backlog.
- `node scripts/check-licensing.mjs`: passed (565 inline source files and 945 workspace files accounted for).
- `node scripts/test-coverage-paths.mjs`: 4 passed; `node scripts/test-package-url.mjs`: 3 passed; Codecov configuration validation: valid.
- `node scripts/check-docs.mjs`: passed (111 Markdown files and 56 required documents).

`cargo fmt --check` still reports broad pre-existing formatting differences across the legacy workspace; CI treats that repository-wide check as warning-only while strictly checking the designated security/integration test files. The local Apple Silicon DMG was ad-hoc signed and not notarized; macOS Intel, Windows, and Linux installers were not built locally and remain covered by the tag-triggered GitHub release workflow.

## Maintainer actions

1. Arrange one genuine approval from someone other than the PR author before requiring an approving review; the repository currently has one active maintainer.
2. If desired, update main protection only after confirming that reviewer is available. The active ruleset already requires the following checks; the classic branch-protection API currently returns 404 because protection is ruleset-based. The command below is prepared for manual review and is **not run** here. Setting `enforce_admins` to `true` includes administrators; use `false` if you choose not to include them.

```bash
gh api --method PUT repos/shareefmx/Minomeet/branches/main/protection --input - <<'JSON'
{
  "required_status_checks": {
    "strict": true,
    "contexts": [
      "Frontend Typecheck, Lint & Tests",
      "Rust Formatting, Clippy & Security/Unit Tests",
      "Portability & Release Verification Scripts",
      "SPDX & REUSE License Check",
      "Verify Developer Certificate of Origin",
      "Gitleaks Secret Scan",
      "Cargo Audit & pnpm Audit",
      "CodeQL (javascript-typescript)",
      "CodeQL (rust)",
      "CodeQL (actions)"
    ]
  },
  "enforce_admins": false,
  "required_pull_request_reviews": {
    "dismiss_stale_reviews": true,
    "require_code_owner_reviews": false,
    "required_approving_review_count": 1,
    "require_last_push_approval": true
  },
  "restrictions": null,
  "allow_force_pushes": false,
  "allow_deletions": false
}
JSON
```

3. Re-run the official Scorecard scan after merge. Expect age and review findings to remain until the project is old enough and independent review is genuine.
4. Reassess the Best Practices project on its site and keep the Silver claim until every Gold criterion is supported by evidence.
5. Treat the 85% coverage and 8.5 Scorecard goals as open; the current measurements do not satisfy either target.
