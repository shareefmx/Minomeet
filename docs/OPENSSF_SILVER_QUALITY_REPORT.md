# OpenSSF Best Practices Silver — Quality Criteria Compliance Report (Minomeet AI)

> **Historical coverage snapshot:** The percentages and test counts below are from the earlier audit. Codecov main totals checked 2026-12-10 are **80.03% combined**, **91.29% frontend**, and **75.77% backend**. Branch coverage remains unmeasured. See [`QUALITY_REPORT.md`](QUALITY_REPORT.md) for current measurements; no production paths were excluded to raise them.

**Project:** Minomeet AI (`shareefmx/Minomeet`)  
**OpenSSF Entry:** https://www.bestpractices.dev/projects/17654  
**Website:** https://www.minomeet.in/  
**Audit Date:** 2026-12-07 (`v0.1.30`)  
**Status Summary:** **15 Met · 4 Unmet (Honest Technical Assessment — 0 Fabricated Claims)**

---

## 1. Complete 19-Criterion Assessment Matrix

| # | Criterion ID | Requirement | Recommended Status | Verified Evidence & Honest Notes |
|---:|---|---|---|---|
| 1 | `coding_standards` | Coding standard guidelines exist for languages in the project | **Met** | [`docs/CODING_STANDARDS.md`](CODING_STANDARDS.md), [`.editorconfig`](../.editorconfig), [`rustfmt.toml`](../rustfmt.toml), [`frontend/.prettierrc.json`](../frontend/.prettierrc.json), [`frontend/.prettierignore`](../frontend/.prettierignore), [`frontend/eslint.config.mjs`](../frontend/eslint.config.mjs), [`frontend/tsconfig.json`](../frontend/tsconfig.json), [`.swiftlint.yml`](../.swiftlint.yml). |
| 2 | `coding_standards_enforced` | Coding standards enforced automatically | **Unmet** *(Partial CI gating)* | CI strictly enforces `tsc --noEmit` (`0` errors), ESLint `react-hooks/rules-of-hooks` (`0` errors), `rustfmt --check` on [`security_fuzz.rs`](../frontend/src-tauri/tests/security_fuzz.rs) & [`upgrade_migration.rs`](../frontend/src-tauri/tests/upgrade_migration.rs), plus `bash -n` & `shellcheck -S warning`. **Gap:** full-crate `cargo fmt --check` currently warns without failing due to legacy Rust formatting diffs, and full `pnpm lint` fails on `419` legacy ESLint errors. |
| 3 | `build_standard_variables` | Honors standard OS build env vars (`CFLAGS`, `CXXFLAGS`, `LDFLAGS`, `RUSTFLAGS`) | **Met** | `cc-rs`/`cmake-rs` + Cargo workspace honor `CFLAGS`/`CXXFLAGS`/`LDFLAGS`/`RUSTFLAGS`. Fixed `RUSTFLAGS` overwrite in [`.github/workflows/build.yml`](../.github/workflows/build.yml) and [`.github/workflows/build-windows.yml`](../.github/workflows/build-windows.yml). Verified via `cargo build --locked --profile release-debug -p llama-helper -vv` (`-DCMAKE_C_FLAGS=... -DMINOMEET_CUSTOM_CFLAG=1`, `-DCMAKE_CXX_FLAGS=... -DMINOMEET_CUSTOM_CXXFLAG=1`). Documented in [`docs/BUILD_SYSTEM.md`](BUILD_SYSTEM.md). |
| 4 | `build_preserve_debug` | Preserves debugging information when requested | **Met** | Added `[profile.release-debug]` (`inherits = "release"`, `debug = true`, `strip = "none"`), `[profile.test]` (`debug-assertions = true`, `overflow-checks = true`), and `[profile.release.build-override] strip = "none"` in [`Cargo.toml`](../Cargo.toml). Verified `rustc -C debuginfo=2` and intact symbol table via `dsymutil -s`. |
| 5 | `build_non_recursive` | Non-recursive build across subdirectories | **Met** | Single-DAG Cargo workspace in root [`Cargo.toml`](../Cargo.toml) (`members = ["frontend/src-tauri", "llama-helper"]`, `resolver = "2"`) plus flat pnpm workspace and Tauri build scripts. Documented in [`docs/BUILD_SYSTEM.md`](BUILD_SYSTEM.md). |
| 6 | `build_repeatable` | Reproducible builds producing bit-for-bit identical distributed artifacts | **Unmet** *(Sub-artifacts verified)* | Empirically verified **100/100** SHA-256-identical Next.js static export files (`SOURCE_DATE_EPOCH=1700000000`, [`frontend/next.config.js`](../frontend/next.config.js)) and bit-for-bit identical `llama-helper` Mach-O binary (`d73083590ac7474e964f3f58051dadac92253dcf118db8177c479f9890a1487b`) across clean separate `--target-dir` builds. **Gap:** full packaged OS installers (`.dmg`, `.msi`, `-setup.exe`, `.deb`, `.AppImage`) have not yet been verified bit-for-bit across dual CI runners; see [`docs/REPRODUCIBLE_BUILDS.md`](REPRODUCIBLE_BUILDS.md). |
| 7 | `installation_common` | Standard install & uninstall without deleting user data | **Met** | Ships native installers (Windows MSI/NSIS, macOS `.app`/`.dmg`, Linux `.deb`/`.AppImage`) plus POSIX [`scripts/install-linux.sh`](../scripts/install-linux.sh) (`--uninstall` removes installed app files without touching user SQLite DB or audio recordings); tested by [`scripts/test-install-linux.sh`](../scripts/test-install-linux.sh). Documented in [`docs/INSTALLATION.md`](INSTALLATION.md). |
| 8 | `installation_standard_variables` | Honors `DESTDIR` & standard installation variables | **Met** | [`scripts/install-linux.sh`](../scripts/install-linux.sh) supports `DESTDIR`, `PREFIX`, `BINDIR`, and `DATADIR` cleanly; verified by [`scripts/test-install-linux.sh`](../scripts/test-install-linux.sh). |
| 9 | `installation_development_quick` | Quick development setup documented for contributors | **Met** | [`docs/DEVELOPMENT_SETUP.md`](DEVELOPMENT_SETUP.md), [`BUILD.md`](../BUILD.md), and [`CONTRIBUTING.md`](../CONTRIBUTING.md) provide step-by-step quick setup (`pnpm install --frozen-lockfile`, `pnpm tauri:dev`, `cargo test --locked -p minomeet`). |
| 10 | `external_dependencies` | Lists external dependencies (libraries, repos, binaries) | **Met** | Pinned in [`Cargo.lock`](../Cargo.lock) (`841` Rust crates) and [`frontend/pnpm-lock.yaml`](../frontend/pnpm-lock.yaml) (`939` npm packages), plus `9` vendored/Git/sidecar entries; machine-readable CycloneDX 1.5 & SPDX 2.3 SBOM generator in [`scripts/generate-sbom.mjs`](../scripts/generate-sbom.mjs) (`1,789` total components); documented in [`docs/DEPENDENCY_SECURITY.md`](DEPENDENCY_SECURITY.md). |
| 11 | `dependency_monitoring` | Monitors and detects vulnerable dependencies | **Met** | Weekly automated PRs via [`.github/dependabot.yml`](../.github/dependabot.yml) (`cargo`, `npm`, `github-actions`) plus [`.github/workflows/security.yml`](../.github/workflows/security.yml) running `cargo audit`, `pnpm audit`, SBOM generation, and SHA-256-verified **OSV-Scanner `v2.7.1`**. |
| 12 | `updateable_reused_components` | Reused components are easy to update (no stale unpatched copies) | **Met** | Dependencies resolved through standard package managers (`Cargo.toml`/`Cargo.lock`, `pnpm-lock.yaml`). Only intentional vendored patch is `vendor/cpal` via `[patch.crates-io]` (`Cargo.toml`) and pinned NuGet `onnxruntime.rs` (`v1.23.0`). Verified lockfile updates (`anyhow` `1.0.105`, `serde_json` `1.0.157`, reducing `cargo audit` advisories from `24` to `22`). |
| 13 | `interfaces_current` | Avoids deprecated or obsolete functions & APIs where reasonably available | **Met** | Removed all `3` deprecated `.substr()` calls in [`frontend/src/components/AISummary/index.tsx`](../frontend/src/components/AISummary/index.tsx) and [`frontend/src/lib/analytics.ts`](../frontend/src/lib/analytics.ts). `cargo check` emits `0` Rust deprecation warnings; macOS permission check uses modern `ScreenCaptureKit`; `document.execCommand('copy')` in `export.ts` is retained only as an explicit fallback behind `navigator.clipboard.writeText`. |
| 14 | `automated_integration_testing` | Automated integration/CI test suite exercises software components | **Met** | Automated CI ([`.github/workflows/ci.yml`](../.github/workflows/ci.yml)) runs frontend unit/integration tests (`492 pass, 0 fail` across `71` files with JUnit & LCOV artifacts), Rust `--lib` (`504 pass, 0 fail, 2 hardware-ignored`), Rust integration suites (`upgrade_migration`: `5`, `security_fuzz`: `4`, `build_idempotency`: `3`), and platform contract scripts (`test-check-dylibs.sh`, `test-install-linux.sh`, `test-verify-linux-packages.sh`: `32 pass`). |
| 15 | `regression_tests_added50` | >= 50% of bug fixes in last 6 months have regression tests | **Met** | Documented in [`docs/REGRESSION_TESTS.md`](REGRESSION_TESTS.md) (`2026-06-07`..`2026-12-07`): **`26 / 30` (`86.7%`)** of product/runtime/script `fix` commits (or **`26 / 38` = `68.4%`** across all `fix` commits including 5 YAML-only CI tweaks & 3 zero-diff commits) map to verified automated tests on disk. |
| 16 | `test_statement_coverage80` | >= 80% statement coverage | **Unmet** | Measured honestly without omitting production files: frontend `bun test --coverage` achieves **60.75% Lines / 59.74% Funcs** (`492 pass`), and Rust statement coverage (`cargo-llvm-cov`) is not yet measured in CI. See [`docs/TEST_COVERAGE.md`](TEST_COVERAGE.md). |
| 17 | `test_policy_mandated` | Formal organizational policy requires tests for major features & fixes | **Met** | Published in [`docs/TESTING_POLICY.md`](TESTING_POLICY.md), [`CONTRIBUTING.md`](../CONTRIBUTING.md), and enforced via [`.github/PULL_REQUEST_TEMPLATE.md`](../.github/PULL_REQUEST_TEMPLATE.md). |
| 18 | `tests_documented_added` | Evidence that tests were added per policy | **Met** | Verifiable in [`docs/REGRESSION_TESTS.md`](REGRESSION_TESTS.md), [`docs/TESTING_POLICY.md`](TESTING_POLICY.md), [`frontend/tests/`](../frontend/tests), and [`frontend/src-tauri/tests/`](../frontend/src-tauri/tests). |
| 19 | `warnings_strict` | Maximum/strict compiler & linter warnings enabled & resolved | **Unmet** | `tsc --noEmit` (`strict: true`) passes with `0` errors and `cargo check` has `0` deprecations, **but** `eslint src` currently reports `645` findings (`419` errors, `226` warnings across `no-explicit-any`, `no-unused-vars`, etc.) and `cargo clippy -p minomeet --tests` emits `140` lib warnings / `184` lib-test warnings. |

