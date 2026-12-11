# Architecture Overview

**Version Context:** Minomeet AI `0.1.31` (Desktop Application & Companion Web Ecosystem)

Minomeet AI is a privacy-first, local-first desktop meeting assistant built with **Tauri v2**, a **Rust** native backend (`frontend/src-tauri`), a statically exported **Next.js + React + TypeScript** frontend (`frontend/src`), bundled inference and media sidecars (`llama-helper` and `ffmpeg`), and local storage (`SQLite` + Tauri Store).

For deep module-by-module source inventories and exact IPC schemas, pair this guide with [docs/03-system-architecture.md](03-system-architecture.md), [docs/04-data-and-storage.md](04-data-and-storage.md), [docs/05-tauri-commands-and-events.md](05-tauri-commands-and-events.md), and the [Architecture Decision Records](adr/).

---

## 1. High-Level System Architecture

```mermaid
flowchart TB
  User[Meeting User] --> UI["Next.js / React WebView UI (frontend/src)"]
  UI <-->|"Tauri v2 IPC (invoke / listen)"| Core["Rust Core Library (app_lib / frontend/src-tauri)"]

  subgraph LocalRuntime["On-Device Execution & Storage"]
    Core --> Audio["Audio Capture & Mixing (CPAL / Core Audio / WASAPI / PulseAudio)"]
    Core --> STT["Local STT (Parakeet ONNX Runtime & Whisper GGML)"]
    Core --> DB[("SQLite DB (meeting_minutes.sqlite)")]
    Core --> FS[("Recordings, Preferences JSON, Model Weights")]
    Core --> Sidecars["Sidecars: ffmpeg & llama-helper (llama.cpp GGUF)"]
    Core --> Keystore["Keychain / AES-256-GCM Calendar Token Store"]
  end

  subgraph OptionalRemote["Optional User-Initiated Network Boundaries"]
    Core -.->|"If cloud LLM selected"| LLM["OpenAI / Anthropic / Gemini / Groq / OpenRouter / Custom / Ollama"]
    Core -.->|"If calendar connected"| Cal["Google Calendar / Microsoft Graph (PKCE OAuth)"]
    Core -.->|"If downloading models"| HF["Hugging Face Model Hosts"]
    Core -.->|"On update check"| GH["GitHub Releases / Updater Manifest"]
    UI -.->|"If user clicks Send"| Hook["User-Configured HTTPS Action-Item Webhook"]
  end
```

---

## 2. Core Components & Responsibilities

### 2.1 Desktop UI Layer (`frontend/src/`)
- **Routing & Startup (`src/app/page.tsx`, `src/app/layout.tsx`):** Static Next.js export (`output: 'export'`) hosted inside Tauri's WebView. Startup checks native onboarding state via `get_onboarding_status` before deciding between `OnboardingFlow` and `App`.
- **State Management (`src/context/MeetingContext.tsx`, `src/contexts/`):** React context providers manage active meetings, recording lifecycle, model downloads, configuration (`ConfigContext`), onboarding (`OnboardingContext`), and UI localization (`I18nContext`).
- **Screens & Modals (`src/components/screens/`, `src/components/modals/`):**
  - `HomeScreen`, `MeetingsScreen`, `RecordingScreen`, `NotesScreen`, `SettingsScreen` (8 configuration tabs).
  - Modals for audio/video import, model management, **Ask Meetings** Q&A, follow-up email drafting, renaming/deleting meetings, calendar connection, AI interpreter configuration, and **About**.
- **Export & Print Engine (`src/utils/momDocumentRenderer.ts`):** Generates PDF, DOCX, Markdown, and sanitized printable HTML exports offline from stored transcripts and structured Minutes of Meeting (MOM) JSON.

### 2.2 Tauri IPC Bridge (`@tauri-apps/api` ↔ `frontend/src-tauri/src/lib.rs`)
- **Command Dispatch:** `lib.rs` registers `287` Tauri commands in `generate_handler!`, deserializing JSON payloads into strongly typed Rust structs and returning serialized results or explicit errors.
- **Event Streaming:** Rust pushes asynchronous progress updates—such as live transcript segments, audio level meters, model download progress, and interpreter turns—via Tauri's `Emitter::emit` to frontend `listen()` hooks.

### 2.3 Rust Native Core (`frontend/src-tauri/src/`)
- **`audio/`:** Dual-stream microphone + system audio capture (`cpal` with workspace patches in `vendor/cpal/`), device monitoring, FFmpeg mixing/resampling, VAD (`vad`), incremental crash-safe recording checkpoints (`incremental_saver.rs`), and media file import (`import`).
- **`parakeet_engine/` & `whisper_engine/`:** Embedded local speech-to-text inference engines powered by ONNX Runtime (`ort`) and `whisper-rs` with hardware acceleration flags (Metal, CoreML, CUDA, Vulkan, OpenBLAS, hipBLAS, CPU).
- **`summary/` & Provider Modules (`openai/`, `anthropic/`, `groq/`, `openrouter/`, `ollama/`):** Manages prompt formatting, structured MOM templates, Ask Meetings Q&A, built-in local GGUF orchestration via `llama-helper`, and optional cloud LLM REST clients.
- **`database/`:** Async `sqlx` SQLite pool (`meeting_minutes.sqlite`) managing meetings, transcripts, summaries, prompt templates, and migrations (`migrations/`).
- **`calendar/`:** Loopback PKCE OAuth 2.0 flows (`oauth.rs`) and event caching for Google Calendar (`calendar.readonly`) and Microsoft Outlook/Graph, with encrypted token storage.
- **`interpreter/`:** Live AI Interpreter (Beta) orchestrating streaming STT + translation/prompting pipelines.
- **`reset.rs`:** Clean application reset wiping SQLite files, Tauri stores, cached logs, saved credentials, and downloaded weights while protecting OS/home roots (`is_safe_recordings_dir`).

