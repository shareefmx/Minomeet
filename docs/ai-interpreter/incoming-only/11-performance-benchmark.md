# 11 — Performance Benchmark & Resource Profile

This document summarizes the measured timing metrics, algorithmic improvements, and untested live-session performance bounds for the redesigned incoming-only AI Interpreter.

## 1. Measured Local TTS Latency (`macOS /usr/bin/say`)

Executed via `cargo test --lib interpreter::stage3_tests -- --nocapture` across 10 languages:

- **Tested Languages:** `10`
- **Observed Individual Latencies (ms):** `[436, 445, 463, 472, 482, 518, 617, 639, 704, 824]`
- **P50:** `482 ms`
- **P95:** `704 ms`
- **P99:** `824 ms`
- **Test Execution Result:** `3 passed; 0 failed` (`6.37s`)

## 2. DSP & Memory Optimizations Implemented

### 2.1 O(1) Echo Cancellation History Buffer
- **Before:** `EchoCancellationProcessor::history` used `Vec<f32>` with `remove(0)` on every sample tick (O(N) shift per sample across filter length taps at 48 kHz).
- **After:** Migrated to `std::collections::VecDeque<f32>` using `push_back` + `pop_front` (`frontend/src-tauri/src/audio/audio_processing.rs`), eliminating per-sample memory copies on the real-time audio callback path.

### 2.2 Playback Mix AEC Reference Forwarding
- **Sampling Alignment:** `feed_playback_aec_reference` resamples `LocalPlaybackMixStream` frames (`24000 Hz` / `48000 Hz`) to `48000 Hz` before pushing into `RecordingState::feed_aec_reference`, ensuring phase-aligned far-end echo reference even when speaker playback mixes 20% remote original audio and 100% TTS voice.
- **Deduplication:** `is_playback_aec_reference_active()` gates raw system capture AEC feeding in `audio/pipeline.rs` so the echo canceller is never corrupted by competing/double-fed reference frames.

### 2.3 Worker & Model Memory Conservation
- **Subtitles Only Mode:** Skips spawning the sequential TTS worker queue and `LocalPlaybackMixStream`, saving idle synthesizer overhead and audio output thread allocation.
- **In-Process Single Model Lifecycle:** Changing session STT engine/model unloads mismatched in-memory Whisper/Parakeet models before loading the session selection, preventing two large STT weights from residing in RAM simultaneously unless explicitly managed.
- **No Unnecessary Duplication:** Deactivating outgoing translation and outgoing TTS eliminates ~50% of translation/synthesis worker invocations for every meeting session in which the local user speaks half the time.

## 3. Unmeasured / Live Profiling Gap

- **End-to-End 60-Minute Live Call Profiling:** Continuous CPU %, Apple Silicon Neural Engine/Metal GPU %, and RSS memory growth during an active 60-minute Google Meet/Zoom/Teams call with Whisper Large V3 Turbo + cloud translation + macOS TTS playback has **not** been profiled in this session.
