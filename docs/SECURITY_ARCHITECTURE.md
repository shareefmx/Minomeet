# Security Architecture

This document summarizes Minomeet AI's runtime boundaries, trust zones, IPC surface, and security hardening controls.

## Architecture & Trust Boundaries

1. **WebView Layer (`frontend/src/`)**
   - Next.js static export (`frontend/out`) executed inside Tauri v2 WebView.
   - Communicates with Rust native services via `@tauri-apps/api/core` (`invoke`) and `@tauri-apps/api/event` (`listen`).
   - CSP configured in `frontend/src-tauri/tauri.conf.json` (`default-src 'self'`). Note: `connect-src` includes `https:` / `http:` solely to support user-configured custom LLM endpoints, Ollama servers, and user-initiated action-item webhooks from the UI.
   - External links pass through `validateSafeExternalUrl` (`https:` only) before calling `open_external_url` (which enforces `https:` + valid host in Rust `src/api/api.rs`).
   - Print/Word/preview HTML rendering uses `escapeHtml` across text fields and `sanitizeHexColor` (`/^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/`) in `src/utils/momDocumentRenderer.ts`.

2. **Native Core (`frontend/src-tauri/src/`)**
   - Manages local SQLite persistence (`database/manager.rs`, `sqlx` parameterized queries), dual audio capture (`cpal`, Core Audio / WASAPI / PulseAudio), local transcription (`whisper-rs`, `ort`/Parakeet), bundled sidecar execution (`llama-helper`, `ffmpeg`), and OAuth/calendar sync (`calendar/`).
   - Filesystem & path hardening:
     - `audio/meeting_folders.rs`: `normalize_relative_folder_path` & `resolve_contained_folder_abs` reject traversal (`..`), symlinks, multi-segment escapes, and control characters (`\0`, `\r`, `\n`).
     - `lib.rs`: `validate_media_read_path` (`read_audio_file`) and `validate_transcript_save_path` (`save_transcript`) block parent traversal (`..`), verify regular files, restrict allowed extensions, and cap media reads at 2 GiB.
     - `audio/incremental_saver.rs`: `resolve_safe_checkpoints_dir` rejects empty paths, filesystem roots, symlinks, and traversal; FFmpeg concat file paths escape single quotes.
     - `audio/storage.rs`: `validate_mailto_url` rejects control characters (`\r`, `\n`, `\0`) and enforces `mailto:` parsing; `validate_webmail_url` restricts webmail handoffs strictly to `https://` on `mail.google.com`, `outlook.office.com`, and `outlook.live.com`.
     - `calendar/oauth.rs`: Loopback OAuth listener enforces PKCE (`S256`), 24-byte random state checks, bounded header framing, and HTML-escaped error responses.
     - `api/api.rs`: `validate_custom_endpoint_url` rejects non-HTTP(S) schemes and cloud metadata/unspecified addresses (`169.254.169.254`, `169.254.*`, `metadata.google.internal`, `0.0.0.0`).
     - `reset.rs`: `is_safe_recordings_dir` protects OS roots, home directories, and system folders during clean reset.

3. **Credential Protection**
   - macOS Keychain writes (`src/summary/keychain.rs`) pass secrets via `/usr/bin/security -i` over `stdin` rather than CLI argv.
   - `stripApiKeysFromSettings` (`frontend/src/services/api.ts`) removes `apiKey` fields before writing settings into `localStorage` under Tauri and before generating JSON backup exports.
   - Google Gemini requests authenticate using the `x-goog-api-key` HTTP header rather than `?key=` query parameters.

See [docs/08-security-privacy.md](08-security-privacy.md) and [SECURITY.md](../SECURITY.md) for trust boundary diagrams and vulnerability reporting.