### 2.4 Bundled Sidecars & External Binaries
- **`ffmpeg` (`frontend/src-tauri/binaries/`):** Downloaded with SHA-256 verification via `scripts/fetch-ffmpeg.mjs` during build; decodes imported `.mp3`, `.wav`, `.m4a`, `.mp4`, `.mov`, `.mkv` files and mixes audio offline.
- **`llama-helper` (`llama-helper/`):** Separate workspace binary wrapping `llama.cpp` to run quantized local GGUF summarization models (`qwen3.5`, `gemma3`) with bounded process isolation from the main Tauri event loop.

---

## 3. Core Data Flows

### 3.1 Live Recording & On-Device Transcription Flow

```mermaid
sequenceDiagram
  actor User
  participant UI as RecordingScreen
  participant Rust as AudioPipelineManager
  participant STT as Parakeet / Whisper
  participant DB as SQLite & Storage

  User->>UI: Start Recording
  UI->>Rust: invoke("start_recording_with_devices")
  Rust->>Rust: Capture Mic + System Audio (CPAL)
  loop Audio Chunks & VAD
    Rust->>DB: Save incremental WAV checkpoints
    Rust->>STT: Transcribe speech segment (16kHz PCM)
    STT-->>Rust: Transcript segment + timestamps
    Rust-->>UI: emit("transcript-update")
  end
  User->>UI: Stop Recording
  UI->>Rust: invoke("stop_recording")
  Rust->>DB: Finalize mixed audio + persist transcript
  UI-->>User: Prompt "Name This Meeting" -> Generate MOM
```

### 3.2 Summarization & Local vs. Cloud Boundary
1. User clicks **Generate Summary** (or **Ask Meetings**) on a stored transcript.
2. `ConfigContext` / Rust `summary` resolves the active provider (`built-in-ai`, `ollama`, `openai`, `anthropic`, `gemini`, `groq`, `openrouter`, or `custom-openai`).
3. **Local path:** `llama-helper` (or local `localhost:11434` Ollama) processes transcript context entirely offline.
4. **Cloud path (explicit opt-in):** Rust retrieves the stored credential (via macOS Keychain on macOS or masked/stored backend config) and dispatches only the selected prompt/transcript payload over HTTPS. Raw meeting audio is never uploaded to LLM summarization providers.

### 3.3 Storage & Reset Architecture
- **Relational Store:** `meeting_minutes.sqlite` stores meetings, transcript segments, generated summaries, template metadata, and search indices.
- **Media Folders:** Raw/mixed recordings live inside validated user recording folders managed via `audio/meeting_folders.rs` (`normalize_relative_folder_path`, `resolve_contained_folder_abs`).
- **Preferences & Secrets:** General UI preferences split between Tauri Store JSON and safe `localStorage` caches (with `stripApiKeysFromSettings` stripping API keys under Tauri). Calendar OAuth tokens default to AES-256-GCM encrypted local files (`0600` key/ciphertext permissions) or OS keychain when enabled.

---

## 4. Platform-Specific Considerations

| Platform | Audio Capture & Permissions | Native Security & Packaging | GPU / Acceleration Profiles |
|---|---|---|---|
| **macOS** (`arm64`, `x86_64`) | Microphone + Screen/System Audio (`macOSPrivateApi: true`, Core Audio) | Ad-hoc code signing (`-`), `scripts/check-dylibs.sh` enforcing `@rpath`/`@loader_path`/`@executable_path` and static `liblzma`, `/usr/bin/security -i` Keychain integration | Metal, CoreML, CPU |
| **Windows** (`x64`) | WASAPI loopback + microphone capture via CPAL | `.exe` / `.msi` NSIS & MSI installers via Tauri bundler; currently unsigned/community distribution | CUDA, Vulkan, CPU |
| **Linux** (`x64`) | PulseAudio / PipeWire via ALSA/CPAL bindings | `.deb` & `.AppImage` bundles verified by `scripts/verify-linux-packages.sh`, Minisign updater signatures | Vulkan, CUDA, OpenBLAS, CPU |

---

## 5. Companion Services vs. Core Desktop App
- **Minomeet Companion Website (`www.minomeet.in`):** A static marketing, comparison, changelog, feedback (`mailto:` / external links), and download-routing site deployed separately from `minomeet-website-deploy`. It performs **zero user authentication**, hosts **no user meeting data**, and does not communicate with local desktop instances.
- **No Mandatory Backend Server:** Minomeet AI operates without a central Minomeet cloud backend.

---

## 6. Key Extension Points
- **Adding a MOM Template:** Add JSON schema definitions in `frontend/src-tauri/templates/` and register renderer/template mappings in `frontend/src/utils/`.
- **Adding a Cloud/Local AI Provider:** Implement provider request handling in `frontend/src-tauri/src/` (`summary/` or sibling module), expose masked status via `lib.rs` commands, and register model definitions in `frontend/src/utils/aiModelConfig.ts`.
- **Adding a UI Language:** Add a locale JSON dictionary under `frontend/src/locales/` and register locale metadata in `frontend/src/lib/i18n.ts` (see [docs/LOCALIZATION.md](LOCALIZATION.md)).
- **Inspecting Architectural Decisions:** See [ADR-0001](adr/ADR-0001-tauri-and-static-frontend.md) through [ADR-0006](adr/ADR-0006-live-transcript-segmentation.md).
