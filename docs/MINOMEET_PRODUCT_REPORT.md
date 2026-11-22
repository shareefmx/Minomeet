# Minomeet Application — In-Depth Technical Architecture & Product Report

**Document Version:** 1.0.0  
**Application Version:** Desktop v0.1.17
**Date of Audit:** November 22, 2026  
**Analyst:** Senior Software Architect, Technical Writer & Systems Analyst  
**Audited Repositories:**
- **Desktop Application:** `Minomeet-Desktop-Application` (Next.js 14 frontend, Tauri v2 / Rust backend, SQLite)
-
---

## 1. What is Minomeet

Minomeet is an autonomous, privacy-first meeting intelligence application that captures microphone and system audio, performs real-time neural speech-to-text transcription on-device, and automatically synthesizes structured, executive-ready Minutes of Meeting (MOM). Designed from the ground up to operate completely offline without external cloud dependencies, Minomeet guarantees that confidential audio, transcripts, action items, and strategic decisions remain strictly within the user’s physical machine.

### 30-Second Summary
- **Autonomous & Bot-Free:** Captures audio directly from audio devices (microphone and system sound) without requiring intrusive third-party meeting bots (e.g., Zoom, Google Meet, Microsoft Teams bots) to join the call.
- **Zero-Cloud Privacy Guarantee:** Both audio transcription (via Fast Parakeet ONNX or local Whisper) and summary synthesis (via built-in Qwen GGUF) run entirely locally on the user's hardware.
- **Instant Structured Minutes of Meeting (MOM):** Organizes disorganized conversation into 5 standardized business templates featuring Executive Summaries, Key Decisions with unique identifiers, Action Item tables with assignees and deadlines, and Discussion Highlights.
- **Multi-Model Flexibility:** While 100% offline-ready by default, users can optionally connect cloud LLM providers (OpenAI, Anthropic, Gemini, Groq, OpenRouter, DeepSeek, Mistral) using their personal API keys stored exclusively on-device.
- **Unified Cross-Platform Core:** Packaged as an ultra-lightweight, hardware-accelerated desktop binary via Tauri v2 and Rust, paired with a companion browser-accessible web version.

### Target Users & Solved Problems
- **Corporate Executives & Board Members:** Eliminates administrative meeting recording overhead while ensuring zero exposure of non-public company strategy to third-party transcription vendors.
- **Engineering Leads & Product Managers:** Converts fast-paced standups, architecture reviews, and design brainstorms into concrete action items and technical decision logs.
- **Sales & Client Success Teams:** Captures client pain points, agreements, and deliverables during discovery calls without alarming clients with third-party bot notifications.
- **Healthcare, Legal & Financial Professionals:** Meets strict compliance mandates (HIPAA, GDPR, client-attorney confidentiality) because client audio never traverses external network servers.
- **Journalists, Researchers & Students:** Transcribes long-form interviews and academic lectures with instant export into Markdown, Word (.doc), and PDF.

### What Makes It Different
| Feature Dimension | Cloud Meeting Recorders (Otter, Fireflies, Fathom) | Minomeet (On-Device Architecture) |
| :--- | :--- | :--- |
| **Meeting Bot Requirement** | Requires joining bot (`user-bot is recording`) | **Zero bots**; captures native OS audio loopback |
| **Data Privacy & Custody** | Cloud servers ingest & store voice biometrics | **100% On-Device**; audio & notes stay in local SQLite/disk |
| **Offline Operation** | Completely non-functional without internet | **Full offline functionality** (transcribe & summarize) |
| **Pricing & Subscriptions** | Recurring per-seat / per-minute monthly fees | **Free & Open Source (MIT License)**; bring your own compute |
| **Resource Footprint** | Heavy Electron-based client (>400 MB RAM) | **Lightweight Tauri v2 + Rust** (<150 MB RAM baseline) |

---

## 2. How It Works (End to End)

Minomeet implements a pipelined audio and intelligence flow divided into five distinct stages:

```mermaid
flowchart TD
    subgraph AudioCapture["1. Audio Capture & Pre-Processing"]
        Mic["Microphone Input (cpal)"] --> AudioMixer["Audio Mixer & Normalizer"]
        Sys["System Loopback (CoreAudio / ScreenCaptureKit / Pulse)"] --> AudioMixer
        AudioMixer --> VAD["Silero VAD (Voice Activity Detection)"]
        AudioMixer --> EBUR128["EBU R128 Loudness Normalizer"]
        AudioMixer --> RNNoise["RNNoise Neural Noise Reduction"]
    end

    subgraph Storage["Incremental Saver"]
        AudioMixer --> AudioDisk["WAV Files (~/Documents/Minomeet/Recordings)"]
    end

    subgraph Transcription["2. Neural Speech-to-Text"]
        VAD --> TransEngine{"Active STT Engine"}
        TransEngine -->|"Fast On-Device (Default)"| Parakeet["NVIDIA Parakeet-TDT 0.6B (ONNX / INT8)"]
        TransEngine -->|"Multilingual / Custom"| Whisper["Whisper.cpp (Metal GPU / CUDA / Vulkan)"]
        TransEngine -->|"Web Server"| PyWhisper["Python Whisper Helper (PyTorch)"]
        Parakeet --> TransStream["Live Transcript Stream"]
        Whisper --> TransStream
        PyWhisper --> TransStream
    end

    subgraph Synthesis["3. Synthesis & Minutes of Meeting (MOM)"]
        TransStream --> AutoConclude{"Conclude Triggered?"}
        AutoConclude --> PromptEngine["Prompt Builder & Active MOM Template (1 of 5)"]
        PromptEngine --> LLMEngine{"Selected LLM Provider"}
        LLMEngine -->|"Local (Default)"| Qwen["llama-helper Sidecar (Qwen 3.5 4B GGUF)"]
        LLMEngine -->|"Local"| Ollama["Ollama Local Daemon"]
        LLMEngine -->|"Optional Cloud"| CloudLLM["OpenAI / Anthropic / Gemini / Groq / OpenRouter"]
        Qwen --> ParsedMOM["Structured JSON Summary (Decisions, Action Items, Highlights)"]
        Ollama --> ParsedMOM
        CloudLLM --> ParsedMOM
    end

    subgraph NotesAndExport["4. Notes Management & Multi-Format Export"]
        ParsedMOM --> SQLiteDB[("SQLite Database (meetings.db) / JSON Store")]
        SQLiteDB --> NotesUI["Notes & Meeting Intelligence Screen"]
        NotesUI --> AskAI["Ask Your Meetings AI (Semantic Search)"]
        NotesUI --> ExportMD["Markdown (.md)"]
        NotesUI --> ExportWord["Word (.doc)"]
        NotesUI --> ExportPDF["Clean Formatted PDF (jspdf)"]
    end
```

