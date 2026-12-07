# Threat Model — Minomeet AI

**Scope:** Minomeet AI Desktop Application (`0.1.30`, macOS / Windows / Linux) and Static Companion Website (`www.minomeet.in`).  
**Methodology:** STRIDE + Explicit Trust Boundaries & Assets.  
**Related Documents:** [SECURITY.md](../SECURITY.md), [docs/SECURITY_ARCHITECTURE.md](SECURITY_ARCHITECTURE.md), [docs/SECURITY_ASSURANCE_CASE.md](SECURITY_ASSURANCE_CASE.md), [docs/CRYPTOGRAPHY.md](CRYPTOGRAPHY.md).

---

## 1. Security & Privacy Objectives

1. **Data Confidentiality on Device:** Protect meeting audio, transcripts, MOM summaries, OAuth tokens, and optional cloud AI API keys stored locally from accidental leakage or unauthorized cross-component access.
2. **Explicit Network Consent & Transport Safety:** Zero background telemetry; enforce HTTPS (TLS >= 1.2) for remote connections while permitting cleartext HTTP strictly on loopback for local Ollama/dev servers.
3. **Filesystem & IPC Containment:** Prevent untrusted filenames, template IDs, transcripts, calendar payloads, or WebView inputs from traversing outside managed folders, injecting HTML/scripts, or reaching cloud metadata IPs (SSRF).
4. **Build, Dependency & Release Integrity:** Protect users against tampered downloads or compromised CI pipelines via immutable SHA-pinned GitHub Actions, SBOMs, Minisign, keyless Sigstore Cosign, SLSA provenance, `cargo-audit`, and `osv-scanner`.

---

## 2. Trust Boundaries & Data-Flow Architecture

```mermaid
flowchart LR
  UI["React / Next.js WebView (CSP: default-src 'self', fs:default)"]
  IPC["Tauri v2 IPC Boundary (tauri::invoke + Rust validators)"]
  OS["OS Credential Store (Keychain / Cred Manager / Secret Service)"]
  DB["Local Storage ($APPDATA SQLite + MMENC v2 AES-256-GCM Tokens)"]
  NET["Hardened HTTP Clients (TLS >= 1.2, HTTPS remote / loopback Ollama)"]
  CI["CI / Release Pipeline (SHA-pinned Actions, Cosign OIDC, Minisign, Offline GPG)"]

  UI <-->|"Validated JSON args"| IPC
  IPC <-->|"stdin / keyring API"| OS
  IPC <-->|"Parameterized sqlx / Safe paths"| DB
  IPC -->|"Strict URL + TLS check"| NET
  CI -->|"Signed Checksums + Provenance"| UI
```

---

## 3. Protected Assets

| Asset | Sensitivity | Storage & Protection |
|---|---|---|
| Raw meeting audio & WAV/MP3 recordings | High | User-configured directory (`meeting_folders.rs` containment checks) |
| Transcripts, MOM notes, templates, titles | High | Local SQLite (`sqlx` parameterized queries, `meeting_minutes.sqlite`) |
| Google & Microsoft OAuth tokens | Critical | Versioned `MMENC` v2 AES-256-GCM encrypted file (`calendar_tokens.enc`) or OS Keychain |
| Cloud LLM & STT API keys | Critical | Cross-platform OS credential store (`summary/keychain.rs`); stripped from Tauri `localStorage` & backups (`stripApiKeysFromSettings`), scrubbed from SQLite once migrated |
| Signing keys & release checksums | Critical | Offline maintainer GPG key (`scripts/sign-release-offline.sh`), OIDC keyless Cosign, Tauri updater private key in CI Release secrets |
| GGUF / Whisper / Parakeet weights | High Integrity | Managed `$APPDATA` model directories; FFmpeg sidecars SHA-256 verified |

---

## 4. Threat Actors

1. **Malicious / Untrusted Content Attacker:** Untrusted filenames, calendar event payloads, media files, or spoken prompt-injection strings seeking XSS, HTML injection, path traversal, or parser crashes.
2. **Network / Malicious Endpoint Attacker:** Hostile webhook/custom-LLM URLs, SSRF targets, HTTPS-to-HTTP downgrades, untrusted TLS certificates, or DNS/redirect tampering.
3. **Co-Resident / Forensic Reader:** Unprivileged local readers inspecting `localStorage`, JSON backups, SQLite columns, or `ps aux` command arguments.
4. **Supply-Chain Attacker:** Compromised transitive dependencies or unpinned GitHub Actions workflow actions.

