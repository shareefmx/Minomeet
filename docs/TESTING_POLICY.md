# Software Testing & Verification Policy (`test_policy_mandated`)

This formal policy governs automated quality verification, regression discipline, coverage tracking, and release readiness across **Minomeet AI**.

---

## 1. Mandatory Testing Rules for Contributions

Every pull request introducing functional changes must satisfy these gates prior to merge (enforced via `.github/PULL_REQUEST_TEMPLATE.md` and `.github/workflows/ci.yml`):

1. **New Features:** Major new functionality must include automated unit and/or behavioral tests in `frontend/tests/` and/or `frontend/src-tauri/` covering both success and error paths using synthetic fixtures (never real user recordings or credentials).
2. **Bug Fixes (Regression Requirement):** Fixed bugs—especially involving meeting persistence, audio capture/cancellation, calendar auth, export integrity, or packaging—must include an automated regression test verifying the broken behavior stays fixed.
3. **Security Fixes:** Security fixes must include negative/adversarial tests (for example, in `frontend/tests/security/` or `frontend/src-tauri/tests/security_fuzz.rs`) verifying payload rejection without relaxing assertions.
4. **Cross-Component & IPC Changes:** Changes modifying Tauri command signatures (`lib.rs` ↔ `frontend/src/services/`) or build scripts (`build.rs` / sidecars) must preserve contract and idempotency tests.
5. **Database Schema & Upgrade Changes:** Any SQL migration (`frontend/src-tauri/migrations/*.sql`) or persistence change must include migration & preservation tests in `frontend/src-tauri/tests/upgrade_migration.rs`.
6. **Documentation Synchronization:** User-facing, CLI, build, or security boundary changes must update relevant documentation (`README.md`, `BUILD.md`, `CHANGELOG.md`, `docs/`) and pass `node scripts/check-docs.mjs`.
7. **Release Gate:** Tagged releases (`.github/workflows/release.yml`) must pass pre-release version parity (`verify-release.mjs --pre-release`), documentation verification, `upgrade_migration`, `security_fuzz`, and installer signature/dylib/package verification before publishing.

---

## 2. Exceptions & Approval Procedure

- Exceptions (for example, platform-specific audio hardware fixes that cannot execute cleanly on headless GitHub runners) require:
  1. Explicit technical justification recorded in the PR description.
  2. Unit tests covering surrounding pure logic/error handling with mocked device descriptors where feasible.
  3. Maintainer sign-off (`@shareefmx`, per [GOVERNANCE.md](../GOVERNANCE.md)) noting manual verification scope in the release checklist.

## 3. Standard Test Invocation (`test_invocation`)

Minomeet uses standard ecosystem test runners invoked via repository package scripts with no proprietary harnesses:

| Layer | Working Directory | Standard Command | Notes / Environment |
|---|---|---|---|
| **Frontend unit & UI suite** | `frontend/` | `pnpm test` | Invokes `bun test` across `frontend/tests/` (typecheck via `pnpm typecheck`). |
| **Frontend coverage & LCOV** | `frontend/` | `pnpm test:coverage` | Invokes `bun test --coverage` (add `-- --coverage-reporter=lcov` for CI `lcov.info` output). |
| **Rust backend unit tests** | Repo root | `cargo test --locked -p minomeet --lib` | Exercises audio, OAuth/PKCE/crypto, DB migrations, summary/MoM, interpreter, and security validation (`2` hardware tests marked `#[ignore]`). |
| **Rust integration & fuzz suites** | Repo root | `cargo test --locked -p minomeet --test build_idempotency --test security_fuzz --test upgrade_migration` | Deterministic `build.rs` sidecar rebuilds, malicious-input fuzzing, and multi-version SQLite/config upgrades. |
| **Embedded inference sidecar check** | Repo root | `CMAKE_DISABLE_FIND_PACKAGE_OpenSSL=TRUE cargo check --locked -p llama-helper` | Verifies `llama-helper` compilation cleanly without machine-local Homebrew OpenSSL conflicts on macOS. |
| **Packaging & compliance scripts** | Repo root | `./scripts/test-install-linux.sh && ./scripts/test-check-dylibs.sh && ./scripts/test-verify-linux-packages.sh` | Also run `node scripts/check-licensing.mjs && node scripts/check-docs.mjs`. |

See [BUILD.md](../BUILD.md), [CONTRIBUTING.md](../CONTRIBUTING.md), [docs/09-testing.md](09-testing.md), and [docs/TEST_COVERAGE.md](TEST_COVERAGE.md).