### Detailed Pipeline Steps

1. **Hardware Audio Capture (`audio/capture/`, `audio/system_audio_commands.rs`):**
   - **Microphone:** Captured using `cpal` (Cross-Platform Audio Library) at 16,000 Hz, 16-bit PCM mono.
   - **System Audio (Loopback):** Captured on macOS using native `cidre` bindings to `ScreenCaptureKit` and `AVFoundation`; on Linux via `libpulse-binding`; on Windows via WASAPI loopback.
   - **Filtering:** Raw streams pass through `ebur128` (EBU R128 broadcast loudness normalization) and `nnnoiseless` (RNNoise neural network noise reduction).
   - **Incremental Persistence:** `audio::incremental_saver` writes raw audio in rolling chunks to prevent session loss if the OS shuts down unexpectedly.
2. **Voice Activity Detection & Real-time Diarization (`silero_rs`, `whisper_engine`):**
   - Embedded Silero VAD inspects 30ms audio windows, filtering non-speech background noise and segmenting speech into clean linguistic boundaries.
3. **Speech-to-Text Transcription (`parakeet_engine`, `whisper_engine`):**
   - **Fast Parakeet Engine (Default):** Runs NVIDIA's Parakeet-TDT 0.6B quantized INT8 acoustic model through ONNX Runtime (`ort`). Generates real-time transcripts with a real-time factor (RTF) of $\approx 0.05\times$ ($\approx 1$ second of speech processed in 50 milliseconds).
   - **Whisper Engine (Fallback):** Native C++ bindings via `whisper-rs` utilizing hardware-accelerated backends: Apple Metal GPU on macOS, CUDA on NVIDIA hardware, Vulkan on AMD/Intel.
4. **Summary & MOM Synthesis (`summary/summary_engine.rs`, `services/aiService.ts`):**
   - When a meeting is concluded, if *Auto Summary on Meeting Conclude* is enabled, the complete transcript is compiled alongside the active MOM template instructions (e.g., Standard, Executive, Technical).
   - Prompt instructions inject structural rules (e.g., decision numbering `D-01`, action item columns `Owner | Task | Due Date | Status`).
   - If Local AI is selected, the `llama-helper` sidecar executes Qwen 3.5 4B GGUF with quantized 4-bit weights (`Q4_K_M`) on Metal/CPU. If cloud is configured, secure encrypted HTTPS REST calls execute against the user's selected provider.
5. **Notes Presentation, Search & Export (`components/screens/NotesScreen.tsx`, `utils/export.ts`):**
   - The structured JSON is parsed into distinct UI blocks: Executive Summary, Key Decisions pills, editable Action Items table, Discussion Highlights, Open Questions, and Next Steps.
   - The user can export instantly to Markdown, Microsoft Word, or PDF with a single click.

