# 09. Testing

## Frameworks and commands

- Frontend: `frontend/package.json` defines `test: bun test`; frontend tests are under `frontend/tests`. Run with `cd frontend && pnpm test` where Bun is installed.
- Rust: inline `#[test]` and `#[tokio::test]` modules are present throughout `frontend/src-tauri/src`. Run with `cargo test --workspace --locked` from the repository root. `llama-helper` is a workspace member.
- CI: `.github/workflows/build.yml` runs a `cargo test --test build_idempotency` check for the packaged FFmpeg sidecar path in its relevant job. `build-test.yml` is also present.
- `package.json` contains a `lint` script (`next lint`); no lint run was performed.

## Measured test inventory

Static source scan (not a test execution): 64 frontend test files and 453 textual `it(...)`/`test(...)` call sites; 567 Rust test attributes in 87 source files. Counts are approximate because a regex scan can count nested or generated cases differently from a test runner. Root `tests/fixtures` contains media fixtures. Coverage was not measured; no coverage command was run.

The frontend test groups cover screens, hooks, settings, models, calendar, interpreter, exports, import, recording, and UI regressions. Native test modules cover audio devices/capture/decoding/segmentation, migrations and database operations, model downloads, calendar OAuth/token stores, summaries, and interpreter pipeline behavior.

## Not verified

No tests, builds, lint commands, or runtime scenarios were run during this documentation pass. Platform-specific runtime behavior and coverage percentages remain **Not verified**.
