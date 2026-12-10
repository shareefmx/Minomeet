# Verified Achievements, Badges & Disclosures

This document records **only verifiable achievements, third-party platform listings, and cryptographic/CI attestations** earned by Minomeet AI, along with the project's policy for keeping public claims accurate.

> **Policy:** No marketing awards, unverified third-party audits, or unearned compliance tiers may be added to the repository or companion website (`www.minomeet.in`). Any achievement that becomes outdated or invalidated must be updated or removed within **48 hours** (see SLA below).

**Current status checked 2026-12-10:** OpenSSF Best Practices reports Gold (updated 2026-12-08); Scorecard reports 7.1/10 for `main` commit `cf9e0a6`; Codecov reports 80.03% combined line coverage. The current `v0.1.30` release includes a checksum manifest but not an attached Sigstore checksum bundle, SBOMs, or provenance. The live [security page](https://minomeet.in/security/) updates the available measurements and release attachments.

---

## 1. Verified Public Achievements & Compliance Badges

| Achievement / Badge | Status | Verification Link / Evidence | Notes & Scope |
|---|---|---|---|
| **OpenSSF Best Practices — Passing Level** | **Verified (100% Passing)** | [`https://www.bestpractices.dev/projects/17654`](https://www.bestpractices.dev/projects/17654) | Self-certified OpenSSF Best Practices Passing badge covering all 67 Passing criteria (`OPENSSF_COMPLIANCE_REPORT.md`). **Not** an independent third-party penetration test or audit. |
| **OpenSSF Best Practices — Gold** | **Official Gold badge (self-assessment)** | [`https://www.bestpractices.dev/projects/17654`](https://www.bestpractices.dev/projects/17654), [`OPENSSF_GOLD_COMPLIANCE_REPORT.md`](OPENSSF_GOLD_COMPLIANCE_REPORT.md) | The official project badge currently reports Gold. The tier reflects criteria self-assessment and repository evidence, not an independent third-party audit. Silver reports are retained as historical evidence. |
| **GitHub release integrity** | **Checksum manifest attached; optional evidence varies by release** | [Current GitHub release](https://github.com/shareefmx/Minomeet/releases/latest), [release verification guide](RELEASE_VERIFICATION.md) | `v0.1.30` has `SHA256SUMS.txt` and Tauri updater signature sidecars. Its Sigstore manifest bundle, SPDX/CycloneDX SBOMs, GitHub provenance, and offline GPG signature are not attached. The release workflow is configured to generate and require Cosign, SBOM, and provenance assets for future releases. |
| **Automated Quality, Portability & Security CI** | **Active on Main & PRs** | [`.github/workflows/build-test.yml`](../.github/workflows/build-test.yml), [`.github/workflows/dco.yml`](../.github/workflows/dco.yml), [`.github/workflows/codeql.yml`](../.github/workflows/codeql.yml) | Current checks include frontend type/lint/tests, Rust `clippy` + `cargo test`, security scanning, fuzz tests, CodeQL, REUSE, DCO, and documentation validation. Inspect each latest main workflow run for commit-specific evidence. |

---

## 2. Where Badges Appear

1. **Repository Root (`README.md`):** Displays the live OpenSSF Best Practices badge image (`https://www.bestpractices.dev/projects/17654/badge`) linked directly to Project `17654`, along with the current Gold badge and a note that these tiers are self-assessments, not independent third-party audits.
2. **Documentation Registry (`docs/ACHIEVEMENTS.md` & `docs/OPENSSF_COMPLIANCE.md`):** Links directly to verifiable repository evidence (`OPENSSF_COMPLIANCE_REPORT.md`, `OPENSSF_SILVER_BASICS_REPORT.md`, `.github/workflows/`).
3. **Companion Website (`www.minomeet.in`):** Embedded transparently in the footer/trust section linking to `https://www.bestpractices.dev/projects/17654`.

---

## 3. Badge & Claim Accuracy Policy (48-Hour SLA)

1. **Evidence First:** Every badge or claim added to `README.md`, `docs/`, or `www.minomeet.in` must link to a publicly verifiable URL (`bestpractices.dev`, GitHub Release asset, GitHub Actions workflow, or source test output).
2. **Removal / Update SLA:** If any badge is revoked, drops below threshold, expires, or ceases to reflect the current `main` branch (for example, a workflow removed or a criterion regression discovered), the maintainer will update or remove the badge across both `Minomeet` and `www.minomeet.in` **within 48 hours** of discovery.
3. **Distinction Between Self-Certification and Third-Party Audits:** Public descriptions must explicitly clarify that OpenSSF Best Practices badges reflect project self-certification backed by repository controls, not an external commercial audit.
