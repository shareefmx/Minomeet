# 08 — Reference Project Analysis & Architectural Decisions

This document captures the external reference implementations and audio/ML crates evaluated during the redesign of Minomeet AI Interpreter (Beta) to an incoming-only architecture, along with license compatibility and integration decisions.

## 1. Evaluation Summary

| Reference / Crate | Domain | License | Decision | Rationale |
|---|---|---|---|---|
| **Cicada** (`wquguru/cicada`, commit `be9785d5`) | macOS CoreAudio process tap, sequential TTS queue, live mixing | Apache-2.0 | **Adopted concepts (Reimplemented natively in Rust)** | Informed PID-excluded CoreAudio tap semantics (`TapMuteBehavior`), sequential TTS queue, and mix ducking concepts without importing virtual-mic requirements. |
| **whisper.cpp** (`ggml-org/whisper.cpp`, `whisper-rs = "0.13.2"`) | Local multilingual speech-to-text | MIT | **Kept / Integrated** | Runs all 12 cataloged GGML Whisper models (including `tiny`, `base`, `small`, `medium`, `large-v3`, `large-v3-turbo`, and `.en` / quantized variants) in-process. |
| **Parakeet TDT v2 / v3** (`istupakov/parakeet-tdt-0.6b-{v2,v3}-onnx`) | Fast ONNX STT | CC-BY-4.0 / Apache-2.0 compatible ONNX runtime | **Kept / Registry-scoped** | Retained for fast English (`v2`) and 25 European languages (`v3`), while backend registry marks unsupported languages (e.g., `hi`, `ml`) as `Incompatible` with in-popup Whisper alternatives. |
| **CPAL** (`cpal = "0.15.3"`) & **cidre** | Cross-platform audio I/O & macOS CoreAudio tap | Apache-2.0 / MIT | **Kept** | Existing CoreAudio tap (`ca::TapMuteBehavior::MuttedWhenTapped`) isolates remote app audio from Minomeet's own TTS playback. |
| **WebRTC NLMS + DTD AEC** | Acoustic Echo Cancellation | BSD-3-Clause (concept) | **Reimplemented cleanly in Rust** | Existing `EchoCancellationProcessor` in `frontend/src-tauri/src/audio/audio_processing.rs` upgraded from O(N) `Vec::remove(0)` history shifts to O(1) `VecDeque` + Double-Talk Detection, fed by live `LocalPlaybackMixStream` output. |
| **Silero VAD / SegmentCutter / nnnoiseless** | Voice Activity Detection & noise suppression | MIT / BSD-3-Clause | **Kept** | Continues segmenting microphone and system streams into independent utterance buffers before STT. |
| **sysinfo** (`sysinfo = "0.32"`) | Disk space & system diagnostics | MIT | **Used directly** | Validates available target partition disk space before starting Whisper model downloads in `model_manager.rs`. |
| **BlackHole / Virtual Mic Drivers** | Virtual microphone routing | GPLv3 (BlackHole) / OS driver install | **Rejected for new workflow** | Incoming-only design requires zero virtual microphones and never installs privileged kernel/audio drivers. |
| **piper1-gpl** | Local neural TTS | GPLv3 | **Rejected** | Excluded due to GPLv3 license incompatibility with desktop distribution; local TTS uses OS native capabilities (`say` on macOS). |
| **SeamlessM4T** | Multimodal S2ST | CC-BY-NC-4.0 | **Rejected** | Excluded due to non-commercial license restriction. |

## 2. Why Incoming-Only Eliminated Virtual Microphone Complexity

1. **Zero Call-App Reconfiguration:** Physical microphone continues feeding Google Meet, Zoom, or Microsoft Teams directly so remote participants hear the user's real voice without installing or switching to virtual audio devices.
2. **No Recursive Translation Loops:** Physical microphone speech is transcribed as `YOU` (`translation_status = "original_only"`, `translated_text = None`) and never enters translation or TTS synthesis.
3. **Speaker Reference Accuracy:** `LocalPlaybackMixStream` captures the exact digital signal sent to headphones/speakers (20% original remote system audio + 100% generated TTS) and feeds it at `48000 Hz` into `RecordingState::feed_aec_reference`, replacing incomplete raw system-only AEC references when interpreter playback is active.

## 3. Trusted Model Distribution Sources

- Whisper GGML files are resolved exclusively through `trusted_model_url` (`frontend/src-tauri/src/whisper_engine/whisper_engine.rs`) using allowlisted Hugging Face `ggerganov/whisper.cpp` URLs.
- Arbitrary external download URLs and path-traversal model IDs are rejected by `validate_model_id_safe` in `frontend/src-tauri/src/interpreter/model_manager.rs`.
- Downloaded binaries undergo atomic `.tmp` staging plus GGML/GGUF magic-header validation (`validate_model_file`, `validate_ggml_header_file`) before activation.
