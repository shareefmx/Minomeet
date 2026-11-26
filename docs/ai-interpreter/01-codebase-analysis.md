# 01 — Deep Codebase Analysis (Stage 1)

**Date:** 2026-11-26  
**Branch:** `feat/ai-interpreter` (branched cleanly from `main` at `d4ea367`)  
**Host Verified:** macOS 27.0.1 (arm64 Apple M5, 16 GB RAM)

---

## 1. Real `Start Recording` End-to-End Trace

1. **Sidebar Trigger (`frontend/src/components/layout/Sidebar.tsx`, 699 lines)**:
   - Renders `Start Recording` in mobile drawer (L129–145), expanded sidebar (L164–179), and collapsed icon rail (L194–208).
   - Calls `startRecording()` / `stopRecording()` on `MeetingContext`.
2. **Frontend Session Orchestration (`frontend/src/context/MeetingContext.tsx`, 1677 lines)**:
   - `startRecording` (L913–1000) resets `liveReducerRef`, sets `isRecording = true`, navigates to `RecordingScreen`, starts timer, and calls `speechService.startCapture(...)`.
   - `stopRecording` (L1002+) stops capture, computes duration, calls `api.createMeeting(...)`, triggers `NameMeetingModal` or opens `NotesScreen`.
3. **Speech Event Bridge (`frontend/src/services/speech.ts`, 506 lines)**:
   - Invokes Tauri `start_recording_with_devices_and_meeting` and subscribes to `segment-open`, `segment-partial`, `segment-final`, `transcript-update`, `recording-paused`, `recording-resumed`, and `recording-stopped`.
4. **Backend Command & Device Resolution (`frontend/src-tauri/src/audio/recording_commands.rs`, 3060 lines)**:
   - Serializes startup via `acquire_engine_lifecycle_lock()`.
   - Validates STT readiness via `transcription::validate_transcription_model_ready(&app)`.
   - Resolves microphone (`resolve_mic_or_default`) and system audio (`resolve_system_for_start`), triggers macOS `wake_audio_connection` + `verify_microphone_access()`, and initializes `RecordingManager` + `AudioPipelineManager`.
5. **Dual-Stream Capture (`frontend/src-tauri/src/audio/capture/core_audio.rs`, 445 lines; `stream.rs`)**:
   - Microphone captured via `cpal`.
   - macOS system audio captured via Core Audio Process Tap (`ca::TapDesc::with_mono_global_tap_excluding_processes(&cidre::ns::Array::new())` at L91 on `main`). **Critical Stage 1 finding**: on `main`, the exclusion list is empty, meaning any audio played by Minomeet itself on macOS would be recaptured by the system audio tap unless Minomeet's own PID is excluded (`ca::Process::with_pid(std::process::id() as _)`).
6. **Audio Mixing, AEC, VAD & Segmentation (`frontend/src-tauri/src/audio/pipeline.rs`, 1473 lines; `segment_cutter.rs`, 1397 lines)**:
   - `AudioPipelineManager::emit_mixed_window` (L1151+) mixes mic and system windows only for `recording_sender_for_mixed` (`RecordingSaver`).
   - Crucially, **before mixing**, `Self::emit_mixed_window` runs `self.mic_vad` (Silero) on `mic_window` and `self.sys_vad` (Silero) on `sys_window`, and feeds `SegmentCutter::push_frames(mic_slice, sys_slice)` separately.
   - `EchoCancellationProcessor` (256-tap NLMS in `audio_processing.rs`) is attached to `DeviceType::Microphone` (L757–766) with reference samples fed by `DeviceType::System` (L750–752).
7. **STT Worker (`frontend/src-tauri/src/audio/transcription/worker.rs`, 771 lines; `engine.rs`, 443 lines)**:
   - Single-worker pool (`NUM_WORKERS = 1`) dispatches `SegmentWorkItem` (`Partial` or `Final`) to `WhisperEngine` or `ParakeetEngine`.
   - Each `TranscriptUpdate` already carries `segment_id`, `sequence_id`, `source` / `speaker_tag` (`Microphone` vs `System`), `is_partial`, `start_ms`, `end_ms`, `audio_start_time`, `audio_end_time`.
   - **Critical Stage 1 finding**: `WhisperEngine::transcribe_audio_with_confidence` (L545+) returns `(text, confidence, is_partial)` but discards Whisper's detected language ID. And `Whisper` supports 99 languages while `Parakeet TDT 0.6B v3` covers 25 European languages only.
8. **Persistence, AI Providers & Error UX**:
   - SQLite via `sqlx 0.8` (`migrations/` has 15 migrations on `main`; `meetings`, `transcripts`, `summary_processes`, `settings`, `transcript_settings`, `calendar_*`).
   - AI providers & API keys are unified under `summary/ai_provider_store.rs` (1278 lines) + `summary/keychain.rs` + `summary/llm_client.rs` (1008 lines).
   - AI failures surface via `AiErrorToastHost.tsx` (`"AI not working"` bottom-right card).

---

## 2. Reusable Pieces & Minimal Hook Points

### Reusable As-Is (No Behavior Changes)
- Dual capture (`cpal` + CoreAudio Process Tap), `SegmentCutter` + `SileroFrameDetector`, `WhisperEngine` / `ParakeetEngine`, `RecordingSaver`, `NameMeetingModal`, `ai_provider_store` / `llm_client` / `keychain`, `AiErrorToastHost`, and `database/manager.rs`.

### Minimal Hook Points Required for `AI Interpreter (Beta)`
| Area | File | Hook / Extension | Normal `Start Recording` Impact |
|---|---|---|---|
| Backend Module | `src-tauri/src/lib.rs` | `pub mod interpreter;` + Tauri IPC commands | None |
| CoreAudio Exclusion | `src-tauri/src/audio/capture/core_audio.rs` | Interpreter-only tap options (`exclude_own_pid`, optional `TapMuteBehavior::MuttedWhenTapped`) | Unchanged when not in interpreter mode |
| STT Hook | `src-tauri/src/audio/transcription/worker.rs` | Single `AtomicBool::load(Relaxed)` check after `Final` segment emit (returns immediately when `false`) | Zero overhead (< 1 ns) |
| Language Reporting | `src-tauri/src/whisper_engine/whisper_engine.rs` | Keep `transcribe_audio_with_confidence` signature intact; add sibling method returning detected language | Zero change to existing callers |
| Sidebar Entry | `frontend/src/components/layout/Sidebar.tsx` | Insert `AI Interpreter` button + `Beta` badge directly below `Start Recording` | `Start Recording` & `Import Recording` unchanged |
| Settings & Modals | `SettingsScreen.tsx`, `RecordingScreen.tsx`, `NotesScreen.tsx`, `App.tsx`, `MeetingContext.tsx` | Guard all interpreter UI behind `isInterpreterActive` / `meeting.isInterpreter` / `'interpreter'` tab | Normal screens untouched |

---

## 3. Baseline Verification on Clean `main` (`d4ea367`)

- `pnpm exec tsc --noEmit`: **PASS (0 errors)**
- `bun test`: **399 passed, 0 failed** (54 files)
- `cargo check`: **PASS**
- `cargo test --lib`: **427 passed, 0 failed, 2 ignored**
- Local `models/` inspected (names/sizes only): `ggml-base.bin` (141M), `parakeet-tdt-0.6b-v3-int8`, `Qwen3.5-2B-Q4_K_M.gguf` (135M), `Qwen3.5-4B-Q4_K_M.gguf` (2.6G).
- Local audio devices (`system_profiler SPAudioDataType`): `MacBook Air Microphone`, `MacBook Air Speakers` (no BlackHole currently installed).