*(Explicitly out of scope for desktop client software: an adversary who already possesses root/Administrator OS privileges on the user's host.)*

---

## 5. STRIDE Threat Analysis & Controls

| Category | Threat Scenario | Implemented Control | Residual Risk |
|---|---|---|---|
| **Spoofing** | CSRF or code substitution on local OAuth loopback listener | `calendar/oauth.rs` enforces PKCE (`S256`), 24-byte `OsRng` `state`, single-callback termination, loopback-only bind (`127.0.0.1` / `[::1]`). | Requires user browser consent completion. |
| **Tampering** | Path traversal (`../`, `..\`), symlink escape, or oversized download payloads | `normalize_relative_folder_path`, `resolve_contained_folder_abs`, `sanitize_download_filename` (100 MiB cap), `is_safe_template_id`, `validate_media_read_path`, `validate_transcript_save_path`, `is_safe_recordings_dir`. | `read_audio_file` / `save_transcript` still accept user-selected paths outside `$APPDATA` with strict extension allowlists. |
| **Tampering / XSS** | Script injection in print previews, Word exports, or OAuth HTML pages | `escapeHtml` + `sanitizeHexColor` (`momDocumentRenderer.ts`), `html_escape` (`calendar/oauth.rs`), `object-src 'none'`, `frame-ancestors 'none'`. | WebView `style-src` keeps `'unsafe-inline'` for React/Tailwind styles. |
| **Repudiation / Supply Chain** | Forged artifacts or unpinned workflow dependencies | DCO commits (`dco.yml`), 100% 40-char SHA-pinned GitHub Actions across all workflows, `cargo-audit`, `pnpm audit`, OSV-Scanner `v2.7.1`, Minisign, keyless Sigstore Cosign, SLSA provenance, offline GPG script. | Historical tags `v0.1.18`–`v0.1.30` are unsigned; Windows installers & macOS ad-hoc builds remain non-EV / unnotarized. |
| **Information Disclosure** | Secret leaks via `ps aux`, URL query params, SQLite, or `localStorage` | macOS `security -i` stdin; Windows/Linux `keyring`; SQLite secret columns nulled when Keychain succeeds; `stripApiKeysFromSettings` applied on all `localStorage` writes; Gemini `x-goog-api-key` header; `url_origin_for_log` scrubbing. | SQLite meeting notes, recordings, and `calendar.key` (when OS Keychain is opted out) remain OS user-file protected; full-disk encryption recommended. |
| **SSRF / Downgrade** | Cloud metadata probing (`169.254.169.254`) or remote cleartext HTTP credential leaks | `validate_network_endpoint_url` & `validateClientEndpointUrl` enforce HTTPS for remote hosts (`http://` loopback-only), block metadata/unspecified/embedded-creds; `build_hardened_http_client` enforces TLS >= 1.2 and stops `https -> http` or cross-host redirects; `@odata.nextLink` locked to `https://graph.microsoft.com`. | Headless Linux environments without D-Bus Secret Service fall back or error transparently rather than silently exposing keys remotely. |
| **Denial of Service** | Memory exhaustion or OOM via unbounded imports/logs/headers | `bounded_log_line` caps logs at 4,096 chars; `save_file_to_downloads` caps payloads at 100 MiB; HTTP headers framed in `oauth.rs`; `read_audio_file` checks file sizes before reading. | Large local GGUF/Whisper inference stays bounded by host RAM/VRAM. |
| **Elevation of Privilege** | Over-broad WebView filesystem/shell access or unsafe dylib loading | Removed `fs:read-all`, `fs:write-all`, and `fs:scope-download` from `tauri.conf.json`; no `tauri-plugin-shell`; `scripts/check-dylibs.sh` rejects non-portable rpaths; null-checked CoreAudio `unsafe` FFI callbacks. | `macOSPrivateApi` remains enabled for frameless tray/titlebar UX. |
