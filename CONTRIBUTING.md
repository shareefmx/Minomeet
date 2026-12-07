# Contributing to Minomeet

Thank you for your interest in contributing to Minomeet AI. We welcome bug fixes, documentation updates, tests, and feature contributions that preserve Minomeet's privacy-first, local-first design.

## Ways to Contribute

- **Report bugs or request features** using our [GitHub Issue Templates](https://github.com/shareefmx/Minomeet/issues/new/choose).
- **Submit pull requests** for fixes, tests, documentation improvements, or new capabilities.
- **Report security vulnerabilities privately** — **do not** open a public issue. Follow [SECURITY.md](SECURITY.md) and submit via [GitHub Private Vulnerability Reporting](https://github.com/shareefmx/Minomeet/security/advisories/new).

## Development Environment

See [BUILD.md](BUILD.md) for platform prerequisites (Node.js 20, `pnpm 12.21.0`, Rust toolchain, and OS build dependencies for macOS, Windows, and Linux).

Quick setup from the repository root:

```sh
cd frontend
pnpm install --frozen-lockfile
pnpm tauri:dev
```

## Coding Standards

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

**Major new functionality and bug fixes must include or update automated tests.**

- **Frontend tests (`frontend/`):** Run `pnpm test` (Bun test runner) and keep behavioral coverage up to date for UI components, state transitions, input validation, IPC boundaries, and exports.
- **Rust backend tests (`frontend/src-tauri/`):** Run `cargo test -p minomeet --lib` and integration tests (`cargo test -p minomeet --test '*'`) using temporary directories and synthetic fixtures. Never rely on real user application data.
- **Platform verification scripts (`scripts/`):** Keep macOS (`scripts/test-check-dylibs.sh`), Linux (`scripts/test-verify-linux-packages.sh`), and release metadata checks (`node scripts/verify-release.mjs`) passing.

## Pull Request Process

1. Fork the repository and create a topic branch from `main`.
2. Keep changes focused, incremental, and well-tested.
3. Run the relevant checks before pushing:
   - `cd frontend && pnpm exec tsc --noEmit && pnpm lint && pnpm test`
   - `cargo fmt --check && cargo clippy -p minomeet --all-targets && cargo test -p minomeet`
4. Complete the checklist in [PULL_REQUEST_TEMPLATE.md](.github/PULL_REQUEST_TEMPLATE.md).
5. Ensure CI checks (build, unit tests, static analysis, and dependency/secret checks) pass.

By contributing, you agree to abide by our [Code of Conduct](CODE_OF_CONDUCT.md) and license your contributions under the project's [MIT License](LICENSE).
