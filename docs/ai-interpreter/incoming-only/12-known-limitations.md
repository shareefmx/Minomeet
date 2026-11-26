# 12 — Known Limitations & Platform Constraints

This document captures genuine technical, acoustic, OS-level, and testing limitations of the incoming-only AI Interpreter architecture.

## 1. Acoustic Physics Without Headphones (Speaker Playback Mode)

- Even with `VecDeque`-optimized NLMS Echo Cancellation and `LocalPlaybackMixStream` mixed speaker reference feeding (`48000 Hz`), nonlinear loudspeaker distortion, room reverberation tails exceeding filter tap length, or microphone saturation at very high speaker volume can still cause residual acoustic leak into the physical microphone.
- **Mitigation Implemented:** UI surfaces a clear **headphones recommended** guidance badge when `Subtitles + Voice` is active, without disabling or muting the microphone during TTS playback.

## 2. macOS CoreAudio Process Isolation vs. Non-macOS Platforms

- **macOS:** CoreAudio tap (`ca::TapMuteBehavior::MuttedWhenTapped` when ducking/routing to `LocalPlaybackMixStream`) selectively captures remote audio without re-tapping Minomeet's own generated TTS stream.
- **Windows / Linux (Untested Here):** Cross-platform WASAPI / PipeWire loopback routing does not inherit macOS PID-based `MuttedWhenTapped` guarantees identically; preventing Minomeet TTS from feeding back into loopback capture on Windows/Linux requires loopback endpoint separation or headset routing and has not been hardware-verified here.

## 3. Operating System TTS Voice Availability

- `macOS /usr/bin/say` supports major global languages cleanly (10 languages benchmarked in `stage3_tests` with `P50 = 482ms`), while certain regional languages (such as **Malayalam (`ml`)** when no macOS Siri/Enhanced voice is installed locally) fall back or fail synthesis unless an online/cloud TTS provider or OS voice pack is installed by the user.
- `Subtitles Only` remains fully functional for all languages supported by the selected Whisper model and translation provider.

## 4. Bluetooth HFP Profile Constraints

- Bluetooth headsets often negotiate bi-directional **HFP (16 kHz / 8 kHz mono)** profiles when both physical microphone input and speaker output open simultaneously on the same Bluetooth device, reducing output fidelity compared to wired headphones or built-in mic + wired output. Not hardware-tested during this session.

## 5. Untested Live End-to-End Interactive Scenarios

The following remain unverified in an interactive live environment at the time of this report:
- Live Hugging Face HTTPS multi-hundred-MB file transfer and resume across unstable networks in running Tauri UI.
- Real multi-participant Google Meet / Zoom / Microsoft Teams call testing.
- Physical headset hot-plug / unplug recovery mid-session.
- Live 60-minute continuous thermal/memory soak test.
