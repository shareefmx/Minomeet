# 02 — Reference Research: Cicada (`wquguru/cicada`) & Audio Architecture

**Repository:** `https://github.com/wquguru/cicada`  
**Verified Commit:** `be9785d562dfcfd22e3d1753a991400c5781f330` (2025-11-25)  
**License:** Apache License 2.0 (permissive; copyright & notice preservation required; no code copied — ideas reimplemented in Rust/TS).

---

## 1. Exact Cicada Source Files & Patterns Analyzed

| Concern | Exact Cicada File & Symbol | Key Mechanism | Portability |
|---|---|---|---|
| **System Audio Capture & Feedback Prevention** | `Sources/Cicada/SystemAudioTap.swift` (`SystemAudioTap.ownProcessObject`, `start`, `inputChannels`, `rateListener`) | Uses `kAudioHardwarePropertyTranslatePIDToProcessObject` + `CATapDescription(stereoGlobalTapButExcludeProcesses:)` so app's own TTS never returns in system tap. Listens to `kAudioDevicePropertyNominalSampleRate` for Bluetooth 16/24 kHz drops, and skips headset mic channels via `kAudioOutputUnitProperty_ChannelMap`. | **macOS-only** (Core Audio Process Taps; Windows/Linux need WASAPI/PipeWire sinks). |
| **Voice Activity & Pause Cutting** | `Sources/Cicada/VoiceActivity.swift` (`VoiceActivity.feed`, `VoiceActivity.Tuning`, `shortestPause = 0.12`, `gapSeconds = 1.5`) | 10 ms RMS step analysis, `onset = 0.03s` anti-blip filter, `hold = 0.5x` hysteresis, adaptive noise floor for room mic vs Mac tap. Minomeet already has Silero VAD + `SegmentCutter`. | **Portable** DSP pattern (reimplemented via Silero + `SegmentCutter`). |
| **STT & Dual Stream** | `Sources/Cicada/ListenEngine.swift` (`Role.main`, `Role.room`, `roomIDs = 1_000_000`, `Segment`) & `AudioRouter.swift` (`holdAudio`, `ringLimit = 10.0`) | Runs separate engines for online (`main`) vs physical mic (`room`), keeping segment IDs disjoint and holding audio in a ring buffer while language is detecting so nothing is lost. | **Portable** architecture pattern; Minomeet adapts via typed `AudioSource` + `SegmentCutter` + Whisper/Parakeet. |
| **Translation & Rate/Failure Guard** | `Sources/Cicada/Translator.swift` (`TranslationService.Kind`, `GoogleHealth`, `TranslationHealth`, `FixContext`) | Separates `draft` (fast, cheap) from `sentence`/`speak` (high-accuracy + glossary). Uses circuit breaker (`downAfter = 2`, `pause = 60s`) so timeouts never stall partials/UI. | **Portable** architecture pattern. |
| **TTS Playback & Queuing** | `Sources/Cicada/SpeakEngine.swift` (`SpeakEngine`, `AVAudioEngine` + `AVAudioPlayerNode`, `segments` queue, `newOutputEngine`) | Serializes queued utterances (`phase == .idle || .speaking` advances `nextSegment()`), rewires `AVAudioEngine` cleanly on device change (`AVAudioEngineConfigurationChange`), plays preview to `defaultOutput` and speech to `virtualMic`. | Engine API is **macOS-only**; queue state machine is **portable** (we use `cpal` + `say` / cloud). |
| **Virtual Microphone & Loopback Test** | `Sources/Cicada/VirtualMic.swift` (`VirtualMicInstaller`, `LoopbackTest.run`), `SystemMic.swift` (`SystemMicPlan`) | Never bundles GPL BlackHole; verifies `BlackHole2ch.driver` by playing `"Hi, can you hear me?"` to BlackHole output and recording from BlackHole input. `SystemMicPlan` ensures Minomeet/app mic is NEVER set to BlackHole and saves `savedSystemInput` for crash recovery. | **macOS-only** installer/CoreAudio calls; `LoopbackTest` & `SystemMicPlan` state machine are **portable**. |
| **Hardware AEC & Speaker Leakage** | `Sources/Cicada/VoiceMic.swift` (`VoiceMic`, `kAudioUnitSubType_VoiceProcessingIO`) & `EchoMatch.swift` (`EchoMatch.isEcho`) | Uses macOS `VoiceProcessingIO` for speakerphone AEC (measured: 38/43 leaked words blocked), with `EchoMatch` word-pair containment (`window = 3.0s`, `contained = 0.6`) as last-line fallback. Note: `VoiceMic` warns that an active `VoiceProcessingIO` unit attenuates other apps' mic reads while open. | `VoiceMic` is **macOS-only**; `EchoMatch` is **portable** (secondary guard only, never primary). |
| **Settings & Diagnostics** | `Sources/Cicada/Settings.swift` (`AppSettings`), `AGENTS.md` | Persists per-language voice selection, virtual mic preference, saved real input UID, and keeps debug/diagnostics explicit without logging secrets. | **Portable** design. |

---

## 2. Stage 1 Investigation: How macOS Achieves True 20% Original + 100% Translated Gain

On macOS, Core Audio Process Taps (`cidre` `TapDesc` / `CATapDescription` in `frontend/Cargo.toml` at rev `a9587fa`) expose `TapMuteBehavior`:
- `TapMuteBehavior::Unmuted` (`0`): Audio is tapped AND still sent to speakers/headphones by the meeting app at 100% (making 20% original volume impossible unless the user manually turns down the meeting app or uses a Multi-Output/BlackHole route).
- `TapMuteBehavior::MuttedWhenTapped` (`2` — `CATapMutedWhenTapped`): **While the tap is actively being read by Minomeet**, Core Audio mutes the tapped processes' direct output to hardware! Because Minomeet's own PID is excluded from the tap (`with_mono_global_tap_excluding_processes`), **only Minomeet's `LocalPlaybackMix` output reaches the user's headphones** (`0.20 * remote_original + 1.00 * incoming_tts`), and the instant the tap closes or crashes, macOS automatically unmutes normal system audio!

**Guided Fallback Workflow**: If `MuttedWhenTapped` fails OS/permission validation or the user prefers manual routing, a guided setup instructs the user to route the meeting app's speaker output to a virtual loopback bus (so Minomeet owns headphone playback at 20%/100%) and **never** changes macOS system default audio devices silently (and always restores any explicitly opted device change on stop/crash).
