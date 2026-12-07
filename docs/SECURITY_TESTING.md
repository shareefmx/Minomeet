# Security & Regression Testing

Minomeet tests application functionality, native portability, and security boundaries using automated frontend, backend, and platform test suites.

## Standard Test Commands

Run frontend checks from `frontend/`:

```sh
pnpm typecheck      # Strict TypeScript compilation check (tsc --noEmit)
pnpm lint           # Next.js / ESLint static checks
pnpm test           # Run full Bun unit & integration suite
pnpm test:coverage  # Run Bun suite with per-file coverage metrics
```

Run backend & portability checks from the repository root:

```sh
cargo test -p minomeet --lib                        # Inline Rust backend unit tests
cargo test -p minomeet --test security_fuzz         # Security, fuzz-boundary & malformed-input tests
cargo test -p minomeet --test build_idempotency     # Build script idempotency tests
cargo test -p minomeet --doc                        # Documentation tests
./scripts/test-check-dylibs.sh                      # macOS Mach-O / dylib portability regression suite
./scripts/test-verify-linux-packages.sh             # Linux .deb / AppImage verification regression suite
node .github/verify-portable-ggml.test.cjs          # GGML portability check unit tests
```

## Security Test Coverage Highlights

- **Frontend (`frontend/tests/lib/security-and-workflows.test.ts`):** Verifies `sanitizeHexColor` CSS injection defense, `renderMomDocumentHtml` XSS escaping, `validateSafeExternalUrl` scheme blocking, `stripApiKeysFromSettings` leakage prevention in `localStorage` and JSON backups, plus meeting creation, search, renaming, isolation, and deletion workflows.
- **Rust Backend (`frontend/src-tauri/tests/security_fuzz.rs` + inline module tests):** Validates path traversal/null-byte/symlink rejections (`normalize_relative_folder_path`, `validate_media_read_path`, `validate_transcript_save_path`, `resolve_safe_checkpoints_dir`), `mailto:` CRLF/null header injection checks, corrupted SQLite/JSON/WAV recovery, Keychain stdin command escaping, OAuth loopback HTML error escaping, and SSRF metadata endpoint rejection (`169.254.169.254`, `metadata.google.internal`, `0.0.0.0`).

All automated tests run strictly on synthetic fixtures and isolated temporary directories (`tempfile::tempdir()`).