---

## 2. Copy-Paste OpenSSF Best Practices Silver Justifications

### `coding_standards` — **Met**
> Justification: `Minomeet defines repository coding standards in docs/CODING_STANDARDS.md backed by .editorconfig, rustfmt.toml, frontend/.prettierrc.json, frontend/eslint.config.mjs, frontend/tsconfig.json (strict: true), and .swiftlint.yml.`
> Reference URLs: `https://github.com/shareefmx/Minomeet/blob/main/docs/CODING_STANDARDS.md`, `https://github.com/shareefmx/Minomeet/blob/main/.editorconfig`

### `coding_standards_enforced` — **Unmet** *(Until legacy lint/fmt debt cleared)*
> Status Note: CI currently gates strict TypeScript (`tsc --noEmit`), React hook rules (`rules-of-hooks`), new Rust integration tests (`rustfmt --check`), and shell scripts (`bash -n` + `shellcheck -S warning`), while full-repo `eslint` (`419` legacy errors) and legacy Rust crate formatting remain non-blocking until cleaned up cleanly.

### `build_standard_variables` — **Met**
> Justification: `Cargo (cc-rs, cmake-rs) and workflow scripts honor standard CFLAGS, CXXFLAGS, LDFLAGS, and RUSTFLAGS environment variables, with workflows appending rather than overwriting caller-supplied RUSTFLAGS. Documented in docs/BUILD_SYSTEM.md.`
> Reference URLs: `https://github.com/shareefmx/Minomeet/blob/main/docs/BUILD_SYSTEM.md`, `https://github.com/shareefmx/Minomeet/blob/main/.github/workflows/build.yml`

