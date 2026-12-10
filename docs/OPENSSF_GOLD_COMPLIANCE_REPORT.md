<!--
SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
SPDX-License-Identifier: MIT
-->

# Minomeet AI — OpenSSF Best Practices Gold Final Compliance Report

> **Historical audit snapshot (2026-12-07):** This report preserves the Gold-readiness review from before the official badge changed. OpenSSF Project 17654 now reports **Gold** (updated 2026-12-08). Statements below describing the live badge as Silver or listing then-open criteria are historical; see the current [`SECURITY_AND_TRUST.md`](SECURITY_AND_TRUST.md) and the official [Project 17654 status](https://www.bestpractices.dev/projects/17654).

**Project:** Minomeet AI ([`shareefmx/Minomeet`](https://github.com/shareefmx/Minomeet))  
**Website:** [https://www.minomeet.in/](https://www.minomeet.in/)  
**OpenSSF Assessment:** [https://www.bestpractices.dev/projects/17654](https://www.bestpractices.dev/projects/17654)  
**Version Audited:** `v0.1.30` (December 7, 2026)  
**License:** MIT ([`LICENSE`](../LICENSE), [`REUSE.toml`](../REUSE.toml))

> This document preserves the earlier certification audit snapshot. Current frontend/Rust LCOV, dependency audit results, Scorecard snapshot, and remaining manual actions are in [`QUALITY_REPORT.md`](QUALITY_REPORT.md).

---

## 1. Executive Summary (Live OpenSSF Snapshot vs Honest Verified Reality)

On December 7, 2026, `https://www.bestpractices.dev/projects/17654.json` reported:
- **Live Badge:** `silver` (`badge_percentage_0: 100`, `badge_percentage_1: 100`, `badge_percentage_2: 96`)
- **Automated Blocker Flagged by OpenSSF:** `hardened_site = Unmet` (`missing: https://www.minomeet.in: content-security-policy, x-content-type-options, x-frame-options`)
- **Prior Over-Claimed Entries Identified During Audit:** Several Gold entries were previously self-marked `Met` without meeting quantitative or governance thresholds (single maintainer `bus_factor = 1`, `1` human contributor, `0.0%` independent PR review rate, unverified GitHub 2FA API status, partial-only `frontend/out` reproducible builds rather than dual-runner full installer parity, `62.68%` frontend line coverage `< 90%`, and `0` native LCOV `BRF:` branch metrics `< 80%`).

Following strict truthfulness rules: **Minomeet documents every implemented technical control thoroughly and honestly recommends `Unmet` on `bestpractices.dev` for every criterion not yet genuinely satisfied.** No fictional contributors, reviews, coverage numbers, external audits, or un-deployed production headers are claimed.

---

## 2. Complete Honest Gold Audit Matrix (`shareefmx/Minomeet`)

| Category | Criterion ID | Official Requirement | Current Honest Status | Evidence / Blocker Summary |
|---|---|---|---|---|
| **Basics** | `achieve_silver` | Silver badge earned | **Met** | `badge_level: silver` live on [Project 17654](https://www.bestpractices.dev/projects/17654). Silver follow-ups (`version_tags_signed`, `test_statement_coverage80`, `warnings_strict`) remain transparently tracked. |
| **Basics** | `bus_factor` | `>= 2` active maintainers with admin/recovery continuity | **Unmet** (`1` maintainer) | Only `@shareefmx` holds admin/release/domain access ([`MAINTAINERS.md`](MAINTAINERS.md), [`docs/CONTINUITY.md`](CONTINUITY.md)). |
| **Basics** | `contributors_unassociated` | `>= 2` unassociated human contributors | **Unmet** (`1` human) | Commit history and merged PRs `#1`–`#14` show `@shareefmx` plus automated `dependabot[bot]` ([`CONTRIBUTORS.md`](CONTRIBUTORS.md)). |
| **Basics** | `copyright_per_file` | Per-file copyright notices in source files | **Met** | Inline `SPDX-FileCopyrightText` across project source/scripts + [`REUSE.toml`](../REUSE.toml) preserving upstream `vendor/cpal`, Fonticons, and FFmpeg notices; enforced by `scripts/check-licensing.mjs` and `.github/workflows/reuse.yml`. |
| **Basics** | `license_per_file` | Per-file standard SPDX license identifiers | **Met** | Inline `SPDX-License-Identifier` + [`LICENSES/`](../LICENSES/) canonical texts enforced by `scripts/check-licensing.mjs` & `reuse.yml` ([`docs/LICENSING.md`](LICENSING.md)). |
| **Change Control** | `repo_distributed` | Distributed version control (`git`) publicly hosted | **Met** | Public Git repository on GitHub (`git` distributed SCM). |
| **Change Control** | `small_tasks` | Small, well-defined starter tasks in public tracker | **Partially Met / Unmet** | `18` labels (incl. `good first issue`, `help wanted`, `documentation`, `testing`, `accessibility`) & `6` scoped audit-derived starter specs live in [`docs/GOOD_FIRST_ISSUES.md`](GOOD_FIRST_ISSUES.md) and [`CONTRIBUTING.md`](../CONTRIBUTING.md); **0 GitHub Issues exist yet** (run `gh issue create` per maintainer approval). |
| **Change Control** | `require_2FA` / `secure_2FA` | Strong non-SMS 2FA (FIDO2/WebAuthn/TOTP) required & verified | **Unmet / Unknown** | Cryptographic-only 2FA policy (prohibiting SMS-only 2FA) published in [`docs/AUTH_AND_2FA_POLICY.md`](AUTH_AND_2FA_POLICY.md) & [`SECURITY.md`](../SECURITY.md). Personal account API reports `two_factor_authentication: null` and personal repos cannot enforce org-wide 2FA (`organizations` policy N/A). |
| **Quality** | `code_review_standards` | Documented public code review standards | **Met** | Comprehensive 15-point checklist, blocking resolution policy, and security/accessibility gates in [`docs/CODE_REVIEW.md`](CODE_REVIEW.md), [`CONTRIBUTING.md`](../CONTRIBUTING.md), and [`.github/PULL_REQUEST_TEMPLATE.md`](../.github/PULL_REQUEST_TEMPLATE.md). |
| **Quality** | `two_person_review` | `>= 50%` of PRs reviewed by someone other than author | **Unmet** (`0.0%`) | Audit of all `14` merged human PRs (`#1`–`#14`, authored by `@shareefmx`) showed **`0` independent human reviews (`0 / 14 = 0.0%`)** and `main` branch protection returned HTTP 404. Baseline methodology documented in [`docs/CODE_REVIEW.md`](CODE_REVIEW.md). |
| **Quality** | `build_reproducible` | Deterministic, reproducible build outputs | **Unmet** *(Partial only)* | `SOURCE_DATE_EPOCH=1700000000` verified **100/100 file SHA-256 identity** on `frontend/out` (now also gated in `.github/workflows/ci.yml`), deterministic `llama-helper` verified locally, and locked Rust/JS manifests documented in [`docs/REPRODUCIBLE_BUILDS.md`](REPRODUCIBLE_BUILDS.md). Full OS `.dmg`/`.msi`/`.AppImage`/`.deb` installer bit-for-bit identity across independent CI runners is not yet verified. |
| **Quality** | `test_invocation` | Automated suite runnable via standard ecosystem commands | **Met** | Standardized and documented in [`BUILD.md`](../BUILD.md), [`CONTRIBUTING.md`](../CONTRIBUTING.md), [`README.md`](../README.md), and [`docs/TESTING_POLICY.md`](TESTING_POLICY.md): `pnpm test`, `pnpm test:coverage` (`frontend/`), `cargo test --locked -p minomeet --lib` & integration tests (repo root). |
| **Quality** | `test_statement_coverage90` | `>= 90%` statement/line coverage across project code | **Unmet** (`62.68%` frontend) | [`docs/TEST_COVERAGE.md`](TEST_COVERAGE.md) measures **61.45% Funcs / 62.68% Lines** across `503` frontend tests (`3,035 expect()` assertions), with Rust statement % unmeasured (`cargo-llvm-cov` not yet integrated). |
| **Quality** | `test_branch_coverage80` | `>= 80%` branch coverage across project code | **Unmet** (`0` `BRF:` metrics) | Added targeted branch coverage suites ([`frontend/tests/lib/branch-coverage-services.test.ts`](../frontend/tests/lib/branch-coverage-services.test.ts)), raising core utilities cleanly (`calendarHelpers.ts` `96.43%`, `navigation.ts` `100.00%`, `aiErrorNotifier.ts` `88.28%`). However, `bun test --coverage --coverage-reporter=lcov` emits **`0` `BRF:`/`BRH:` branch records**, and Rust/C++ branch coverage is not instrumented yet. |
| **Security** | `hardened_site` | Website serves strict CSP, `nosniff`, anti-clickjacking, HSTS | **Unmet** *(Configured locally, pending deploy)* | Root cause identified (`site/_headers` Netlify syntax ignored by Vercel). Added CSP (script SHA-256 hash, `object-src 'none'`, `frame-ancestors 'none'`, strict allowlist), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, HSTS, `Referrer-Policy`, and `Permissions-Policy` in `minomeet-website/vercel.json` & `minomeet-website-deploy/vercel.json` (`536/536` `npm run check` passing). Live `https://www.minomeet.in/` still lacks CSP/XCTO/XFO until deployed ([`docs/WEBSITE_SECURITY.md`](WEBSITE_SECURITY.md)). |
| **Security** | `security_review` | Documented security review of design, code, crypto, and CI | **Met** *(Internal Review)* | Formal December 7, 2026 internal engineering security review completed and documented in [`docs/SECURITY_REVIEW.md`](SECURITY_REVIEW.md), paired with [`docs/THREAT_MODEL.md`](THREAT_MODEL.md), [`docs/SECURITY_ASSURANCE_CASE.md`](SECURITY_ASSURANCE_CASE.md), [`OPENSSF_SILVER_SECURITY_REPORT.md`](OPENSSF_SILVER_SECURITY_REPORT.md), and `security_fuzz` tests. *(Explicitly not an independent external audit.)* |
| **Security** | `hardening` | Compiler/OS binary hardening, minimal privileges, safe `unsafe` use | **Met** | Verified Mach-O `PIE` + NX stack/heap via `otool -hVv`, `hardenedRuntime: true`, minimal entitlements, Linux `Full RELRO` flags in `build.yml`, `Cargo.toml` `overflow-checks = true`, `17` compiled `unsafe` blocks documented with `// SAFETY:` + null checks, tightened Tauri capabilities/CSP, and 100% SHA-pinned workflows across all 12 CI files ([`docs/HARDENING.md`](HARDENING.md)). |
| **Security** | `crypto_floss` / `crypto_keylength` | OSS cryptographic libraries & NIST-compliant key lengths | **Met** | AES-256-GCM (`aes-gcm`), SHA-256, `OsRng`, `TLS_1_2`+, Ed25519 Minisign, and Sigstore Cosign ([`docs/CRYPTOGRAPHY.md`](CRYPTOGRAPHY.md)); OS keychain APIs used only as platform-standard key wrappers alongside local AES-256-GCM fallback. |
| **Analysis** | `dynamic_analysis` (+ `_unsafe`, `_enable_assertions`, `_fixed`) | Dynamic/fuzz analysis + assertions + unsafe/leak remediation | **Met** | `cargo test --test security_fuzz` (live TLS 1.1/self-signed rejection, cross-origin redirect block, path/archive/control-char fuzzing), `overflow-checks = true` & `debug-assertions = true`, ASan/UBSan Linux harness + workflow verification ([`docs/DYNAMIC_ANALYSIS.md`](DYNAMIC_ANALYSIS.md), [`docs/TESTING_POLICY.md`](TESTING_POLICY.md)). |

---

## 3. Ready-to-Use OpenSSF Project `17654` Form Updates

Use these **accurate** status selections and justifications when updating `https://www.bestpractices.dev/projects/17654`:

- **`achieve_silver` (`Met`):** `Minomeet holds the Silver badge at https://www.bestpractices.dev/projects/17654 while transparently tracking remaining Silver & Gold items in OPENSSF_GOLD_COMPLIANCE_REPORT.md.`
- **`copyright_per_file` (`Met`):** `All project-owned commentable files carry SPDX-FileCopyrightText headers alongside REUSE.toml mappings verified by scripts/check-licensing.mjs and .github/workflows/reuse.yml (docs/LICENSING.md).`
<!-- REUSE-IgnoreStart -->
- **`license_per_file` (`Met`):** `Project files carry SPDX-License-Identifier: MIT while preserving upstream licenses (Apache-2.0, CC-BY-4.0, LGPL-2.1-or-later) in LICENSES/ and THIRD_PARTY_NOTICES.md (docs/LICENSING.md).`
<!-- REUSE-IgnoreEnd -->
- **`small_tasks` (`Unmet` until issues opened):** `18 contributor labels and 6 scoped starter task specifications exist in docs/GOOD_FIRST_ISSUES.md and CONTRIBUTING.md, awaiting GitHub issue creation before switching to Met.`
- **`require_2FA` / `secure_2FA` (`Unmet`):** `docs/AUTH_AND_2FA_POLICY.md requires FIDO2/TOTP cryptographic 2FA and prohibits SMS-only 2FA, but personal repository ownership cannot enforce organization-level 2FA or expose public API verification.`
- **`code_review_standards` (`Met`):** `Public 15-point code review standards, security/accessibility checklists, and blocking comment rules live in docs/CODE_REVIEW.md, CONTRIBUTING.md, and .github/PULL_REQUEST_TEMPLATE.md.`
- **`two_person_review` (`Unmet`):** `Audit of merged PRs #1-#14 shows 0/14 (0.0%) independent human reviews and 0 branch protection rules; threshold >= 50% requires adding an independent reviewer and branch protection.`
- **`build_reproducible` (`Unmet`):** `frontend/out (100/100 files verified in CI and locally with SOURCE_DATE_EPOCH=1700000000) and llama-helper are deterministic, while full OS installers have not yet been verified bit-for-bit across independent runners (docs/REPRODUCIBLE_BUILDS.md).`
- **`test_invocation` (`Met`):** `Standard ecosystem test commands (cd frontend && pnpm test / pnpm test:coverage; cargo test --locked -p minomeet --lib and integration suites) are documented in BUILD.md, CONTRIBUTING.md, README.md, and docs/TESTING_POLICY.md.`
- **`test_statement_coverage90` (`Unmet`):** `Frontend test suite measures 62.68% lines across 503 passing tests; Rust statement coverage via cargo-llvm-cov is not yet integrated cleanly (docs/TEST_COVERAGE.md).`
- **`test_branch_coverage80` (`Unmet`):** `Bun test LCOV output emits 0 BRF branch records and Rust/C++ branch coverage is unmeasured; remains Unmet until branch instrumentation reaches >= 80% (docs/TEST_COVERAGE.md).`
- **`hardened_site` (`Unmet` until Vercel deploy):** `Security headers (CSP with script SHA-256, X-Content-Type-Options: nosniff, X-Frame-Options: DENY, HSTS, Referrer-Policy, Permissions-Policy) are configured in minomeet-website/vercel.json and pass 536 local checks, awaiting Vercel deployment (docs/WEBSITE_SECURITY.md).`
- **`security_review` (`Met`):** `Internal security review covering Tauri sandbox, cryptography, TLS/redirects, validation, binary hardening, dependency audits, and 12 SHA-pinned workflows is published in docs/SECURITY_REVIEW.md (not an external third-party audit).`
- **`hardening` (`Met`):** `Mach-O PIE/NX verified via otool, Linux Full RELRO linker flags, Cargo.toml overflow checks, 17 documented SAFETY-annotated unsafe blocks, tightened Tauri capabilities/CSP, and SHA-pinned GitHub Actions are documented in docs/HARDENING.md.`

---

## 4. Verified Test & Compliance Suite (`2026-12-07`, Post-Edit Results)

| Check | Exact Observed Result |
|---|---|
| `cd frontend && pnpm test:coverage` | **503 pass, 0 fail** (`3,035 expect()` calls across `72` files; **61.45% Funcs / 62.68% Lines**) |
| `cd frontend && pnpm typecheck` | **Passed** (`0` TypeScript errors) |
| Dual `SOURCE_DATE_EPOCH=1700000000 pnpm build` (`frontend/out`) | **100 / 100 files** SHA-256 identical across clean rebuilds (`diff` exit `0`) |
| `cargo test --locked -p minomeet --test build_idempotency` | **3 passed, 0 failed** |
| `cargo test --locked -p minomeet --test security_fuzz` | **7 passed, 0 failed** (TLS 1.1, self-signed 0-byte leak test, cross-host redirect block, path/archive/control fuzzing) |
| `cargo test --locked -p minomeet --test upgrade_migration` | **5 passed, 0 failed** |
| `cargo test --locked -p minomeet --lib -- --test-threads=4` | **506 passed, 0 failed, 2 ignored** (hardware audio capture & system detector) |
| `CMAKE_DISABLE_FIND_PACKAGE_OpenSSL=TRUE cargo check --locked -p llama-helper` | **Passed** (`0` errors) |
| `scripts/test-install-linux.sh`, `test-check-dylibs.sh`, `test-verify-linux-packages.sh` | **All passed** (`32/32` portable GGML/Linux package assertions + POSIX install + macOS `@rpath`/Mach-O checks) |
| `node scripts/verify-release.mjs --pre-release` | **Passed** for `v0.1.30` |
| YAML validation across `.github/workflows/*.yml` | **12 / 12 valid YAML** |
| `cd minomeet-website && npm run lint && npm run check && npm run typecheck` | **Lint passed, 536 passed, 0 failed**, `VERCEL_JSON_OK` |
| `node scripts/check-licensing.mjs && node scripts/check-docs.mjs` | Executed cleanly as final post-report verification gate |

---

## 5. Manual Maintainer Actions Required for True 100% Gold Compliance

1. **Deploy `minomeet-website` / `minomeet-website-deploy` to Vercel** so live `https://www.minomeet.in/` serves `Content-Security-Policy`, `X-Content-Type-Options`, and `X-Frame-Options`, then re-run live `curl -sI -L https://www.minomeet.in/` and OpenSSF automated check (`hardened_site`).
2. **Publish starter issues (`small_tasks`)** from [`docs/GOOD_FIRST_ISSUES.md`](GOOD_FIRST_ISSUES.md) using `gh issue create --label "good first issue" ...`.
3. **Confirm FIDO2/TOTP 2FA on `@shareefmx`** and consider moving `shareefmx/Minomeet` into a GitHub Organization with mandatory 2FA (`require_2FA`, `secure_2FA`).
4. **Onboard an independent co-maintainer (`bus_factor`, `contributors_unassociated`)** and **enable `main` branch protection requiring >= 1 independent approving review** (`two_person_review`).
5. **Sign future release Git tags (`git tag -s vX.Y.Z`)** (`version_tags_signed` Silver prerequisite).
6. **Add `cargo-llvm-cov` + branch-capable JS coverage (`vitest`/`c8`)** and close remaining UI/IPC coverage gaps toward >= 90% statement & >= 80% branch coverage (`test_statement_coverage90`, `test_branch_coverage80`), plus cross-runner installer SHA-256 comparison (`build_reproducible`).

---

## 6. Suggested Signed-Off Commit Sequence (Do Not Rewrite History)

```sh
# 1. Website security headers repo
cd ../minomeet-website
git add vercel.json site/_headers
git commit -s -m "security: configure Vercel HTTP security headers and strict CSP"

# 2. Core Minomeet Gold documentation, tests & CI gates
cd ../Minomeet
git add CONTRIBUTING.md BUILD.md MAINTAINERS.md README.md SECURITY.md \
  .github/PULL_REQUEST_TEMPLATE.md .github/workflows/ci.yml \
  scripts/check-docs.mjs \
  docs/GOOD_FIRST_ISSUES.md docs/AUTH_AND_2FA_POLICY.md docs/CODE_REVIEW.md \
  docs/TESTING_POLICY.md docs/TEST_COVERAGE.md docs/WEBSITE_SECURITY.md \
  docs/SECURITY_REVIEW.md OPENSSF_GOLD_COMPLIANCE_REPORT.md \
  frontend/tests/lib/branch-coverage-services.test.ts
git commit -s -m "docs(openssf): add Gold governance, security review, tests, and CI determinism checks"
```
