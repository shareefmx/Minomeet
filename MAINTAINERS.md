# Project Maintainers & Roles

Minomeet AI tracks active project roles transparently below. **Only verified individuals holding each responsibility are listed; unfilled roles are explicitly marked Open.**

## Active Maintainers

| Role | Person | GitHub | Scope & Responsibilities |
|---|---|---|---|
| **Founder & Lead Maintainer** | Muhammed Shareef | [@shareefmx](https://github.com/shareefmx) | Overall project direction, architecture decisions, PR review/merge, repository administration |
| **Security Contact** | Muhammed Shareef | [@shareefmx](https://github.com/shareefmx) | Private vulnerability triage (`SECURITY.md`), security patches, dependency audits (`shareef@minomeet.in`) |
| **Release Manager** | Muhammed Shareef | [@shareefmx](https://github.com/shareefmx) | Version bumps, `CHANGELOG.md`, Git tags, GitHub Releases, signing & updater keys |
| **Documentation Maintainer** | Muhammed Shareef | [@shareefmx](https://github.com/shareefmx) | `README.md`, `BUILD.md`, `docs/`, release notes, and OpenSSF compliance documentation |
| **Website & Domain Administrator** | Muhammed Shareef | [@shareefmx](https://github.com/shareefmx) | `minomeet.in` domain, DNS, and website deployment (`minomeet-website-deploy`) |

## Open / Seeking Maintainers

To improve the project's bus factor (currently **1**), Minomeet welcomes trusted contributors to step into the following open roles under [GOVERNANCE.md](GOVERNANCE.md):

| Role | Status | Responsibilities |
|---|---|---|
| **Secondary / Backup Maintainer** | **Open** *(Unfilled)* | Co-maintainer with triage, code review, and emergency repository/release continuity access |
| **Platform QA & Packaging Co-Maintainer** | **Open** *(Unfilled)* | Testing & packaging support across Windows x64, macOS Intel/ARM64, and Linux `.deb`/AppImage |
| **Localization Maintainers** | **Open** *(Unfilled)* | Maintaining and reviewing UI translations (`frontend/src/locales/`) |

## Contributors & Privileged Access Policy

- **Authentication Requirement:** All individuals with repository admin, commit, release, signing, or website/DNS privileges must enforce cryptographic 2FA (`TOTP`, `Passkeys`, `FIDO2`, or `WebAuthn`; SMS-only insufficient) per [docs/AUTH_AND_2FA_POLICY.md](docs/AUTH_AND_2FA_POLICY.md).
- **Contributors:** See [CONTRIBUTORS.md](CONTRIBUTORS.md) and beginner starter tasks in [docs/GOOD_FIRST_ISSUES.md](docs/GOOD_FIRST_ISSUES.md). *(No additional core maintainers beyond `@shareefmx` currently hold commit/admin privileges.)*
