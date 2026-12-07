# Regression Tests & 6-Month Bug-Fix Audit

**Criterion:** `regression_tests_added50` — *At least 50% of bugs fixed in the last 6 months have corresponding regression tests.*  
**Audit Window:** `2026-06-07` through `2026-12-07` (6 months)  
**Repository:** `shareefmx/Minomeet`

## Summary Metrics

| Scope | Fixed Commits | With Automated Regression Tests | Without Dedicated Unit/Regression Tests | Measured Coverage |
|---|---:|---:|---:|---:|
| **Product, runtime & script bug fixes** (excluding 5 CI YAML fixes & 3 zero-diff marker commits) | 30 | 26 | 4 | **86.7%** |
| **All `fix` commits in git history** (including 5 CI workflow YAML fixes & 3 zero-diff commits) | 38 | 26 (+1 CI verifier) | 11 | **68.4%** (or **71.1%** incl. `verify-release` YAML check) |

Both measures exceed the OpenSSF Best Practices Silver **50%** threshold without excluding or fabricating evidence.

---

## Verified Bug-Fix-to-Test Mapping (`2026-06-07` .. `2026-12-07`)

### A. Product, Runtime & Build Script Bug Fixes (`30` commits)

| Commit | Date | Summary | Mapped Automated Test(s) | Status |
|---|---|---|---|---|
| `16773c3` | 2026-12-03 | `fix(onboarding): stabilize state and event cleanup` | [`frontend/tests/components/download-progress-onboarding.test.tsx`](../frontend/tests/components/download-progress-onboarding.test.tsx), [`frontend/tests/components/reset-application-and-onboarding-fixes.test.tsx`](../frontend/tests/components/reset-application-and-onboarding-fixes.test.tsx) | Covered |
| `019ff68` | 2026-12-03 | `fix(oauth): request only approved Google scopes` | [`frontend/tests/components/settings-meetings-tab.test.tsx`](../frontend/tests/components/settings-meetings-tab.test.tsx), `calendar::google::tests` | Covered |
| `dd4f031` | 2026-12-02 | `fix(calendar): restore Google OAuth client_secret for desktop token exchange` | `calendar::google::tests`, [`frontend/src-tauri/tests/security_fuzz.rs`](../frontend/src-tauri/tests/security_fuzz.rs) | Covered |
| `a856f9f` | 2026-12-02 | `fix: make macOS release bundle portable (#11)` | [`scripts/test-check-dylibs.sh`](../scripts/test-check-dylibs.sh) | Covered |
| `5c4a70a` | 2026-12-01 | `fix: use current lipo argument order for macOS sidecars (#10)` | Tested only via `bash -n` syntax check & macOS workflow execution (no isolated unit test) | Uncovered (CI only) |
| `c825261` | 2026-12-01 | `fix: ad-hoc sign macOS release bundles` | [`scripts/test-check-dylibs.sh`](../scripts/test-check-dylibs.sh), [`scripts/test-macos-download-quarantine.sh`](../scripts/test-macos-download-quarantine.sh), [`frontend/tests/components/about-modal.test.ts`](../frontend/tests/components/about-modal.test.ts) | Covered |
| `0c6003d` | 2026-12-01 | `fix(windows): gate macOS audio backend preference` | `audio::recording_commands::tests` (14 tests), `audio::capture::backend_config::tests` (5 tests) | Covered |
| `a2a205a` | 2026-12-01 | `fix(windows): fetch pinned ONNX runtime from NuGet` | Verified during Windows build only (`build/onnxruntime.rs`; no unit test) | Uncovered (Build only) |
| `8f54287` | 2026-12-01 | `fix(ci): keep pnpm package metadata lockfile safe` | [`frontend/tests/components/version-consistency.test.ts`](../frontend/tests/components/version-consistency.test.ts), [`scripts/verify-release.mjs`](../scripts/verify-release.mjs) | Covered |
| `d56c33e` | 2026-12-01 | `fix(ci): align pnpm workspace and version` | [`frontend/tests/components/version-consistency.test.ts`](../frontend/tests/components/version-consistency.test.ts), [`scripts/verify-release.mjs`](../scripts/verify-release.mjs) | Covered |
| `5791a1e` | 2026-11-29 | `fix(updates,version): remove hardcoded versions, add dev suffix, sync About/General toggles` | [`frontend/tests/components/about-modal.test.ts`](../frontend/tests/components/about-modal.test.ts), [`frontend/tests/components/version-consistency.test.ts`](../frontend/tests/components/version-consistency.test.ts), [`frontend/tests/components/stage0-to-4-simplification.test.tsx`](../frontend/tests/components/stage0-to-4-simplification.test.tsx) | Covered |
| `0a809da` | 2026-11-29 | `fix(build,oauth,ffmpeg,ai): embed OAuth env config, bundle LGPL FFmpeg, heal model readiness` | [`frontend/tests/lib/transcription-model-readiness.test.ts`](../frontend/tests/lib/transcription-model-readiness.test.ts), `audio::ffmpeg::tests` | Covered |
| `8dfe259` | 2026-11-29 | `fix: track frontend/src-tauri/build and tests/fixtures media in git` | `audio::import::tests` (19 tests), `audio::decoder::tests` (17 tests) using tracked fixtures | Covered |
| `b4e6eda` | 2026-11-29 | `fix: release proc-macro strip, icons, OAuth sign-out redirect, Home Today's Meetings` | [`frontend/tests/components/home-today-meetings.test.tsx`](../frontend/tests/components/home-today-meetings.test.tsx), [`frontend/tests/components/calendar-multi-account-signout.test.tsx`](../frontend/tests/components/calendar-multi-account-signout.test.tsx), [`frontend/src-tauri/tests/build_idempotency.rs`](../frontend/src-tauri/tests/build_idempotency.rs) | Covered |
| `38b1605` | 2026-11-27 | `fix(interpreter,enhance): mode routing table, audio levels, portal dropdown, enhance fixes` | [`frontend/tests/components/ai-interpreter-changes.test.ts`](../frontend/tests/components/ai-interpreter-changes.test.ts), [`frontend/tests/components/toolbar-unification-and-enhance.test.tsx`](../frontend/tests/components/toolbar-unification-and-enhance.test.tsx), `interpreter::*` unit tests | Covered |
| `9071e8e` | 2026-11-27 | `fix(mom,mic,interpreter): restore MOM generation/progress, fix RNNoise mic scale` | [`frontend/tests/lib/mom-and-progress-fixes.test.ts`](../frontend/tests/lib/mom-and-progress-fixes.test.ts), [`frontend/tests/lib/mic-cleanup.test.ts`](../frontend/tests/lib/mic-cleanup.test.ts), `audio::audio_processing::tests` | Covered |
| `f4ef18f` | 2026-11-27 | `fix(mom,enhance,import): grounded participants, unified template regen, cancellable pipelines` | [`frontend/tests/components/notes-screen-and-import-fixes.test.tsx`](../frontend/tests/components/notes-screen-and-import-fixes.test.tsx), [`frontend/tests/lib/mom-and-progress-fixes.test.ts`](../frontend/tests/lib/mom-and-progress-fixes.test.ts), `audio::import::tests` | Covered |
| `4404f20` | 2026-11-24 | `fix(pipeline): complete audio/video import pipeline, E2E audit fixes` | `audio::import::tests` (19 tests), `audio::decoder::tests` (17 tests), [`frontend/tests/lib/transcription-settings-pipeline.test.ts`](../frontend/tests/lib/transcription-settings-pipeline.test.ts) | Covered |
| `971ca3e` | 2026-11-24 | `fix(config): canonicalize repository coordinates to shareefmx/Minomeet` | [`frontend/tests/components/about-modal.test.ts`](../frontend/tests/components/about-modal.test.ts), [`frontend/tests/lib/upgrade-service.test.ts`](../frontend/tests/lib/upgrade-service.test.ts) | Covered |
| `8a9aa90` | 2026-11-23 | `fix(desktop): fix startup hang, silence lints, and harden calendar session recovery` | `calendar::token_store::tests` (16 tests), `calendar::google::tests` (12 tests) | Covered |
| `9a83fd1` | 2026-11-22 | `fix(calendar): auto-recover account status when valid tokens exist in store` | `calendar::token_store::tests::test_store_read_failure_does_not_expire_accounts` | Covered |
| `3600cc9` | 2026-11-22 | `fix(calendar): eliminate session expired loop with resilient refresh & proactive renewal` | `calendar::token_store::tests` (`test_proactive_refresh_threshold`, `test_network_error_keeps_account_active`), [`frontend/src-tauri/tests/upgrade_migration.rs`](../frontend/src-tauri/tests/upgrade_migration.rs) | Covered |
| `e585a92` | 2026-11-22 | `fix(calendar): support tenant configuration, preserve raw AADSTS errors, URL validation` | `calendar::microsoft::tests` (10 tests), `calendar::oauth::tests::test_oauth_listener_escapes_html_error_reflection` | Covered |
| `520ee1b` | 2026-11-22 | `fix(calendar): enforce http://localhost dynamic loopback redirect_uri for Microsoft OAuth` | `calendar::oauth::tests::test_oauth_listener_microsoft_root_path_success`, `test_oauth_listener_microsoft_rejects_callback_path` | Covered |
| `2063fe3` | 2026-11-22 | `fix(calendar): eliminate repeated macOS keychain prompts with in-memory caching` | `calendar::keychain::tests::test_one_read_at_startup_cached_afterwards`, `test_denied_read_keeps_account_and_does_not_sign_out` | Covered |
| `bcc07a3` | 2026-11-22 | `fix(calendar): persist session across app restarts with native keyring & token store` | `calendar::keychain::tests`, `calendar::normalization::tests`, `calendar::google::tests`, `calendar::microsoft::tests` | Covered |
| `fda21f6` | 2026-11-22 | `fix(sidebar): hide meeting notes section when side menu is minimized` | No dedicated test asserting minimized-rail note hiding | Uncovered |
| `ba999a6` | 2026-11-21 | `fix(export): implement vector PDF generation with jsPDF and anti-overwrite downloads` | [`frontend/tests/lib/pdf-export.test.ts`](../frontend/tests/lib/pdf-export.test.ts) | Covered |
| `1e77b9d` | 2026-11-19 | `fix(settings): restore old recording section format with enhanced device discovery` | No dedicated layout regression test for this UI adjustment | Uncovered |
| `6954796` | 2026-11-14 | `fix(updater): redirect update channels and public keys to Minomeet releases` | [`frontend/tests/lib/upgrade-service.test.ts`](../frontend/tests/lib/upgrade-service.test.ts) | Covered |

