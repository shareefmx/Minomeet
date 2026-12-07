# Project Governance

This document defines how Minomeet AI is governed, how technical and security decisions are made, and how contributors can join project leadership.

## 1. Project Leadership

Minomeet AI currently operates under a **BDFL / Lead Maintainer** governance model while remaining open to growing into a multi-maintainer team as long-term contributors emerge. Active individuals and open roles are listed transparently in [MAINTAINERS.md](MAINTAINERS.md).

## 2. Decision-Making Processes

- **Day-to-day bug fixes & small improvements:** Reviewed and merged by a Project Maintainer after automated CI, DCO, and test checks pass.
- **Architectural, privacy, and breaking changes:** Discussed publicly via GitHub Issues or Pull Requests before implementation. Consensus among active maintainers is sought; if consensus is not reached, the Lead Maintainer makes the final decision and documents the rationale in the issue, PR, or an Architecture Decision Record (`docs/adr/`).
- **Emergency security fixes:** Handled privately via GitHub Security Advisories until a fix and release advisory are ready.

## 3. Maintainer Appointment & Removal

- **Appointment:** Contributors who demonstrate sustained, high-quality contributions, respect for [CODE_OF_CONDUCT.md](../CODE_OF_CONDUCT.md), and alignment with Minomeet's privacy-first architecture may be nominated and appointed by the Lead Maintainer (or existing maintainers by majority consent as the team grows), with scope documented in [MAINTAINERS.md](MAINTAINERS.md).
- **Resignation / Stepping Down:** A maintainer may step down at any time by opening a PR updating [MAINTAINERS.md](MAINTAINERS.md) or notifying the project contacts.
- **Removal for Inactivity or Policy Violation:** Maintainers who are unresponsive for 6+ months without prior notice, or who violate [CODE_OF_CONDUCT.md](../CODE_OF_CONDUCT.md) or abuse repository privileges, may have commit/admin permissions revoked by the Lead Maintainer (or remaining maintainer consensus).

## 4. Contribution Acceptance

Contributions are accepted through GitHub Pull Requests provided they:
1. Include valid Developer Certificate of Origin (`Signed-off-by`) trailers on all commits ([CONTRIBUTING.md](../CONTRIBUTING.md)).
2. Align with Minomeet's MIT License and privacy-first scope ([ROADMAP.md](ROADMAP.md)).
3. Pass automated CI tests, type checks, DCO verification, and static/security checks.
4. Update relevant documentation when user-facing behavior or interfaces change.

## 5. Code Review Responsibilities

Reviewers verify:
- Correctness, maintainability, and backward compatibility with existing local meeting databases.
- Security and privacy hygiene (no credential leaks, validated IPC paths/URLs, parameterized SQL, local-first defaults preserved).
- Adequate automated test coverage (`frontend/tests/` and `frontend/src-tauri/`).
- Documentation accuracy (`README.md`, `docs/`, `CHANGELOG.md`).

## 6. Security Responsibilities

- The **Security Contact** (listed in [MAINTAINERS.md](MAINTAINERS.md) and [SECURITY.md](../SECURITY.md)) monitors private vulnerability advisories (`https://github.com/shareefmx/Minomeet/security/advisories`), targets an initial response within **14 days**, coordinates fixes privately, and publishes advisories alongside patched releases.
- Security-critical changes undergo dependency, secret, and static/dynamic checks prior to release.

## 7. Release Management

- Releases follow Semantic Versioning (`MAJOR.MINOR.PATCH`) and are published through `.github/workflows/release.yml` by the **Release Manager** after `scripts/verify-release.mjs`, cross-platform builds, updater signature checks, checksums, SBOMs, and provenance attestations complete cleanly.

## 8. Conflict Resolution

- Technical disagreements are resolved openly in GitHub Issues/PR comments using technical evidence and project goals (`PRIVACY_POLICY.md`, `docs/ARCHITECTURE.md`).
- Interpersonal or Code of Conduct issues are handled privately under [CODE_OF_CONDUCT.md](../CODE_OF_CONDUCT.md) enforcement procedures.

## 9. Community Participation

- Community members participate via GitHub Issues (bug reports and feature requests), Pull Requests, [minomeet.in/feedback](https://www.minomeet.in/feedback/), and direct maintainer email contacts (`info@minomeet.in`, `shareef@minomeet.in`).

## 10. Governance Amendments

- Any contributor may propose updates to `GOVERNANCE.md` via Pull Request.
- Substantive governance changes are open for community comment for at least **7 days** before approval and merge by the Lead Maintainer (or majority of active maintainers once multiple maintainers exist).
