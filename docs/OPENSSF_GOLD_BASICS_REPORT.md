# OpenSSF Best Practices Gold — Basics Compliance Report (Minomeet AI)

> **Historical audit snapshot:** This report records the Silver-level state observed during its audit. Project 17654 now reports **Gold** (updated 2026-12-08); the current status is in [`SECURITY_AND_TRUST.md`](SECURITY_AND_TRUST.md) and the official [Project 17654 page](https://www.bestpractices.dev/projects/17654).

**Project:** Minomeet AI (`shareefmx/Minomeet`)  
**Website:** https://www.minomeet.in/  
**OpenSSF Project:** https://www.bestpractices.dev/projects/17654  
**Audit Date:** 2026-12-07 (`v0.1.30`)  
**Project License:** MIT ([`LICENSE`](../LICENSE), [`LICENSES/MIT.txt`](../LICENSES/MIT.txt))  
**Summary:** **3 Met (`achieve_silver`, `copyright_per_file`, `license_per_file`) · 2 Honestly Unmet (`bus_factor`, `contributors_unassociated`)**

> **Transparency Note:** `bestpractices.dev/projects/17654.json` previously self-marked `bus_factor` and `contributors_unassociated` as `Met`. Direct repository history and GitHub API audits confirm only **1** human maintainer/contributor (`@shareefmx`, alongside automated `dependabot[bot]`). Under strict truthfulness rules, no fictional maintainers or external contributors were added, and both criteria are recommended as **`Unmet`** on `bestpractices.dev` until genuinely satisfied.

---

## 1. Initial & Verified 5-Criterion Gold Basics Matrix

<!-- REUSE-IgnoreStart -->
| # | Criterion ID | Official Requirement | Previous `17654.json` | Current Verified Status | Recommended OpenSSF Selection | Summary of Evidence & Remaining Blockers |
|---:|---|---|---|---|---|---|
| 1 | `achieve_silver` | Project MUST achieve the OpenSSF Best Practices **Silver** badge | `Met` (`badge_level: silver`) | **Met** *(live Silver badge; open Silver follow-ups tracked transparently)* | **Met** | `https://www.bestpractices.dev/projects/17654.json` reports `badge_level: "silver"` (`badge_percentage_0: 100`, `badge_percentage_1: 100`). Passing & Silver engineering controls remain documented cleanly in [`OPENSSF_COMPLIANCE_REPORT.md`](OPENSSF_COMPLIANCE_REPORT.md), [`OPENSSF_SILVER_QUALITY_REPORT.md`](OPENSSF_SILVER_QUALITY_REPORT.md), and [`OPENSSF_SILVER_SECURITY_REPORT.md`](OPENSSF_SILVER_SECURITY_REPORT.md) without hiding remaining gaps (`version_tags_signed`, `test_statement_coverage80`, `warnings_strict`, `build_repeatable`). |
| 2 | `bus_factor` | Bus factor >= 2 (`>= 2` independent active maintainers with privileges & recovery capability) | `Met` *(over-claimed)* | **Unmet** (`bus_factor = 1`) | **Unmet** | `git shortlog`, GitHub contributors, [`MAINTAINERS.md`](MAINTAINERS.md), [`GOVERNANCE.md`](GOVERNANCE.md), and [`docs/CONTINUITY.md`](CONTINUITY.md) verify **only 1** active maintainer (`@shareefmx`). Multiple open maintainer roles are listed honestly in `MAINTAINERS.md`, but no second person currently holds admin/release/signing/domain continuity access. |
| 3 | `contributors_unassociated` | At least 2 contributors making significant contributions who are not associated (same employer/entity or identity) | `Met` *(over-claimed)* | **Unmet** (`1` human contributor) | **Unmet** | `git shortlog -s -n -e --all` (`298` commits by `@shareefmx`, `28` commits by `dependabot[bot]`) and GitHub PRs (`#1`–`#14` by `@shareefmx`, `#15`–`#42` by `@app/dependabot`) confirm **only 1 human contributor** (`@shareefmx`). Bots (`dependabot[bot]`) do not qualify. Documented cleanly in [`CONTRIBUTORS.md`](CONTRIBUTORS.md). |
| 4 | `copyright_per_file` | Copyright statement included in each source file identifying copyright holder | `Met` *(previously `0` inline SPDX files)* | **Met** *(Implemented & CI-verified)* | **Met** | **547** project-owned source/script/config files now carry inline `SPDX-FileCopyrightText` headers (`2026 Muhammed Shareef (shareefmx) and Minomeet contributors`). Upstream third-party copyright notices are preserved verbatim (`vendor/cpal` `cpal contributors`, `frontend/public/social-icons.svg` `2024 Fonticons, Inc.`, bundled FFmpeg `FFmpeg contributors`) and immutable `migrations/*.sql` + uncommentable formats are mapped in [`REUSE.toml`](../REUSE.toml). Enforced by [`scripts/check-licensing.mjs`](../scripts/check-licensing.mjs), [`.github/workflows/reuse.yml`](../.github/workflows/reuse.yml), [`ci.yml`](../.github/workflows/ci.yml), and [`release.yml`](../.github/workflows/release.yml). |
| 5 | `license_per_file` | License statement included in each source file using standard SPDX identifiers | `Met` *(previously `0` inline SPDX files)* | **Met** *(Implemented & CI-verified)* | **Met** | All **547** project-owned commentable files declare `SPDX-License-Identifier: MIT` inline; `vendor/cpal/**` preserves `Apache-2.0`; `social-icons.svg` declares `CC-BY-4.0`; bundled FFmpeg declares `LGPL-2.1-or-later`; `llama-helper/Cargo.toml` sets `license = "MIT"`. Complete canonical texts live in [`LICENSES/`](../LICENSES/) (`MIT.txt`, `Apache-2.0.txt`, `LGPL-2.1-or-later.txt`, `CC-BY-4.0.txt`). Covered via [`REUSE.toml`](../REUSE.toml) and [`docs/LICENSING.md`](LICENSING.md). |
<!-- REUSE-IgnoreEnd -->

---

## 2. Copy-Paste OpenSSF Best Practices Gold Justifications

### `achieve_silver` — **Met**
> Justification: `Minomeet holds the OpenSSF Best Practices Silver badge at https://www.bestpractices.dev/projects/17654 (badge_level: silver) while continuing to track Passing, Silver, and Gold compliance ledgers openly in OPENSSF_COMPLIANCE_REPORT.md, OPENSSF_SILVER_QUALITY_REPORT.md, and OPENSSF_SILVER_SECURITY_REPORT.md.`
> Reference URLs: `https://www.bestpractices.dev/projects/17654`, `https://github.com/shareefmx/Minomeet/blob/main/docs/ACHIEVEMENTS.md`

### `bus_factor` — **Unmet**
> Honest Status Rationale: `Current bus factor is 1 (Muhammed Shareef / @shareefmx). MAINTAINERS.md, GOVERNANCE.md, and docs/CONTINUITY.md document open co-maintainer roles and 7-day continuity procedures, and this criterion will remain Unmet until a second independent individual holds repository, release, security, and recovery access.`

### `contributors_unassociated` — **Unmet**
> Honest Status Rationale: `Git history and GitHub PR records show 1 human contributor (@shareefmx) and automated dependabot[bot] updates. CONTRIBUTORS.md documents current contributors transparently alongside good-first-issue / help-wanted onboarding links until a second unassociated human contributor merges significant technical contributions.`

### `copyright_per_file` — **Met**
> Justification: `All project-owned commentable source, script, style, and CI files (547 files) declare inline SPDX-FileCopyrightText statements preserving original author and third-party copyright notices (vendor/cpal contributors, 2024 Fonticons, Inc., FFmpeg contributors). Uncommentable configs, assets, and byte-hashed SQL migrations are annotated cleanly in REUSE.toml and verified in CI by scripts/check-licensing.mjs and .github/workflows/reuse.yml.`
> Reference URLs: `https://github.com/shareefmx/Minomeet/blob/main/REUSE.toml`, `https://github.com/shareefmx/Minomeet/blob/main/docs/LICENSING.md`, `https://github.com/shareefmx/Minomeet/blob/main/scripts/check-licensing.mjs`

### `license_per_file` — **Met**
<!-- REUSE-IgnoreStart -->
> Justification: `Project-owned source files declare SPDX-License-Identifier: MIT inline, while third-party components retain their original licenses (Apache-2.0 for vendor/cpal, CC-BY-4.0 for frontend/public/social-icons.svg, LGPL-2.1-or-later for bundled FFmpeg binaries) without relicensing. Complete license texts reside under LICENSES/ and enforcement runs via scripts/check-licensing.mjs and .github/workflows/reuse.yml.`
<!-- REUSE-IgnoreEnd -->
> Reference URLs: `https://github.com/shareefmx/Minomeet/blob/main/LICENSES/MIT.txt`, `https://github.com/shareefmx/Minomeet/blob/main/THIRD_PARTY_NOTICES.md`, `https://github.com/shareefmx/Minomeet/blob/main/.github/workflows/reuse.yml`

---

## 3. Repository Copyright & Licensing Breakdown (`914` Total Workspace Files Verified)

<!-- REUSE-IgnoreStart -->
| Category | Count | Copyright Holder(s) | SPDX License | Handling |
|---|---:|---|---|---|
| Project commentable source, tests, scripts, styles, CI YAML/TOML/CMake | 547 | `2026 Muhammed Shareef (shareefmx) and Minomeet contributors` | `MIT` | Inline `SPDX-FileCopyrightText` & `SPDX-License-Identifier: MIT` verified by `scripts/check-licensing.mjs` |
| Vendored audio I/O library (`vendor/cpal/**`) | 39 | `cpal contributors` | `Apache-2.0` | Untouched upstream source; `REUSE.toml` + `LICENSES/Apache-2.0.txt` |
| Font Awesome Free SVG sprite (`frontend/public/social-icons.svg`) | 1 | `2024 Fonticons, Inc.` | `CC-BY-4.0` | Inline SPDX + upstream Fonticons notice; `REUSE.toml` + `LICENSES/CC-BY-4.0.txt` |
| Bundled native sidecars (`binaries/ffmpeg*`, `llama-helper*`) | 2 | `FFmpeg contributors` (`ffmpeg*`) / `Minomeet + llama.cpp` (`llama-helper*`) | `LGPL-2.1-or-later` / `MIT` | Binary artifacts; `REUSE.toml` + `THIRD_PARTY_NOTICES.md` |
| Immutable SQLite migrations (`frontend/src-tauri/migrations/*.sql`) | 16 | `2026 Muhammed Shareef (shareefmx) and Minomeet contributors` | `MIT` | Unmodified SQL bytes preserving `sqlx::migrate!` SHA-384 checksums; `REUSE.toml` |
| Project JSON, lockfiles, XML/plist, `.md`, `.mmd`, fixtures, icons/media | 309 | `2026 Muhammed Shareef (shareefmx) and Minomeet contributors` | `MIT` | Declared via explicit patterns in `REUSE.toml` |
<!-- REUSE-IgnoreEnd -->

---

## 4. Verified Regression & Licensing Execution Results (`2026-12-07`)

| Command | Result |
|---|---|
| `node scripts/check-licensing.mjs` | **Passed** (`547` inline SPDX files, `914` workspace files covered cleanly via inline headers + `REUSE.toml`) |
| `node scripts/check-docs.mjs` | **Passed** (verified after final report edit) |
| `node scripts/verify-release.mjs --pre-release` | **Passed** (`v0.1.30`) |
| `cd frontend && pnpm test && pnpm typecheck && SKIP_FFMPEG_DOWNLOAD=1 pnpm build` | `493 pass, 0 fail` (`71` files); `tsc --noEmit` (`0` errors); Next.js static export (`8/8` pages) compiled cleanly |
| `cargo test --locked -p minomeet --test build_idempotency --test security_fuzz --test upgrade_migration` | `3/3`, `7/7`, `5/5` passed (`0` failed) |
| `cargo test --locked -p minomeet --lib -- --test-threads=4` | `506 passed; 0 failed; 2 ignored` (hardware audio capture & system detector) |
| `CMAKE_DISABLE_FIND_PACKAGE_OpenSSL=TRUE cargo check --locked -p llama-helper` | Verified `llama-helper` compiles cleanly |
| `bash -n`, YAML parse (`19` files), TOML parse, `plutil -lint` | All passed (`0` syntax errors) |

*(Note: FSFE `reuse` Python CLI v5.0.2 is wired into [`.github/workflows/reuse.yml`](../.github/workflows/reuse.yml) and runs on Ubuntu GitHub Actions runners upon push; locally, zero-dependency `scripts/check-licensing.mjs` enforces the same rules offline.)*

---

## 5. Required Maintainer Actions & Suggested Commit

1. **Correct `bestpractices.dev/projects/17654` selections honestly:** Set `bus_factor` and `contributors_unassociated` to **`Unmet`** on `bestpractices.dev` until genuine independent maintainers/contributors exist.
2. **Grow contributor & bus factor community (`bus_factor`, `contributors_unassociated`):** Curate starter [`good-first-issue`](https://github.com/shareefmx/Minomeet/issues) / `help-wanted` tasks, invite an independent secondary maintainer to review PRs and hold recovery access (`docs/CONTINUITY.md`), and record external merged contributors in [`CONTRIBUTORS.md`](CONTRIBUTORS.md).

```sh
git add -A
git commit -s -m "chore, docs, ci: add per-file SPDX copyright/license headers, REUSE compliance, and contributor docs"
```
