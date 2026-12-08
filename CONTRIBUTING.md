# Contributing to Minomeet

Thank you for your interest in contributing to Minomeet AI. We welcome bug fixes, documentation updates, tests, and feature contributions that preserve Minomeet's privacy-first, local-first design.

## Ways to Contribute

- **Report bugs, documentation gaps, or request features** using our centralized tracker on [GitHub Issues](https://github.com/shareefmx/Minomeet/issues) and our [Issue Templates](https://github.com/shareefmx/Minomeet/issues/new/choose) (`bug_report.yml`, `feature_request.yml`, `documentation_issue.yml`).
- **Browse beginner-friendly starter tasks:** See [docs/GOOD_FIRST_ISSUES.md](docs/GOOD_FIRST_ISSUES.md) and filter [GitHub Issues](https://github.com/shareefmx/Minomeet/issues) by [`good first issue`](https://github.com/shareefmx/Minomeet/labels/good%20first%20issue) or [`help wanted`](https://github.com/shareefmx/Minomeet/labels/help%20wanted).
- **Submit pull requests** for fixes, tests, documentation improvements, or new capabilities under our [Code Review Standards](docs/CODE_REVIEW.md).
- **Report security vulnerabilities privately** — **do not** open a public issue. Follow [SECURITY.md](SECURITY.md) and [docs/VULNERABILITY_RESPONSE.md](docs/VULNERABILITY_RESPONSE.md), and submit via [GitHub Private Vulnerability Reporting](https://github.com/shareefmx/Minomeet/security/advisories/new).

## Development Environment

See [BUILD.md](BUILD.md) for platform prerequisites (Node.js 20, `pnpm 12.21.0`, Rust toolchain, and OS build dependencies for macOS, Windows, and Linux).

Quick setup from the repository root:

```sh
cd frontend
pnpm install --frozen-lockfile
pnpm tauri:dev
```

## Coding Standards

See [docs/CODING_STANDARDS.md](docs/CODING_STANDARDS.md) and root formatting configs ([`.editorconfig`](.editorconfig), [`rustfmt.toml`](rustfmt.toml), [`frontend/.prettierrc.json`](frontend/.prettierrc.json), [`.swiftlint.yml`](.swiftlint.yml)) for full rules. Key requirements:

- **Frontend (TypeScript / React / Next.js):**
  - Keep strict TypeScript passing (`pnpm exec tsc --noEmit`).
  - Pass linting (`pnpm lint`).
  - Validate user-controlled URLs, file paths, and rendered HTML/CSS. Never persist plaintext API keys into `localStorage`, URL query strings, or unencrypted backups.
- **Backend (Rust / Tauri):**
  - Format code with `cargo fmt --check`.
  - Resolve Clippy warnings cleanly (`cargo clippy --all-targets`).
  - Parameterize SQL queries via `sqlx::query(...).bind(...)`, validate filesystem paths cleanly, avoid shell command string interpolation, and keep `unsafe` blocks minimized and explicitly documented.
- **Secrets & Privacy:**
  - Never commit `.env` files, API keys, OAuth secrets, signing keys, or real user meeting recordings/transcripts.

## Automated Testing Policy

See [docs/TESTING_POLICY.md](docs/TESTING_POLICY.md), [docs/TEST_COVERAGE.md](docs/TEST_COVERAGE.md), and [docs/REGRESSION_TESTS.md](docs/REGRESSION_TESTS.md).

**Major new functionality and bug fixes must include or update automated tests.**

- **Frontend tests (`frontend/`):** Run `pnpm test` (Bun test runner) and keep behavioral coverage up to date for UI components, state transitions, input validation, IPC boundaries, and exports.
- **Rust backend tests (`frontend/src-tauri/`):** Run `cargo test -p minomeet --lib` and integration tests (`cargo test -p minomeet --test '*'`) using temporary directories and synthetic fixtures. Never rely on real user application data.
- **Platform verification scripts (`scripts/`):** Keep macOS (`scripts/test-check-dylibs.sh`), Linux (`scripts/test-verify-linux-packages.sh`), and release metadata checks (`node scripts/verify-release.mjs`) passing.

## Developer Certificate of Origin (DCO)

Every commit submitted in a pull request **must** include a **Developer Certificate of Origin (DCO)** sign-off certifying that you have the right to submit your contribution under Minomeet's MIT License.

Read the full text at https://developercertificate.org/.

By adding `Signed-off-by` to your commits, you certify the DCO statement (versions 1.1).

### Signing Off Commits

Use your real name and email address configured in Git (`git config user.name` and `git config user.email`) and pass `-s` when committing:

```sh
git commit -s -m "fix: validate custom webhook hosts"
```

This appends:

```text
Signed-off-by: Your Name <you@example.com>
```

### Automated Verification & Fixing Missing Sign-Offs

Pull requests are automatically checked by [`.github/workflows/dco.yml`](.github/workflows/dco.yml). If your PR fails the DCO check because a commit is missing `Signed-off-by`, add sign-offs to your PR branch commits (only on your unmerged feature branch — **never** rewrite shared `main` history):

```sh
# Single latest commit on your PR branch:
git commit --amend --no-edit -s

# Multiple commits on your PR branch (replace N with commit count in PR):
git rebase HEAD~N --signoff

# Update your fork PR branch safely:
git push --force-with-lease
```

## Pull Request Process

1. Fork the repository and create a topic branch from `main`.
2. Keep changes focused, incremental, and well-tested.
3. Update relevant documentation (`README.md`, `BUILD.md`, `CHANGELOG.md`, `docs/`) whenever behavior, commands, or architecture change.
4. Sign off every commit (`git commit -s`).
5. Run the relevant checks before pushing:
   - `cd frontend && pnpm typecheck && pnpm lint && pnpm test:coverage`
   - `cargo fmt --check && cargo clippy --locked -p minomeet --all-targets && cargo test --locked -p minomeet --lib`
   - `cargo test --locked -p minomeet --test build_idempotency --test security_fuzz --test upgrade_migration`
   - `./scripts/test-install-linux.sh && ./scripts/test-check-dylibs.sh && ./scripts/test-verify-linux-packages.sh`
   - `node scripts/check-licensing.mjs && node scripts/check-docs.mjs`
6. Complete the checklist in [PULL_REQUEST_TEMPLATE.md](.github/PULL_REQUEST_TEMPLATE.md).
7. Ensure CI checks (DCO check, SPDX/REUSE licensing check, build, unit tests, static analysis, accessibility/i18n checks, and dependency/secret checks) pass before maintainer review.

## Per-File Copyright & SPDX Licensing Policy

See [`docs/LICENSING.md`](docs/LICENSING.md) and [`REUSE.toml`](REUSE.toml) for complete repository licensing rules:

<!-- REUSE-IgnoreStart -->
- **Per-File SPDX Headers:** Every new or edited source file (`.ts`, `.tsx`, `.js`, `.jsx`, `.mjs`, `.cjs`, `.rs`, `.swift`, `.css`, `.sh`, `.ps1`, `.yml`, `.yaml`, `.toml`, `.cmake`) **must** include `SPDX-FileCopyrightText` and `SPDX-License-Identifier: MIT` (or the appropriate compatible SPDX expression for third-party code) in the first 15 lines.
<!-- REUSE-IgnoreEnd -->
- **No Copyright Assignment Required:** Contributors **retain their own copyright**. Do **not** replace existing third-party or individual contributor copyright notices. You may add your own `SPDX-FileCopyrightText: YYYY Your Name <you@example.com>` alongside existing headers.
- **Third-Party Code:** Any compatible third-party source introduced into the repository **must** preserve upstream copyright notices and original license identifiers, add its license text under [`LICENSES/`](LICENSES/), and update [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md) and [`REUSE.toml`](REUSE.toml). Never relicense third-party code under MIT.
- **Local Verification:** Run `node scripts/check-licensing.mjs` before pushing. If adding uncommentable assets (JSON, media, lockfiles) or immutable SQLite migrations, register their exact path pattern in [`REUSE.toml`](REUSE.toml).

By contributing, you agree to abide by our [Code of Conduct](CODE_OF_CONDUCT.md) and license your contributions under the project's [MIT License](LICENSE).
