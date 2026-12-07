# Static Analysis

Minomeet runs layered, free open-source static analysis across TypeScript, React, Rust, and GitHub Actions workflows.

## Configured Static Analysis Tools

| Tool | Scope | Cadence | Workflow / Config |
|---|---|---|---|
| **GitHub CodeQL** | `javascript-typescript`, `actions`, `rust` (`build-mode: none`) | Push, PR, daily (`03:00 UTC`), manual | `.github/workflows/codeql.yml` |
| **Semgrep Community Edition** | `p/security-audit`, `p/rust`, `p/typescript`, `p/react` across `frontend/src`, `frontend/src-tauri/src`, `llama-helper/src`, `.github/workflows` | Push, PR, daily (`04:00 UTC`), manual | `.github/workflows/security.yml` |
| **Gitleaks** (`v8.30.1`, SHA-256 verified) | Full Git history & tracked files secret scan (`gitleaks detect --redact`) | Push, PR, daily (`04:00 UTC`), manual | `.github/workflows/security.yml` |
| **Cargo Audit & pnpm audit** | Known security advisories across Cargo and Node/pnpm lockfiles | Push, PR, daily (`04:00 UTC`), manual | `.github/workflows/security.yml` |
| **Rust Clippy & TypeScript (`tsc`) & ESLint** | Static type safety, React hook ordering, unused I/O checks, Rust lints | Push, PR, manual | `.github/workflows/ci.yml` |

## Remediation Approach

Warnings and findings are reviewed and resolved at the root cause rather than suppressed broadly. Current known exceptions (such as legacy React `no-explicit-any` counts and transitive advisory triage) are tracked transparently in `OPENSSF_COMPLIANCE_REPORT.md`.