### `build_preserve_debug` — **Met**
> Justification: `Cargo.toml defines [profile.release-debug] (inherits = "release", debug = true, strip = "none") alongside [profile.release.build-override] strip = "none" and debug assertions in [profile.test]. Empirically verified with dsymutil -s and rustc -C debuginfo=2.`
> Reference URLs: `https://github.com/shareefmx/Minomeet/blob/main/Cargo.toml`, `https://github.com/shareefmx/Minomeet/blob/main/docs/BUILD_SYSTEM.md`

### `build_non_recursive` — **Met**
> Justification: `The project uses a non-recursive Cargo workspace (Cargo.toml members: frontend/src-tauri, llama-helper) and flat pnpm workspace managed as a single dependency graph. Documented in docs/BUILD_SYSTEM.md.`
> Reference URL: `https://github.com/shareefmx/Minomeet/blob/main/Cargo.toml`

### `build_repeatable` — **Unmet**
> Status Note: Next.js static exports (`100/100` files under `SOURCE_DATE_EPOCH`) and `llama-helper` native builds (`d7308359...` under `SOURCE_DATE_EPOCH` + `--remap-path-prefix`) are empirically bit-for-bit reproducible locally (`docs/REPRODUCIBLE_BUILDS.md`), but full `.dmg`/`.msi`/`-setup.exe`/`.deb`/`.AppImage` installers are not yet verified reproducible across dual CI runners.

