# Documentation Maintenance & Verification Process

This guide describes how Minomeet AI keeps documentation synchronized with code, releases, and governance policies across versions.

---

## 1. Documentation Ownership & Canonical Locations

| Document Set | Purpose | Owner |
|---|---|---|
| `README.md`, `CHANGELOG.md`, `BUILD.md`, `CONTRIBUTING.md`, `SECURITY.md`, `SUPPORT.md`, `CODE_OF_CONDUCT.md`, `GOVERNANCE.md`, `MAINTAINERS.md`, `ROADMAP.md` | Project overview, onboarding contributors, governance, continuity/community rules, and release notes | Project Maintainer (`@shareefmx`) + PR contributors |
| `docs/ARCHITECTURE.md`, `docs/03-system-architecture.md`..`docs/06-frontend.md`, `docs/adr/` | System design, storage schema, IPC command reference, and architectural decisions | Feature/backend PR author & maintainer |
| `docs/THREAT_MODEL.md`, `docs/SECURITY_ARCHITECTURE.md`, `docs/PRIVACY_ARCHITECTURE.md`, `docs/CRYPTOGRAPHY.md`, `docs/CONTINUITY.md` | Threat modeling, privacy guarantees, crypto usage, and bus-factor/recovery planning | Security & Release lead |
| `docs/QUICK_START.md`, `docs/ACCESSIBILITY.md`, `docs/LOCALIZATION.md`, `docs/ACHIEVEMENTS.md` | End-user quick start, WCAG accessibility status, i18n/localization guide, and verified badges | Feature / docs PR author & maintainer |

---

## 2. Automated Documentation Verification (`scripts/check-docs.mjs`)

Minomeet enforces automated documentation integrity in pull requests and release preparation via `node scripts/check-docs.mjs`:

1. **Required File Presence:** Verifies all governance, security, continuity, architecture, quick-start, accessibility, localization, and achievement documents exist.
2. **Broken Relative Link Detection:** Parses all relative Markdown (`[text](target)`) and HTML (`href="..."`, `src="..."`) links across root `*.md` files and `docs/**/*.md` files, failing CI if any internal target file or directory is missing.
3. **Package Script Parity:** Verifies documented npm/pnpm scripts in contributor and developer documentation match live entries in `frontend/package.json`.
4. **Version & Changelog Synchronization:** Confirms `frontend/package.json`, `frontend/src-tauri/tauri.conf.json`, `frontend/src-tauri/Cargo.toml`, and `CHANGELOG.md` agree on the current active release version.
5. **Machine-Specific Leak Check:** Flags accidental local home-directory paths inside tracked documentation files.

Run locally before opening a pull request:
```bash
node scripts/check-docs.mjs
```

---

## 3. When Documentation Must Be Updated in a PR

Pull requests **must** include documentation updates in the same PR when modifying any of the following:
- **New or changed Tauri IPC commands (`lib.rs`)** → update `docs/05-tauri-commands-and-events.md` and `docs/ARCHITECTURE.md` if trust boundaries change.
- **New settings, user flows, or installers** → update `docs/QUICK_START.md`, `BUILD.md`, and `CHANGELOG.md` (`[Unreleased]` or release header).
- **Security controls, network destinations, or credential handling** → update `docs/THREAT_MODEL.md`, `docs/SECURITY_ARCHITECTURE.md`, and `docs/PRIVACY_ARCHITECTURE.md`.
- **UI language additions or accessibility updates** → update `docs/LOCALIZATION.md` or `docs/ACCESSIBILITY.md`.
- **Governance, maintainers, or roadmap milestones** → update `GOVERNANCE.md`, `MAINTAINERS.md`, or `ROADMAP.md`.

---

## 4. Review Cadence & Release Gate

- **Per-PR Gate:** `.github/workflows/ci.yml` executes `node scripts/check-docs.mjs` automatically on pull requests and pushes to `main`.
- **Per-Release Gate:** `.github/workflows/release.yml` runs `node scripts/verify-release.mjs` and `node scripts/check-docs.mjs` before packaging installers, ensuring `CHANGELOG.md`, `README.md`, and `QUICK_START.md` match the released tag.
- **Quarterly Review:** Maintainer reviews `ROADMAP.md`, `MAINTAINERS.md`, `docs/CONTINUITY.md`, `docs/THREAT_MODEL.md`, and `docs/ACHIEVEMENTS.md` at the close of each quarter to prune stale claims and verify platform support status.
