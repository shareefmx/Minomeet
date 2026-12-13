# Credential Storage & Agility (`crypto_credential_agility`)

Minomeet AI separates sensitive credentials (AI provider API keys, transcription provider keys, OAuth access/refresh tokens, and release signing keys) from application configuration, meeting databases, WebView `localStorage`, and logs.

---

## 1. Credential Storage Architecture

| Credential Type | Primary Storage Mechanism | Legacy Migration & Separation |
|---|---|---|
| **AI Provider API Keys** (OpenAI, Claude, Gemini, Groq, OpenRouter, Custom OpenAI) | **macOS Keychain** (`security -i` over `stdin`), **Windows Credential Manager** (`keyring` `windows-native`), **Linux Secret Service** (`keyring` `sync-secret-service`) via [`summary/keychain.rs`](../frontend/src-tauri/src/summary/keychain.rs) | Keys are scrubbed (`= NULL` / `api_key: None`) from SQLite (`database/repositories/setting.rs`) once stored in OS credential storage; `stripApiKeysFromSettings` strips `apiKey` from Tauri `localStorage` and JSON backups ([`frontend/src/services/api.ts`](../frontend/src/services/api.ts)). |
| **Speech-to-Text API Keys** (`deepgram`, `elevenLabs`, `groq`, `openai`, `localWhisper`) | OS credential storage under `minomeet.transcript.<provider>` ([`summary/keychain.rs`](../frontend/src-tauri/src/summary/keychain.rs)) | Reads check OS credential storage first, automatically migrate legacy `transcript_settings` columns, and clear SQLite plaintext copies. |
| **Google & Microsoft OAuth Tokens** | Encrypted file store (`calendar_tokens.enc`, `MMENC` v2 AES-256-GCM) with optional OS Keychain (`minomeet-calendar`, `USE_SYSTEM_KEYCHAIN`) ([`calendar/token_store.rs`](../frontend/src-tauri/src/calendar/token_store.rs)) | Never stored in SQLite (`calendar_accounts` stores metadata/status only); supports atomic updates, proactive refresh, and key rotation (`rotate_encryption_key()`). |
| **Desktop OAuth Client Configuration** | Build-time OAuth values (`MINOMEET_GOOGLE_CLIENT_ID`, optional `MINOMEET_GOOGLE_CLIENT_SECRET`, and Microsoft client ID); Google desktop sign-in uses RFC 7636 PKCE (`S256`) | Google Desktop clients are public clients and cannot keep their generated client secret confidential. Minomeet sends the matching Desktop secret only when configured, alongside PKCE and per-session loopback `state`. Values stay out of source control and are supplied through local `.env` or GitHub Actions secrets; never use a Web application's secret in the desktop app. |
| **Updater / Release Signing Keys** | Kept off repository & public downloads: offline Maintainer GPG keys ([`scripts/sign-release-offline.sh`](../scripts/sign-release-offline.sh)), keyless Sigstore OIDC (`id-token: write`), and GitHub Environment/Release Secrets (`TAURI_SIGNING_PRIVATE_KEY`) | Public key embedded cleanly in `tauri.conf.json`; private signing keys are never committed or shipped inside binaries. |

---

## 2. Credential Lifecycle & Agility

- **Add / Update / Replace / Remove:** `set_key`, `set_transcript_key`, `SettingsRepository::save_api_key`, and `SettingsRepository::delete_api_key` (including `gemini`) allow immediate credential replacement, deletion, or provider switching at runtime without recompilation.
- **No Plaintext Logging:** Logs redact tokens and secrets (`auth_present=true/false`, `url_origin_for_log` strips `?query`), Gemini API health checks authenticate via `x-goog-api-key` headers rather than `?key=` URL query strings, and macOS Keychain writes pipe passwords over `stdin` rather than process argv.
- **Expired / Revoked Tokens:** `calendar/commands.rs` refreshes expiring tokens automatically (`PROACTIVE_REFRESH_THRESHOLD_SECS = 300`), marks revoked `invalid_grant` sessions `reconnect_needed` without destroying user data, and preserves sessions across transient network failures.
