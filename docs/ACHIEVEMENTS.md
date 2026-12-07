# Verified Achievements, Badges & Disclosures

This document records **only verifiable achievements, third-party platform listings, and cryptographic/CI attestations** earned by Minomeet AI, along with the project's policy for keeping public claims accurate.

> **Policy:** No marketing awards, unverified third-party audits, or unearned compliance tiers may be added to the repository or companion website (`www.minomeet.in`). Any achievement that becomes outdated or invalidated must be updated or removed within **48 hours** (see SLA below).

---

## 1. Verified Public Achievements & Compliance Badges

| Achievement / Badge | Status | Verification Link / Evidence | Notes & Scope |
|---|---|---|---|
| **OpenSSF Best Practices — Passing Level** | **Verified (100% Passing)** | [`https://www.bestpractices.dev/projects/17654`](https://www.bestpractices.dev/projects/17654) | Self-certified OpenSSF Best Practices Passing badge covering all 67 Passing criteria (`OPENSSF_COMPLIANCE_REPORT.md`). **Not** an independent third-party penetration test or audit. |
| **OpenSSF Best Practices — Silver Level** | **Silver Badge Live (`badge_level: silver`)** | [`https://www.bestpractices.dev/projects/17654`](https://www.bestpractices.dev/projects/17654), [`OPENSSF_SILVER_BASICS_REPORT.md`](../OPENSSF_SILVER_BASICS_REPORT.md), [`OPENSSF_SILVER_QUALITY_REPORT.md`](../OPENSSF_SILVER_QUALITY_REPORT.md) | Self-certified OpenSSF Silver badge on `bestpractices.dev`. Internal engineering ledgers in `OPENSSF_SILVER_*_REPORT.md` continue tracking honest verification and remaining strict Quality/Coverage follow-ups. **Not** an independent third-party audit. |
| **GitHub Artifact Attestations & Release Checksums** | **Verified on Release Tags** | [`.github/workflows/release.yml`](../.github/workflows/release.yml), [`SHA256SUMS.txt` release asset](https://github.com/shareefmx/Minomeet/releases) | Official GitHub Actions release builds emit `SHA256SUMS.txt`, SPDX/CycloneDX SBOMs, Linux Minisign updater metadata, and `actions/attest-build-provenance` provenance attestations. |
| **Automated Quality, Portability & Security CI** | **Active on Main & PRs** | [`.github/workflows/ci.yml`](../.github/workflows/ci.yml), [`.github/workflows/dco.yml`](../.github/workflows/dco.yml), [`.github/workflows/codeql.yml`](../.github/workflows/codeql.yml) | Runs TypeScript checks, React hook checks, Bun frontend test suite, Rust `clippy` + `cargo test` (`security_fuzz`, `build_idempotency`), `cargo-audit`, DCO verification, and `scripts/check-docs.mjs`. |

---

## 2. Where Badges Appear

1. **Repository Root (`README.md`):** Displays the live OpenSSF Best Practices badge image (`https://www.bestpractices.dev/projects/17654/badge`) linked directly to Project `17654`, accompanied by a clear note that OpenSSF Passing is a self-certification rather than an independent third-party audit.
2. **Documentation Registry (`docs/ACHIEVEMENTS.md` & `docs/OPENSSF_COMPLIANCE.md`):** Links directly to verifiable repository evidence (`OPENSSF_COMPLIANCE_REPORT.md`, `OPENSSF_SILVER_BASICS_REPORT.md`, `.github/workflows/`).
3. **Companion Website (`www.minomeet.in`):** Embedded transparently in the footer/trust section linking to `https://www.bestpractices.dev/projects/17654`.

---

## 3. Badge & Claim Accuracy Policy (48-Hour SLA)

1. **Evidence First:** Every badge or claim added to `README.md`, `docs/`, or `www.minomeet.in` must link to a publicly verifiable URL (`bestpractices.dev`, GitHub Release asset, GitHub Actions workflow, or source test output).
2. **Removal / Update SLA:** If any badge is revoked, drops below threshold, expires, or ceases to reflect the current `main` branch (for example, a workflow removed or a criterion regression discovered), the maintainer will update or remove the badge across both `Minomeet` and `www.minomeet.in` **within 48 hours** of discovery.
3. **Distinction Between Self-Certification and Third-Party Audits:** Public descriptions must explicitly clarify that OpenSSF Best Practices badges reflect project self-certification backed by repository controls, not an external commercial audit.
