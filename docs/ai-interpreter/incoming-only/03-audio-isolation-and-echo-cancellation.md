# 03 — Audio Isolation & Acoustic Echo Cancellation (AEC)

## Multi-Layer Isolation Strategy

### Layer 1: Digital CoreAudio Tap Isolation (`audio/capture/core_audio.rs`)
- When `INTERPRETER_ACTIVE` is true on macOS, `CoreAudioCapture::new()` excludes Minomeet's own PID (`ca::Process::with_pid(std::process::id())`) from `ca::TapDesc::with_mono_global_tap_excluding_processes`.
- When incoming voice playback (`should_mute_tapped_system_output()`) is active, sets `ca::TapMuteBehavior::MuttedWhenTapped` so direct browser/meeting-app speaker output is muted by CoreAudio and played exclusively through `LocalPlaybackMixStream` (`20%` remote + `100%` TTS), preventing dual playback paths.
- Local macOS TTS (`/usr/bin/say`) writes PCM to a temporary WAV file rather than playing via a separate helper audio stream.

### Layer 2: Live Mixed-Playback AEC Reference (`tts_queue.rs`, `session.rs`, `audio_processing.rs`)
- `LocalPlaybackMixStream::open_with_aec_sink` taps the exact mixed mono playback frame `(o_s * eff_og + t_s * tg) * mg` and forwards it (resampled to `48000 Hz`) to `RecordingState::feed_aec_reference` via `feed_playback_aec_reference`.
- In `audio/pipeline.rs`, raw `DeviceType::System` reference feeding is skipped whenever `is_playback_aec_reference_active()` is true so the NLMS canceller receives one coherent speaker reference combining both remote audio and TTS.
- `EchoCancellationProcessor::history` (`audio/audio_processing.rs`) migrated from `Vec::remove(0)` to O(1) `VecDeque` ring operations with Double-Talk Detection (`d_energy < 4.0 * (y_hat * y_hat + 0.01)`), preserving simultaneous genuine microphone speech.

### Layer 3–5: VAD, Diagnostics & Guided Speaker Warning
- Post-AEC noise suppression (`nnnoiseless`), high-pass filter, normalization, and `SegmentCutter`/VAD gate STT input.
- `InterpreterDiagnostics` exposes `echoCancellationActive`, `aecReferenceFramesFed`, and `headphoneRecommendedWarning` (shown when a physical speaker device is selected instead of headphones).
- Microphone recording is never muted during TTS playback.
