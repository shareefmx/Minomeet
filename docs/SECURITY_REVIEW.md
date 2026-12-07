<!--
SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
SPDX-License-Identifier: MIT
-->

# Internal Security Review Report (`security_review`)

**Review Date:** December 7, 2026  
**Reviewed Baseline:** `v0.1.30` (`shareefmx/Minomeet`, `main` branch + OpenSSF Passing / Silver / Gold hardening updates)  
**Review Type:** Comprehensive internal engineering, architecture, cryptography, binary-hardening, and CI/CD security review *(explicitly **not** an independent third-party penetration test or external audit firm engagement)*  
**OpenSSF Gold Criterion:** `security_review` — **Met** (with honest disclosure that independent external audit remains a future milestone)

---

## 1. Review Scope & Architecture Coverage

1. **Desktop Runtime & Tauri v2 Sandbox:** [`frontend/src-tauri/tauri.conf.json`](../frontend/src-tauri/tauri.conf.json), IPC command surface (`280+` commands in [`frontend/src-tauri/src/lib.rs`](../frontend/src-tauri/src/lib.rs)), and Next.js static frontend (`frontend/src/`).
2. **Cryptography & Credential Storage:** [`frontend/src-tauri/src/calendar/token_store.rs`](../frontend/src-tauri/src/calendar/token_store.rs), [`calendar/keychain.rs`](../frontend/src-tauri/src/calendar/keychain.rs), [`summary/keychain.rs`](../frontend/src-tauri/src/summary/keychain.rs), [`database/repositories/setting.rs`](../frontend/src-tauri/src/database/repositories/setting.rs), [`frontend/src/services/api.ts`](../frontend/src/services/api.ts).
3. **Network & TLS Boundaries:** [`frontend/src-tauri/src/utils.rs`](../frontend/src-tauri/src/utils.rs), [`summary/llm_client.rs`](../frontend/src-tauri/src/summary/llm_client.rs), [`summary/ai_provider_store.rs`](../frontend/src-tauri/src/summary/ai_provider_store.rs), [`calendar/microsoft.rs`](../frontend/src-tauri/src/calendar/microsoft.rs), and `minomeet-website/vercel.json`.
4. **Input Validation & Memory Safety:** Media/folder/template/filename sanitization, SQL parameter binding, `17` compiled `unsafe` FFI blocks, `Cargo.toml` overflow profiles, and Mach-O/ELF/PE binary protections ([`docs/HARDENING.md`](HARDENING.md)).
5. **Software Supply Chain & CI/CD Workflows:** All `11` `.github/workflows/*.yml` definitions, FFmpeg/ONNX SHA-256 verification scripts, SPDX/REUSE licensing, and CycloneDX/SPDX SBOM manifests.

---

## 2. Vulnerabilities & Weaknesses Identified and Remediated

During the Passing -> Silver -> Gold review cycles, the following real security issues were uncovered and remediated in code:

1. **Wildcard Tauri Filesystem Permissions & Permissive CSP:** Removed unused `fs:read-all`, `fs:write-all`, `fs:allow-read-file`, `fs:allow-app-*`, `fs:allow-download-*`, and `fs:scope-download` capabilities from `tauri.conf.json`; tightened CSP with `object-src 'none'`, `base-uri 'self'`, `frame-ancestors 'none'`, and removed remote `http:` wildcard from `connect-src` (`withGlobalTauri: false`, zero `tauri-plugin-shell`).
2. **Non-macOS API Keychain Gap & Dual Secret Persistence:** Wired cross-platform OS keychain storage (`keyring` `windows-native` / `sync-secret-service`) alongside macOS `security -i`, migrated legacy plaintext SQLite key columns cleanly upon save, fixed `delete_api_key` to clear Gemini keys, and applied `stripApiKeysFromSettings` before `localStorage` persistence in `api.ts`.
3. **API Key Query-String Exposure:** Moved Gemini health check authentication in `ai_provider_store.rs` from `?key=` URL query strings into `x-goog-api-key` headers with sanitized error reporting.
4. **AES-256-GCM Envelope & Redirect Hardening:** Upgraded `EncryptedFileTokenStore` to `MMENC` v2 (`alg = 0x01`, `OsRng`, `Zeroize`, downgrade rejection, key rotation via `rotate_encryption_key()`); added `build_hardened_http_client` (`TLS_1_2` minimum) and strict `scheme + host + port` same-origin redirect validation (catching a cross-port redirect edge case during testing).
5. **Path Traversal, Template ID, & `unsafe` FFI Null Guards:** Added `sanitize_download_filename` (100 MiB download cap), strict `[A-Za-z0-9_-]` `is_safe_template_id`, macOS system settings pane allowlists, null-pointer guards in CoreAudio callbacks (`system_detector.rs`, `device_monitor.rs`), and documented `// SAFETY:` invariants across all `17` compiled `unsafe` blocks.
6. **GitHub Actions & Release Integrity Hardening:** Pinned external actions across all `11` workflows to 40-character commit SHAs, restricted job `permissions`, added Linux Full RELRO flags (`-Wl,-z,relro,-z,now`), added keyless OIDC Sigstore Cosign signing + tag verification to `release.yml`, and configured strict CSP/XCTO/XFO/HSTS headers locally in `minomeet-website/vercel.json`.