### B. CI Workflow-Only Fixes (`5` commits) & Zero-Diff Historical Commits (`3` commits)

| Commit | Date | Summary | Verification Status |
|---|---|---|---|
| `b097c95`, `e4d1ce0`, `da6a296`, `f4e1462` | 2026-12-03 | Linux GitHub Actions workflow path/target fixes in `.github/workflows/build.yml` | Verified by GitHub Actions Linux build + YAML parse checks (no separate unit test) |
| `7f04748` | 2026-12-01 | `fix(release): omit empty Apple signing values` in `.github/workflows/build*.yml` | Checked in `.github/workflows/build.yml` + pre-release contract |
| `f83a509`, `2f12988`, `cbfa8db` | 2026-10-14..2026-11-08 | Early history marker commits (0 changed files in `git diff-tree`) | Zero-diff commits; underlying summary/audio pipelines have Rust unit tests in `audio::pipeline::tests` and `summary::processor::tests` |

---

## Policy & Commands

Per [`docs/TESTING_POLICY.md`](./TESTING_POLICY.md), every user-facing bug fix must include a regression test covering the failure mode:

```sh
cd frontend && pnpm test:coverage
cargo test --locked -p minomeet
./scripts/test-check-dylibs.sh
./scripts/test-install-linux.sh
./scripts/test-verify-linux-packages.sh
```
