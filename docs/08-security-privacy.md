# 08. Security and privacy

## Trust boundaries

```mermaid
%% Title: Security and data boundaries
%% Caption: The webview calls privileged native commands; user data stays in local stores unless a configured provider, calendar, or webhook flow sends it out.
flowchart LR
  Webview[React UI in Tauri webview] -->|invoke / events| Native[Rust Tauri process]
  Native -->|read/write| Local[(SQLite, recordings, models, Tauri Store)]
  Native -->|audio permissions| OS[Operating system audio APIs]
  Native -->|configured prompt and transcript| LLM[Selected LLM provider]
  Native -->|OAuth and calendar requests| Calendar[Google or Microsoft]
  Webview -->|action item POST after user action| Hook[Configured webhook URL]
  Native -. optional compile-time URL .-> Doodle[Seasonal icon host]
  Native -. updater check .-> GitHub[GitHub releases API]
```

## Local data and outbound calls

| Data/action | Destination and trigger |
|---|---|
| Recording audio and live transcript | Local audio capture, model engine, and recording/SQLite stores. Cloud transcription is not the default engine in `config.rs`; transcript provider configuration can choose cloud services. |
| Summary, Ask Meetings, transcript enhancement, follow-up draft | Selected LLM endpoint when a cloud provider is configured; built-in model or local Ollama uses local inference. Request content includes transcript/context needed for the task. |
| Calendar sign-in and event refresh | Google OAuth/API hosts or Microsoft identity/Graph hosts after user connects an account and refreshes calendar data. Calendar event details are cached locally. |
| Model downloads | Hugging Face hosts when a model is downloaded. Ollama model operations contact the configured local Ollama endpoint or its configured cloud endpoint. |
| Action-item sync | Arbitrary user-supplied HTTPS URL (HTTP accepted only for localhost), after the user sends the action-item payload. Example integrations in the UI include Slack and Make. |
| Update check | GitHub latest-release API/manifest when update checking runs. |
| Seasonal sidebar image | Optional build-time `MINOMEET_DOODLE_URL`; code requests it only if the value is an HTTPS URL. |
| Analytics | The current Rust analytics client stores session state/logs events; inspected `analytics.rs` has no HTTP transport. External analytics delivery is **Not verified** beyond that implementation. |

Runtime hosts visible in source include `api.openai.com`, `api.anthropic.com`, `generativelanguage.googleapis.com`, `api.groq.com`, `openrouter.ai`, `localhost:11434`, `huggingface.co`, `accounts.google.com`, `oauth2.googleapis.com`, `openidconnect.googleapis.com`, `www.googleapis.com`, `login.microsoftonline.com`, `graph.microsoft.com`, GitHub release hosts, and arbitrary custom provider/webhook hosts. Event join URLs may also point to Meet, Teams, Zoom, or Webex. The exact host for the seasonal icon is **Not verified** because the compile-time value is not in source.

## Secret handling

AI keys are written to macOS Keychain by `summary/keychain.rs`; the frontend receives masked key status. The helper returns unsupported on non-macOS platforms. Legacy SQLite key columns and older API code remain, so not every provider path is guaranteed to use only Keychain. Calendar tokens use AES-256-GCM file storage by default, with the key file stored next to the encrypted data and Unix permissions set to 0600; an OS keychain backend can be enabled. No API key or token value is reproduced in these docs.

## Tauri permissions and CSP

The `main` capability grants filesystem default/read/write scopes, `fs:read-all`, `fs:write-all`, app/download read/write, path, event, window, menu, tray, Store, notification, updater, and process permissions. Asset protocol scope includes `$APPDATA/doodle/*` and filesystem scope includes `$APPDATA/*`. The security policy allows broad `connect-src` entries including `https:` and `http:` in addition to named providers and localhost. This broad policy increases the webview's permitted connection surface and deserves review.

Runtime permission flows request/check microphone access and macOS screen/system-audio capture permissions. Tauri config uses `macOSPrivateApi`; macOS entitlements are referenced from `entitlements.plist`. Exact OS prompt behavior was not runtime-tested.

## Risks and limitations

Recordings, database, and model weights are not shown as encrypted in the inspected code. A calendar token encryption key is colocated with the ciphertext. AI keys have legacy database fields and a macOS-only secure-store helper. The backup JSON exports settings and meeting data; credential inclusion in every configuration combination is **Not verified**. The Settings screen contains a strong local-storage privacy claim, while cloud provider and webhook paths intentionally send user-selected content off-device. See [limitations](11-known-issues-and-limitations.md).
