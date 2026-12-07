# Network Communication Inventory & Policy (`crypto_used_network`)

Minomeet AI collects **zero background telemetry**. External network communication happens only when explicitly triggered by user configuration or action.

---

## 1. Complete Endpoint Inventory

| Purpose | Destination / Scheme | Authentication | Validation & Policy |
|---|---|---|---|
| **Cloud AI Summarization & Chat** | `https://api.openai.com`, `https://api.anthropic.com`, `https://generativelanguage.googleapis.com`, `https://api.groq.com`, `https://openrouter.ai` | `Authorization: Bearer` / `x-api-key` / `x-goog-api-key` headers | Strict `https://`, TLS >= 1.2 enforced (`build_hardened_http_client`), no URL query keys. |
| **Custom OpenAI-Compatible AI** | User-configured URL (`https://` remote or `http://localhost` / `127.0.0.1` loopback) | Optional `Authorization: Bearer` | Validated by `validate_network_endpoint_url` (Rust) and `validateClientEndpointUrl` (TS): blocks cloud metadata (`169.254.*`, `metadata.google.internal`), `0.0.0.0`, `fe80:`, embedded credentials, and remote cleartext `http://`. |
| **Local AI (Ollama / Companion)** | Default `http://127.0.0.1:11434` / `http://localhost:11434` / `http://localhost:5167` | None / local session | **Documented Local Loopback Exception:** HTTP allowed strictly on loopback (`localhost`, `127.0.0.1`, `::1`) because local Ollama daemons bind loopback HTTP without TLS. Remote custom URLs require `https://`. |
| **Calendar OAuth & Sync** | `https://accounts.google.com`, `https://oauth2.googleapis.com`, `https://www.googleapis.com`, `https://login.microsoftonline.com`, `https://graph.microsoft.com` | PKCE (`S256`) + `Authorization: Bearer` | HTTPS-only, TLS >= 1.2; Microsoft Graph pagination links validated strictly against `https://graph.microsoft.com` (`validate_microsoft_graph_next_link`); OAuth callback listens solely on `127.0.0.1` / `[::1]`. |
| **Application Updates** | `https://github.com/shareefmx/Minomeet/releases/latest/download/latest.json`, `https://api.github.com` | None | HTTPS-only + Minisign (`.sig`) cryptographic verification via `tauri-plugin-updater`. |
| **Model & FFmpeg Downloads** | `https://huggingface.co/...`, `https://github.com/BtbN/FFmpeg-Builds/...`, `https://evermeet.cx/...` | None | HTTPS-only; FFmpeg downloads verified against pinned SHA-256 checksums (`scripts/fetch-ffmpeg.mjs`, `audio/ffmpeg.rs`). |
| **Action Item Webhooks & External Links** | User-configured webhook URL / user-clicked external docs (`https://www.minomeet.in`, `https://github.com/shareefmx/Minomeet`, Google/Microsoft webmail) | Optional user headers | Webhooks enforce HTTPS remote / HTTP loopback + SSRF metadata block (`ActionItemSyncModal.tsx`); external links enforce `https:` (`validateSafeExternalUrl`, `open_external_url`, `validate_webmail_url`). |

---

## 2. Redirect & Downgrade Defenses

- Centralized `build_hardened_http_client` ([`frontend/src-tauri/src/utils.rs`](../frontend/src-tauri/src/utils.rs)) disables automatic `Referer` headers, caps redirects at 5 hops, and rejects **any HTTPS-to-HTTP downgrade** or cross-host redirect so bearer tokens and API keys are never forwarded to unrelated origins.
- WebView CSP (`frontend/src-tauri/tauri.conf.json`) restricts `connect-src` HTTP solely to loopback (`localhost:*`, `127.0.0.1:*`), permitting external requests only over `https:`.
