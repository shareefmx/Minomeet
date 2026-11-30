# Import audio and video

## 1. Purpose and user-visible behavior
The import dialog validates a selected media path, extracts or decodes audio, runs VAD and speech recognition, then saves a meeting and transcript. A progress view reports stage and weighted progress and allows cancellation.

## 2. Where it lives
UI: `modals/ImportAudioModal.tsx`, `hooks/useImportAudio.ts`, `services/api.ts`; native: `audio/import.rs`, `audio/ffmpeg.rs`, `audio/decoder.rs`, `audio/vad.rs`, recording folders and DB repositories.

## 3. High-level architecture diagram
```mermaid
%% Title: Import architecture
%% Caption: The import dialog starts a native job that validates media, uses FFmpeg when required, decodes/resamples, transcribes, then persists results.
flowchart LR
  UI[ImportAudioModal.tsx and useImportAudio.ts] --> Cmd[select_and_validate_audio_command / start_import_audio_command]
  Cmd --> Job[audio/import.rs ImportJob]
  Job --> FFmpeg[ffmpeg sidecar when extraction is needed]
  Job --> Decoder[audio/decoder.rs and Symphonia]
  Job --> VAD[audio/vad.rs]
  VAD --> STT[Parakeet or Whisper engine]
  STT --> DB[(meetings and transcripts tables)]
  Job --> Folder[(meeting folder and metadata.json)]
  Job --> Events[import-progress / import-complete / import-error]
```

*Caption: The import dialog starts a native job that validates media, uses FFmpeg when required, decodes/resamples, transcribes, then persists results.*

## 4. Main flow sequence diagram
```mermaid
%% Title: Import sequence
%% Caption: The user selects a file, the backend validates and transcribes it, and import events update the UI until the meeting is saved.
sequenceDiagram
  actor User
  participant UI as ImportAudioModal.tsx
  participant Hook as useImportAudio.ts
  participant Job as audio/import.rs
  participant Media as FFmpeg / decoder
  participant STT as Parakeet or Whisper
  participant DB as SQLite
  User->>UI: Choose media file
  UI->>Hook: validate and start import
  Hook->>Job: start_import_audio_command or import_start
  Job->>Media: inspect/extract/decode/resample
  Media-->>Job: audio samples and metadata
  Job->>STT: transcribe VAD segments
  STT-->>Job: transcript segments
  Job->>DB: persist meeting and transcripts
  Job-->>UI: import-progress then import-complete / import-error
  User->>Job: cancel_import_command or import_cancel
```

*Caption: The user selects a file, the backend validates and transcribes it, and import events update the UI until the meeting is saved.*

## 5. State machine (if any)
```mermaid
%% Title: Import job states
%% Caption: The Rust import stage enum includes failed and cancelled terminal states and emits completion/error events.
stateDiagram-v2
  [*] --> Validating
  Validating --> Extracting: media requires extraction
  Validating --> Decoding: audio input
  Extracting --> Decoding: FFmpeg success
  Decoding --> Transcribing: audio decoded
  Transcribing --> Saving: segments complete
  Saving --> Completed: database/folder save succeeds
  Validating --> Failed: unsupported or invalid file
  Extracting --> Failed: FFmpeg error
  Decoding --> Failed: decode error
  Transcribing --> Failed: model error
  Validating --> Cancelled: cancellation
  Extracting --> Cancelled: cancellation
  Decoding --> Cancelled: cancellation
  Transcribing --> Cancelled: cancellation
  Completed --> [*]
  Failed --> [*]
  Cancelled --> [*]
```

*Caption: The Rust import stage enum includes failed and cancelled terminal states and emits completion/error events.*

## 6. Data and network flow
Supported input extensions are enumerated in `audio/storage.rs` as mp3, wav, m4a, aac, flac, ogg, opus, mp4, mov, mkv, webm, and caf. Import reads the selected file, extracts/decodes/resamples audio, runs VAD/segmentation/STT, then writes meeting/transcript rows and folder metadata. FFmpeg is a local sidecar; remote model downloads occur only if the selected model is absent.

## 7. Commands and events used
Commands: `select_and_validate_audio_command`, `validate_audio_file_command`, `start_import_audio_command`, `cancel_import_command`, `is_import_in_progress_command`, `import_start`, `import_status`, `import_cancel`, `get_ffmpeg_status`, `download_ffmpeg_tool`. Events: `import-progress`, legacy `import-progress-legacy`, `import-saved`, `import-complete`, `import-cancelled`, `import-error`, `ffmpeg-download-progress`.
See the linked exhaustive inventory in [05-tauri-commands-and-events.md](../05-tauri-commands-and-events.md).

## 8. Error handling and fallbacks
File validation and stage errors become job status/events. Cancellation tokens/flags are checked during extraction, decoding, resampling, and transcription. FFmpeg availability can be checked before operations that need it. Rust tests cover unsupported files and cancellation in `audio/import.rs`.

## 9. Settings that affect it
Transcription engine/model and language; default Parakeet model; `autoSummary`; audio format/retention settings; FFmpeg availability.

## 10. Tests that cover it
`frontend/tests/components/import-modal-redesign.test.tsx`, `notes-screen-and-import-fixes.test.tsx`; native import and decoder tests in `audio/import.rs`, `audio/decoder.rs`, and `audio/ffmpeg.rs`.

## 11. Known limitations and Not verified items
Import event payloads exist in both legacy and job-ID forms. The UI uses a legacy start command in one path while `services/api.ts` also wraps `import_start`, `import_status`, and `import_cancel`. Whether every path presents identical weighted progress is Not verified.