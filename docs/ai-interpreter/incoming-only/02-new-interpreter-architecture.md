# 02 — New Incoming-Only Interpreter Architecture

## Design Overview
The redesigned **AI Interpreter (Beta)** preserves full dual-channel recording and original-language transcription for both sides while translating and synthesizing voice **only for incoming remote participant audio (`RemoteSystemAudio`)**.

## Audio Routing Matrix
| Audio Source | Mic STT | System STT | Translation | TTS | Local Playback |
|---|---:|---:|---:|---:|---:|
| `PhysicalMicrophone` (You) | Yes | No | No | No | No |
| `RemoteSystemAudio` (Participant) | No | Yes | Yes (`-> myLanguage`) | Yes (in `subtitles_voice`) | 20% default (ducked) |
| `IncomingTranslatedTts` | No | No | No | No | 100% default |
| `LocalPlaybackMix` | No | No | No | No | Yes (speakers/headphones + AEC ref) |

## Changed Components
- **Pipeline (`interpreter/pipeline.rs`):** Outgoing queue (`outgoing_queue`) and virtual mic mixer (`virtual_mix_stream`) deactivated (`None`). `SegmentDirection::Outgoing` (`PhysicalMicrophone`) emits & saves `translation_status = "original_only"` with `translated_text = None` immediately without calling `TranslationProvider` or `SpeechSynthesizer`.
- **Session Lifecycle (`interpreter/session.rs`):** Enforces `enable_outgoing_voice = false` and `direction` in `{Incoming, SubtitlesOnly}`. Manages scoped session overrides (`ACTIVE_STT_OVERRIDE`, `ACTIVE_MIC_OVERRIDE`, `ACTIVE_AEC_STATE`) without mutating global `transcript_config` or `recording_preferences.json`.
- **STT Gating (`audio/transcription/worker.rs`):** Streams `is_partial` live updates on the same `segment_id` without triggering translation/TTS, and locks Whisper to non-translate multilingual transcription mode (`should_translate = false`).
