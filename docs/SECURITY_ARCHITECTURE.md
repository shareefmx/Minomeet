# Security Architecture

This document summarizes Minomeet AI's runtime trust zones, secure design controls, capability scoping, and IPC hardening boundaries.

## Architecture & Trust Boundaries

1. **WebView Layer (`frontend/src/`)**
   - Next.js static export (`frontend/out`) executed inside Tauri v2 WebView with `withGlobalTauri` disabled (`false`).
   - Communicates with Rust native services via `@tauri-apps/api/core` (`invoke`) and `@tauri-apps/api/event` (`listen`).
   - CSP configured in [`frontend/src-tauri/tauri.conf.json`](../frontend/src-tauri/tauri.conf.json):
     - `default-src 'self'`, `object-src 'none'`, `base-uri 'self'`, `frame-ancestors 'none'`.
     - `connect-src` restricts outbound HTTP solely to `localhost`/`127.0.0.1` (Ollama / dev server) and requires `https:` for external cloud providers/webhooks (wildcard `http:` removed).
   - Capabilities in `tauri.conf.json` follow **least privilege**: sweeping `fs:read-all`, `fs:write-all`, `fs:allow-read-file`, and download wildcards were removed in favor of `"fs:default"` + explicit `$APPDATA/*` scope; no `tauri-plugin-shell` plugin is exposed to the WebView.
   - External URLs pass through `validateSafeExternalUrl` (`https:` only) before calling Rust `open_external_url` (re-verified in [`src/api/api.rs`](../frontend/src-tauri/src/api/api.rs)).
   - Custom LLM endpoints pass through `validateClientEndpointUrl` in [`frontend/src/services/api.ts`](../frontend/src/services/api.ts) and backend `validate_network_endpoint_url` before requests are dispatched.
   - Print/Word/preview HTML rendering escapes text fields via `escapeHtml` and validates colors via strict hex regex `sanitizeHexColor` in [`src/utils/momDocumentRenderer.ts`](../frontend/src/utils/momDocumentRenderer.ts).

2. **Native Core (`frontend/src-tauri/src/`)**
   - Manages local SQLite persistence (`sqlx::query(...).bind(...)`), native audio capture (`cpal`), local transcription (`whisper-rs`, `ort`), bundled sidecars (`llama-helper`, `ffmpeg`), and PKCE OAuth (`calendar/`).
   - **Backend Validation & Mediation:**
     - `audio/meeting_folders.rs`: `normalize_relative_folder_path` & `resolve_contained_folder_abs` reject traversal (`..`), symlinks, multi-segment escapes, and control characters.
     - `lib.rs`: `validate_media_read_path` (`read_audio_file`), `validate_transcript_save_path` (`save_transcript`), and `sanitize_download_filename` (`save_file_to_downloads`, 100 MiB cap, rejects `/`, `\`, `.`, `..`, NUL/CRLF, and empty names).
     - `summary/templates/loader.rs`: `is_safe_template_id` restricts custom and bundled template IDs strictly to `[A-Za-z0-9_-]` cleanly before path joins.
     - `audio/incremental_saver.rs`: `resolve_safe_checkpoints_dir` rejects empty paths, filesystem roots, symlinks, and traversal; FFmpeg concat lists quote-escape paths without shell invocation.
     - `audio/storage.rs`: `validate_mailto_url` rejects `\r`/`\n`/`\0` injection; `validate_webmail_url` allowlists `https://` on `mail.google.com`, `outlook.office.com`, and `outlook.live.com`.
     - `calendar/oauth.rs`: Loopback OAuth listener enforces PKCE (`S256`), 24-byte `state` validation, bounded header framing, and HTML-escaped error responses.
     - `utils.rs`: `validate_network_endpoint_url` rejects credentials in URLs, cloud metadata (`169.254.*`, `metadata.google.internal`), `0.0.0.0`/`::`/`fe80:`, and remote cleartext `http://`; `open_system_settings` restricts macOS preference panes to an explicit allowlist.
     - `reset.rs`: `is_safe_recordings_dir` protects OS roots, home directories, and system folders during reset.

3. **Credential Protection**
   - **Cross-platform OS Credential Storage (`summary/keychain.rs`):** macOS uses `/usr/bin/security -i` over `stdin`; Windows uses Windows Credential Manager (`keyring` `windows-native`); Linux uses Secret Service (`keyring` `sync-secret-service`).
   - `SettingsRepository` (`database/repositories/setting.rs`) routes AI provider keys, transcription provider keys, and custom OpenAI API keys through OS credential storage and scrubs legacy plaintext SQLite values once migrated.
   - `stripApiKeysFromSettings` (`frontend/src/services/api.ts`) removes `apiKey` fields across all Tauri `localStorage` settings writes (including live-timing updates) and JSON backup exports.
   - Gemini authentication sends keys via `x-goog-api-key` headers rather than `?key=` query strings.

See [docs/THREAT_MODEL.md](THREAT_MODEL.md), [docs/SECURITY_ASSURANCE_CASE.md](SECURITY_ASSURANCE_CASE.md), and [SECURITY.md](../SECURITY.md).
