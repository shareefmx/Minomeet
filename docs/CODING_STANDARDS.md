# Coding Standards — Minomeet AI

Minomeet AI enforces consistent formatting, static typing, lint checks, and safe coding conventions across every language in the repository.

---

## 1. Repository Baseline ([`.editorconfig`](../.editorconfig))
- **Encoding & Line Endings:** UTF-8, Unix `LF`, final trailing newline, trimmed trailing whitespace (except Markdown).
- **Indentation:** `2` spaces for TypeScript, JavaScript, JSON, YAML, HTML, CSS; `4` spaces for Rust, Swift, Python, PowerShell; `2` spaces for Bash scripts.

---

## 2. Language-Specific Standards & Tooling

### TypeScript, JavaScript & React (`frontend/src/`, `scripts/`)
- **Standards:** Strict TypeScript (`"strict": true` in `frontend/tsconfig.json`), React Rules of Hooks (`eslint-config-next`), Airbnb/React component composition conventions, and Prettier ([`frontend/.prettierrc.json`](../frontend/.prettierrc.json)).
- **Security Hygiene:**
  - Validate user-supplied external URLs (`validateSafeExternalUrl` — HTTPS only) and sanitize HTML/CSS exports (`escapeHtml`, `sanitizeHexColor`).
  - Never persist plaintext API keys into `localStorage`, URL parameters, or JSON backups (`stripApiKeysFromSettings`).
  - Never suppress React Hook rules or TypeScript compiler checks silently.
- **Commands:**
  ```bash
  cd frontend
  pnpm typecheck          # tsc --noEmit (strict: true, zero errors enforced in CI)
  pnpm lint               # next lint (ESLint Next + TypeScript + React Hooks)
  npx prettier --check "src/**/*.{ts,tsx,css}"
  npx prettier --write "src/**/*.{ts,tsx,css}"
  ```

### Rust (`frontend/src-tauri/`, `llama-helper/`)
- **Standards:** Official Rust Style Guide enforced via [`rustfmt.toml`](../rustfmt.toml) (`edition = "2021"`, `max_width = 100`) and Clippy (`cargo clippy`).
- **Security Hygiene:**
  - Parameterize SQL queries via `sqlx::query(...).bind(...)`.
  - Canonicalize/contain filesystem paths before reading/writing/deleting (`audio/meeting_folders.rs`, `reset.rs`).
  - Pass secrets via `stdin` or OS Keychain helpers—never via CLI argv or unredacted logs.
- **Commands:**
  ```bash
  rustfmt --edition 2021 --check frontend/src-tauri/tests/security_fuzz.rs frontend/src-tauri/tests/upgrade_migration.rs
  cargo fmt --manifest-path Cargo.toml --check
  cargo clippy -p minomeet --tests
  ```

### Swift (`frontend/src-tauri/check_screen_permission.swift`)
- **Standards:** Swift API Design Guidelines; configuration checked against [`.swiftlint.yml`](../.swiftlint.yml). Use modern concurrency (`async`/`await`) and `ScreenCaptureKit` APIs (`SCShareableContent.current`).

### Shell Scripts (`scripts/*.sh`, `frontend/build-gpu.sh`)
- **Standards:** Google Shell Style Guide; every script starts cleanly with strict error handling (`set -euo pipefail` where applicable), quoted `"$variables"`, and portable macOS/Linux tooling checks.
- **Commands:**
  ```bash
  bash -n scripts/*.sh frontend/build-gpu.sh
  shellcheck scripts/*.sh frontend/build-gpu.sh
  shfmt -d -i 2 -ci scripts/*.sh
  ```

### PowerShell (`frontend/build-gpu.ps1`, `frontend/scripts/load-env.ps1`, `frontend/src-tauri/scripts/sign-windows.ps1`)
- **Standards:** PowerShell Practice and Style Guide; `$LASTEXITCODE` checked after native executables, TLS/Authenticode signatures verified (`Get-AuthenticodeSignature`), checked via `PSScriptAnalyzer` (`Invoke-ScriptAnalyzer`) where PowerShell is installed (Windows CI).

---

## 3. Automated Enforcement vs. Remaining Lint Backlog
- **Blocking in CI (`.github/workflows/ci.yml`):**
  - TypeScript strict mode (`pnpm typecheck` — `0` errors)
  - ESLint critical React Hooks rules (`react-hooks/rules-of-hooks` — `0` errors)
  - `rustfmt --edition 2021 --check` on security & migration test suites
  - `bash -n` + `shellcheck` / `shfmt` verification across shell scripts
  - Zero Rust deprecation warnings (`cargo check --all-targets`)
- **Tracked Technical Debt (`warnings_strict` transparency):**
  - Legacy `frontend/src/` files still carry `645` pre-existing ESLint messages (`419` errors / `226` warnings, largely `@typescript-eslint/no-explicit-any` and `@typescript-eslint/no-unused-vars`), and legacy Rust modules carry Clippy style warnings. Rules are intentionally **kept enabled** rather than suppressed globally and burned down incrementally.