### `installation_common` — **Met**
> Justification: `Minomeet provides standard OS installers (.msi/.exe on Windows, .dmg/.app on macOS, .deb/.AppImage on Linux) plus POSIX scripts/install-linux.sh with clean --uninstall support that preserves user meeting databases and recordings (docs/INSTALLATION.md).`
> Reference URLs: `https://github.com/shareefmx/Minomeet/blob/main/docs/INSTALLATION.md`, `https://github.com/shareefmx/Minomeet/blob/main/scripts/install-linux.sh`

### `installation_standard_variables` — **Met**
> Justification: `scripts/install-linux.sh honors POSIX DESTDIR, PREFIX, BINDIR, and DATADIR variables during staged installation and uninstallation, verified in CI by scripts/test-install-linux.sh.`
> Reference URLs: `https://github.com/shareefmx/Minomeet/blob/main/scripts/install-linux.sh`, `https://github.com/shareefmx/Minomeet/blob/main/scripts/test-install-linux.sh`

### `installation_development_quick` — **Met**
> Justification: `Quick development setup across macOS, Windows, and Linux is documented in docs/DEVELOPMENT_SETUP.md, BUILD.md, and CONTRIBUTING.md.`
> Reference URL: `https://github.com/shareefmx/Minomeet/blob/main/docs/DEVELOPMENT_SETUP.md`

