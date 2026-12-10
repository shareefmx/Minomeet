<!--
SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
SPDX-License-Identifier: MIT
-->

# Test coverage

**Current main snapshot checked:** 2026-12-10 · `cf9e0a61a0ebb4858dbf037982206476fdc26403`.

## Current line coverage

| Scope | Covered / total lines | Coverage | Files |
|---|---:|---:|---:|
| Combined | 60,126 / 75,123 | **80.03%** | 241 |
| Frontend (`frontend` Codecov flag) | 18,844 / 20,640 | **91.29%** | 111 |
| Backend (`backend` Codecov flag) | 41,282 / 54,483 | **75.77%** | 130 |

These are the public Codecov totals for `main`, including frontend and Rust backend source. The combined target exceeds 80%. Backend coverage is still below 80%, and the configured project target remains 85% with an informational status while the baseline is below it. Do not remove production code from the denominator to increase these figures.

**Branch coverage is not measured in the current Codecov response.** No branch records were reported; their absence must not be read as 100% branch coverage.

## CI collection and upload

- Frontend: `cd frontend && pnpm test:coverage`. CI runs the isolated frontend test runner through `scripts/run-frontend-tests.mjs`, writes LCOV and JUnit, uploads line coverage to the `frontend` flag, and sends the JUnit file to Codecov Test Analytics.
- Backend: `cargo llvm-cov --package minomeet --all-targets --lcov --output-path target/rust-lcov.info`. CI uploads the generated LCOV report to the `backend` flag.
- Codecov project/patch status targets are defined in `codecov.yml`. Production source directories remain in coverage scope, and `include_full_missed_files` ensures untested files remain visible as uncovered.

To inspect current test counts and failures, open the latest [Build Test workflow](https://github.com/shareefmx/Minomeet/actions/workflows/ci.yml) and read the jobs for the exact commit. A percentage alone does not show test reliability or runtime.

## What remains

Increase backend coverage through behavior tests for currently under-covered production modules, while keeping both source trees in scope. Add branch instrumentation before publishing any branch percentage. Review flaky-test and runtime data in Codecov Test Analytics from actual CI runs; do not infer that a test is flaky from one failure.

For the current consolidated quality snapshot, see [`QUALITY_REPORT.md`](QUALITY_REPORT.md). Older local test counts and per-file tables elsewhere in the repository are historical and are not comparable to the current Codecov main totals.
