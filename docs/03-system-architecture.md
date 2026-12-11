# 03. System architecture

## Context

The human uses the React UI in a Tauri webview. The UI invokes native commands and listens for events. Rust services own audio capture, model inference orchestration, SQLite access, OAuth loopback handling, and filesystem work. Providers and calendar APIs are contacted only when their features are used; local inference does not require those remote APIs.

```mermaid
%% Title: System context
%% Caption: The desktop webview talks to the Rust process over Tauri IPC; Rust owns local resources and selected external integrations.
flowchart LR
  Person[Meeting user] --> UI[frontend/src/App.tsx]
  UI --> IPC[Tauri invoke and event IPC]
  IPC --> Native[frontend/src-tauri/src/lib.rs app_lib]
  Native --> Local[SQLite, audio folders, downloaded models]
  Native --> OS[Audio devices, permissions, notifications]
  Native --> Model[Local Whisper, Parakeet, llama-helper]
  Native --> AI[OpenAI, Anthropic, Gemini, Groq, OpenRouter, Ollama]
  Native --> Calendar[Google Calendar and Microsoft Graph]
  UI --> Hook[Optional action-item webhook]
```

## Containers

```mermaid
%% Title: Desktop containers and data stores
%% Caption: Static Next output is hosted inside the Tauri webview; native Rust code accesses SQLite, files, audio APIs, and bundled tools.
flowchart TB
  subgraph App[Minomeet desktop process boundary]
    Webview[Next.js static export in Tauri WebView]
    Rust[app_lib Rust commands and services]
    DB[(SQLite meeting_minutes.sqlite)]
    Files[(Recordings, model files, preferences)]
    Whisper[whisper-rs and ONNX Runtime]
    Llama[llama-helper sidecar]
    FFmpeg[ffmpeg sidecar]
    Webview <-->|invoke / event| Rust
    Rust --> DB
    Rust --> Files
    Rust --> Whisper
    Rust --> Llama
    Rust --> FFmpeg
  end
  Rust --> AudioOS[CPAL and platform audio backends]
  Rust --> Remote[Provider and calendar HTTPS endpoints]
```

## Layers and process model

| Layer | Main code | Responsibility |
|---|---|---|
| UI | `frontend/src/App.tsx`, `components/screens`, `components/modals` | Navigation, forms, live status, editors, dialogs, and user preferences. |
| Bridge | `@tauri-apps/api/core` `invoke`, `@tauri-apps/api/event` `listen` | JSON arguments/results and named events between webview and native app. |
| Native services | `frontend/src-tauri/src/{audio,api,database,summary,calendar,interpreter,notifications}` | Audio, persistence, inference orchestration, OAuth, and OS operations. |
| Data | SQLite, Tauri Store JSON, localStorage, meeting folders | Meeting records, settings, account/event metadata, model and media files. |
| External | Configured LLM/calendar endpoints, Hugging Face model downloads, optional webhook | Cloud inference, calendar sync, model download, and user-directed exports. |

The Tauri process hosts the webview and Rust library. `llama-helper` is configured as an external binary; FFmpeg is another external binary. Whisper and Parakeet inference libraries are linked into Rust. CPAL and platform capture callbacks run on native audio threads. Async handlers and services use Tokio; worker queues and parallel processing are explicit in `audio/transcription` and `whisper_engine/parallel_processor.rs`. Exact OS thread scheduling and runtime worker counts are **Not verified** without a runtime trace.

## IPC contract

The `generate_handler!` list in `frontend/src-tauri/src/lib.rs` registers 287 unique Tauri commands, including a macOS-conditional command. Frontend callers use `invoke(commandName, args)`; Tauri maps serializable Rust arguments/results to webview JSON. Native events use `Emitter::emit` and frontend listeners use `listen`. The exhaustive reference is [commands and events](05-tauri-commands-and-events.md).

Not every command is called through a literal frontend invoke. `services/interpreter.ts` also uses dynamic dispatch. Five literal UI command strings do not match the registered command list; see [known issues](11-known-issues-and-limitations.md).