---

## 3. Automated Security Verification & Audit Findings

- **Dynamic Security & Fuzz Suite (`cargo test --locked -p minomeet --test security_fuzz`):** Verifies live TLS 1.1 rejection, untrusted self-signed certificate rejection with **0 payload bytes leaked**, cross-origin redirect blocking, filename/folder/template path traversal blocking, and malformed archive/media bounds.
- **Static Analysis & Secret Scanning (`.github/workflows/security.yml`):** Daily + PR scans via `cargo audit`, `pnpm audit`, pinned **OSV-Scanner `v2.7.1`**, Semgrep CE, `clippy`, `eslint`, ShellCheck, and Gitleaks (`0` exposed secrets in tracked files; `.env` remains untracked).
- **Dependency Audit Baseline (Disclosed in [`docs/DEPENDENCY_SECURITY.md`](DEPENDENCY_SECURITY.md)):**
  - `cargo audit`: **`22` advisories** (`zip`, `quick-xml`, `rkyv`, `h2`, `libsqlite3-sys`, `rsa`, `url`, `ringbuf`, `glib`, `atty`), largely transitive constraints from Tauri `2.6.2`, `sqlx 0.8`, `reqwest 0.11`, and `ort 2.0.0-rc.10` where untrusted network deserialization/XML feeds are not exposed; tracked for upstream Q3 bumps on [`ROADMAP.md`](../ROADMAP.md).
  - `pnpm audit`: **`42` advisories** concentrated in dev/build tooling (`eslint`, `@tauri-apps/cli`, `postcss`, `@babel/core`) rather than packaged static `frontend/out` WebView execution.
- **Website Header Gap (Pending Deploy):** Configured locally in `minomeet-website/vercel.json` (`536/536` `npm run check`), pending Vercel deploy to flip `hardened_site` to `Met`.

---

## 4. Residual Risks & Ongoing Review Schedule

1. **Historical Unsigned Release Tags (`v0.1.18`–`v0.1.30`) & Unsigned Windows Binaries:** Next release will enforce GPG-signed `git tag -s`; Windows Authenticode remains unsigned without commercial EV certificates (`SHA256SUMS.txt` + Cosign OIDC + SLSA provenance mitigate tampering).
2. **Single Maintainer / Branch Protection Pending:** Single maintainer (`@shareefmx`), zero independent PR reviews to date, and GitHub branch protection not yet enabled cleanly limit independent review enforcement.
3. **Ongoing Cadence:** Every security-sensitive PR undergoes the checklist in [`docs/CODE_REVIEW.md`](CODE_REVIEW.md); dependency scans run daily in CI; a full manual architecture & threat-model review ([`docs/THREAT_MODEL.md`](THREAT_MODEL.md), [`docs/SECURITY_ASSURANCE_CASE.md`](SECURITY_ASSURANCE_CASE.md)) runs before every minor release (`>= quarterly`), with an independent external security review welcomed whenever community maintainers/funding allow.
