# OpenSSF Best Practices Silver Basics Compliance Report — Minomeet AI

> **Historical tier report:** The criteria and evidence below record the Silver Basics audit. Project 17654 now reports the higher **Gold** tier (updated 2026-12-08). See the current [`SECURITY_AND_TRUST.md`](SECURITY_AND_TRUST.md) for dated status; this report is not a current badge statement.

**Project:** Minomeet AI (`0.1.30`)  
**Repository:** https://github.com/shareefmx/Minomeet  
**Companion Website:** https://www.minomeet.in/  
**OpenSSF Project Entry:** https://www.bestpractices.dev/projects/17654  
**Baseline Passing Status:** `passing` (`100%`, 67/67 Passing criteria)  
**Assessment Date:** December 7, 2026

---

## Executive Summary

When this Silver Basics audit began, OpenSSF project `17654` (`bestpractices.dev/en/projects/17654.json`) already had self-marked answers for Silver items (`badge_percentage_1: 42%`), yet several underlying repository artifacts—including `GOVERNANCE.md`, `MAINTAINERS.md`, `ROADMAP.md`, `docs/CONTINUITY.md`, `docs/ARCHITECTURE.md`, `docs/THREAT_MODEL.md`, `docs/QUICK_START.md`, `docs/ACCESSIBILITY.md`, `docs/LOCALIZATION.md`, automated DCO enforcement, automated doc-link CI verification, and UI internationalization—did not yet exist in the checked-out repository.

This upgrade implemented genuine engineering, governance, documentation, accessibility, and localization foundations across all **17 OpenSSF Silver Basics criteria** without fabricating maintainers, contributors, external audits, or password authentication.

| Honest OpenSSF Basics Status Breakdown (17 Criteria) | Count | Criteria |
|---|---:|---|
| **Met** (with verified repo/test evidence) | **13** | `achieve_passing`, `contribution_requirements`, `dco`, `governance`, `code_of_conduct`, `roles_responsibilities`, `documentation_roadmap`, `documentation_architecture`, `documentation_security`, `documentation_quick_start`, `documentation_current`, `documentation_achievements`, `internationalization` |
| **Partial / Actionable Progress** (honest recommendation provided) | **1** | `accessibility_best_practices` *(Automated `axe-core` passes cleanly on 4/5 website pages + desktop zoom/focus/reduced-motion/live-region fixes implemented; homepage hero preview `target-size` and manual VoiceOver/NVDA end-to-end screen-reader pass remain open)* |
| **Unmet** (real-world multi-maintainer action required) | **2** | `access_continuity`, `bus_factor` *(Current bus factor is `1`: `@shareefmx` is the sole maintainer/admin and offline encrypted successor escrow has not yet been handed to a second trusted holder)* |
| **N/A** (legitimately not applicable) | **1** | `sites_password_security` *(Neither `www.minomeet.in` nor the desktop application authenticates external users via passwords or maintains user accounts)* |

> **Important Honesty Note for `bestpractices.dev`:** Under OpenSSF Best Practices honesty rules, `bus_factor` and `access_continuity` **must currently be marked `Unmet`** on `bestpractices.dev/projects/17654` until a second trusted maintainer is onboarded with active commit/admin access and offline encrypted recovery escrow is verified.

---

## Criterion-by-Criterion Silver Basics Evaluation (All 17 Criteria)