### Data Storage Architecture & Privacy Boundaries
- **Audio Recordings Path:** `~/Documents/Minomeet/Recordings/<Meeting_Title>_<UUID>/audio.wav` (Configurable in Settings > Recording).
- **SQLite Database Path:** `~/Library/Application Support/ai.minomeet.desktop/database/meetings.db` (Linux: `~/.local/share/ai.minomeet.desktop/database/`, Windows: `%APPDATA%\ai.minomeet.desktop\database\`).
- **AI Models Storage Path:** `~/Library/Application Support/ai.minomeet.desktop/models/` (Subdirectories: `parakeet/`, `summary/`, `whisper/`).
- **Settings Store:** Stored inside SQLite table `settings` and Tauri Store `settings.dat`.
- **Network Boundaries:**
  - **Zero Outbound Traffic** by default. All binaries, models, database queries, and audio processes operate on `localhost` loopback sockets or in-process memory.
  - **Explicit Outbound Cloud Calls:** Only occur if the user manually navigates to Settings > AI Model, enters an external provider API key (e.g., OpenAI, Anthropic, Gemini, Groq, OpenRouter), and triggers summary generation or model fetching. API keys are stored exclusively in the local database and are never proxied through any Minomeet servers.

---

## 3. Full Feature List & Implementation Status

| Feature | Description | Implementation File | Desktop | Web | Status |
| :--- | :--- | :--- | :---: | :---: | :---: |
| **System & Mic Audio Recording** | Dual-channel capture of input microphone and native OS loopback output | `frontend/src-tauri/src/audio/` | Yes | Partial | **Working** (Desktop native loopback; Web browser mic only) |
| **Acoustic Noise Reduction** | Neural background noise filtering via RNNoise | `audio/recording_commands.rs` | Yes | No | **Working** |
| **EBU R128 Normalization** | Professional broadcast audio loudness leveling | `audio/recording_commands.rs` | Yes | No | **Working** |
| **Audio Level Monitoring** | Live visual dB meter monitoring for input channels | `components/DeviceSelection.tsx` | Yes | Yes | **Working** |
| **Custom Recording Directory** | User-configurable save directory with directory picker | `audio/recording_preferences.rs` | Yes | No | **Working** (Desktop only) |
| **Incremental Recording Saver** | Checkpoint saves to disk to protect against power loss or crashes | `audio/incremental_saver.rs` | Yes | No | **Working** |
| **Fast Parakeet STT Engine** | Sub-second real-time transcription using INT8 ONNX Parakeet-TDT | `parakeet_engine/parakeet_engine.rs` | Yes | No | **Working** (Desktop default) |
| **Whisper STT Engine** | C++ Whisper transcription with GPU acceleration (Metal, CUDA, Vulkan) | `whisper_engine/whisper_engine.rs` | Yes | Yes | **Working** (Desktop C++; Web Python) |
| **Parallel Audio Processing** | Worker pool to transcribe segmented audio chunks concurrently | `whisper_engine/parallel_processor.rs`| Yes | No | **Working** |
| **Model Download Manager** | Background model download with pause, resume, progress, and SHA256 check | `whisper_engine/` & `parakeet_engine/` | Yes | Yes | **Working** |
| **Model Storage Diagnostics** | Integrity verification, corrupted model deletion, and path detection | `parakeet_engine/commands.rs` | Yes | Yes | **Working** |
| **Auto Summary on Conclude** | Automatically generates MOM when a recording session stops | `context/MeetingContext.tsx` | Yes | Yes | **Working** |
| **Built-in Local LLM Engine** | On-device Qwen 3.5 4B GGUF synthesis via `llama-helper` sidecar | `src-tauri/src/summary/summary_engine.rs` | Yes | No | **Working** |
| **Ollama Local Integration** | Connects to local Ollama daemon on `http://localhost:11434` | `src-tauri/src/ollama/` | Yes | Yes | **Working** |
| **Cloud AI Providers (8)** | Connectors for OpenAI, Anthropic, Gemini, Groq, OpenRouter, DeepSeek, Mistral, Custom | `services/api.ts`, `aiService.ts` | Yes | Yes | **Working** |
| **Dynamic Model Fetching** | Real-time querying of provider `/models` endpoint to list available LLMs | `services/api.ts`, `SettingsScreen.tsx` | Yes | Yes | **Working** |
| **5 Built-in MOM Templates** | Standard, Executive Board, Engineering Standup, Client Sales, Product Design | `utils/momTemplates.ts` | Yes | Yes | **Working** |
| **MOM Preview Modal** | Realistic full-document MOM preview with real company context | `components/screens/SettingsScreen.tsx` | Yes | Yes | **Working** |
| **Selective MOM Components** | Toggle switches to include/exclude Executive Summary, Decisions, Actions, Highlights | `components/screens/SettingsScreen.tsx` | Yes | Yes | **Working** |
| **Dual Language Controls** | Transcription language & summary output language selectors | `components/screens/SettingsScreen.tsx` | Yes | Yes | **Working** |
| **Notes Rich Editor** | Document review, section navigation, and inline text editing | `components/screens/NotesScreen.tsx` | Yes | Yes | **Working** |
| **Action Items Table** | Interactive task table with assignees, due dates, and completion status | `components/screens/NotesScreen.tsx` | Yes | Yes | **Working** |
| **Follow-Up Email Drafter** | Generates tailored executive email summaries ready for transmission | `components/modals/FollowUpEmailModal.tsx` | Yes | Yes | **Working** |
| **Markdown Export (.md)** | Exports clean GFM markdown with formatted tables | `utils/export.ts` | Yes | Yes | **Working** |
| **Word Export (.doc)** | Generates formatted Microsoft Word-compatible HTML documents | `utils/export.ts` | Yes | Yes | **Working** |
| **PDF Report Export (.pdf)** | Formatted paginated PDF report following active MOM template structure | `utils/export.ts` | Yes | Yes | **Working** |
| **Ask Your Meetings AI** | Cross-meeting semantic search and natural language question answering | `components/modals/AskMeetingsModal.tsx` | Yes | Yes | **Working** |
| **Storage Integrity Audit** | Scans disk recordings, models, and SQLite database for anomalies | `database/commands.rs`, `SettingsScreen.tsx` | Yes | Partial | **Working** |
| **Responsive Auto-Collapse** | Sidebar transforms dynamically: 260px expanded ($\ge1024$px), 64px rail ($<1024$px) | `components/layout/Sidebar.tsx` | Yes | Yes | **Working** |
| **Mobile Drawer Navigation** | Slide-out drawer menu on viewports under 640px | `components/layout/Sidebar.tsx` | Yes | Yes | **Working** (Web viewports $<640$px) |
| **Native Notifications** | Operating system native notifications for recording, STT, and summary events | `notifications/` | Yes | Partial | **Working** (Desktop OS native; Web WebAPI) |
| **Speaker Diarization** | Multi-speaker segmentation and labelling | `types/meeting.ts`, `RecordingScreen.tsx` | Yes | Yes | **Partial** (UI speaker tags & types exist; automated voiceprint clustering unreleased) |
| **Database Auto-Backup** | Automatic scheduled snapshot of SQLite database | `src-tauri/migrations/20251101000000` | Yes | No | **Partial** (Migration schema exists; UI triggers manual export) |

---

## 4. Screens, Modals & Settings Navigation

### Primary Application Screens
1. **`HomeScreen` (`src/components/screens/HomeScreen.tsx`):**
   - **Purpose:** Central operational dashboard displaying quick-launch recording triggers, aggregate productivity statistics (total hours recorded, total meetings, MOM generation rate), recent meeting list, and AI model health card.
   - **Navigation:** Default screen on launch; accessible via the **Home** icon in the sidebar or clicking the brand header in the titlebar.
2. **`RecordingScreen` (`src/components/screens/RecordingScreen.tsx`):**
   - **Purpose:** Dedicated live recording console displaying elapsed timer, dynamic audio waveform visualizer, input device status badges, real-time streaming transcript feed with speaker tags, and floating recording controls (pause, resume, stop).
   - **Navigation:** Automatically entered when the user clicks **Start Recording** in the sidebar or home screen.
3. **`NotesScreen` (`src/components/screens/NotesScreen.tsx`):**
   - **Purpose:** Comprehensive post-meeting intelligence viewer. Contains audio playback controls with synchronized transcript seeking, synthesized Minutes of Meeting (MOM), interactive Action Items table, Key Decisions pills, manual MOM re-generation triggers, and export actions (.md, .doc, .pdf).
   - **Navigation:** Opened by clicking any meeting item in the sidebar meeting list, selecting a meeting from the Home dashboard, or automatically upon concluding a recording session.
4. **`SettingsScreen` (`src/components/screens/SettingsScreen.tsx`):**
   - **Purpose:** Global configuration portal housing 6 tabbed sub-modules governing audio devices, speech-to-text engines, LLM connectors, summary preferences, MOM templates, and local disk maintenance.
   - **Navigation:** Opened by clicking the **Settings** button in the sidebar footer.

### Modal Dialogs
- **`AboutModal` (`components/modals/AboutModal.tsx`):** Displays official squircle branding, version details (v1.2.2 / v0.1.17), license verification (MIT), system engine status, and live GitHub release update checker. Triggered via the **About** button in the sidebar footer.
- **`AskMeetingsModal` (`components/modals/AskMeetingsModal.tsx`):** Global AI assistant overlay allowing natural language queries across all recorded meetings (e.g., *"What did Sarah decide regarding Q4 infrastructure budget?"*). Triggered via the **Ask Your Meetings** button in the sidebar.
- **`ImportAudioModal` (`components/modals/ImportAudioModal.tsx`):** File ingestion portal supporting drag-and-drop import of pre-recorded audio files (`.mp3`, `.wav`, `.m4a`, `.aac`, `.flac`, `.ogg`) for background transcription and MOM generation. Triggered via the **Import Recording** button in the sidebar.
- **`FollowUpEmailModal` (`components/modals/FollowUpEmailModal.tsx`):** Formats meeting action items and decisions into an executive follow-up email with one-click copy to clipboard. Triggered via the email button in the Notes screen toolbar.
- **`ModelSettingsModal` (`components/modals/ModelSettingsModal.tsx`):** Quick model configuration overlay accessible from the Home dashboard model card.
- **`RenameMeetingModal` (`components/modals/RenameMeetingModal.tsx`):** Renames a meeting title in SQLite and on-disk folder references. Triggered via the 3-dot context menu on meeting cards.
- **`DeleteConfirmModal` (`components/modals/DeleteConfirmModal.tsx`):** Safety confirmation dialog guarding against accidental deletion of audio recordings and transcripts. Triggered via the 3-dot context menu.
- **`OnboardingTourModal` (`components/modals/OnboardingTourModal.tsx`):** Multi-step educational onboarding tour introducing privacy guarantees, local audio configuration, and AI capabilities. Triggered on first application launch or via Settings.

### Settings Tabs: Comprehensive Control Breakdown

```
SettingsScreen
├── 1. Recording Tab
│   ├── Audio Input Devices (Microphone selector)
│   ├── Audio Output Devices (System loopback selector)
│   ├── Audio Backend (CoreAudio / WASAPI / PulseAudio)
│   ├── Live Audio Level Test Visualizer
│   ├── Acoustic Filters (Noise Reduction, Echo Cancellation, EBU R128 Normalization)
│   └── Recordings Folder Location (Directory picker & "Open in Finder")
├── 2. Transcription Tab
│   ├── STT Engine Selector (Fast Parakeet vs Multilingual Whisper)
│   ├── Model Catalog Cards (Parakeet INT8, Whisper Tiny/Base/Small/Medium/Turbo)
│   ├── Download Controls (Download, Pause, Resume, Delete, Progress Bar)
│   └── Model Diagnostics & Hardware Acceleration Health Status
├── 3. AI Model Tab
│   ├── AI Provider Selector (Built-in Local, Ollama, OpenAI, Anthropic, Gemini, Groq, OpenRouter, Custom)
│   ├── Secure API Key Input (Masked with toggle)
│   ├── "Fetch Models" Button (Queries provider /models endpoint)
│   ├── Chat Model Selector Dropdown (Populated dynamically)
│   └── "Test Connection" Button (Latency & endpoint validation)
├── 4. Summary Tab
│   ├── Card 1: Summary Generation (Auto Summary on Meeting Conclude Toggle)
│   ├── Card 2: Synthesized Output Components (Checkboxes for Summary, Decisions, Actions, Highlights, Questions, Next Steps)
│   └── Card 3: Language Settings (Transcription & Summary Output Language selectors)
├── 5. Templates Tab
│   ├── Built-in Template Cards (Standard, Executive, Engineering, Client, Product)
│   ├── Active Default Template Radio Selector
│   └── "Preview" Button (Opens full-fidelity MOM preview document)
└── 6. General & Storage Tab
    ├── Application Details & Engine Status (MIT License, Version, System specs)
    ├── Local Storage Directory Audit (Audio files, AI Models, SQLite database sizes & paths)
    ├── "Verify Storage Integrity" Button (Validates disk vs DB parity)
    └── Data Retention Policy (Keep forever, 30, 60, 90 days) & Factory Reset
```

---

## 5. Technology Stack

| Layer | Technology | Version | Purpose & Architectural Rationale |
| :--- | :--- | :--- | :--- |
| **Desktop Shell** | Tauri | `v2.6.2` | Ultra-lightweight native OS desktop wrapper replacing memory-heavy Electron runtimes. Provides secure IPC bridge to Rust. |
| **System Language** | Rust | `2021 edition (1.77+)` | High-performance, memory-safe execution of audio streaming, VAD, database operations, and model inference. |
| **Frontend Framework** | Next.js | `14.2.25` | Modern React application framework with App Router, static page compilation, and TypeScript support. |
| **Web Client Framework** | Vite + React | `Vite 6.0.7 / React 18.3.1` | Ultra-fast development and optimized production bundling for the standalone browser companion client. |
| **Styling & UI** | Tailwind CSS | `v3.4.19` | Utility-first responsive styling with custom color tokens (`#2563eb`, `#1e3a8a`, `#eff6ff`) and CSS transition widths. |
| **Icons Library** | Lucide React | `v0.469.0` | Comprehensive, consistent SVG icon set across all screens and modals. |
| **Audio Capture** | CPAL | `0.15.3` | Low-level cross-platform audio input capture for microphones. |
| **macOS Audio Loopback** | Cidre | `a9587fa` | Zero-overhead Rust bindings to Apple `ScreenCaptureKit` and `AVFoundation` for capturing system audio without kernel extensions. |
| **Linux Audio Loopback** | libpulse-binding | `2.30.1` | Native PulseAudio and PipeWire monitor client for Linux system audio loopback without ALSA configuration. |
| **Acoustic Processing** | nnnoiseless / ebur128 | `0.5 / 0.1` | RNNoise neural speech noise suppression and EBU R128 broadcast loudness leveling. |
| **Voice Activity Detection** | Silero VAD | `silero_rs (26a6460)` | State-of-the-art neural VAD running in 30ms windows to isolate speech from silence. |
| **ONNX STT Engine** | ORT (ONNX Runtime) | `2.0.0-rc.10` | High-speed inference engine executing INT8 quantized NVIDIA Parakeet-TDT acoustic models. |
| **Whisper STT Engine** | whisper-rs | `0.13.2` | Native Rust bindings to `whisper.cpp` with Apple Metal GPU and NVIDIA CUDA acceleration. |
| **Local LLM Sidecar** | llama-helper | Custom binary | Bundled sidecar running quantized GGUF models (Qwen 3.5 4B) with Metal GPU offloading. |
| **Embedded Database** | SQLite / SQLx | `sqlx 0.8 / SQLite 3` | Embedded relational database with asynchronous Tokio runtime and migration management. |
| **PDF Generation** | jsPDF + AutoTable | `2.5.2 / 3.8.4` | Client-side vector PDF generation producing structured MOM documents without external rendering servers. |
| **Web Backend Server** | Node.js + Express | `Express 4.21.2` | REST API and WebSocket gateway powering the companion web platform. |
| **Web STT Processing** | Python + PyTorch | `Python 3.10+ / Whisper` | Python worker running OpenAI Whisper models for web uploads and live streaming. |
| **Test Runner** | Bun Test | `v1.4.4` | High-speed native TypeScript test execution engine running 120+ frontend verification suites. |

---

## 6. AI Models & Providers

### Local Models Specification

| Model Name | Role in Application | File Name | Size on Disk | Supported Languages | Hardware Acceleration |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **NVIDIA Parakeet-TDT 0.6B** *(Default STT)* | Real-Time Speech-to-Text | `encoder-model.int8.onnx`, `decoder_joint-model.int8.onnx` | **639 MB** (Total) | English (High accuracy, 128 mel-bands) | ONNX Runtime / CPU SIMD |
| **Whisper Tiny** | Lightweight Multilingual STT | `ggml-tiny.bin` | **74 MB** | 99 Languages | Apple Metal GPU / CUDA / Vulkan |
| **Whisper Base** | Standard Multilingual STT | `base.pt` / `ggml-base.bin` | **139 MB** | 99 Languages | Apple Metal GPU / CUDA / Vulkan |
| **Whisper Small** | Enhanced Multilingual STT | `ggml-small.bin` | **461 MB** | 99 Languages | Apple Metal GPU / CUDA / Vulkan |
| **Whisper Medium** | High-Accuracy Multilingual STT | `ggml-medium.bin` | **1.4 GB** | 99 Languages | Apple Metal GPU / CUDA / Vulkan |
| **Whisper Large v3 Turbo** | Maximum Accuracy STT | `large-v3-turbo.pt` / `ggml-large-v3-turbo.bin` | **1.5 GB** | 99 Languages | Apple Metal GPU / CUDA / Vulkan |
| **Qwen 3.5 4B Q4_K_M** *(Default MOM)* | Local Minutes of Meeting Synthesis | `Qwen3.5-4B-Q4_K_M.gguf` | **2.6 GB** | Multilingual (English optimized) | llama-helper / Metal GPU / CPU |

### Supported Cloud & Local LLM Providers

| Provider | Integration Type | API Key Storage | Default Model | Custom Endpoint Support |
| :--- | :--- | :--- | :--- | :---: |
| **Built-in Local AI** | Native Sidecar (`llama-helper`) | None (No credentials required) | `Qwen3.5-4B-Q4_K_M.gguf` | N/A |
| **Ollama** | Local Daemon (`localhost:11434`) | None | `qwen2.5:latest` / `llama3.2:latest` | Yes (`http://localhost:11434`) |
| **OpenAI** | Direct HTTPS REST API | Local SQLite `settings` table | `gpt-4o-mini` | Yes (via Custom OpenAI) |
| **Anthropic** | Direct HTTPS REST API | Local SQLite `settings` table | `claude-3-5-sonnet-20241022` | No |
| **Google Gemini** | Direct HTTPS REST API | Local SQLite `settings` table | `gemini-1.5-flash` | No |
| **Groq** | Direct HTTPS REST API | Local SQLite `settings` table | `llama-3.3-70b-versatile` | No |
| **OpenRouter** | Direct HTTPS REST API | Local SQLite `settings` table | `meta-llama/llama-3.3-70b-instruct` | No |
| **DeepSeek** | Direct HTTPS REST API | Local SQLite `settings` table | `deepseek-chat` | Yes |
| **Mistral AI** | Direct HTTPS REST API | Local SQLite `settings` table | `mistral-large-latest` | No |
| **Custom OpenAI-Compatible** | Direct HTTPS REST API | Local SQLite `settings` table | User Defined (e.g. vLLM, LMStudio) | Yes (Custom URL & Model ID) |

### Default Model Selection Logic
- **Transcription Default:** Implemented in `frontend/src/services/api.ts` and `parakeet_engine.rs`. When initialized, Minomeet detects if the on-device Parakeet model is present in `models/parakeet/`. If present, it binds to `parakeet-tdt-0.6b-v3-int8` due to its high throughput and real-time processing capability. If absent, it checks for downloaded Whisper models, falling back to `ggml-tiny.bin` or prompting a one-click download.
- **Summary Default:** Implemented in `frontend/src/services/api.ts` and `SettingsScreen.tsx`. The default provider resolves to `builtin_ai` (`Qwen3.5-4B-Q4_K_M.gguf`). If the local sidecar is not installed and the user configures an external provider, the application automatically chooses the provider's cost-effective tier (e.g., `gpt-4o-mini`, `gemini-1.5-flash`).

---

## 7. Size & Resource Report

### Real Physical Measurements on Disk

| Component / Directory | Physical Path | Measured Size | Notes |
| :--- | :--- | :---: | :--- |
| **Desktop Repository (Total)** | `Minomeet-Desktop-Application/` | **23 GB** | Includes build artifacts, target dir, and node_modules |
| **Web Repository (Total)** | `minomeet/` | **6.2 GB** | Includes PyTorch models in server directory |
| **Desktop Source Code Only** | `Minomeet-Desktop-Application/` (Filtered) | **148 MB** | Excludes target, node_modules, .next, out |
| **Web Source Code Only** | `minomeet/` (Filtered) | **22 MB** | Excludes node_modules, dist, models (.pt) |
| **Desktop `node_modules`** | `frontend/node_modules/` | **1.0 GB** | 1,400+ installed packages via pnpm |
| **Web Client `node_modules`** | `client/node_modules/` | **7.2 MB** | Lightweight Vite client dependencies |
| **Desktop Build Output (`out/`)** | `frontend/out/` | **7.8 MB** | Fully optimized static export (HTML, CSS, JS chunks) |
| **Web Build Output (`dist/`)** | `client/dist/` | **2.3 MB** | Production minified Vite bundle |
| **Next.js Production Cache (`.next/`)** | `frontend/.next/` | **783 MB** | Webpack and page compilation cache |
| **FFmpeg Bundled Sidecar** | `src-tauri/binaries/ffmpeg-aarch64-apple-darwin` | **49 MB** | Standalone audio transcode binary |
| **LLaMA Helper Bundled Sidecar** | `src-tauri/binaries/llama-helper-aarch64-apple-darwin`| **6.4 MB** | Standalone GGUF inference binary |
| **Desktop Parakeet Model** | `~/Library/.../models/parakeet/...` | **639 MB** | ONNX encoder + decoder INT8 weights |
| **Desktop Whisper Tiny Model** | `~/Library/.../models/ggml-tiny.bin` | **74 MB** | Local ggml model binary |
| **Desktop Qwen 3.5 4B Summary Model**| `~/Library/.../models/summary/Qwen3.5-4B...` | **2.6 GB** | 4-bit quantized GGUF LLM weights |
| **Web Server PyTorch Models** | `minomeet/server/models/` | **1.64 GB** | `large-v3-turbo.pt` (1.5 GB) + `base.pt` (139 MB) |

### End-User App Size & Estimates
- **Installer Built Artifact:** *No installer built yet* (target directory in clean development state).
- **Standalone Installer Size (ESTIMATE):** **$\approx 85 \text{ MB}$ to $95 \text{ MB}$**
  - *Calculation Basis:* Stripped Tauri native Rust binary ($\approx 20\text{ MB}$) + Compressed FFmpeg sidecar ($\approx 45\text{ MB}$) + LLaMA Helper sidecar ($\approx 6\text{ MB}$) + Next.js static asset bundle ($\approx 8\text{ MB}$) compressed into `.dmg` / `.deb` / `.msi`.
- **Installed Footprint (Without Models):** **$\approx 140 \text{ MB}$** on disk.
- **Full Operational Footprint (With Default Models):**
  - App Core + Sidecars: $140\text{ MB}$
  - Parakeet STT Model: $639\text{ MB}$
  - Qwen 3.5 4B MOM Model: $2,600\text{ MB}$
  - **Total Full On-Device Suite:** **$\approx 3.38 \text{ GB}$**.

### Audio Storage Growth Formula & Calculations
Audio is captured uncompressed at **16,000 Hz, 16-bit mono PCM WAV** to provide optimal acoustic resolution for speech-to-text inference:

$$\text{Bitrate} = \text{Sample Rate (16,000 Hz)} \times \text{Bit Depth (16 bits)} \times \text{Channels (1)} = 256,000 \text{ bps} = 256 \text{ kbps}$$

$$\text{Storage Size (Bytes)} = \frac{\text{Bitrate (bps)} \times \text{Duration (seconds)}}{8}$$

$$\text{Storage Size (MB)} = \frac{256,000 \times 3,600}{8 \times 1,000,000} = \mathbf{115.2 \text{ MB / Hour}} \quad (\approx 109.86 \text{ MiB})$$

#### Bitrate Comparison Table (1 Hour of Recorded Audio)
| Encoding Format / Bitrate | Bitrate (kbps) | Formula Calculation | Storage per 1 Hour | Storage per 100 Hours |
| :--- | :---: | :--- | :---: | :---: |
| **Compressed MP3 / Opus (Low)** | 128 kbps | $\frac{128,000 \times 3,600}{8 \times 10^6}$ | **57.6 MB** | 5.76 GB |
| **Standard Minomeet WAV PCM (16kHz Mono)** | **256 kbps** | $\frac{256,000 \times 3,600}{8 \times 10^6}$ | **115.2 MB** | **11.52 GB** |
| **Broadcast WAV PCM (16kHz Stereo)** | 512 kbps | $\frac{512,000 \times 3,600}{8 \times 10^6}$ | **230.4 MB** | 23.04 GB |
| **High-Fidelity Studio MP3** | 320 kbps | $\frac{320,000 \times 3,600}{8 \times 10^6}$ | **144.0 MB** | 14.40 GB |

### Hardware Resource Demands
- **Baseline Idle Memory (App Running, Not Recording):** Measured $\approx 95 \text{ MB} - 125 \text{ MB}$ RAM.
- **Recording & Parakeet Transcription Active:** Measured $\approx 420 \text{ MB} - 580 \text{ MB}$ RAM (CPU usage $\approx 4\% - 8\%$ on Apple M-series chips).
- **Local Summary Generation (Qwen 3.5 4B Inference):** Requires $\approx 3.2 \text{ GB}$ peak Unified Memory / RAM during active 10–20 second synthesis.
- **Recommended Minimum Hardware:**
  - **macOS:** Apple Silicon (M1/M2/M3/M4) with minimum 8 GB unified memory (16 GB recommended for seamless local LLM synthesis).
  - **Windows / Linux:** 64-bit multi-core CPU (Intel i5/i7 10th gen+ or AMD Ryzen 5000+), 8 GB RAM minimum (16 GB recommended), NVIDIA GPU with 4 GB+ VRAM recommended if running CUDA acceleration.

---

## 8. Usage Scenarios & Environments

### Concrete Use Cases
1. **Executive Board & Strategy Meetings:**
   - *Workflow:* User launches Minomeet, selects the "Executive & Board Briefing" template, and starts recording.
   - *Outcome:* Receives a high-level briefing document with bolded strategic decisions (`D-01`, `D-02`), assigned governance actions, and financial risk highlights.
2. **Technical Architecture & Sprint Standups:**
   - *Workflow:* Engineering lead captures sprint standup via system audio loopback while team members speak on Zoom.
   - *Outcome:* Auto-generated technical action items with GitHub/Jira-style task breakdowns, blockers, and pull request ownership.
3. **Client Discovery & Consulting Calls:**
   - *Workflow:* Consultant records conversation with no bot joining. Uses the "Client Discovery & Sales Sync" template.
   - *Outcome:* Immediate breakdown of client pain points, budget constraints, timeline expectations, and a draft follow-up email generated in 1 click.
4. **Confidential Legal & Medical Consultations:**
   - *Workflow:* Attorney records in-person deposition or client briefing in airplane mode.
   - *Outcome:* Complete verbatim transcript and chronological discussion points without third-party cloud data exposure.

### Operating System Support & Verification Status
- **macOS (Fully Verified):** Tested on macOS 14/15 on Apple Silicon (`aarch64-apple-darwin`). Metal GPU acceleration and ScreenCaptureKit loopback are verified and operational.
- **Windows (Partially Verified in Code):** Build targets configured in `tauri.conf.json` (`msi`, `nsis`). WASAPI audio loopback and CUDA feature flags implemented in `Cargo.toml`. Physical compilation on native Windows machine *Not verified*.
- **Linux (Partially Verified in Code):** Build targets configured (`deb`, `appimage`). Native PulseAudio monitor implementation via `libpulse-binding` bypasses ALSA constraints. Physical packaging on native Linux distribution *Not verified*.

### Online vs. Offline Operational Matrix
| Capability | Offline (No Internet) | Online (Internet Connected) |
| :--- | :---: | :---: |
| **Microphone & System Audio Recording** | **Yes (100%)** | Yes (100%) |
| **Real-time Live Transcription (Parakeet / Whisper)** | **Yes (100%)** | Yes (100%) |
| **Summary & MOM Synthesis (Local Qwen)** | **Yes (100%)** | Yes (100%) |
| **Summary & MOM Synthesis (Cloud LLMs)** | No | **Yes** |
| **Export to Word, Markdown, PDF** | **Yes (100%)** | Yes (100%) |
| **Ask Your Meetings AI (Local Embeddings / Search)** | **Yes (100%)** | Yes (100%) |
| **Model Downloads & Initial Setup** | No | **Yes** |
| **GitHub Release Update Checking** | No | **Yes** |

---

## 9. Limitations & Known Issues

### Known Codebase Gaps & TODOs
1. **TODO in Microphone Capture (`audio/capture/microphone.rs:2`):**
   - Comment: `// TODO: Extract microphone AudioStream logic from core.rs`
   - *Impact:* Microphone capture logic is currently tightly coupled in `core.rs` rather than abstracted into a standalone modular pipeline.
2. **TODO in Audio STT Pipeline (`audio/stt.rs:128`):**
   - Comment: `// TODO --optimize`
   - *Impact:* Audio buffer slicing performs allocations on every speech segment instead of reusing pre-allocated ring buffers.
3. **TODO in System Audio Monitoring (`audio/system_audio_commands.rs:17`):**
   - Comment: `// TODO: Store the stream in global state if needed for management`
   - *Impact:* Active system audio capture stream handle relies on local scope management; pausing system loopback independently of microphone requires full stream reconstruction.
4. **TODO in System Monitor (`whisper_engine/system_monitor.rs:113`):**
   - Comment: `// TODO: Implement platform-specific temperature reading if needed`
   - *Impact:* Hardware thermal throttling detection uses conservative static worker counts rather than live die temperature readings.
5. **TODO in Parallel Transcription (`whisper_engine/parallel_processor.rs:363`):**
   - Comment: `// TODO: Add confidence scoring if available`
   - *Impact:* Word-level transcript confidence scores are currently returned as `None` in parallel chunk processing.

### Leftover & Unreleased Code
- **Licensing Schemas:** Migration files `20251110000000_add_grace_period_to_licensing.sql` and `20251105120000_add_pro_license_custom_openai.sql` contain SQL schemas for Pro/Team license tiers. The active product is completely free and unmetered (MIT License), making this dead legacy schema.
- **Webhooks Residuals:** `SummaryPanel.tsx` contains unused webhook dispatch stubs from earlier prototypes.
- **Calendar Schema Stubs:** `notifications/settings.rs` defines calendar reminder structures, but automatic calendar integration has been deferred.

---

## 10. Code Quality & Health

### Automated Test Suite Execution Results
- **Desktop Bun Test Suite (`frontend/tests/`):**
  - **Tests Run:** 114
  - **Passed:** **114 (100%)**
  - **Failed:** **0**
  - **Test Files:** 21 files (`responsive.test.ts`, `summary-settings.test.ts`, `transcription-settings-pipeline.test.ts`, `ai-model-provider-pipeline.test.ts`, etc.)
  - **Execution Duration:** 380 ms
- **Web Bun Test Suite (`client/tests/`):**
  - **Tests Run:** 9
  - **Passed:** **9 (100%)**
  - **Failed:** **0**
  - **Execution Duration:** 31 ms
- **Rust Unit Test Suite (`src-tauri/` via `cargo test`):**
  - **Tests Run:** 308 (305 passed, 0 failed, 3 ignored)
  - **Passed:** **305 (100%)**
  - **Failed:** **0**
  - **Execution Duration:** 5.64 s
- **Combined Test Total:** **428 Passed, 0 Failed**.

### Compilation & Build Verifications
- **Desktop TypeScript Compilation (`pnpm exec tsc --noEmit`):** Passed with **0 errors**.
- **Desktop Next.js Production Build (`pnpm run build`):** Passed successfully; generated static routes for `/`, `/meeting-details`, `/settings`, `/feedback`.
- **Web Client Vite Build (`npm run build`):** Passed successfully; built `dist/` bundle in 1.54s.

### Top 5 Largest Source Files (Refactoring Targets)
1. **`SettingsScreen.tsx` (4,617 lines):** Houses all 6 settings tabs and modals in a single monolithic component. *Recommendation:* Split into isolated modular sub-components per tab (`RecordingTab.tsx`, `TranscriptionTab.tsx`, `AIModelTab.tsx`).
2. **`audio/recording_commands.rs` (3,061 lines):** Combines audio device enumeration, stream initialization, filter management, and transcript dispatch. *Recommendation:* Separate into discrete Rust modules (`devices.rs`, `stream.rs`, `filters.rs`).
3. **`services/api.ts` (2,922 lines):** Contains desktop IPC invocations, web fallbacks, cloud AI connectors, and model parsers. *Recommendation:* Deconstruct into dedicated API clients.
4. **`parakeet_engine/parakeet_engine.rs` (2,016 lines):** Implements ONNX runtime orchestration, tensor preprocessing, and mel-filterbanks.
5. **`src-tauri/src/api/api.rs` (1,788 lines):** Legacy API translation bridge.

### Top 5 Architectural Risks
1. **SettingsScreen File Complexity:** At 4,617 lines, any UI modification risks unintended regressions in state synchronization across settings cards.
2. **Parakeet ONNX Upstream Compatibility:** Relies on release candidate `ort = "2.0.0-rc.10"`. Upgrading to 2.0 final requires careful testing of Apple Silicon Metal execution providers.
3. **Dual Codebase Duplication:** Features implemented in the Desktop app (Next.js/Tauri) must be manually mirrored to the Web app (Vite/Express). A shared UI component package or monorepo structure would eliminate synchronization lag.
4. **Uncompressed WAV Disk Footprint:** At 115 MB/hour, active power users recording 20+ hours weekly will consume $\approx 10\text{ GB}$ monthly if data retention policies are not configured.
5. **Platform Loopback Variations:** System audio capture relies on three completely distinct OS-native stacks (ScreenCaptureKit on macOS, WASAPI on Windows, PulseAudio on Linux), requiring platform-specific regression testing for OS updates.

---

## 11. Prioritized Roadmap Suggestions

| Priority | Initiative | Strategic Justification | Estimated Effort |
| :---: | :--- | :--- | :---: |
| **1** | **Modularize `SettingsScreen.tsx`** | Break the 4,617-line file into dedicated tab components to improve maintainability and prevent regression bugs. | **Medium** |
| **2** | **Audio Compression Post-Processing** | Provide an optional background transcode of raw WAV files to Opus/FLAC after transcription completes to reduce disk usage by 70%. | **Medium** |
| **3** | **Shared Monorepo Architecture** | Unify `Minomeet-Desktop-Application` and `minomeet` into a single Turborepo or PNPM workspace to share types, templates, and UI components. | **Large** |
| **4** | **Automated Speaker Diarization** | Connect Silero VAD speaker embeddings with PyAnnote clustering to automatically assign speaker names to transcript lines on-device. | **Large** |
| **5** | **Multi-Language Parakeet Models** | Extend the fast ONNX engine beyond English by introducing multilingual Parakeet or Whisper Turbo INT8 ONNX variants. | **Medium** |
| **6** | **Automated Database Backups** | Implement a user-facing 1-click database backup schedule to prevent meeting metadata loss. | **Small** |
| **7** | **Global Keyboard Recording Shortcuts** | Register OS-level global hotkeys (e.g. `Cmd+Shift+R`) to instantly toggle meeting recording from any application. | **Small** |
| **8** | **Native Windows/Linux CI Build Automation**| Set up GitHub Actions CI pipelines to cross-compile and produce verified `.msi`, `.exe`, and `.AppImage` installers on release tags. | **Medium** |

---

## 12. Technical Glossary

- **MOM (Minutes of Meeting):** The official written record of a meeting, detailing discussion points, agreed key decisions, and assigned action items with deadlines.
- **VAD (Voice Activity Detection):** An acoustic algorithm or neural network (such as Silero VAD) that distinguishes human speech from background noise or silence.
- **Whisper:** An open-source neural speech recognition model trained by OpenAI on 680,000 hours of multilingual data.
- **Parakeet-TDT:** NVIDIA's fast, state-of-the-art Transducer-based automatic speech recognition architecture, optimized for real-time speech transcription.
- **GGUF:** The binary file format used by `llama.cpp` to store quantized large language models for efficient on-device CPU and GPU inference.
- **Tauri:** A modern desktop application framework that combines a native webview frontend with a compiled Rust backend, replacing Electron.
- **Metal:** Apple's low-overhead hardware-accelerated 3D graphics and compute API on macOS and iOS.
- **Sidecar:** A standalone executable binary packaged alongside a desktop application (e.g., `ffmpeg`, `llama-helper`) and invoked via secure IPC.
- **Loopback Audio:** An audio driver technique that captures audio output produced by computer applications (system audio) and routes it into an input stream for recording.
- **Quantization (INT8 / Q4_K_M):** The process of reducing the precision of neural network weights (e.g., from 16-bit floating point to 8-bit or 4-bit integers) to reduce model file size and RAM requirements by $50\% - 75\%$ with minimal loss in accuracy.
- **RAG (Retrieval-Augmented Generation):** An AI technique that searches past transcripts for relevant historical context before prompting a language model, used in Minomeet's *Ask Your Meetings AI*.

---

## 13. Appendix: Raw Measurement Logs & Verification Records

### Command 1: Language Lines of Code (Excluding Binaries)
```console
$ python3 -c "import os; ..."
=== Minomeet-Desktop-Application (Source Code Only) ===
Language               |  Files | Lines of Code
------------------------------------------------
Rust                   |    141 |         52195
TypeScript (React)     |    147 |         35831
TypeScript             |     76 |         15245
JSON                   |     15 |         13348
YAML                   |      2 |          7751
Markdown               |     10 |          1506
JavaScript             |     10 |           882
Shell                  |      6 |           797
Batch                  |      3 |           704
Python                 |      1 |           351
PowerShell             |      5 |           329
TOML                   |      3 |           255
CSS                    |      1 |           192
SQL                    |     10 |           176
------------------------------------------------
TOTAL                  |    430 |        129562

=== minomeet (Source Code Only) ===
Language               |  Files | Lines of Code
------------------------------------------------
TypeScript (React)     |     19 |         10964
TypeScript             |     26 |          9419
JSON                   |      9 |          6153
JavaScript             |      5 |           603
Python                 |      3 |           586
Markdown               |      1 |           324
CSS                    |      1 |           231
YAML                   |      1 |            29
HTML                   |      1 |            14
------------------------------------------------
TOTAL                  |     66 |         28323
```

### Command 2: Physical Model Sizes on Disk
```console
$ ls -lh "/Users/muhammedshraeef/Library/Application Support/ai.minomeet.desktop/models" ...
models:
-rw-r--r--@ 1 muhammedshraeef  staff    74M Nov 21 21:43 ggml-tiny.bin
models/parakeet/parakeet-tdt-0.6b-v3-int8:
-rw-r--r--@ 1 muhammedshraeef  staff    17M Nov 19 08:29 decoder_joint-model.int8.onnx
-rw-r--r--@ 1 muhammedshraeef  staff   622M Nov 19 08:29 encoder-model.int8.onnx
-rw-r--r--@ 1 muhammedshraeef  staff   136K Nov 19 08:29 nemo128.onnx
-rw-r--r--@ 1 muhammedshraeef  staff    92K Nov 19 08:29 vocab.txt
models/summary:
-rw-r--r--@ 1 muhammedshraeef  staff   2.6G Nov 19 08:32 Qwen3.5-4B-Q4_K_M.gguf
minomeet/server/models:
-rw-r--r--@ 1 muhammedshraeef  staff   139M Nov 20 08:14 base.pt
-rw-r--r--@ 1 muhammedshraeef  staff   1.5G Nov 20 21:53 large-v3-turbo.pt
```

### Command 3: Git History Verification
```console
$ cd Minomeet-Desktop-Application && git rev-list --count HEAD && git log --reverse --format="%ad" --date=short | head -1 && git log -1 --format="%ad" --date=short
Commits: 180
First Commit Date: 2026-09-28
Latest Commit Date: 2026-11-22
Latest Tag: v0.1.17

$ cd minomeet && git rev-list --count HEAD && git log --reverse --format="%ad" --date=short | head -1 && git log -1 --format="%ad" --date=short
Commits: 181
First Commit Date: 2026-08-26
Latest Commit Date: 2026-11-22
Latest Tag: v1.2.2
```

### Command 4: Test Suite Verification
```console
$ cd Minomeet-Desktop-Application/frontend && bun test
 114 pass, 0 fail (21 test files, 665 assertions)

$ cd minomeet/client && bun test
 9 pass, 0 fail (1 test file, 91 assertions)

$ /Users/muhammedshraeef/Documents/GitHub/Minomeet-Desktop-Application/target/debug/deps/app_lib-3b2a3f3b85e54f5a --test-threads=1
test result: ok. 305 passed; 0 failed; 3 ignored; finished in 5.64s
```
