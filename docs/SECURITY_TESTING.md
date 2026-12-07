# Security & Regression Testing

Minomeet tests application functionality, native portability, TLS verification, cryptography agility, and input-validation security boundaries using automated frontend, backend, and platform test suites.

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
cargo test --locked -p minomeet --lib                        # Inline Rust backend unit tests
cargo test --locked -p minomeet --test security_fuzz         # Path, SSRF, TLS, header & malformed-input tests
cargo test --locked -p minomeet --test upgrade_migration     # Schema upgrade & config migration tests
cargo test --locked -p minomeet --test build_idempotency     # Build script idempotency tests
cargo test --locked -p minomeet --doc                        # Documentation tests
./scripts/test-check-dylibs.sh                               # macOS Mach-O / dylib portability suite
./scripts/test-verify-linux-packages.sh                      # Linux .deb / AppImage verification suite
./scripts/test-install-linux.sh                              # POSIX DESTDIR/PREFIX Linux install & uninstall suite
node .github/verify-portable-ggml.test.cjs                   # GGML portability unit tests
```

## Security Test Coverage Highlights

- **Frontend ([`frontend/tests/lib/security-and-workflows.test.ts`](../frontend/tests/lib/security-and-workflows.test.ts)):** Verifies `sanitizeHexColor` CSS injection defense, `renderMomDocumentHtml` XSS escaping, `validateSafeExternalUrl` & `validateClientEndpointUrl` scheme/SSRF blocking, and `stripApiKeysFromSettings` leakage prevention across `localStorage` writes (including `liveTiming` sync) and JSON backups.
- **Rust Backend ([`frontend/src-tauri/tests/security_fuzz.rs`](../frontend/src-tauri/tests/security_fuzz.rs) + inline module tests):**
  - Validates path traversal, null-byte, symlink, template-ID, and download-filename sanitization (`sanitize_download_filename`, `is_safe_template_id`, `normalize_relative_folder_path`, `validate_media_read_path`, `validate_transcript_save_path`, `resolve_safe_checkpoints_dir`).
  - Exercises live **TLS certificate validation & zero-byte private-auth protection** using isolated local TLS servers (rejects untrusted self-signed certificates before transmitting `Authorization` headers), HTTPS remote enforcement, loopback exceptions, and `@odata.nextLink` origin validation.
  - Verifies versioned `MMENC` v2 AES-256-GCM token store envelope, downgrade rejection, `v1 -> v2` migration, and encryption key rotation (`rotate_encryption_key`).
  - Covers `mailto:` CRLF/null header injection checks, corrupted SQLite/JSON/WAV recovery, Keychain stdin command escaping, and OAuth loopback HTML error escaping.

All automated tests run strictly on synthetic fixtures and isolated temporary directories (`tempfile::tempdir()`).
