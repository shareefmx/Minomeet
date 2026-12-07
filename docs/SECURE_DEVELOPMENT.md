# Secure Development Lifecycle

Minomeet enforces defense-in-depth engineering practices across Rust, TypeScript, and CI/CD pipelines.

## Core Engineering Practices

1. **Compiler & Linter Discipline**
   - TypeScript strict mode (`"strict": true` in `frontend/tsconfig.json`), checked with `pnpm typecheck` (`tsc --noEmit`).
   - ESLint (`eslint-config-next` + TypeScript/React hook rules) enforced on pull requests for critical correctness errors (`react-hooks/rules-of-hooks`).
   - Rust formatting (`cargo fmt --check`) and linting (`cargo clippy -p minomeet --tests`), with workspace MSRV aligned (`1.82`).
   - Test profile enables runtime overflow & debug checks (`debug-assertions = true`, `overflow-checks = true` in `Cargo.toml`).

2. **Input Validation & Safe APIs**
   - All SQLite database access uses `sqlx::query(...).bind(...)` parameterized bindings.
   - Filesystem IPC commands validate extensions, canonical containment, symlink avoidance, and parent directory traversal rejection.
   - External URLs, `mailto:` URIs, custom endpoints, and rendered HTML/PDF/Word exports apply explicit allowlists, header-injection checks, and HTML/CSS hex sanitization.
   - Subprocess invocations pass arguments directly (`Command::args`) or pass secrets over `stdin` (`/usr/bin/security -i`), avoiding shell string interpolation.

3. **DevSecOps & CI Gates**
   - Pull requests and pushes to `main` execute `.github/workflows/ci.yml`, `codeql.yml`, `security.yml`, and `fuzz.yml`.
   - Third-party GitHub Actions in new/hardened workflows are pinned to immutable 40-character commit SHAs with least-privilege `GITHUB_TOKEN` permissions.
   - Dependabot (`.github/dependabot.yml`) monitors `npm`/`pnpm`, `cargo`, and `github-actions` weekly.
