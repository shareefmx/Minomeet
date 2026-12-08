# Automated Test Coverage Report

> **Historical baseline:** The figures below record the earlier 503-test coverage run. The current merged-LCOV measurements, updated Rust coverage, and collection-method notes are in [`QUALITY_REPORT.md`](QUALITY_REPORT.md).

**Criteria Covered:**
- Silver `test_statement_coverage80`: **Unmet** (`62.68%` frontend line coverage `< 80%`)
- Gold `test_statement_coverage90`: **Unmet** (`62.68%` frontend line coverage `< 90%`; Rust `cargo-llvm-cov` statement % not yet integrated locally or in CI)
- Gold `test_branch_coverage80`: **Unmet** (Bun's `bun test --coverage --coverage-reporter=lcov` emits `FNF`/`FNH` function and `LF`/`LH` line records with **`0` `BRF`/`BRH` branch records**, and Rust/C++ branch coverage is unmeasured locally/in CI)

Per OpenSSF compliance rules, Minomeet does **not** exclude difficult or UI-heavy production code merely to inflate coverage numbers.

---

## 1. Frontend Automated Test Suite (`bun test --coverage`)

Measured via `cd frontend && pnpm test:coverage`:

- **Total tests:** `503 pass, 0 fail` across `72` test files (`3,035 expect()` assertions)
- **Overall Function Coverage (`% Funcs`):** **61.45%**
- **Overall Line Coverage (`% Lines`):** **62.68%**
- **Branch Coverage (`BRF` / `BRH`):** **Not emitted by Bun v1.4.4 LCOV reporter (`0` `BRF:` entries observed in `coverage/lcov.info`)**; branch coverage `< 80%` and marked **Unmet** until instrumented via a branch-capable coverage toolchain (`c8`/`vitest`/Istanbul) plus Rust `cargo-llvm-cov --branch`.

*(Note on tooling semantics: `bun test --coverage` reports per-file `% Funcs` and `% Lines` via Bun/JSC coverage tables rather than separate AST statement or branch percentages; LCOV and JUnit artifacts are generated in CI via `--coverage-reporter=lcov` and `--reporter=junit` and uploaded as GitHub Actions artifacts.)*

### High-Coverage Core Logic, IPC, Security & Export Modules

| File | `% Funcs` | `% Lines` |
|---|---:|---:|
| `src/types/interpreter.ts`, `src/types/meeting.ts` | 100.00% | 100.00% |
| `src/utils/navigation.ts`, `src/utils/semver.ts`, `src/utils/titleValidator.ts`, `src/utils/momTemplates.ts` | 100.00% | 100.00% |
| `src/lib/blocknote-markdown.ts`, `src/lib/transcription-model-readiness.ts` | 100.00% | 100.00% |
| `src/components/Logo.tsx`, `ui/alert.tsx`, `ui/button.tsx`, `ui/label.tsx`, `ui/visually-hidden.tsx` | 100.00% | 100.00% |
| `src/components/common/AppLogo.tsx` | 100.00% | 96.97% |
| `src/utils/momPdfBuilder.ts` | 92.31% | 96.85% |
| `src/utils/calendarHelpers.ts` | 91.67% | 96.43% |
| `src/utils/interpreterTranscript.ts` | 100.00% | 96.30% |
| `src/utils/summaryProgress.ts` | 100.00% | 95.65% |
| `src/utils/bilingualExport.ts` | 100.00% | 94.12% |
| `src/utils/liveTranscriptReducer.ts`, `src/hooks/usePaginatedTranscripts.ts` | 100.00% | 94.00% |
| `src/components/interpreter/AudioLevelsCard.tsx` | 25.00% | 93.92% |
| `src/config/app.ts` | 100.00% | 92.00% |
| `src/lib/i18n.ts` | 100.00% | 91.61% |
| `src/lib/summary-content.ts` | 100.00% | 91.04% |
| `src/utils/mailLinks.ts` | 100.00% | 89.08% |
| `src/utils/aiErrorNotifier.ts` | 93.75% | 88.28% |
| `src/utils/momDocumentRenderer.ts` | 89.29% | 85.03% |
| `src/utils/aiModelConfig.ts` | 63.64% | 83.86% |
| `src/utils/momEditHelpers.ts` | 100.00% | 81.60% |
| `src/services/updateService.ts` | 55.56% | 72.77% |
| `src/hooks/meeting-details/useSummaryGeneration.ts` | 88.00% | 72.28% |
| `src/app/meeting-details/page.tsx` | 70.59% | 70.53% |

### Major Coverage Gaps Preventing >= 80% / >= 90% Overall

The remaining gap between **62.68%** and **80%+ / 90%+** is concentrated in React DOM presentation components, context providers, and Tauri IPC wrapper services that require full JSDOM/React Testing Library event simulation or mocked Tauri `invoke`/`listen` bridges:

- **Context Providers & Telemetry:** `src/context/MeetingContext.tsx` (`0.86%` lines), `src/contexts/ConfigContext.tsx` (`2.37%` lines), `src/lib/analytics.ts` (`1.77%` lines), `src/components/AnalyticsDataModal.tsx` (`1.85%`), `src/components/AnalyticsConsentSwitch.tsx` (`5.78%`).
- **Tauri Service & IPC Wrappers:** `src/services/configService.ts` (`10.34%` lines), `src/services/export.ts` (`22.64%`), `src/services/api.ts` (`23.33%`), `src/services/interpreter.ts` (`33.01%`), `src/services/speech.ts` (`38.16%`), `src/services/recordingService.ts` (`40.00%`).
- **Interactive Modals & Radix Primitives:** `src/components/modals/FollowUpEmailModal.tsx` (`5.09%` lines), `src/components/UpdateDialog.tsx` (`3.29%`), `src/components/About.tsx` (`8.20%`), `src/components/ui/OperationProgressBar.tsx` (`9.88%`), `src/components/ui/select.tsx` (`27.19%`), `src/components/ui/dialog.tsx` (`30.59%`).

---

## 2. Rust Backend & Platform Scripts Test Suites

| Suite | Scope | Latest Verified Result | Coverage Instrumentation Status |
|---|---|---|---|
| `cargo test --locked -p minomeet --lib` | Audio pipeline, calendar OAuth/PKCE/keychain/token store, summary/MoM, interpreter, SQLite/reset, API security | **504 passed, 0 failed, 2 ignored** (hardware audio capture & system detector) | Executed regularly; `cargo-llvm-cov` statement % not yet integrated in CI |
| `cargo test --locked -p minomeet --test build_idempotency` | Repeated `build.rs` / FFmpeg sidecar mtime & rerun directive determinism | **3 passed, 0 failed** | Executed in CI |
| `cargo test --locked -p minomeet --test security_fuzz` | Path traversal, mailto injection, control chars, corrupted/oversized media/DB inputs | **4 passed, 0 failed** | Executed in CI |
| `cargo test --locked -p minomeet --test upgrade_migration` | Legacy JSON config migration, SQLite schema upgrade backups, corrupted DB/WAL recovery | **5 passed, 0 failed** | Executed in CI |
| `scripts/test-install-linux.sh` | POSIX `DESTDIR`/`PREFIX` Linux install & data-preserving `--uninstall` | **Passed** | Executed in CI |
| `scripts/test-check-dylibs.sh` | macOS `otool`/`@rpath`/arch & non-Homebrew portability checks | **Passed** | Executed in CI |
| `scripts/test-verify-linux-packages.sh` | Portable AVX2 / `-march=native` / `GGML_NATIVE` verification (`32` test cases) | **32 passed, 0 failed** | Executed in CI |

---

## 3. Roadmap to 90% Statement / 80% Branch Coverage

1. Add React Testing Library mount/interaction suites for `MeetingContext.tsx`, `ConfigContext.tsx`, `UpdateDialog.tsx`, `FollowUpEmailModal.tsx`, and `About.tsx`.
2. Add mocked Tauri `invoke()` behavioral suites for `services/api.ts`, `services/configService.ts`, `services/export.ts`, and `services/interpreter.ts`.
3. Install a branch-capable JavaScript/TypeScript coverage tool (`vitest`/`c8`/Istanbul so `BRF:`/`BRH:` branch metrics are emitted) and `cargo-llvm-cov --branch` in GitHub Actions to measure and enforce >= 90% statement and >= 80% branch coverage before flipping `test_statement_coverage80`, `test_statement_coverage90`, or `test_branch_coverage80` to `Met`.
