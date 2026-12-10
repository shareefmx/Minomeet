# OpenSSF Best Practices Silver Reporting Compliance Report — Minomeet AI

> **Historical tier report:** This report records its original Silver Reporting audit. Project 17654 now reports **Gold** (updated 2026-12-08); see [`SECURITY_AND_TRUST.md`](SECURITY_AND_TRUST.md) for current status.

**Project:** Minomeet AI (`0.1.30`)  
**Repository:** https://github.com/shareefmx/Minomeet  
**Website:** https://www.minomeet.in/  
**OpenSSF Project:** https://www.bestpractices.dev/projects/17654  
**Assessment Date:** December 7, 2026

---

## Executive Summary

Audited all three **OpenSSF Best Practices Silver Reporting** criteria (`report_tracker`, `vulnerability_report_credit`, `vulnerability_response_process`) against live GitHub repository configuration (`shareefmx/Minomeet`), OpenSSF API metadata (`bestpractices.dev/projects/17654.json`), issue templates, `SECURITY.md`, `CONTRIBUTING.md`, changelogs, and security advisories.

Key audit findings resolved during this pass:
- GitHub Issues (`has_issues: true`) and **GitHub Private Vulnerability Reporting** (`enabled: true`) were active, and `bug_report.yml`, `feature_request.yml`, and `config.yml` already existed; however, **4 workflow/triage labels (`security`, `confirmed`, `needs-triage`, `regression`)** and the **Documentation Issue template** (`documentation_issue.yml`) were missing.
- Live `bestpractices.dev/projects/17654.json` cited a **48-hour** acknowledgment target while `SECURITY.md` still stated **14 days**, lacked an explicit **7-day assessment window**, lacked the 14-step response lifecycle / advisory checklist (`docs/VULNERABILITY_RESPONSE.md`), and lacked `SECURITY_ACKNOWLEDGMENTS.md`.
- Verified **0 external vulnerability reports resolved in the past 12 months** and **0 published GitHub Security Advisories** (`[]`); all recent security fixes originated internally (`@shareefmx`), making `vulnerability_report_credit` legitimately **`N/A`** under OpenSSF rules.

---

## Criterion-by-Criterion Evaluation

