# Transcription models

## 1. Purpose and user-visible behavior
The model screens list, download, retry, cancel, validate, load, and delete speech models. Whisper and Parakeet engines are local inference paths once the files are installed.

## 2. Where it lives
UI: `components/TranscriptSettings.tsx`, `WhisperModelManager.tsx`, `ParakeetModelManager.tsx`, `services/api.ts`, `hooks/useTranscriptionModels.ts`; native: `whisper_engine/commands.rs`, `parakeet_engine/commands.rs`, engine implementations and app-data models directory.

## 3. High-level architecture diagram
```mermaid
%% Title: Transcription model architecture
%% Caption: The model manager UI calls Whisper/Parakeet commands; Rust downloads and validates files in app-data before loading.
flowchart LR
  UI[WhisperModelManager and ParakeetModelManager] --> API[services/api.ts]
  API --> W[whisper_download_model / whisper_load_model]
  API --> P[parakeet_download_model / parakeet_load_model]
  W --> WE[whisper_engine/whisper_engine.rs]
  P --> PE[parakeet_engine/parakeet_engine.rs]
  WE --> Disk[(app_data/models)]
  PE --> Disk
  WE --> HF[huggingface.co]
  PE --> HF
  API --> Status[model status and readiness]
```

*Caption: The model manager UI calls Whisper/Parakeet commands; Rust downloads and validates files in app-data before loading.*

## 4. Main flow sequence diagram
```mermaid
%% Title: Transcription model sequence
%% Caption: The UI checks availability, downloads the selected model with progress, validates it, then loads and saves the active transcript configuration.
sequenceDiagram
  participant UI as TranscriptSettings.tsx
  participant API as services/api.ts
  participant Rust as model command modules
  participant HF as Hugging Face
  participant Disk as app_data/models
  UI->>API: refresh model list/readiness
  API->>Rust: whisper_get_available_models / parakeet_get_available_models
  UI->>Rust: whisper_download_model or parakeet_download_model
  Rust->>HF: download pinned model URL
  HF-->>Rust: model bytes
  Rust->>Disk: verify and store files
  Rust-->>UI: model-download-progress / completion event
  UI->>Rust: whisper_load_model or parakeet_load_model
  UI->>Rust: api_save_transcript_config
```

*Caption: The UI checks availability, downloads the selected model with progress, validates it, then loads and saves the active transcript configuration.*

## 5. State machine (if any)
```mermaid
%% Title: Transcription model lifecycle
%% Caption: The frontend model status union includes download, pause, installed, and error values; the backend validates and loads model files.
stateDiagram-v2
  [*] --> NotDownloaded
  NotDownloaded --> Downloading: download model
  Downloading --> Paused: pause/cancel with resumable state
  Paused --> Downloading: retry/resume
  Downloading --> Downloaded: verify succeeds
  Downloading --> Error: download/verification failure
  Error --> Downloading: retry
  Downloaded --> Loaded: load model
  Loaded --> Downloaded: unload or switch model
  Downloaded --> NotDownloaded: delete model
  Loaded --> NotDownloaded: unload and delete
```

*Caption: The frontend model status union includes download, pause, installed, and error values; the backend validates and loads model files.*

## 6. Data and network flow
Model weights are downloaded from Hugging Face and stored under app-data `models/`. The Rust model managers maintain download progress and file validation; frontend localStorage keeps download UI state and active selection IDs. No model audio is sent to a remote host during local inference.

## 7. Commands and events used
Whisper commands: `whisper_init`, `whisper_get_available_models`, `whisper_load_model`, `whisper_get_current_model`, `whisper_is_model_loaded`, `whisper_validate_model_ready`, `whisper_download_model`, `whisper_cancel_download`, `whisper_delete_corrupted_model`, `whisper_get_models_directory`. Parakeet equivalents plus `parakeet_retry_download` and `open_parakeet_models_folder`. Events include `model-download-progress`, `parakeet-model-download-progress`, `parakeet-model-loading-started/completed/failed`.
See the linked exhaustive inventory in [05-tauri-commands-and-events.md](../05-tauri-commands-and-events.md).

## 8. Error handling and fallbacks
Model downloads can be cancelled/retried, corrupted downloads can be removed, and readiness checks guard transcription. UI helpers display RAM/size guidance if model metadata supplies it. Network/download integrity behavior is engine-specific.

## 9. Settings that affect it
`transcriptionEngine`, transcription provider/model, language, selected active model. Defaults declared in Rust include `large-v3-turbo` Whisper and `parakeet-tdt-0.6b-v3-int8` Parakeet.

## 10. Tests that cover it
`frontend/tests/lib/transcription-model-readiness.test.ts`, model settings/onboarding tests; native model tests in `whisper_engine/whisper_engine.rs`, `parakeet_engine/parakeet_engine.rs`, and `interpreter/model_manager.rs`.

## 11. Known limitations and Not verified items
Weights are not bundled in this checkout. Model license terms are Not verified. `builtin_ai_get_models_directory` is called by a frontend helper but is absent from the native handler registration list.