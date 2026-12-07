# Comprehensive Input Validation (`input_validation`)

Minomeet AI enforces allowlist validation, canonical containment, schema typing, bounds checking, and safe output encoding at backend Rust boundaries (`frontend/src-tauri/src/`) alongside client-side validation (`frontend/src/`). Frontend checks are never treated as sufficient without backend enforcement.

---

## 1. Validation Controls by Input Source

| Untrusted Input Source | Control & Validation Mechanism | Primary Code Location |
|---|---|---|
| **Meeting Folder Names** | Rejects empty strings, `.` / `..`, `/` / `\`, `\0`/`\r`/`\n`, symlinks, and escapes outside `recordings_root` via canonical prefix verification | `frontend/src-tauri/src/audio/meeting_folders.rs` (`normalize_relative_folder_path`, `resolve_contained_folder_abs`) |
| **Export / Download Filenames & Payloads** | Rejects path separators (`/`, `\`), `.` / `..`, empty names, NUL/CRLF, and files > `100 MiB`; bounds duplicate suffixes cleanly | `frontend/src-tauri/src/lib.rs` (`sanitize_download_filename`, `save_file_to_downloads`) |
| **Audio/Video Imports & Reads** | Strict extension allowlists (`ALLOWED_MEDIA_EXTENSIONS`, `AUDIO_EXTENSIONS`), regular-file check, traversal rejection (`..`), max size bounds (`2 GiB` / `20 GiB`) | `frontend/src-tauri/src/lib.rs` (`validate_media_read_path`), `src/audio/import.rs` |
| **Summary Template IDs** | Allowlist characters `[A-Za-z0-9_-]`, max 128 chars, rejects `..`, `/`, `\` before file joins | `frontend/src-tauri/src/summary/templates/loader.rs` (`is_safe_template_id`, `normalize_template_id`) |
| **SQLite Queries & Search** | Parameterized SQL bindings (`sqlx::query(...).bind(...)`); dynamic column names strictly via static `match` allowlists | `frontend/src-tauri/src/database/repositories/*.rs` |
| **Custom LLM & Webhook URLs** | Strict `http`/`https` parsing, blocks credentials in URLs, cloud metadata (`169.254.*`, `metadata.google.internal`, `100.100.100.200`), `0.0.0.0`, `::`, `fe80:`, and remote cleartext `http://` | `frontend/src-tauri/src/utils.rs` (`validate_network_endpoint_url`), `frontend/src/services/api.ts`, `ActionItemSyncModal.tsx` |
| **External Links & Email (`mailto:` / Webmail)** | External links require `https:` + host; `mailto:` rejects CRLF/NUL; webmail allowlists `https://` on `mail.google.com`, `outlook.office.com`, `outlook.live.com` | `frontend/src-tauri/src/api/api.rs` (`open_external_url`), `src/audio/storage.rs` |
| **OAuth Loopback Callbacks & Microsoft Pagination** | Fixed-size HTTP header framing, RFC 7636 PKCE, 24-byte `state` match, HTML-escaped errors; `@odata.nextLink` locked to `https://graph.microsoft.com/` | `frontend/src-tauri/src/calendar/oauth.rs`, `src/utils.rs` (`validate_microsoft_graph_next_link`) |
| **AI-Generated Text, Transcripts & Exports** | LLM reasoning stripped (`clean_llm_markdown_detailed`); enhanced transcript length/numeric bounds checked; HTML/print exports escape text & validate hex CSS colors; outputs are never evaluated as code (`eval` unused) | `summary/processor.rs`, `summary/transcript_enhance.rs`, `frontend/src/utils/momDocumentRenderer.ts` |
| **macOS System Settings IPC** | Preference pane string validated against an explicit static allowlist (`Privacy_Microphone`, `Privacy_ScreenCapture`, etc.) | `frontend/src-tauri/src/utils.rs` (`open_system_settings`) |
| **Reset Directory Target** | Blocks `/`, empty paths, `$HOME`, and standard OS folders (`Desktop`, `Documents`, `Downloads`, etc.) | `frontend/src-tauri/src/reset.rs` (`is_safe_recordings_dir`) |

Automated negative & fuzz-boundary tests verifying these controls live in [`frontend/src-tauri/tests/security_fuzz.rs`](../frontend/src-tauri/tests/security_fuzz.rs) and [`frontend/tests/lib/security-and-workflows.test.ts`](../frontend/tests/lib/security-and-workflows.test.ts).