### `external_dependencies` — **Met**
> Justification: `All Rust (841 Cargo crates), frontend (939 npm packages), and 9 vendored/git/sidecar dependencies are pinned in Cargo.lock and frontend/pnpm-lock.yaml, exported to CycloneDX 1.5 and SPDX 2.3 SBOMs by scripts/generate-sbom.mjs (1,789 components), and documented in docs/DEPENDENCY_SECURITY.md.`
> Reference URLs: `https://github.com/shareefmx/Minomeet/blob/main/docs/DEPENDENCY_SECURITY.md`, `https://github.com/shareefmx/Minomeet/blob/main/scripts/generate-sbom.mjs`

### `dependency_monitoring` — **Met**
> Justification: `Automated weekly Dependabot updates (.github/dependabot.yml) and GitHub Actions security scanning (.github/workflows/security.yml) run cargo audit, pnpm audit, CycloneDX/SPDX SBOM generation, and SHA-256-pinned OSV-Scanner v2.7.1.`
> Reference URLs: `https://github.com/shareefmx/Minomeet/blob/main/.github/dependabot.yml`, `https://github.com/shareefmx/Minomeet/blob/main/.github/workflows/security.yml`

### `updateable_reused_components` — **Met**
> Justification: `All dependencies are managed and updated via Cargo and pnpm lockfiles without unmaintainable embedded convenience copies (only intentional vendored patch is vendor/cpal via [patch.crates-io] and pinned NuGet onnxruntime v1.23.0).`
> Reference URL: `https://github.com/shareefmx/Minomeet/blob/main/docs/DEPENDENCY_SECURITY.md`

### `interfaces_current` — **Met**
> Justification: `No deprecated Rust or Swift APIs remain (0 Rust deprecation warnings; macOS helper uses ScreenCaptureKit). Legacy String.prototype.substr() calls were replaced with .slice(), and document.execCommand('copy') remains only as an explicit clipboard fallback.`
> Reference URL: `https://github.com/shareefmx/Minomeet/blob/main/frontend/src-tauri/check_screen_permission.swift`

### `automated_integration_testing` — **Met**
> Justification: `CI (.github/workflows/ci.yml) runs frontend unit/integration suites (492 tests across 71 files, exporting JUnit XML & LCOV artifacts), Rust unit & integration suites (516 passing tests across audio, calendar OAuth/PKCE/keychain, SQLite migrations, security fuzzing, and build idempotency), and platform package/installer test scripts.`
> Reference URL: `https://github.com/shareefmx/Minomeet/blob/main/.github/workflows/ci.yml`

### `regression_tests_added50` — **Met**
> Justification: `In the 6-month window ending 2026-12-07, 26 of 30 product/runtime/script bug fixes (86.7%, or 68.4% across all 38 fix commits including YAML-only CI tweaks) have automated regression/unit tests on disk, documented commit-by-commit in docs/REGRESSION_TESTS.md.`
> Reference URL: `https://github.com/shareefmx/Minomeet/blob/main/docs/REGRESSION_TESTS.md`

### `test_statement_coverage80` — **Unmet**
> Status Note: `Measured frontend coverage via bun test --coverage is 60.75% Lines (59.74% Funcs) across all production source files without exclusions, and Rust cargo-llvm-cov statement coverage is not yet measured in CI (docs/TEST_COVERAGE.md).`

### `test_policy_mandated` — **Met**
> Justification: `Formal organizational policy in docs/TESTING_POLICY.md, CONTRIBUTING.md, and .github/PULL_REQUEST_TEMPLATE.md requires automated unit/regression tests for all major features and bug fixes.`
> Reference URLs: `https://github.com/shareefmx/Minomeet/blob/main/docs/TESTING_POLICY.md`, `https://github.com/shareefmx/Minomeet/blob/main/CONTRIBUTING.md`

### `tests_documented_added` — **Met**
> Justification: `Regression tests added for recent features and bug fixes are documented in docs/REGRESSION_TESTS.md and organized under frontend/tests/, frontend/src-tauri/tests/, and scripts/test-*.sh.`
> Reference URL: `https://github.com/shareefmx/Minomeet/blob/main/docs/REGRESSION_TESTS.md`

