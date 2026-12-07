# Privacy Architecture

Minomeet AI is built around local ownership of meeting audio, transcripts, and structured minutes.

## Local-First Defaults vs. Optional Network Connections

- **What Stays Local by Default:**
  - Dual-channel live audio capture (`cpal` / OS audio loopback) without joining meetings as a bot.
  - Imported audio/video extraction (`ffmpeg` sidecar) and offline transcription (`Parakeet` ONNX Runtime / `Whisper` GGML).
  - Local SQLite database (`meeting_minutes.sqlite`) and built-in local LLM summarization/Q&A (`qwen3.5` / `gemma3` via `llama-helper`).
- **When Outbound Requests Occur (Explicitly User-Configured or Initiated):**
  - Selecting a cloud AI provider (`OpenAI`, `Anthropic Claude`, `Google Gemini`, `Groq`, `OpenRouter`, or a remote `Custom OpenAI-Compatible` server) sends only the selected transcript/prompt context to that chosen provider.
  - Downloading speech/LLM weights downloads verified model files from Hugging Face.
  - Connecting **Google Calendar** (`calendar.readonly` primary calendar scope) or **Microsoft Outlook** runs local PKCE OAuth over loopback and fetches calendar events locally; calendar data is **never** sent to AI providers.
  - Clicking **Send** in **Action Item Sync** posts selected action items to the HTTPS webhook URL configured by the user.
  - Updater checks query GitHub Releases (`latest.json`).

## Deletion, Reset & Secret Isolation

- Deleting a meeting deletes associated SQLite meeting data and managed folder contents cleanly.
- **Settings → General → Reset Application, Cache & Installed Models** (`frontend/src-tauri/src/reset.rs`) wipes SQLite databases, Tauri stores, cached files, Keychain AI credentials, calendar tokens, and downloaded models (with optional toggle for raw audio recordings), restarting into Onboarding Step 1.
- Plaintext API keys are stripped before writing settings caches to `localStorage` under Tauri and before generating JSON backup files (`stripApiKeysFromSettings`).

For legal/policy terms, see [PRIVACY_POLICY.md](../PRIVACY_POLICY.md) and [docs/08-security-privacy.md](08-security-privacy.md).
