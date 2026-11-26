# 07 — Translation & TTS Pipeline

## Translation Behavior (`interpreter/pipeline.rs`, `interpreter/providers.rs`)
- **Source Filtering:** Segments arriving with `AudioSource::PhysicalMicrophone` (`SegmentDirection::Outgoing`) emit original transcripts immediately and short-circuit without calling `LlmTranslationProvider::translate`.
- **Incoming System Audio:** Only `AudioSource::RemoteSystemAudio` finalized segments enter translation (`detected_language` or configured `participant_language` -> `my_language`). Same-language utterances short-circuit without LLM/TTS invocation.
- **Context Isolation:** Prompt wraps current utterance cleanly (`<<<CURRENT_SEGMENT>>>`) with up to 5 prior incoming utterances for disambiguation without translating history.
- **Local vs Cloud Guard:** `ProcessingMode::Local` rejects cloud LLM and `openai-tts` providers at validation and instantiation boundaries. Cloud/Hybrid modes require explicit `cloud_consent_accepted`.

## Incoming TTS Queue (`interpreter/tts.rs`, `interpreter/tts_queue.rs`)
- Maintained as a single sequential bounded `BoundedTtsQueue` (`max_depth = 32` default).
- Deduplicates `(segment_id, revision)` pairs so repeated or stale events never replay audio.
- Evicts oldest queued utterances (`dropped_stale`) under backlog pressure.
- Plays synthesized audio (`NativeTtsProvider` via macOS `/usr/bin/say` WAV output or `CloudTtsProvider`) sequentially through `LocalPlaybackMixStream` at `100%` translated gain and `20%` remote original gain (ducked during active TTS playback, soft-clipped within `[-0.98, 0.98]`, default speed `1.0x`, pitch `1.0x`).
- Subtitles Only (`TranslationDirection::SubtitlesOnly`) leaves both `incoming_tts` and `local_mix_stream` uninitialized (`None`).