### 1. `achieve_passing` — Achieve Passing-level badge
- **OpenSSF Status Recommendation:** **Met**
- **Repository & Live Evidence:**
  - OpenSSF API (`https://www.bestpractices.dev/en/projects/17654.json`): `badge_level: "passing"`, `badge_percentage_0: 100`.
  - [`OPENSSF_COMPLIANCE_REPORT.md`](https://github.com/shareefmx/Minomeet/blob/main/docs/OPENSSF_COMPLIANCE_REPORT.md), [`docs/OPENSSF_COMPLIANCE.md`](https://github.com/shareefmx/Minomeet/blob/main/docs/OPENSSF_COMPLIANCE.md), and Passing badge embedded in [`README.md`](https://github.com/shareefmx/Minomeet/blob/main/README.md).
- **Copy-Paste OpenSSF Justification:**
  > Minomeet AI achieved 100% OpenSSF Best Practices Passing-level compliance (`badge_level: passing`) at https://www.bestpractices.dev/projects/17654, backed by implemented security hardening, fuzz/unit tests, SBOM/attestations, and compliance documentation in `OPENSSF_COMPLIANCE_REPORT.md` and `docs/OPENSSF_COMPLIANCE.md`.

---

### 2. `contribution_requirements` — Document contribution requirements, coding standards, tests, and PR review
- **OpenSSF Status Recommendation:** **Met**
- **Repository Evidence:**
  - [`CONTRIBUTING.md`](https://github.com/shareefmx/Minomeet/blob/main/CONTRIBUTING.md): Contribution workflow, TypeScript/React & Rust/Clippy coding standards, required tests (`pnpm test`, `cargo test`), PR review expectations, DCO instructions, and `node scripts/check-docs.mjs`.
  - [`.github/PULL_REQUEST_TEMPLATE.md`](https://github.com/shareefmx/Minomeet/blob/main/.github/PULL_REQUEST_TEMPLATE.md) & [`.github/workflows/ci.yml`](https://github.com/shareefmx/Minomeet/blob/main/.github/workflows/ci.yml).
- **Copy-Paste OpenSSF Justification:**
  > https://github.com/shareefmx/Minomeet/blob/main/CONTRIBUTING.md documents setup, coding conventions, TypeScript and Rust formatting/linting/testing requirements, documentation checks (`node scripts/check-docs.mjs`), DCO sign-offs, and pull request review procedures, reinforced by `.github/PULL_REQUEST_TEMPLATE.md` and `.github/workflows/ci.yml`.

---

### 3. `dco` — Developer Certificate of Origin (DCO) for contributions
- **OpenSSF Status Recommendation:** **Met**
- **Repository Evidence:**
  - [`CONTRIBUTING.md`](https://github.com/shareefmx/Minomeet/blob/main/CONTRIBUTING.md): Links directly to `https://developercertificate.org/`, requires `Signed-off-by: Real Name <email>`, documents `git commit -s`, and documents amending/rebasing PR branches (`git commit --amend --no-edit -s`, `git rebase HEAD~N --signoff`) without rewriting `main`.
  - [`.github/workflows/dco.yml`](https://github.com/shareefmx/Minomeet/blob/main/.github/workflows/dco.yml): Automated GitHub Actions workflow (`Verify Developer Certificate of Origin`) checking `Signed-off-by:` trailers across every commit in `pull_request` events (`opened`, `synchronize`, `reopened`) using pinned `actions/checkout@11d5960a326750d5838078e36cf38b85af677262 # v4`.
  - [`.github/PULL_REQUEST_TEMPLATE.md`](https://github.com/shareefmx/Minomeet/blob/main/.github/PULL_REQUEST_TEMPLATE.md): Explicit DCO sign-off checklist item.
- **Copy-Paste OpenSSF Justification:**
  > Contributions require a Developer Certificate of Origin (https://developercertificate.org/) `Signed-off-by` trailer via `git commit -s`, documented with PR remediation steps in `CONTRIBUTING.md`. All pull requests are automatically checked by `.github/workflows/dco.yml`.

---

### 4. `governance` — Document governance model
- **OpenSSF Status Recommendation:** **Met**
- **Repository Evidence:**
  - [`GOVERNANCE.md`](https://github.com/shareefmx/Minomeet/blob/main/docs/GOVERNANCE.md): Documents Minomeet's current BDFL / Lead Maintainer governance model, technical/security decision-making, maintainer appointment & removal, PR acceptance criteria, code review expectations, security & release responsibilities, conflict resolution, and 7-day governance amendment window.
- **Copy-Paste OpenSSF Justification:**
  > https://github.com/shareefmx/Minomeet/blob/main/docs/GOVERNANCE.md documents project leadership (BDFL / Lead Maintainer), consensus and escalation decision processes, maintainer onboarding/removal, code review responsibilities, security/release workflows, and how governance rules themselves can be amended.

---

### 5. `code_of_conduct` — Adopt and link Code of Conduct
- **OpenSSF Status Recommendation:** **Met**
- **Repository Evidence:**
  - [`CODE_OF_CONDUCT.md`](https://github.com/shareefmx/Minomeet/blob/main/CODE_OF_CONDUCT.md): Contributor Covenant v2.1 with explicit confidentiality/privacy protections for reporters and enforcement contact emails (`shareef@minomeet.in`, `info@minomeet.in`).
  - Linked from [`README.md`](https://github.com/shareefmx/Minomeet/blob/main/README.md) and [`CONTRIBUTING.md`](https://github.com/shareefmx/Minomeet/blob/main/CONTRIBUTING.md).
- **Copy-Paste OpenSSF Justification:**
  > https://github.com/shareefmx/Minomeet/blob/main/CODE_OF_CONDUCT.md adopts Contributor Covenant v2.1 with enforcement guidelines, reporter privacy protections, and direct contact addresses (`shareef@minomeet.in`, `info@minomeet.in`), and is linked from `README.md` and `CONTRIBUTING.md`.

---

### 6. `roles_responsibilities` — Publish roles and responsibilities
- **OpenSSF Status Recommendation:** **Met**
- **Repository Evidence:**
  - [`MAINTAINERS.md`](https://github.com/shareefmx/Minomeet/blob/main/docs/MAINTAINERS.md): Transparently maps active responsibilities held by verified maintainer Muhammed Shareef (`@shareefmx`: Lead Maintainer, Security Contact, Release Manager, Documentation Maintainer, Website/Domain Admin) and explicitly marks Secondary Maintainer, Platform QA Co-Maintainer, and Localization Maintainers as **Open / Unfilled**.
  - Paired with role definitions in [`GOVERNANCE.md`](https://github.com/shareefmx/Minomeet/blob/main/docs/GOVERNANCE.md).
- **Copy-Paste OpenSSF Justification:**
  > https://github.com/shareefmx/Minomeet/blob/main/docs/MAINTAINERS.md and https://github.com/shareefmx/Minomeet/blob/main/docs/GOVERNANCE.md publish project roles and responsibilities honestly, listing active holder `@shareefmx` and openly marking secondary/co-maintainer roles as unfilled.

---

### 7. `access_continuity` — Access continuity within 7 days (e.g., multiple admins / escrow)
- **OpenSSF Status Recommendation:** **Unmet** *(Honest assessment — requires real-world secondary delegate & offline escrow)*
- **Repository Evidence & Controls Prepared:**
  - [`docs/CONTINUITY.md`](https://github.com/shareefmx/Minomeet/blob/main/docs/CONTINUITY.md): Full 7-day operational recovery runbook across GitHub repo admin, issues, PRs, releases, `minomeet.in` domain/DNS, website deploy repo, CI/CD, updater/signing keys (`TAURI_SIGNING_PRIVATE_KEY`), security advisories, offline `git bundle` backups, and an offline private recovery kit checklist template.
- **Remaining Real-World Gap (Why Unmet):**
  - Only `@shareefmx` currently has admin/secret/domain access; an encrypted offline key escrow + GitHub Account Successor / Secondary Admin has not yet been completed with a second real human delegate.
- **Copy-Paste OpenSSF Justification (mark Unmet until escrow + secondary admin exist):**
  > `https://github.com/shareefmx/Minomeet/blob/main/docs/CONTINUITY.md` establishes a 7-day recovery runbook and private recovery kit checklist covering GitHub admin, domain/DNS, release signing keys, and backups. Marked Unmet until a trusted second individual is formally granted recovery escrow / secondary admin privileges.

---

### 8. `bus_factor` — Bus factor >= 2 active committers/maintainers
- **OpenSSF Status Recommendation:** **Unmet** *(Honest assessment — current bus factor = `1`)*
- **Repository Evidence & Controls Prepared:**
  - [`MAINTAINERS.md`](https://github.com/shareefmx/Minomeet/blob/main/docs/MAINTAINERS.md), [`docs/CONTINUITY.md`](https://github.com/shareefmx/Minomeet/blob/main/docs/CONTINUITY.md), and [`ROADMAP.md`](https://github.com/shareefmx/Minomeet/blob/main/docs/ROADMAP.md) (Q2 milestone explicitly targets onboarding a trusted Secondary Maintainer).
- **Remaining Real-World Gap (Why Unmet):**
  - Active commit/admin access currently belongs solely to Muhammed Shareef (`@shareefmx`). No fictitious maintainers were added.

---

### 9. `documentation_roadmap` — Publish roadmap (~1+ year ahead)
- **OpenSSF Status Recommendation:** **Met**
- **Repository Evidence:**
  - [`ROADMAP.md`](https://github.com/shareefmx/Minomeet/blob/main/docs/ROADMAP.md): 12-month roadmap (`December 2026 – December 2027`) organized by Q1–Q4 quarters, distinguishing **Confirmed Commitments** from **Exploratory Research** and listing **Intentionally Out of Scope** boundaries. Linked from [`README.md`](https://github.com/shareefmx/Minomeet/blob/main/README.md).
- **Copy-Paste OpenSSF Justification:**
  > https://github.com/shareefmx/Minomeet/blob/main/docs/ROADMAP.md publishes a quarterly 12-month roadmap (December 2026 – December 2027) distinguishing confirmed commitments, exploratory items, and explicit out-of-scope boundaries.

---

### 10. `documentation_architecture` — Document project architecture
- **OpenSSF Status Recommendation:** **Met**
- **Repository Evidence:**
  - [`docs/ARCHITECTURE.md`](https://github.com/shareefmx/Minomeet/blob/main/docs/ARCHITECTURE.md): High-level Tauri v2 + Rust + Next.js static export + sidecar (`ffmpeg`, `llama-helper`) + SQLite architecture with Mermaid system & sequence diagrams, trust boundaries, OS-specific packaging profiles, companion web relationship, and extension points.
  - Complemented by detailed module docs [`docs/03-system-architecture.md`](https://github.com/shareefmx/Minomeet/blob/main/docs/03-system-architecture.md), [`docs/04-data-and-storage.md`](https://github.com/shareefmx/Minomeet/blob/main/docs/04-data-and-storage.md), [`docs/05-tauri-commands-and-events.md`](https://github.com/shareefmx/Minomeet/blob/main/docs/05-tauri-commands-and-events.md), [`docs/06-frontend.md`](https://github.com/shareefmx/Minomeet/blob/main/docs/06-frontend.md), and [`docs/adr/`](https://github.com/shareefmx/Minomeet/tree/main/docs/adr).
- **Copy-Paste OpenSSF Justification:**
  > https://github.com/shareefmx/Minomeet/blob/main/docs/ARCHITECTURE.md (alongside `docs/03-system-architecture.md` through `docs/06-frontend.md` and `docs/adr/`) documents runtime components, Tauri IPC boundaries, live capture and summarization data flows, SQLite storage, platform nuances, and extension points.

---

### 11. `documentation_security` — Document security requirements, threat model, and privacy boundaries
- **OpenSSF Status Recommendation:** **Met**
- **Repository Evidence:**
  - [`docs/THREAT_MODEL.md`](https://github.com/shareefmx/Minomeet/blob/main/docs/THREAT_MODEL.md): Security objectives, sensitive assets, threat actors, attack surfaces, STRIDE mitigations mapped to verified Rust/TS controls, residual risks, and explicit what users can and cannot expect.
  - Linked with [`SECURITY.md`](https://github.com/shareefmx/Minomeet/blob/main/SECURITY.md), [`docs/SECURITY_ARCHITECTURE.md`](https://github.com/shareefmx/Minomeet/blob/main/docs/SECURITY_ARCHITECTURE.md), [`docs/PRIVACY_ARCHITECTURE.md`](https://github.com/shareefmx/Minomeet/blob/main/docs/PRIVACY_ARCHITECTURE.md), [`docs/CRYPTOGRAPHY.md`](https://github.com/shareefmx/Minomeet/blob/main/docs/CRYPTOGRAPHY.md), and [`docs/08-security-privacy.md`](https://github.com/shareefmx/Minomeet/blob/main/docs/08-security-privacy.md).
- **Copy-Paste OpenSSF Justification:**
  > https://github.com/shareefmx/Minomeet/blob/main/docs/THREAT_MODEL.md, `docs/SECURITY_ARCHITECTURE.md`, `docs/PRIVACY_ARCHITECTURE.md`, and `SECURITY.md` document assets, trust boundaries, STRIDE threat mitigations, Keychain/AES-256-GCM credential handling, OAuth PKCE loopback safeguards, residual risks, and private vulnerability reporting.

---

### 12. `documentation_quick_start` — Provide user quick-start guide
- **OpenSSF Status Recommendation:** **Met**
- **Repository Evidence:**
  - [`docs/QUICK_START.md`](https://github.com/shareefmx/Minomeet/blob/main/docs/QUICK_START.md): Step-by-step under-10-minute guide matching Minomeet `0.1.30` across macOS (`arm64`/`x64` ad-hoc Gatekeeper instructions), Windows (`.exe`/`.msi`), Linux (`.deb`/`.AppImage`), 3/4-step Onboarding Setup Wizard, live call recording, bundled FFmpeg file import, Minutes of Meeting exports, Settings overview, and troubleshooting. Linked from [`README.md`](https://github.com/shareefmx/Minomeet/blob/main/README.md).
- **Copy-Paste OpenSSF Justification:**
  > https://github.com/shareefmx/Minomeet/blob/main/docs/QUICK_START.md provides a step-by-step installation, setup-wizard, first-recording, file-import, MOM export, and troubleshooting walkthrough aligned with version 0.1.30 and linked from `README.md`.

---

### 13. `documentation_current` — Process to keep documentation accurate & synchronized
- **OpenSSF Status Recommendation:** **Met**
- **Repository Evidence:**
  - [`docs/DOCUMENTATION_MAINTENANCE.md`](https://github.com/shareefmx/Minomeet/blob/main/docs/DOCUMENTATION_MAINTENANCE.md): Documents doc ownership, PR documentation update rules, release gates, and quarterly review cadence.
  - [`scripts/check-docs.mjs`](https://github.com/shareefmx/Minomeet/blob/main/scripts/check-docs.mjs): Automated offline verifier checking required docs, relative Markdown/HTML links across root & `docs/**/*.md`, package script parity (`frontend/package.json`), version consistency (`package.json`, `tauri.conf.json`, `Cargo.toml`, `CHANGELOG.md`), and local path leaks.
  - Enforced automatically in [`.github/workflows/ci.yml`](https://github.com/shareefmx/Minomeet/blob/main/.github/workflows/ci.yml) and [`.github/workflows/release.yml`](https://github.com/shareefmx/Minomeet/blob/main/.github/workflows/release.yml).
- **Copy-Paste OpenSSF Justification:**
  > Documentation currency is documented in `docs/DOCUMENTATION_MAINTENANCE.md` and automatically enforced on pull requests and releases via `node scripts/check-docs.mjs` in `.github/workflows/ci.yml` and `.github/workflows/release.yml`, verifying required files, relative links, documented pnpm scripts, and version/CHANGELOG synchronization.

---

### 14. `documentation_achievements` — Accurate public achievements & 48-hour update policy
- **OpenSSF Status Recommendation:** **Met**
- **Repository Evidence:**
  - [`docs/ACHIEVEMENTS.md`](https://github.com/shareefmx/Minomeet/blob/main/docs/ACHIEVEMENTS.md): Registry of strictly verifiable achievements (OpenSSF Project `17654` Passing self-certification, GitHub Artifact Attestations / `SHA256SUMS.txt` / SBOMs, active CI suites) plus an explicit **48-hour accuracy/removal SLA**.
  - Updated [`README.md`](https://github.com/shareefmx/Minomeet/blob/main/README.md) and companion website footer ([`minomeet-website-deploy/site/index.html`](https://www.minomeet.in/) & `site/privacy/index.html`) linking cleanly to `https://www.bestpractices.dev/projects/17654`.
- **Copy-Paste OpenSSF Justification:**
  > https://github.com/shareefmx/Minomeet/blob/main/docs/ACHIEVEMENTS.md catalogs strictly verifiable badges and release attestations with direct proof links, notes that OpenSSF Best Practices is a self-certification rather than an external audit, and commits to updating or removing any stale badge within 48 hours.

---

### 15. `accessibility_best_practices` — Accessibility best practices (WCAG AA direction)
- **OpenSSF Status Recommendation:** **Partial / Honest Gap Disclosure** *(Significant progress verified; full manual screen-reader pass & hero-preview `target-size` open)*
- **Implemented & Verified Improvements:**
  - **Website (`minomeet-website-deploy`):** Audited `/`, `/download/`, `/compare/`, `/privacy/`, and `/feedback/` locally with `axe-core 4.14.1` (`wcag2a`, `wcag2aa`, `wcag21aa`, `wcag22aa`). Fixed `36` `aria-prohibited-attr` violations on `/compare/` (`site/comparison.js`: added `role="img"` to status badges) bringing `/download/`, `/compare/`, `/privacy/`, and `/feedback/` to **0 violations**. Reduced `/` `target-size` nodes from 7 to 5 (inside `.mapp-sidebar` interactive demo preview).
  - **Desktop App (`frontend/src/`):**
    - Removed `maximum-scale=1` viewport zoom block in `frontend/src/app/layout.tsx` (SC 1.4.4 / 1.4.10).
    - Added visible keyboard `:focus-visible` outline styling and `@media (prefers-reduced-motion: reduce)` animation disabling in `frontend/src/app/globals.css`.
    - Added accessible skip link to `#main-content` in `frontend/src/App.tsx`.
    - Added `role="status"` / `role="alert"`, `aria-live`, and close button `aria-label` in `frontend/src/components/layout/ToastHost.tsx`.
    - Added `aria-label` to `<nav>`, search inputs, clear/close buttons in `frontend/src/components/layout/Sidebar.tsx`.
    - Added `role="region"` + `aria-live="polite"` + `aria-label` on live transcript container in `frontend/src/components/screens/RecordingScreen.tsx`.
  - Documented transparently in [`docs/ACCESSIBILITY.md`](https://github.com/shareefmx/Minomeet/blob/main/docs/ACCESSIBILITY.md).
- **Why Honest Caution:** Five compact buttons in the landing page hero preview `.mapp-sidebar` still report `target-size` in `axe-core`, and a full VoiceOver/NVDA desktop walkthrough remains open on Q3 roadmap (`ROADMAP.md`). Mark `Met` on OpenSSF only when comfortable with partial/active WCAG progress or after clearing those two remaining items.

---

### 16. `internationalization` — Support internationalization (i18n)
- **OpenSSF Status Recommendation:** **Met**
- **Implemented & Verified Architecture (`frontend/src/`):**
  - Structured dictionary engine (`frontend/src/lib/i18n.ts`), React context provider syncing `<html lang>` and `<html dir>` (`frontend/src/contexts/I18nContext.tsx`), wired at app root (`frontend/src/app/page.tsx`, `frontend/src/App.tsx`, `frontend/src/components/layout/Sidebar.tsx`).
  - **10 Unicode-clean locale files** (`frontend/src/locales/{en,ml,hi,ta,es,de,fr,ja,ko,ar}.json`) with automatic English (`en.json`) fallback, regional tag normalization (`es-MX` → `es`), `{param}` interpolation, `Intl.PluralRules` pluralization, `Intl.DateTimeFormat`, `Intl.NumberFormat`, and RTL (`dir="rtl"`) support for Arabic (`ar`).
  - Independent **Interface Language** selector in **Settings → General** (`frontend/src/components/screens/SettingsScreen.tsx`) that never overwrites **Transcription Language** or **AI Summary Output Language**.
  - **6 automated behavioral tests** (`64` assertions) in `frontend/tests/lib/i18n.test.ts` plus contributor localization guide [`docs/LOCALIZATION.md`](https://github.com/shareefmx/Minomeet/blob/main/docs/LOCALIZATION.md).
- **Copy-Paste OpenSSF Justification:**
  > Minomeet implements modular frontend internationalization in `frontend/src/lib/i18n.ts`, `frontend/src/contexts/I18nContext.tsx`, and `frontend/src/locales/*.json` supporting 10 locales (including `ar` RTL and Indic/CJK UTF-8 scripts), English fallback, `Intl.PluralRules`/Date/Number formatting, an independent Interface Language selector in Settings -> General, automated tests (`frontend/tests/lib/i18n.test.ts`), and contributor guidelines (`docs/LOCALIZATION.md`).

---

### 17. `sites_password_security` — Password security on project websites
- **OpenSSF Status Recommendation:** **N/A**
- **Verification Evidence:**
  - Inspected all HTML/JS files in `minomeet-website-deploy/site/` (`/`, `/about/`, `/changelog/`, `/compare/`, `/contact/`, `/download/`, `/feedback/`, `/privacy/`, `/terms/`, `/404.html`): zero `<input type="password">`, zero user accounts, zero login endpoints, and zero server-side credential databases.
  - Feedback form (`site/feedback/index.html`) drafts emails locally via `mailto:`; desktop calendar OAuth uses PKCE + loopback + local AES-256-GCM / OS Keychain (never site passwords).
- **Copy-Paste OpenSSF Justification (mark N/A):**
  > Not applicable: neither Minomeet's static companion website (https://www.minomeet.in/) nor the local-first desktop application authenticates external users via passwords or stores website user credentials.

---

### Silver Change-Control Addendum: `maintenance_or_update` — Safe Upgrades & Data Preservation
- **OpenSSF Status Recommendation:** **Met**
- **Implemented & Verified Evidence:**
  - **Pre-Migration SQLite Backup & Migration Safety ([`database/manager.rs`](https://github.com/shareefmx/Minomeet/blob/main/frontend/src-tauri/src/database/manager.rs)):** Creates atomic pre-upgrade snapshots (`meeting_minutes.sqlite.pre-upgrade-<ts>-v<version>.bak`, keeping up to the last `3`) before running pending forward migrations (`sqlx::migrate!`), cleans up orphaned corrupted `-wal`/`-shm` files on interrupted restarts, verifies `PRAGMA quick_check(1)`, and handles duplicate columns explicitly.
  - **Cryptographically Signed Updater & Failure Recovery ([`updateService.ts`](https://github.com/shareefmx/Minomeet/blob/main/frontend/src/services/updateService.ts), [`AboutModal.tsx`](https://github.com/shareefmx/Minomeet/blob/main/frontend/src/components/modals/AboutModal.tsx)):** Enforces Tauri's Minisign signature check via `latest.json` (`pubkey` configured in `tauri.conf.json`), streams real byte/percentage download progress, preserves release notes display, rejects invalid signatures / corrupted archives fail-closed, and offers clear manual fallback guidance across Windows, macOS (ARM64/Intel), and Linux (`.deb` / `.AppImage`).
  - **Documentation & Support Policy:** [`docs/UPGRADE.md`](UPGRADE.md), [`docs/VERSION_SUPPORT.md`](VERSION_SUPPORT.md), [`CHANGELOG.md`](../CHANGELOG.md), and [`SECURITY.md`](../SECURITY.md).
  - **Automated Tests & CI Gates:** `frontend/src-tauri/tests/upgrade_migration.rs`, `frontend/tests/lib/upgrade-service.test.ts`, enforced on PRs (`.github/workflows/ci.yml`) and before release builds (`.github/workflows/release.yml` `verify-upgrade-migrations` + `scripts/verify-release.mjs --pre-release`).

---

## Remaining Limitations & Manual Action Items for Maintainer (`@shareefmx`)

1. **On `bestpractices.dev/projects/17654`:** Update Silver entries accurately—keep `access_continuity` and `bus_factor` marked **`Unmet`** (and check `accessibility_best_practices` notes honestly) while updating all implemented criteria with the URLs/justifications above.
2. **Raising Bus Factor & Continuity (Real-World Action):** Invite a trusted Secondary Maintainer on GitHub (`shareefmx/Minomeet` and `minomeet-website-deploy`), configure GitHub Account Successor, and share an encrypted offline recovery kit following [`docs/CONTINUITY.md`](CONTINUITY.md) to legitimately unlock `bus_factor` and `access_continuity`.
3. **Companion Website Deploy (`minomeet-website-deploy`):** Local edits in `minomeet-website-deploy/site/{index.html,privacy/index.html,styles.css,comparison.js}` pass `npm run check` (`544 passed, 0 failed`) and `npm run lint`; review and push `minomeet-website-deploy` to publish the badge and `/compare/` ARIA fix to `www.minomeet.in`.
4. **Desktop & Website Follow-ups:** Adjust `.mapp-sidebar` demo preview row spacing on `www.minomeet.in/` to clear the remaining `5` `target-size` nodes, progressively externalize remaining desktop settings/modal strings to `frontend/src/locales/*.json`, and schedule a manual VoiceOver/NVDA accessibility walkthrough.
