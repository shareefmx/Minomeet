<!-- SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors -->
<!-- SPDX-License-Identifier: MIT -->

# Code Review Standards & Peer Review Policy (`code_review_standards` & `two_person_review`)

All changes proposed for `shareefmx/Minomeet` must follow the quality, security, privacy, and documentation standards below before merging to `main` or shipping in a release.

---

## 1. Mandatory 15-Point Reviewer Checklist

Before approving any Pull Request, reviewers must evaluate:

1. **Functional Correctness:** Behavior matches stated issue/spec across expected inputs and edge cases.
2. **Security Implications:** Check for injection, unsafe deserialization, SSRF, TLS/redirect bypasses, privilege escalation, and over-broad Tauri capabilities.
3. **Privacy Implications:** Zero background telemetry; local transcription/AI defaults preserved; zero secret/PII leakage in logs, `localStorage`, SQLite, or backups.
4. **Code Quality & Maintainability:** Clean small functions, shallow nesting, no duplicated logic, explicit error handling without silent `unwrap()` panics on user inputs.
5. **Performance & Resource Bounds:** Bounded file reads, streaming/chunking for large audio/video, no UI-thread blocking, proper async cleanup on unmount/cancel.
6. **Accessibility:** Keyboard navigation, focus management, ARIA labels, semantic HTML, and WCAG AA color contrast (`docs/ACCESSIBILITY.md`).
7. **Cross-Platform Compatibility:** Preserves Windows x64, macOS Apple Silicon/Intel, and Linux `.deb`/AppImage behavior cleanly (`#[cfg(target_os = ...)]` parity).
8. **Dependency Changes:** New Cargo crates or npm packages must be justified, lockfile-pinned, license-compatible, audited (`cargo audit`, `pnpm audit`), and reflected in SBOMs.
9. **Input Validation:** Strict server/backend allowlists, canonical path containment, length/size bounds, and HTML/hex escaping (`docs/INPUT_VALIDATION.md`).
10. **Error Handling:** Actionable errors without exposing internal secrets, full URLs with credentials, or raw stack traces to users.
11. **Test Completeness:** Behavioral + regression tests added for features and bug fixes (`docs/TESTING_POLICY.md`), covering success and failure branches cleanly.
12. **Documentation Accuracy:** Updates `README.md`, `BUILD.md`, `CHANGELOG.md`, `docs/` whenever behavior, flags, commands, or interfaces change.
13. **License & Copyright Compliance:** All new/edited files declare valid `SPDX-FileCopyrightText` & `SPDX-License-Identifier`, preserve third-party licenses, and pass `node scripts/check-licensing.mjs`.
14. **DCO Sign-Off:** Every commit includes `Signed-off-by:` verified by `.github/workflows/dco.yml`.
15. **Regression Risk:** Verify upgrades/migrations from older versions preserve user recordings, SQLite history, and credentials (`upgrade_migration.rs`).

**Acceptance Requirement:** All significant security, correctness, data-loss, or licensing findings **must** be resolved (or tracked with an approved remediation before release tags are cut). Unresolved blocking review findings stop merge/release.

---

## 2. Independent Human Review Measurement (`two_person_review`)

### Measurement Methodology
- Count all non-bot Pull Requests and direct commits proposed for release over the evaluation period.
- A change counts as **independently reviewed** ONLY when at least one qualified human other than the original author submits an explicit approving review (or documented independent review before merge/release).
- **Excluded (Never Counted):** Self-approvals, automated CI bots (`github-actions`, `dependabot[bot]`), AI review summaries alone, or multiple GitHub accounts controlled by the same individual.

### Honest Verified Baseline (`2026-12-07`)
- **Pull Requests `#1`–`#14` (human authored by `@shareefmx`):** `0` of `14` reviewed by a second human (**0.0%**).
- **Pull Requests `#15`–`#42` (`@app/dependabot`):** Open / automated dependency bumps (`merged: null`).
- **Branch Protection (`gh api repos/shareefmx/Minomeet/branches/main/protection`):** HTTP `404` (`Branch not protected`; zero required independent approvals configured).
- **Verified Two-Person Review Rate:** **0.0%** (`< 50%` OpenSSF Gold threshold).
- **Criterion Status:** **`Unmet`** — remains `Unmet` until at least one independent co-maintainer / external reviewer joins the project, branch protection requires `>= 1` non-author approval, and >= 50% of proposed changes receive genuine independent human review before release.