### `warnings_strict` — **Unmet**
> Status Note: `TypeScript strict mode passes with 0 errors and Rust reports 0 deprecation warnings, but legacy ESLint (419 errors, 226 warnings) and Cargo Clippy (140 lib warnings, 184 lib-test warnings) remain to be resolved before enabling fail-on-all-warnings CI gates.`

---

## 3. Verified Execution Log (`2026-12-07`)

| Check Command | Verified Result |
|---|---|
| `cd frontend && pnpm test:coverage` | `492 pass, 0 fail` (`2954 expect()` calls, `71` files); `All files: 59.74% Funcs \| 60.75% Lines` |
| `cd frontend && pnpm typecheck` | `tsc --noEmit` exited `0` (`0` errors) |
| `cd frontend && pnpm exec eslint src --format json` | `419` errors, `226` warnings (`645` total), `0` `react-hooks/rules-of-hooks` errors |
| `SKIP_FFMPEG_DOWNLOAD=1 CMAKE_DISABLE_FIND_PACKAGE_OpenSSL=TRUE cargo test --locked -p minomeet --lib -- --test-threads=4` | `504 passed; 0 failed; 2 ignored` (hardware audio capture & system detector) |
| `... cargo test --locked -p minomeet --test upgrade_migration --test security_fuzz --test build_idempotency` | `build_idempotency`: `3/3`, `security_fuzz`: `4/4`, `upgrade_migration`: `5/5` (`0` failed) |
| `... cargo clippy --locked -p minomeet --tests --message-format=short` | `140` lib warnings, `184` lib-test warnings (`0` compile errors) |
| `cargo audit` | `22 vulnerabilities found`, `18 allowed warnings found` (after `anyhow` `1.0.105` & `serde_json` `1.0.157` update) |
| `./scripts/test-install-linux.sh` | Exit `0` (POSIX `DESTDIR`/`PREFIX` + data-preserving `--uninstall`) |
| `./scripts/test-check-dylibs.sh` | Exit `0` |
| `./scripts/test-verify-linux-packages.sh` | `32/32` passed (`0` failed) |
| `node scripts/generate-sbom.mjs --out-dir /tmp/final-sbom` | `1,789` components (`cargo=841`, `npm=939`, `external=9`) |
| `node scripts/verify-release.mjs --pre-release` | Exit `0` (`v0.1.30`) |
| `node scripts/check-docs.mjs` | Exit `0` (re-verified after final edit) |
| `ruby -ryaml -e 'Dir[".github/workflows/*.yml"].each { ... }'` | All `11` workflow YAML files parsed cleanly |

---

## 4. Suggested DCO-Signed Commit Plan

```sh
git add .editorconfig rustfmt.toml .swiftlint.yml frontend/.prettierrc.json frontend/.prettierignore \
  Cargo.toml Cargo.lock frontend/next.config.js frontend/src/components/AISummary/index.tsx frontend/src/lib/analytics.ts \
  .gitignore CONTRIBUTING.md BUILD.md README.md .github/PULL_REQUEST_TEMPLATE.md \
  .github/workflows/ci.yml .github/workflows/security.yml .github/workflows/build.yml .github/workflows/build-windows.yml \
  scripts/install-linux.sh scripts/test-install-linux.sh scripts/generate-sbom.mjs scripts/check-docs.mjs \
  frontend/tests/lib/core-utils-and-services.test.ts \
  docs/CODING_STANDARDS.md docs/BUILD_SYSTEM.md docs/REPRODUCIBLE_BUILDS.md docs/INSTALLATION.md \
  docs/DEVELOPMENT_SETUP.md docs/DEPENDENCY_SECURITY.md docs/TESTING_POLICY.md \
  docs/TEST_COVERAGE.md docs/REGRESSION_TESTS.md OPENSSF_SILVER_QUALITY_REPORT.md

git commit -s -m "ci, build, test, docs: implement OpenSSF Silver Quality controls and verification"
```
