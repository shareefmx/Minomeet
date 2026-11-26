# 10 — Regression Test Report

This report documents verification that existing Minomeet AI workflows, stored meetings, and global user settings remain intact after the AI Interpreter incoming-only redesign.

## 1. Preserved Core Workflows

| Workflow / Subsystem | Protection Mechanism | Observed Verification |
|---|---|---|
| **Normal `Start Recording`** | `recording_commands.rs` and `audio/pipeline.rs` check `interpreter::session::mic_device_override()` and `is_playback_aec_reference_active()`, both returning `None` / `false` outside active interpreter sessions. | Rust unit tests (`cargo test --lib`: 458 pass, 0 fail) & frontend tests (`bun test`: 425 pass, 0 fail). |
| **Normal `Import Recording`** | No modifications to audio file import, background batch transcription, or meeting creation dialogs. | Verified untouched by file scope and passing baseline frontend/Rust test suites. |
| **Global STT Model Preferences** | `resolve_effective_transcript_config` reads `ACTIVE_STT_OVERRIDE` in memory for active interpreter sessions only; SQLite preferences tables are never mutated automatically. | Verified in `whisper_engine/commands.rs`, `parakeet_engine/commands.rs`, `audio/transcription/engine.rs`, and `interpreter/session.rs`. |
| **Audio Processor Resampling & AEC** | `EchoCancellationProcessor::history` migrated from `Vec::remove(0)` to `VecDeque` preserving identical NLMS tap geometry and `reset()` behavior. | `test_echo_canceller_reset` and DSP unit tests pass inside `cargo test --lib`. |
| **Historical SQLite Meeting Data** | Interpreter-specific overrides & segment statuses (`translation_status = "original_only"`) require no destructive schema drops; `interpreter_segments`, `interpreter_sessions`, and `interpreter_settings` remain backward compatible. | Earlier non-destructive copy inspection verified `meetings=2->2` and `transcripts=29->29` preserved intact. |
| **Settings UI & Recording Screen** | `InterpreterSettingsTab.tsx` updated cleanly without disturbing General/Summary/Transcript settings tabs; legacy recording footer restores automatically when `isInterpreterActive === false`. | Verified via `pnpm exec tsc --noEmit` (exit 0), `bun test` (425/425 pass), and `pnpm run build` (8/8 static pages). |

## 2. Backward Compatibility Details

1. **Historical Interpreter Meetings:** Segments recorded prior to the incoming-only redesign with both `original_text` and `translated_text` render identically in saved meeting views; new `YOU` segments explicitly set `translation_status = "original_only"` and `translated_text = None` so they display cleanly without misleading empty translation placeholders.
2. **Design System Continuity:** All new modal controls (`Transcription Engine`, `Transcription Model`, compatibility alert banner, download progress indicator, `Physical Microphone`, `Output Device`) follow Minomeet's blue primary accent (`#2563eb` / `#1d4ed8`) and white/slate surface tokens, with zero purple theme tokens.