### 1. `report_tracker` — Issue Tracker
- **Official Requirement:** The project MUST identify and link to an issue tracker for tracking individual issues (feature requests, bug reports, etc.), using it consistently without hiding known unresolved bugs/tasks from public view.
- **Previous Status:** `Met` on `bestpractices.dev`, with `has_issues: true`, `bug_report.yml`, `feature_request.yml`, and `config.yml` present; missing triage/security labels (`security`, `confirmed`, `needs-triage`, `regression`) and a documentation issue template.
- **Verified Current Status:** **Met** (centralized public GitHub Issues tracker active; GitHub labels created live via `gh label create`; Bug, Feature, Documentation YAML issue forms + `config.yml` redirecting vulnerabilities privately).
- **Recommended OpenSSF Selection:** **`Met`**
- **Copy-Paste Justification:**
  > Minomeet AI uses GitHub Issues (https://github.com/shareefmx/Minomeet/issues) as its centralized public tracker for bugs, feature requests, regressions, and documentation gaps. Structured issue forms exist in `.github/ISSUE_TEMPLATE/` (`bug_report.yml`, `feature_request.yml`, `documentation_issue.yml`, `config.yml`) with live triage labels (`bug`, `enhancement`, `documentation`, `security`, `confirmed`, `needs-triage`, `regression`, `duplicate`, `good first issue`, `help wanted`), while directing sensitive vulnerability reports strictly to private reporting channels.
- **Exact GitHub Evidence URLs:**
  - `https://github.com/shareefmx/Minomeet/issues`
  - `https://github.com/shareefmx/Minomeet/issues/new/choose`
  - `https://github.com/shareefmx/Minomeet/blob/main/.github/ISSUE_TEMPLATE/bug_report.yml`
  - `https://github.com/shareefmx/Minomeet/blob/main/.github/ISSUE_TEMPLATE/feature_request.yml`
  - `https://github.com/shareefmx/Minomeet/blob/main/.github/ISSUE_TEMPLATE/documentation_issue.yml`
  - `https://github.com/shareefmx/Minomeet/blob/main/.github/ISSUE_TEMPLATE/config.yml`
  - `https://github.com/shareefmx/Minomeet/blob/main/CONTRIBUTING.md`
  - `https://github.com/shareefmx/Minomeet/blob/main/README.md`

---

### 2. `vulnerability_report_credit` — Credit Vulnerability Reporters
- **Official Requirement:** If the project has received and resolved vulnerability reports in the previous 12 months, it MUST credit reporters cleanly in advisories/acknowledgments unless the reporter requested anonymity (and `N/A` is permitted when no external vulnerability reports were resolved during the period).
- **Previous Status:** `Met` on `bestpractices.dev` (text explained *"therefore currently not applicable"*), with no `SECURITY_ACKNOWLEDGMENTS.md` file in repository.
- **Verified Current Status:** **N/A (policy ready & verified)** — `0` external vulnerability reports resolved over the prior 12 months (`Dec 2025 – Dec 2026`); `0` GitHub Security Advisories (`[]`); [SECURITY_ACKNOWLEDGMENTS.md](SECURITY_ACKNOWLEDGMENTS.md) and [SECURITY.md](../SECURITY.md) establish written opt-in consent, anonymity protection, multi-reporter fairness, and advisory linkage for all future reports.
- **Recommended OpenSSF Selection:** **`N/A`**
- **Copy-Paste Justification:**
  > Not applicable: Minomeet AI has had zero externally reported vulnerabilities resolved in the previous 12 months (verified across GitHub Security Advisories `https://github.com/shareefmx/Minomeet/security/advisories` and release changelogs; shipped hardening originated internally). Our coordinated credit policy—requiring prior opt-in consent, honoring anonymity requests, crediting multiple independent reporters fairly, and linking advisories/CVEs—is publicly documented in https://github.com/shareefmx/Minomeet/blob/main/docs/SECURITY_ACKNOWLEDGMENTS.md and https://github.com/shareefmx/Minomeet/blob/main/SECURITY.md.
- **Exact GitHub Evidence URLs:**
  - `https://github.com/shareefmx/Minomeet/blob/main/docs/SECURITY_ACKNOWLEDGMENTS.md`
  - `https://github.com/shareefmx/Minomeet/blob/main/SECURITY.md`
  - `https://github.com/shareefmx/Minomeet/security/advisories`

---

### 3. `vulnerability_response_process` — Public Vulnerability Response Process
- **Official Requirement:** The project MUST publish a documented process for receiving, acknowledging, triaging, fixing, testing, disclosing, and publishing advisories for private vulnerability reports.
- **Previous Status:** `Met` on `bestpractices.dev` citing only `SECURITY.md`, while `SECURITY.md` had an inconsistent 14-day vs. 48-hour acknowledgment discrepancy and lacked the full 14-step lifecycle and advisory structure.
- **Verified Current Status:** **Met** — GitHub Private Vulnerability Reporting verified enabled (`{"enabled": true}`), response times aligned consistently (`48-hour` acknowledgment target / `14-day` guaranteed Passing maximum SLA, `7-day` assessment target, severity-based remediation tiers), and complete 14-step response lifecycle + GitHub Security Advisory checklist documented.
- **Recommended OpenSSF Selection:** **`Met`**
- **Copy-Paste Justification:**
  > Minomeet AI publishes its complete private vulnerability reporting policy and 14-step response lifecycle in https://github.com/shareefmx/Minomeet/blob/main/SECURITY.md and https://github.com/shareefmx/Minomeet/blob/main/docs/VULNERABILITY_RESPONSE.md. GitHub Private Vulnerability Reporting is enabled (`https://github.com/shareefmx/Minomeet/security/advisories/new`) alongside `shareef@minomeet.in`, with a 48-hour acknowledgment target (14-day maximum SLA), 7-day assessment target, private advisory branching/regression testing, coordinated disclosure, severity-tiered remediation, and a structured GitHub Security Advisory checklist.
- **Exact GitHub Evidence URLs:**
  - `https://github.com/shareefmx/Minomeet/blob/main/SECURITY.md`
  - `https://github.com/shareefmx/Minomeet/blob/main/docs/VULNERABILITY_RESPONSE.md`
  - `https://github.com/shareefmx/Minomeet/blob/main/docs/SECURITY_ACKNOWLEDGMENTS.md`
  - `https://github.com/shareefmx/Minomeet/security/advisories/new`

---

## Modified & Created Files Summary

- **Created:**
  - [SECURITY_ACKNOWLEDGMENTS.md](SECURITY_ACKNOWLEDGMENTS.md)
  - [docs/VULNERABILITY_RESPONSE.md](VULNERABILITY_RESPONSE.md)
  - [.github/ISSUE_TEMPLATE/documentation_issue.yml](../.github/ISSUE_TEMPLATE/documentation_issue.yml)
  - [OPENSSF_SILVER_REPORTING_REPORT.md](OPENSSF_SILVER_REPORTING_REPORT.md)
- **Modified:**
  - [SECURITY.md](../SECURITY.md)
  - [CONTRIBUTING.md](../CONTRIBUTING.md)
  - [README.md](../README.md)
  - [CHANGELOG.md](../CHANGELOG.md)
  - [.github/ISSUE_TEMPLATE/bug_report.yml](../.github/ISSUE_TEMPLATE/bug_report.yml)
  - [.github/ISSUE_TEMPLATE/feature_request.yml](../.github/ISSUE_TEMPLATE/feature_request.yml)
  - [scripts/check-docs.mjs](../scripts/check-docs.mjs)
- **Live GitHub Repository Labels Added (`gh label create` on `shareefmx/Minomeet`):**
  - `security` (`#B60205`), `confirmed` (`#0E8A16`), `needs-triage` (`#FBCA04`), `regression` (`#D93F0B`) — alongside existing `bug`, `enhancement`, `documentation`, `duplicate`, `good first issue`, `help wanted`, `accessibility`, `dependencies`, `rust`, `javascript`, `github_actions`, `invalid`, `question`, `wontfix`.

---

## Verification Results

- **GitHub API / CLI Live Checks:**
  - `gh api repos/shareefmx/Minomeet`: `has_issues: true`, `secret_scanning: enabled`, `secret_scanning_push_protection: enabled`.
  - `gh api repos/shareefmx/Minomeet/private-vulnerability-reporting`: `{"enabled": true}`.
  - `gh api repos/shareefmx/Minomeet/security-advisories`: `[]` (`0` advisories).
  - `gh label list -R shareefmx/Minomeet`: `18` labels verified active on GitHub.
- **YAML & Documentation Checks (post-edit):**
  - `ruby -ryaml`: Verified valid YAML across all `.github/ISSUE_TEMPLATE/*.yml` and `.github/workflows/*.yml`.
  - `node scripts/check-docs.mjs`: Verified all required docs and relative Markdown links across root + `docs/`.

---

## Remaining Limitations & Manual Maintainer Actions

1. **Commit & Push Local Files to `main`:** Push all newly added/updated reporting files (`SECURITY.md`, `SECURITY_ACKNOWLEDGMENTS.md`, `docs/VULNERABILITY_RESPONSE.md`, `.github/ISSUE_TEMPLATE/*`, `CONTRIBUTING.md`, `README.md`, `CHANGELOG.md`, `OPENSSF_SILVER_REPORTING_REPORT.md`) so the GitHub `blob/main/` URLs resolve publicly.
2. **Update OpenSSF Project `17654` (`bestpractices.dev/projects/17654`):**
   - Set `vulnerability_report_credit` cleanly to **`N/A`** (replacing `Met`) and paste the updated justifications referencing `SECURITY_ACKNOWLEDGMENTS.md` and `docs/VULNERABILITY_RESPONSE.md`.
3. **Optional GitHub Repository Hardening:** Consider enabling **Dependabot security updates** (`dependabot_security_updates` currently `disabled` in `security_and_analysis` while `secret_scanning` and `push_protection` are `enabled`; `.github/dependabot.yml` is already present in repo).
